import bcrypt from "bcryptjs";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { requireActive, requireAuth, requireVerified } from "../middleware/auth.js";
import { recordAudit } from "../services/audit.js";
import { type Mailer, verifyEmailLinkParams } from "../services/mailer.js";
import { type MemoryRateLimiter, rateLimitMiddleware } from "../services/rate-limit.js";
import {
  createApiToken,
  createWebSession,
  deleteWebSession,
  SESSION_COOKIE_NAME,
} from "../services/tokens.js";
import { ValidationError } from "../utils/errors.js";
import { presentUser } from "../utils/present.js";
import { asRecord, isValidEmail, normalizeEmail, optString, reqString } from "../utils/validate.js";

function sessionCookieOptions(req: Request, expiresAt: Date) {
  const proto = req.header("X-Forwarded-Proto") || req.protocol;
  const isSecure = proto === "https" || config.appUrl.startsWith("https://");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecure && config.isProduction,
    expires: expiresAt,
    path: "/",
  };
}

export function createAuthRouter(deps: { mailer: Mailer; limiter: MemoryRateLimiter }): Router {
  const router = Router();

  const registerLimiter = rateLimitMiddleware(
    deps.limiter,
    "register",
    [
      { max: 5, windowMs: 60 * 60 * 1000 },
      { max: 20, windowMs: 24 * 60 * 60 * 1000 },
    ],
    (req) => req.ip || "unknown",
  );

  const loginLimiter = rateLimitMiddleware(
    deps.limiter,
    "login",
    [{ max: 5, windowMs: 60 * 1000 }],
    (req) => `${normalizeEmail(asRecord(req.body).email)}|${req.ip || "unknown"}`,
  );

  const verifyLimiter = rateLimitMiddleware(
    deps.limiter,
    "verify",
    [{ max: 6, windowMs: 60 * 60 * 1000 }],
    (req) => String(req.auth?.user.id ?? req.ip ?? "unknown"),
  );

  router.post(
    "/auth/register",
    (_req, res, next) => {
      if (!config.tunnel.allowRegistration) {
        res.status(404).json({ message: "Not Found" });
        return;
      }
      next();
    },
    registerLimiter,
    async (req: Request, res: Response) => {
      const body = asRecord(req.body);
      const name = reqString(body, "name", { max: 100 });
      const email = normalizeEmail(body.email);
      if (!isValidEmail(email)) {
        throw new ValidationError({ email: ["The email field must be a valid email address."] });
      }
      const password = reqString(body, "password", { min: 10, max: 200, trim: false });
      if ("password_confirmation" in body && body.password_confirmation !== password) {
        throw new ValidationError({
          password: ["The password field confirmation does not match."],
        });
      }

      const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (exists) {
        throw new ValidationError({ email: ["The email has already been taken."] });
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const user = await prisma.user.create({
        data: {
          name,
          email,
          password: passwordHash,
          maxTunnels: config.tunnel.premiumDefaultMaxTunnels,
        },
      });

      await recordAudit({
        actorId: user.id,
        action: "user.registered",
        targetType: "user",
        targetId: user.id,
        ip: req.ip,
      });

      await deps.mailer.sendVerificationEmail(user);

      if (body.mode === "web") {
        const sess = await createWebSession(user.id);
        res.cookie(
          SESSION_COOKIE_NAME,
          sess.cookieValue,
          sessionCookieOptions(req, sess.expiresAt),
        );
      }

      res.status(201).json({
        id: user.id,
        user: presentUser(user),
      });
    },
  );

  router.post("/auth/login", loginLimiter, async (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) {
      throw new ValidationError({ email: ["The email field must be a valid email address."] });
    }
    const password = reqString(body, "password", { trim: false });
    const tokenName = optString(body, "token_name", { max: 64 }) ?? "cli";
    const mode = body.mode === "web" ? "web" : "token";

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.disabledAt !== null || !(await bcrypt.compare(password, user.password))) {
      throw new ValidationError({ email: ["Invalid credentials."] });
    }

    if (mode === "web") {
      const sess = await createWebSession(user.id);
      res.cookie(SESSION_COOKIE_NAME, sess.cookieValue, sessionCookieOptions(req, sess.expiresAt));
      await recordAudit({
        actorId: user.id,
        action: "auth.web_login",
        targetType: "user",
        targetId: user.id,
        ip: req.ip,
      });
      res.json({ user: presentUser(user) });
      return;
    }

    if (user.emailVerifiedAt === null) {
      res.status(403).json({
        message: "Verify your email first: check your inbox for the confirmation link.",
      });
      return;
    }

    const token = await createApiToken(user.id, tokenName);
    await recordAudit({
      actorId: user.id,
      action: "auth.login",
      targetType: "token",
      targetId: token.accessToken.id,
      ip: req.ip,
    });

    res.status(201).json({
      token: token.plainTextToken,
      token_id: token.accessToken.id,
    });
  });

  router.post("/auth/logout", requireAuth, requireActive, async (req: Request, res: Response) => {
    const auth = req.auth!;
    if (auth.via === "bearer" && auth.token) {
      await recordAudit({
        actorId: auth.user.id,
        action: "token.revoked",
        targetType: "token",
        targetId: auth.token.id,
        metadata: { via: "logout" },
        ip: req.ip,
      });
      await prisma.personalAccessToken.delete({ where: { id: auth.token.id } });
    } else {
      await deleteWebSession(req.cookies?.[SESSION_COOKIE_NAME] as string | undefined);
      res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    }
    res.status(204).end();
  });

  router.get("/auth/session", requireAuth, requireActive, (req: Request, res: Response) => {
    res.json({ user: presentUser(req.auth!.user) });
  });

  router.get("/auth/verify", async (req: Request, res: Response) => {
    const idRaw = typeof req.query.id === "string" ? req.query.id : "";
    const hash = typeof req.query.hash === "string" ? req.query.hash : "";
    const expires = typeof req.query.expires === "string" ? req.query.expires : "";
    const signature = typeof req.query.signature === "string" ? req.query.signature : "";
    const userId = Number.parseInt(idRaw, 10);

    if (!Number.isInteger(userId) || userId <= 0 || !hash || !expires || !signature) {
      res.status(403).json({ message: "Invalid or expired verification link." });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !verifyEmailLinkParams(user.id, user.email, hash, expires, signature)) {
      res.status(403).json({ message: "Invalid or expired verification link." });
      return;
    }

    if (user.emailVerifiedAt === null) {
      await prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
      });
      await recordAudit({
        actorId: user.id,
        action: "user.email_verified",
        targetType: "user",
        targetId: user.id,
        ip: req.ip,
      });
    }

    res.json({ verified: true });
  });

  router.post(
    "/auth/resend-verification",
    requireAuth,
    requireActive,
    verifyLimiter,
    async (req: Request, res: Response) => {
      const user = req.auth!.user;
      if (user.emailVerifiedAt !== null) {
        res.json({ already_verified: true, sent: false });
        return;
      }
      const sent = await deps.mailer.sendVerificationEmail(user);
      res.json({ already_verified: false, sent });
    },
  );

  router.get("/me", requireAuth, requireActive, requireVerified, (req: Request, res: Response) => {
    res.json(presentUser(req.auth!.user));
  });

  return router;
}
