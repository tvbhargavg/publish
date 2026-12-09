import crypto from "node:crypto";
import type { Tunnel, User } from "@prisma/client";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { PolicyError } from "../utils/errors.js";
import type { TunnelRegistry } from "./tunnel-registry.js";

const SUBDOMAIN_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const RANDOM_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function validSubdomain(s: string): boolean {
  return SUBDOMAIN_RE.test(s);
}

export function tunnelLimit(user: Pick<User, "tunnelAccess" | "maxTunnels">): number {
  return user.tunnelAccess ? user.maxTunnels : config.tunnel.freeMaxTunnels;
}

export function reservationLimit(user: Pick<User, "tunnelAccess" | "maxReservations">): number {
  return user.tunnelAccess ? user.maxReservations : config.tunnel.freeMaxReservations;
}

export function publicUrlFor(subdomain: string): string {
  const scheme = config.tunnel.tls ? "https" : "http";
  const port = config.tunnel.publicPort;
  const host = `${subdomain}.${config.tunnel.baseDomain}`;
  const isDefault = (scheme === "https" && port === 443) || (scheme === "http" && port === 80);
  return `${scheme}://${host}${isDefault ? "" : `:${port}`}`;
}

export async function monthlyUsageForUser(userId: number): Promise<{
  requests: number;
  bytes_in: number;
  bytes_out: number;
}> {
  const now = new Date();
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const agg = await prisma.tunnel.aggregate({
    where: {
      userId,
      startedAt: { gte: startOfMonth },
    },
    _sum: {
      requests: true,
      bytesIn: true,
      bytesOut: true,
    },
  });
  return {
    requests: Number(agg._sum.requests ?? 0n),
    bytes_in: Number(agg._sum.bytesIn ?? 0n),
    bytes_out: Number(agg._sum.bytesOut ?? 0n),
  };
}

function randomSubdomain(length = 8): string {
  let out = "";
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    out += RANDOM_ALPHABET[bytes[i] % RANDOM_ALPHABET.length];
  }
  return out;
}

export class TunnelAuthorizer {
  constructor(private readonly registry: TunnelRegistry) {}

  async reapStale(userId?: number): Promise<number> {
    const grace = new Date(Date.now() - (config.tunnel.staleGraceSeconds * 1000));
    const candidates = await prisma.tunnel.findMany({
      where: {
        status: "active",
        startedAt: { lt: grace },
        ...(userId !== undefined ? { userId } : {}),
      },
    });

    let closedCount = 0;
    for (const t of candidates) {
      const live = await this.registry.get(t.subdomain);
      if (!live || live.tunnel_id !== t.id) {
        await prisma.tunnel.update({
          where: { id: t.id },
          data: {
            status: "closed",
            closedAt: new Date(),
            closeReason: "expired",
          },
        });
        await this.registry.clearInspectLogs(t.id);
        closedCount++;
      }
    }
    return closedCount;
  }

  async authorize(
    user: User,
    tokenId: number | null,
    requestedInput: string | null | undefined,
    localPort: number,
  ): Promise<Tunnel> {
    if (user.disabledAt !== null) {
      throw new PolicyError(403, "account disabled");
    }

    if (user.monthlyBytesLimit !== null) {
      const usage = await monthlyUsageForUser(user.id);
      if (Number(user.monthlyBytesLimit) <= usage.bytes_in + usage.bytes_out) {
        throw new PolicyError(429, "monthly bandwidth limit reached");
      }
    }

    await this.reapStale(user.id);

    return prisma.$transaction(async (tx) => {
      // Serialize concurrent tunnel allocations per user.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;

      let requested = requestedInput ?? null;
      const reserved = await tx.subdomainReservation.findMany({
        where: { userId: user.id },
        orderBy: { id: "asc" },
        select: { subdomain: true },
      });

      if (reserved.length > 0) {
        if (!user.tunnelAccess) {
          requested = reserved[0].subdomain;
        } else if (!requested) {
          const activeTunnels = await tx.tunnel.findMany({
            where: { userId: user.id, status: "active" },
            select: { subdomain: true },
          });
          const busy = new Set(activeTunnels.map((t) => t.subdomain));
          const freeRes = reserved.find((r) => !busy.has(r.subdomain));
          requested = freeRes ? freeRes.subdomain : null;
        }
      }

      let sub: string;
      if (requested !== null && requested !== "") {
        sub = requested.toLowerCase();
        if (!validSubdomain(sub) || config.tunnel.reserved.includes(sub)) {
          throw new PolicyError(422, "invalid or reserved subdomain");
        }
        const owner = await tx.subdomainReservation.findUnique({
          where: { subdomain: sub },
          select: { userId: true },
        });
        if (owner && owner.userId !== user.id) {
          throw new PolicyError(409, "subdomain reserved by another user");
        }
        if (!owner && !config.tunnel.allowUnreservedCustom) {
          throw new PolicyError(409, "custom subdomains must be reserved first");
        }
        const conflict = await tx.tunnel.findFirst({
          where: {
            subdomain: sub,
            status: "active",
            userId: { not: user.id },
          },
          select: { id: true },
        });
        if (conflict) {
          throw new PolicyError(409, "subdomain in use");
        }
        const upstreamConflict = await tx.upstreamRoute.findUnique({
          where: { subdomain: sub },
          select: { id: true },
        });
        if (upstreamConflict) {
          throw new PolicyError(409, "subdomain in use");
        }
      } else {
        while (true) {
          const candidate = randomSubdomain(8);
          if (!validSubdomain(candidate) || config.tunnel.reserved.includes(candidate)) {
            continue;
          }
          const [resExists, activeExists, upstreamExists] = await Promise.all([
            tx.subdomainReservation.findUnique({
              where: { subdomain: candidate },
              select: { id: true },
            }),
            tx.tunnel.findFirst({
              where: { subdomain: candidate, status: "active" },
              select: { id: true },
            }),
            tx.upstreamRoute.findUnique({
              where: { subdomain: candidate },
              select: { id: true },
            }),
          ]);
          if (!resExists && !activeExists && !upstreamExists) {
            sub = candidate;
            break;
          }
        }
      }

      const activeOtherCount = await tx.tunnel.count({
        where: {
          userId: user.id,
          status: "active",
          subdomain: { not: sub },
        },
      });
      if (activeOtherCount >= tunnelLimit(user)) {
        throw new PolicyError(429, "tunnel limit reached");
      }

      // Reconnecting on the same subdomain replaces the previous active row.
      await tx.tunnel.updateMany({
        where: {
          userId: user.id,
          subdomain: sub,
          status: "active",
        },
        data: {
          status: "closed",
          closedAt: new Date(),
          closeReason: "replaced",
        },
      });

      return tx.tunnel.create({
        data: {
          userId: user.id,
          tokenId,
          subdomain: sub,
          localPort,
          status: "active",
          startedAt: new Date(),
        },
      });
    });
  }
}
