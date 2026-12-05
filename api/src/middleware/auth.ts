import type { PersonalAccessToken, User } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { findValidApiToken, findValidWebSession, SESSION_COOKIE_NAME } from "../services/tokens.js";

export interface AuthContext {
  user: User;
  token?: PersonalAccessToken;
  sessionId?: string;
  via: "bearer" | "cookie";
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.header("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const plain = authHeader.slice(7).trim();
    const found = await findValidApiToken(plain);
    if (found) {
      const oneMinuteAgo = Date.now() - 60_000;
      if (!found.token.lastUsedAt || found.token.lastUsedAt.getTime() < oneMinuteAgo) {
        await prisma.personalAccessToken
          .update({
            where: { id: found.token.id },
            data: { lastUsedAt: new Date() },
          })
          .catch(() => {});
      }
      req.auth = { user: found.user, token: found.token, via: "bearer" };
    }
    next();
    return;
  }

  const cookieVal = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (cookieVal) {
    // Basic CSRF origin check on unsafe cookie-authenticated methods
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
      const origin = req.header("Origin");
      if (origin) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const forwardedHost = req.header("X-Forwarded-Host")?.split(",")[0]?.trim().toLowerCase();
          const reqHost = req.header("Host")?.toLowerCase();
          const appHost = new URL(config.appUrl).host.toLowerCase();
          const allowed = new Set(
            [forwardedHost, reqHost, appHost].filter((h): h is string => Boolean(h)),
          );
          if (!config.isProduction) {
            for (const h of [...allowed]) {
              if (h.startsWith("localhost:")) allowed.add(h.replace("localhost:", "127.0.0.1:"));
              if (h.startsWith("127.0.0.1:")) allowed.add(h.replace("127.0.0.1:", "localhost:"));
            }
          }
          if (!allowed.has(originHost)) {
            next();
            return;
          }
        } catch {
          next();
          return;
        }
      }
    }
    const found = await findValidWebSession(cookieVal);
    if (found) {
      req.auth = { user: found.user, sessionId: found.sessionId, via: "cookie" };
    } else {
      res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    }
  }

  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ message: "Unauthenticated." });
    return;
  }
  next();
}

export function requireActive(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.user.disabledAt !== null) {
    res.status(403).json({ message: "Your account is disabled." });
    return;
  }
  next();
}

export function requireVerified(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.user.emailVerifiedAt === null) {
    res.status(403).json({ message: "Your email address is not verified." });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth || !req.auth.user.isAdmin) {
    res.status(403).json({ message: "Forbidden." });
    return;
  }
  next();
}
