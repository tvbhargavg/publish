import type { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { requireActive, requireAuth, requireVerified } from "../middleware/auth.js";
import { recordAudit } from "../services/audit.js";
import { createApiToken } from "../services/tokens.js";
import { HttpError } from "../utils/errors.js";
import {
  normalizeSearch,
  paginateMeta,
  parsePage,
  parsePerPage,
  pickFilter,
} from "../utils/listing.js";
import { asRecord, optInt, reqString } from "../utils/validate.js";

export function createTokensRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireActive, requireVerified);

  router.get("/tokens", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const q = normalizeSearch(req.query.q);
    const status = pickFilter(req.query.status, ["active", "expired"] as const);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);
    const now = new Date();

    const where: Prisma.PersonalAccessTokenWhereInput = {
      userId: user.id,
      ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
      ...(status === "active"
        ? { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
        : status === "expired"
          ? { expiresAt: { lte: now } }
          : {}),
    };

    const [total, items] = await Promise.all([
      prisma.personalAccessToken.count({ where }),
      prisma.personalAccessToken.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * perPage,
        take: perPage,
        select: {
          id: true,
          name: true,
          lastUsedAt: true,
          expiresAt: true,
          createdAt: true,
        },
      }),
    ]);

    res.json({
      data: items.map((t) => ({
        id: t.id,
        name: t.name,
        last_used_at: t.lastUsedAt ? t.lastUsedAt.toISOString() : null,
        expires_at: t.expiresAt ? t.expiresAt.toISOString() : null,
        created_at: t.createdAt.toISOString(),
      })),
      meta: paginateMeta(total, page, perPage),
    });
  });

  router.post("/tokens", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const body = asRecord(req.body);
    const name = reqString(body, "name", { max: 64 });
    const expiresDays = optInt(body, "expires_days", { min: 1, max: 3650, nullable: true });

    const count = await prisma.personalAccessToken.count({ where: { userId: user.id } });
    if (count >= 25) {
      throw new HttpError(422, "Too many tokens");
    }

    const expiresAt =
      expiresDays !== undefined && expiresDays !== null
        ? new Date(Date.now() + (expiresDays * 86_400_000))
        : null;
    const created = await createApiToken(user.id, name, expiresAt);

    await recordAudit({
      actorId: user.id,
      action: "token.created",
      targetType: "token",
      targetId: created.accessToken.id,
      metadata: { name },
      ip: req.ip,
    });

    res.status(201).json({
      id: created.accessToken.id,
      token: created.plainTextToken,
    });
  });

  router.delete("/tokens/:id", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const id = Number.parseInt(req.params.id as string, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const existing = await prisma.personalAccessToken.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    });
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    await prisma.personalAccessToken.delete({ where: { id: existing.id } });
    await recordAudit({
      actorId: user.id,
      action: "token.revoked",
      targetType: "token",
      targetId: existing.id,
      ip: req.ip,
    });

    res.status(204).end();
  });

  return router;
}
