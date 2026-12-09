import type { Prisma, UpstreamRoute } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { recordAudit } from "../services/audit.js";
import {
  buildUpstreamInspectDetails,
  generateShareToken,
  inspectorPortUrlFor,
  replayViaTunnelServer,
} from "../services/inspect.js";
import { validSubdomain } from "../services/tunnel-authorizer.js";
import type { TunnelRegistry } from "../services/tunnel-registry.js";
import { HttpError, ValidationError } from "../utils/errors.js";
import {
  normalizeSearch,
  paginateMeta,
  parsePage,
  parsePerPage,
  pickFilter,
} from "../utils/listing.js";
import { presentUpstreamRoute } from "../utils/present.js";
import { normalizeTargetUrl } from "../utils/upstream.js";
import { asRecord, isValidUuid, optBool, optString, reqString } from "../utils/validate.js";

function toRegistryEntry(route: {
  uuid: string;
  subdomain: string;
  targetUrl: string;
  preserveHost: boolean;
  updatedAt: Date;
}) {
  return {
    uuid: route.uuid,
    subdomain: route.subdomain,
    target_url: route.targetUrl,
    preserve_host: route.preserveHost,
    updated_at: Math.floor(route.updatedAt.getTime() / 1000),
  };
}

export async function syncUpstreamsToRegistry(registry: TunnelRegistry): Promise<void> {
  const routes = await prisma.upstreamRoute.findMany({
    where: { enabled: true },
    select: { uuid: true, subdomain: true, targetUrl: true, preserveHost: true, updatedAt: true },
  });
  await registry.syncUpstreams(routes.map(toRegistryEntry));
}

