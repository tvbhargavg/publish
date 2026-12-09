import type { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { requireActive, requireAuth, requireVerified } from "../middleware/auth.js";
import { recordAudit } from "../services/audit.js";
import { reservationLimit, validSubdomain } from "../services/tunnel-authorizer.js";
import { HttpError, ValidationError } from "../utils/errors.js";
import { normalizeSearch, paginateMeta, parsePage, parsePerPage } from "../utils/listing.js";
import { asRecord, reqString } from "../utils/validate.js";

export function createReservationsRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireActive, requireVerified);

  router.get("/reservations", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const q = normalizeSearch(req.query.q);
    const perPage = parsePerPage(req.query.per_page, config.tunnel.perPage);
    const page = parsePage(req.query.page);

    const where: Prisma.SubdomainReservationWhereInput = {
      userId: user.id,
      ...(q ? { subdomain: { contains: q, mode: "insensitive" } } : {}),
    };

    const [total, usedAll, items] = await Promise.all([
      prisma.subdomainReservation.count({ where }),
      prisma.subdomainReservation.count({ where: { userId: user.id } }),
      prisma.subdomainReservation.findMany({
        where,
        orderBy: { id: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
        select: { id: true, subdomain: true, createdAt: true },
      }),
    ]);

    res.json({
      data: items.map((r) => ({
        id: r.id,
        subdomain: r.subdomain,
        created_at: r.createdAt.toISOString(),
      })),
      meta: paginateMeta(total, page, perPage),
      used: usedAll,
      limit: reservationLimit(user),
    });
  });

  router.post("/reservations", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const body = asRecord(req.body);
    const sub = reqString(body, "subdomain", { max: 63 }).toLowerCase();

    if (!validSubdomain(sub) || config.tunnel.reserved.includes(sub)) {
      throw new ValidationError({
        subdomain: ["Invalid or reserved subdomain (3-63 chars: a-z, 0-9, hyphen)."],
      });
    }

    const used = await prisma.subdomainReservation.count({ where: { userId: user.id } });
    if (used >= reservationLimit(user)) {
      throw new HttpError(429, "Reservation limit reached");
    }

    const [exists, upstreamExists] = await Promise.all([
      prisma.subdomainReservation.findUnique({
        where: { subdomain: sub },
        select: { id: true },
      }),
      prisma.upstreamRoute.findUnique({
        where: { subdomain: sub },
        select: { id: true },
      }),
    ]);
    if (exists || upstreamExists) {
      throw new HttpError(409, "Subdomain already reserved");
    }

    const created = await prisma.subdomainReservation.create({
      data: { userId: user.id, subdomain: sub },
    });

    await recordAudit({
      actorId: user.id,
      action: "reservation.created",
      targetType: "reservation",
      targetId: created.id,
      metadata: { subdomain: sub },
      ip: req.ip,
    });

    res.status(201).json({
      id: created.id,
      subdomain: created.subdomain,
      created_at: created.createdAt.toISOString(),
    });
  });

  router.delete("/reservations/:id", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const id = Number.parseInt(req.params.id as string, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    const existing = await prisma.subdomainReservation.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      res.status(404).json({ message: "Not Found" });
      return;
    }

    await prisma.subdomainReservation.delete({ where: { id: existing.id } });
    await recordAudit({
      actorId: user.id,
      action: "reservation.deleted",
      targetType: "reservation",
      targetId: existing.id,
      metadata: { subdomain: existing.subdomain },
      ip: req.ip,
    });

    res.status(204).end();
  });

  return router;
}
