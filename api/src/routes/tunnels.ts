import type { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { requireActive, requireAuth, requireVerified } from "../middleware/auth.js";
import { recordAudit } from "../services/audit.js";
import { attachTunnelInspectRoutes } from "../services/inspect.js";
import {
  monthlyUsageForUser,
  TunnelAuthorizer,
  tunnelLimit,
} from "../services/tunnel-authorizer.js";
import type { TunnelRegistry } from "../services/tunnel-registry.js";
import {
  normalizeSearch,
  paginateMeta,
  parsePage,
  parsePerPage,
  pickFilter,
} from "../utils/listing.js";
import { presentTunnel } from "../utils/present.js";
import { isValidUuid } from "../utils/validate.js";

export function createTunnelsRouter(deps: {
  registry: TunnelRegistry;
  authorizer: TunnelAuthorizer;
}): Router {
  const router = Router();
  router.use(requireAuth, requireActive, requireVerified);

  router.get("/tunnels", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    await deps.authorizer.reapStale(user.id);

    const q = normalizeSearch(req.query.q);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);

    const where: Prisma.TunnelWhereInput = {
      userId: user.id,
      status: "active",
      ...(q ? { subdomain: { contains: q, mode: "insensitive" } } : {}),
    };

    const [total, activeCount, rows] = await Promise.all([
      prisma.tunnel.count({ where }),
      prisma.tunnel.count({ where: { userId: user.id, status: "active" } }),
      prisma.tunnel.findMany({
        where,
        orderBy: { startedAt: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
    ]);

    const data = await Promise.all(
      rows.map(async (t) =>
        presentTunnel(
          t,
          await deps.registry.get(t.subdomain),
          await deps.registry.getInspectStats(t.id),
        ),
      ),
    );

    res.json({
      data,
      meta: paginateMeta(total, page, perPage),
      active_count: activeCount,
      limit: tunnelLimit(user),
    });
  });

  router.get("/tunnels/history", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const q = normalizeSearch(req.query.q);
    const status = pickFilter(req.query.status, ["active", "closed"] as const);
    const period = pickFilter(req.query.period, ["7", "30", "90"] as const);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);

    const startedAfter = period
      ? new Date(Date.now() - (Number.parseInt(period, 10) * 86_400_000))
      : undefined;

    const where: Prisma.TunnelWhereInput = {
      userId: user.id,
      ...(q ? { subdomain: { contains: q, mode: "insensitive" } } : {}),
      ...(status ? { status } : {}),
      ...(startedAfter ? { startedAt: { gte: startedAfter } } : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.tunnel.count({ where }),
      prisma.tunnel.findMany({
        where,
        orderBy: { startedAt: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
    ]);

    res.json({
      data: rows.map((t) => presentTunnel(t)),
      meta: paginateMeta(total, page, perPage),
    });
  });

  router.delete("/tunnels/:id", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const id = req.params.id as string;
    if (!isValidUuid(id)) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const t = await prisma.tunnel.findFirst({
      where: { id, userId: user.id, status: "active" },
    });
    if (!t) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    await Promise.all([deps.registry.remove(t.subdomain), deps.registry.clearInspectLogs(t.id)]);
    await recordAudit({
      actorId: user.id,
      action: "tunnel.disconnected",
      targetType: "tunnel",
      targetId: t.id,
      metadata: { subdomain: t.subdomain },
      ip: req.ip,
    });

    res.status(204).end();
  });

  router.get("/usage", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      .toISOString()
      .slice(0, 10);
    const usage = await monthlyUsageForUser(user.id);
    res.json({
      period_start: periodStart,
      ...usage,
      monthly_bytes_limit: user.monthlyBytesLimit !== null ? Number(user.monthlyBytesLimit) : null,
    });
  });

  attachTunnelInspectRoutes(router, "/tunnels", deps.registry, true);

  return router;
}
