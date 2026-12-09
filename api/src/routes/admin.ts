import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { requireActive, requireAdmin, requireAuth, requireVerified } from "../middleware/auth.js";
import { recordAudit } from "../services/audit.js";
import { attachTunnelInspectRoutes } from "../services/inspect.js";
import type { TunnelAuthorizer } from "../services/tunnel-authorizer.js";
import type { TunnelRegistry } from "../services/tunnel-registry.js";
import { HttpError, ValidationError } from "../utils/errors.js";
import {
  normalizeSearch,
  paginateMeta,
  parsePage,
  parsePerPage,
  pickFilter,
} from "../utils/listing.js";
import { presentTunnel, presentUser } from "../utils/present.js";
import {
  asRecord,
  isValidEmail,
  isValidUuid,
  normalizeEmail,
  optBool,
  optInt,
  reqString,
} from "../utils/validate.js";
import { attachAdminUpstreamsRoutes } from "./admin-upstreams.js";

export function createAdminRouter(deps: {
  registry: TunnelRegistry;
  authorizer: TunnelAuthorizer;
}): Router {
  const router = Router();
  router.use(requireAuth, requireActive, requireVerified, requireAdmin);

  router.get("/admin/users", async (req: Request, res: Response) => {
    const q = normalizeSearch(req.query.q);
    const plan = pickFilter(req.query.plan, ["free", "premium", "admin"] as const);
    const status = pickFilter(req.query.status, ["active", "disabled"] as const);
    const verified = pickFilter(req.query.verified, ["yes", "no"] as const);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);

    const where: Prisma.UserWhereInput = {
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(plan === "free"
        ? { tunnelAccess: false }
        : plan === "premium"
          ? { tunnelAccess: true }
          : plan === "admin"
            ? { isAdmin: true }
            : {}),
      ...(status === "active"
        ? { disabledAt: null }
        : status === "disabled"
          ? { disabledAt: { not: null } }
          : {}),
      ...(verified === "yes"
        ? { emailVerifiedAt: { not: null } }
        : verified === "no"
          ? { emailVerifiedAt: null }
          : {}),
    };

    const [total, allUsersTotal, rows] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.count(),
      prisma.user.findMany({
        where,
        orderBy: { id: "asc" },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
    ]);

    res.json({
      data: rows.map(presentUser),
      meta: paginateMeta(total, page, perPage),
      total_users: allUsersTotal,
    });
  });

  router.post("/admin/users", async (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const name = reqString(body, "name", { max: 100 });
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) {
      throw new ValidationError({ email: ["The email field must be a valid email address."] });
    }
    const password = reqString(body, "password", { min: 10, max: 200, trim: false });
    const maxTunnels =
      optInt(body, "max_tunnels", { min: 0, max: 1000 }) ?? config.tunnel.premiumDefaultMaxTunnels;
    const maxReservations = optInt(body, "max_reservations", { min: 0, max: 1000 }) ?? 3;
    const monthlyBytesLimit = optInt(body, "monthly_bytes_limit", { min: 0, nullable: true });
    const tunnelAccess = optBool(body, "tunnel_access") ?? true;

    const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (exists) {
      throw new ValidationError({ email: ["The email has already been taken."] });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const created = await prisma.user.create({
      data: {
        name,
        email,
        password: passwordHash,
        maxTunnels,
        maxReservations,
        monthlyBytesLimit:
          monthlyBytesLimit !== undefined && monthlyBytesLimit !== null
            ? BigInt(monthlyBytesLimit)
            : null,
        tunnelAccess,
        emailVerifiedAt: new Date(),
      },
    });

    await recordAudit({
      actorId: req.auth!.user.id,
      action: "user.created",
      targetType: "user",
      targetId: created.id,
      ip: req.ip,
    });

    res.status(201).json({ id: created.id, user: presentUser(created) });
  });

  router.patch("/admin/users/:id", async (req: Request, res: Response) => {
    const id = Number.parseInt(req.params.id as string, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const body = asRecord(req.body);
    const maxTunnels = optInt(body, "max_tunnels", { min: 0, max: 1000 });
    const maxReservations = optInt(body, "max_reservations", { min: 0, max: 1000 });
    const monthlyBytesLimit = optInt(body, "monthly_bytes_limit", { min: 0, nullable: true });
    const tunnelAccess = optBool(body, "tunnel_access");
    const disabled = optBool(body, "disabled");

    if (disabled === true && target.id === req.auth!.user.id) {
      throw new HttpError(422, "You cannot disable yourself");
    }

    await prisma.user.update({
      where: { id: target.id },
      data: {
        ...(maxTunnels !== undefined && maxTunnels !== null ? { maxTunnels } : {}),
        ...(maxReservations !== undefined && maxReservations !== null ? { maxReservations } : {}),
        ...(monthlyBytesLimit !== undefined
          ? { monthlyBytesLimit: monthlyBytesLimit === null ? null : BigInt(monthlyBytesLimit) }
          : {}),
        ...(tunnelAccess !== undefined ? { tunnelAccess } : {}),
        ...(disabled !== undefined ? { disabledAt: disabled ? new Date() : null } : {}),
      },
    });

    if (disabled === true) {
      await Promise.all([
        prisma.personalAccessToken.deleteMany({ where: { userId: target.id } }),
        prisma.webSession.deleteMany({ where: { userId: target.id } }),
      ]);
    }

    const meta: Record<string, unknown> = {};
    for (const key of [
      "max_tunnels",
      "max_reservations",
      "monthly_bytes_limit",
      "disabled",
      "tunnel_access",
    ]) {
      if (key in body) meta[key] = body[key];
    }

    await recordAudit({
      actorId: req.auth!.user.id,
      action: "user.updated",
      targetType: "user",
      targetId: target.id,
      metadata: meta,
      ip: req.ip,
    });

    res.status(204).end();
  });

  router.get("/admin/tunnels", async (req: Request, res: Response) => {
    await deps.authorizer.reapStale();
    const q = normalizeSearch(req.query.q);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);

    const where: Prisma.TunnelWhereInput = {
      status: "active",
      ...(q
        ? {
            OR: [
              { subdomain: { contains: q, mode: "insensitive" } },
              { user: { email: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.tunnel.count({ where }),
      prisma.tunnel.findMany({
        where,
        include: { user: { select: { id: true, email: true } } },
        orderBy: { startedAt: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
    ]);

    const data = await Promise.all(
      rows.map(async (t) => ({
        ...presentTunnel(
          t,
          await deps.registry.get(t.subdomain),
          await deps.registry.getInspectStats(t.id),
        ),
        user: t.user.email,
      })),
    );

    res.json({
      data,
      meta: paginateMeta(total, page, perPage),
    });
  });

  router.delete("/admin/tunnels/:id", async (req: Request, res: Response) => {
    const id = req.params.id as string;
    if (!isValidUuid(id)) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const t = await prisma.tunnel.findFirst({ where: { id, status: "active" } });
    if (!t) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    await Promise.all([deps.registry.remove(t.subdomain), deps.registry.clearInspectLogs(t.id)]);
    await recordAudit({
      actorId: req.auth!.user.id,
      action: "tunnel.disconnected",
      targetType: "tunnel",
      targetId: t.id,
      metadata: { subdomain: t.subdomain, admin: true },
      ip: req.ip,
    });

    res.status(204).end();
  });

  router.get("/admin/audit-logs", async (req: Request, res: Response) => {
    const q = normalizeSearch(req.query.q);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);

    const distinctActions = await prisma.auditLog.findMany({
      distinct: ["action"],
      select: { action: true },
      orderBy: { action: "asc" },
    });
    const allowedActions = distinctActions.map((a) => a.action);
    const action = pickFilter(req.query.action, allowedActions);

    const where: Prisma.AuditLogWhereInput = {
      ...(action ? { action } : {}),
      ...(q
        ? {
            OR: [
              { action: { contains: q, mode: "insensitive" } },
              { ip: { contains: q, mode: "insensitive" } },
              { targetId: { contains: q, mode: "insensitive" } },
              { actor: { email: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, email: true } } },
        orderBy: { id: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
    ]);

    res.json({
      data: rows.map((l) => ({
        id: l.id,
        action: l.action,
        target_type: l.targetType,
        target_id: l.targetId,
        metadata: l.metadata,
        ip: l.ip,
        actor_email: l.actor?.email ?? null,
        created_at: l.createdAt.toISOString(),
      })),
      meta: paginateMeta(total, page, perPage),
      actions: allowedActions,
    });
  });

  attachTunnelInspectRoutes(router, "/admin/tunnels", deps.registry, false);
  attachAdminUpstreamsRoutes(router, deps.registry);

  return router;
}