async function assertSubdomainAvailable(subdomain: string, excludeId?: number): Promise<void> {
  if (!validSubdomain(subdomain) || config.tunnel.reserved.includes(subdomain)) {
    throw new ValidationError({
      subdomain: ["Invalid or reserved subdomain (3-63 chars: a-z, 0-9, hyphen)."],
    });
  }

  const [existingRoute, existingReservation, existingTunnel] = await Promise.all([
    prisma.upstreamRoute.findFirst({
      where: {
        subdomain,
        ...(excludeId !== undefined ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    }),
    prisma.subdomainReservation.findUnique({
      where: { subdomain },
      select: { id: true },
    }),
    prisma.tunnel.findFirst({
      where: { subdomain, status: "active" },
      select: { id: true },
    }),
  ]);

  if (existingRoute) {
    throw new HttpError(409, "Subdomain is already mapped by another upstream route");
  }
  if (existingReservation) {
    throw new HttpError(409, "Subdomain is already reserved by a user");
  }
  if (existingTunnel) {
    throw new HttpError(409, "Subdomain is currently used by an active CLI tunnel");
  }
}

function parseOptionalDescription(body: Record<string, unknown>): string | null | undefined {
  if (!("description" in body)) return undefined;
  const raw = optString(body, "description", { max: 200 });
  return raw ?? null;
}

async function findUpstreamByParam(rawParam: string): Promise<UpstreamRoute | null> {
  if (isValidUuid(rawParam)) {
    return prisma.upstreamRoute.findUnique({ where: { uuid: rawParam } });
  }
  const id = Number.parseInt(rawParam, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return prisma.upstreamRoute.findUnique({ where: { id } });
}

export function attachAdminUpstreamsRoutes(router: Router, registry: TunnelRegistry): void {
  router.get("/admin/upstreams", async (req: Request, res: Response) => {
    const q = normalizeSearch(req.query.q);
    const status = pickFilter(req.query.status, ["enabled", "disabled"] as const);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);

    const where: Prisma.UpstreamRouteWhereInput = {
      ...(status === "enabled" ? { enabled: true } : status === "disabled" ? { enabled: false } : {}),
      ...(q
        ? {
            OR: [
              { subdomain: { contains: q, mode: "insensitive" } },
              { targetUrl: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.upstreamRoute.count({ where }),
      prisma.upstreamRoute.findMany({
        where,
        include: { createdBy: { select: { email: true } } },
        orderBy: { id: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
    ]);

    const data = await Promise.all(
      rows.map(async (r) => presentUpstreamRoute(r, await registry.getInspectStats(r.uuid))),
    );

    res.json({
      data,
      meta: paginateMeta(total, page, perPage),
    });
  });

  router.post("/admin/upstreams", async (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const subdomain = reqString(body, "subdomain", { max: 63 }).toLowerCase();
    const targetUrl = normalizeTargetUrl(reqString(body, "target_url", { max: 512 }));
    const preserveHost = optBool(body, "preserve_host") ?? false;
    const enabled = optBool(body, "enabled") ?? true;
    const description = optString(body, "description", { max: 200 }) ?? null;

    await assertSubdomainAvailable(subdomain);

    const created = await prisma.upstreamRoute.create({
      data: {
        createdById: req.auth!.user.id,
        subdomain,
        targetUrl,
        preserveHost,
        enabled,
        description,
      },
      include: { createdBy: { select: { email: true } } },
    });

    if (created.enabled) {
      await registry.setUpstream(toRegistryEntry(created));
    }

    await recordAudit({
      actorId: req.auth!.user.id,
      action: "upstream.created",
      targetType: "upstream",
      targetId: created.uuid,
      metadata: {
        subdomain: created.subdomain,
        target_url: created.targetUrl,
        enabled: created.enabled,
      },
      ip: req.ip,
    });

    res.status(201).json(presentUpstreamRoute(created));
  });

  router.patch("/admin/upstreams/:id", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const body = asRecord(req.body);
    const nextSubdomain =
      "subdomain" in body ? reqString(body, "subdomain", { max: 63 }).toLowerCase() : existing.subdomain;
    const nextTargetUrl =
      "target_url" in body ? normalizeTargetUrl(reqString(body, "target_url", { max: 512 })) : existing.targetUrl;
    const preserveHost = optBool(body, "preserve_host");
    const enabled = optBool(body, "enabled");
    const description = parseOptionalDescription(body);

    if (nextSubdomain !== existing.subdomain) {
      await assertSubdomainAvailable(nextSubdomain, existing.id);
    }

    const updated = await prisma.upstreamRoute.update({
      where: { id: existing.id },
      data: {
        subdomain: nextSubdomain,
        targetUrl: nextTargetUrl,
        ...(preserveHost !== undefined ? { preserveHost } : {}),
        ...(enabled !== undefined ? { enabled } : {}),
        ...(description !== undefined ? { description } : {}),
      },
      include: { createdBy: { select: { email: true } } },
    });

    if (existing.subdomain !== updated.subdomain || !updated.enabled) {
      await registry.removeUpstream(existing.subdomain);
    }
    if (!updated.enabled) {
      await registry.clearInspectLogs(updated.uuid);
    } else {
      await registry.setUpstream(toRegistryEntry(updated));
    }

    await recordAudit({
      actorId: req.auth!.user.id,
      action: "upstream.updated",
      targetType: "upstream",
      targetId: updated.uuid,
      metadata: {
        subdomain: updated.subdomain,
        target_url: updated.targetUrl,
        enabled: updated.enabled,
        preserve_host: updated.preserveHost,
      },
      ip: req.ip,
    });

    res.json(presentUpstreamRoute(updated, await registry.getInspectStats(updated.uuid)));
  });

  router.delete("/admin/upstreams/:id", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    await prisma.upstreamRoute.delete({ where: { id: existing.id } });
    await Promise.all([
      registry.removeUpstream(existing.subdomain),
      registry.clearInspectLogs(existing.uuid),
    ]);

    await recordAudit({
      actorId: req.auth!.user.id,
      action: "upstream.deleted",
      targetType: "upstream",
      targetId: existing.uuid,
      metadata: { subdomain: existing.subdomain, target_url: existing.targetUrl },
      ip: req.ip,
    });

    res.status(204).end();
  });

  router.post("/admin/upstreams/:id/check", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const startedAt = Date.now();
    try {
      const response = await fetch(existing.targetUrl, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
      });
      await response.body?.cancel();
      res.json({
        reachable: true,
        status: response.status,
        latency_ms: Date.now() - startedAt,
        location: response.headers.get("location"),
      });
    } catch (err) {
      res.json({
        reachable: false,
        status: null,
        latency_ms: Date.now() - startedAt,
        error: err instanceof Error ? err.message : "Connection failed",
      });
    }
  });

  router.get("/admin/upstreams/:id/inspect", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    res.json(await buildUpstreamInspectDetails(existing, registry, true));
  });

  router.post("/admin/upstreams/:id/inspect/clear", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    await registry.clearInspectLogs(existing.uuid);
    res.status(204).end();
  });

  router.post("/admin/upstreams/:id/inspect/replay", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    const body = asRecord(req.body);
    const requestId = reqString(body, "request_id", { max: 64 });
    res.json(await replayViaTunnelServer(existing.uuid, existing.subdomain, requestId));
  });

  router.post("/admin/upstreams/:id/share", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    const updated = await prisma.upstreamRoute.update({
      where: { id: existing.id },
      data: { shareToken: generateShareToken() },
    });
    res.json({
      share_enabled: true,
      share_token: updated.shareToken,
      inspector_port_url: inspectorPortUrlFor(updated.uuid, updated.shareToken),
    });
  });

  router.delete("/admin/upstreams/:id/share", async (req: Request, res: Response) => {
    const existing = await findUpstreamByParam(String(req.params.id ?? ""));
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    await prisma.upstreamRoute.update({
      where: { id: existing.id },
      data: { shareToken: null },
    });
    res.status(204).end();
  });
}
