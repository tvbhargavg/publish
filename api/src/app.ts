import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { authenticate } from "./middleware/auth.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAuthRouter } from "./routes/auth.js";
import { createConfigRouter } from "./routes/config.js";
import { createPublicInspectRouter } from "./routes/inspect.js";
import { createInstallRouter } from "./routes/install.js";
import { createInternalRouter } from "./routes/internal.js";
import { createProfileRouter } from "./routes/profile.js";
import { createReservationsRouter } from "./routes/reservations.js";
import { createTokensRouter } from "./routes/tokens.js";
import { createTunnelsRouter } from "./routes/tunnels.js";
import { SmtpMailer, type Mailer } from "./services/mailer.js";
import { MemoryRateLimiter, rateLimitMiddleware } from "./services/rate-limit.js";
import { TunnelAuthorizer } from "./services/tunnel-authorizer.js";
import { RedisTunnelRegistry, type TunnelRegistry } from "./services/tunnel-registry.js";
import { HttpError } from "./utils/errors.js";

export interface AppDeps {
  registry?: TunnelRegistry;
  mailer?: Mailer;
  limiter?: MemoryRateLimiter;
}

export function createApp(deps: AppDeps = {}) {
  const registry = deps.registry ?? new RedisTunnelRegistry();
  const mailer = deps.mailer ?? new SmtpMailer();
  const limiter = deps.limiter ?? new MemoryRateLimiter();
  const authorizer = new TunnelAuthorizer(registry);

  const app = express();
  app.set("trust proxy", true);
  app.disable("x-powered-by");

  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));
  app.use(authenticate);

  app.get("/up", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  const apiLimiter = rateLimitMiddleware(
    limiter,
    "api",
    [{ max: 120, windowMs: 60 * 1000 }],
    (req) => String(req.auth?.user.id ?? req.ip ?? "unknown"),
  );

  const internalLimiter = rateLimitMiddleware(
    limiter,
    "internal",
    [{ max: 6000, windowMs: 60 * 1000 }],
    (req) => req.ip || "unknown",
  );

  app.use("/internal/v1", internalLimiter, createInternalRouter(authorizer, registry));

  const apiRouter = express.Router();
  apiRouter.use(apiLimiter);
  apiRouter.use(createConfigRouter());
  apiRouter.use(createPublicInspectRouter(registry));
  apiRouter.use(createAuthRouter({ mailer, limiter }));
  apiRouter.use(createProfileRouter({ mailer }));
  apiRouter.use(createTokensRouter());
  apiRouter.use(createReservationsRouter());
  apiRouter.use(createTunnelsRouter({ registry, authorizer }));
  apiRouter.use(createAdminRouter({ registry, authorizer }));

  app.use("/api/v1", apiRouter);
  app.use(createInstallRouter());

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ message: "Not Found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({
        message: err.message,
        ...(err.errors ? { errors: err.errors } : {}),
      });
      return;
    }
    console.error("Unhandled API error:", err);
    res.status(500).json({ message: "Internal Server Error" });
  });

  return { app, registry, authorizer, limiter, mailer };
}
