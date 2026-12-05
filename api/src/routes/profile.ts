import bcrypt from "bcryptjs";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { requireActive, requireAuth } from "../middleware/auth.js";
import { recordAudit } from "../services/audit.js";
import type { Mailer } from "../services/mailer.js";
import { ValidationError } from "../utils/errors.js";
import { presentUser } from "../utils/present.js";
import { asRecord, reqString } from "../utils/validate.js";

const VALID_THEMES = new Set(["light", "dark", "system"]);

export function createProfileRouter(_deps: { mailer: Mailer }): Router {
  const router = Router();
  router.use(requireAuth, requireActive);

  router.patch("/profile", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const body = asRecord(req.body);
    const name = reqString(body, "name", { max: 100 });

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { name },
    });

    await recordAudit({
      actorId: user.id,
      action: "profile.updated",
      targetType: "user",
      targetId: user.id,
      metadata: { email_changed: false },
      ip: req.ip,
    });

    res.json({
      user: presentUser(updated),
      email_changed: false,
    });
  });

  router.put("/profile/password", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const body = asRecord(req.body);
    const currentPassword = reqString(body, "current_password", { trim: false });
    const newPassword = reqString(body, "password", { min: 10, max: 200, trim: false });
    if ("password_confirmation" in body && body.password_confirmation !== newPassword) {
      throw new ValidationError({
        password: ["The password field confirmation does not match."],
      });
    }

    const matches = await bcrypt.compare(currentPassword, user.password);
    if (!matches) {
      throw new ValidationError({ current_password: ["Current password is incorrect."] });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { password: passwordHash },
    });

    await recordAudit({
      actorId: user.id,
      action: "profile.password_changed",
      targetType: "user",
      targetId: user.id,
      ip: req.ip,
    });

    res.json({ ok: true });
  });

  router.put("/profile/theme", async (req: Request, res: Response) => {
    const user = req.auth!.user;
    const body = asRecord(req.body);
    const theme = typeof body.theme === "string" ? body.theme : "";
    if (!VALID_THEMES.has(theme)) {
      throw new ValidationError({ theme: ["The selected theme is invalid."] });
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { theme },
    });
    res.status(204).end();
  });

  return router;
}
