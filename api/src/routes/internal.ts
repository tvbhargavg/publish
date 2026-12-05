import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import type { TunnelAuthorizer } from "../services/tunnel-authorizer.js";
import { findValidApiToken } from "../services/tokens.js";
import { PolicyError } from "../utils/errors.js";
import { asRecord, isValidUuid, optInt, optString, reqInt, reqString } from "../utils/validate.js";

function requireInternalSecret(req: Request, res: Response, next: NextFunction): void {
  const expected = config.tunnel.internalSecret;
  const given = req.header("X-Internal-Secret") ?? "";
  if (!expected || !given) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
}

export function createInternalRouter(authorizer: TunnelAuthorizer): Router {
  const router = Router();
  router.use(requireInternalSecret);

  router.post("/auth/validate", async (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const plain = typeof body.token === "string" ? body.token : "";
    const found = await findValidApiToken(plain);
    if (!found || found.user.disabledAt !== null || found.user.emailVerifiedAt === null) {
      res.status(401).json({ error: "invalid_token" });
      return;
    }

    const oneMinuteAgo = Date.now() - 60_000;
    if (!found.token.lastUsedAt || found.token.lastUsedAt.getTime() < oneMinuteAgo) {
      await prisma.personalAccessToken.update({
        where: { id: found.token.id },
        data: { lastUsedAt: new Date() },
      });
    }

    res.json({
      user_id: String(found.user.id),
      token_id: String(found.token.id),
    });
  });

  router.post("/tunnels/authorize", async (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const userIdRaw = reqString(body, "user_id");
    const userId = Number.parseInt(userIdRaw, 10);
    const tokenId = optInt(body, "token_id", { nullable: true });
    const requestedSubdomain = optString(body, "requested_subdomain", { max: 63 }) ?? null;
    const localPort = reqInt(body, "local_port", { min: 1, max: 65535 });

    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(401).json({ error: "unknown_user" });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      res.status(401).json({ error: "unknown_user" });
      return;
    }

    try {
      const tunnel = await authorizer.authorize(
        user,
        tokenId ?? null,
        requestedSubdomain,
        localPort,
      );
      res.json({
        tunnel_id: tunnel.id,
        subdomain: tunnel.subdomain,
      });
    } catch (err) {
      if (err instanceof PolicyError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  router.post("/tunnels/:id/closed", async (req: Request, res: Response) => {
    const id = req.params.id as string;
    if (!isValidUuid(id)) {
      res.status(204).end();
      return;
    }
    const body = asRecord(req.body);
    const requests = optInt(body, "requests", { min: 0 }) ?? 0;
    const bytesIn = optInt(body, "bytes_in", { min: 0 }) ?? 0;
    const bytesOut = optInt(body, "bytes_out", { min: 0 }) ?? 0;
    const reason = optString(body, "reason", { max: 64 }) ?? null;

    const existing = await prisma.tunnel.findUnique({ where: { id } });
    if (existing) {
      await prisma.tunnel.update({
        where: { id },
        data: {
          status: "closed",
          closedAt: new Date(),
          closeReason: existing.closeReason ?? reason,
          requests: BigInt(requests),
          bytesIn: BigInt(bytesIn),
          bytesOut: BigInt(bytesOut),
        },
      });
    }
    res.status(204).end();
  });

  return router;
}
