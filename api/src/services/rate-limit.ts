import type { NextFunction, Request, Response } from "express";

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateRule {
  max: number;
  windowMs: number;
}

export class MemoryRateLimiter {
  private readonly store = new Map<string, Bucket>();

  consume(
    key: string,
    rule: RateRule,
  ): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const now = Date.now();
    const cur = this.store.get(key);
    if (!cur || cur.resetAt <= now) {
      this.store.set(key, { count: 1, resetAt: now + rule.windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, rule.max - 1),
        retryAfterSec: Math.ceil(rule.windowMs / 1000),
      };
    }
    if (cur.count >= rule.max) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)),
      };
    }
    cur.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, rule.max - cur.count),
      retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)),
    };
  }

  clear(): void {
    this.store.clear();
  }
}

export function rateLimitMiddleware(
  limiter: MemoryRateLimiter,
  prefix: string,
  rules: RateRule[],
  keyFn: (req: Request) => string,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const baseKey = keyFn(req);
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      const result = limiter.consume(`${prefix}:${i}:${baseKey}`, rule);
      res.setHeader("X-RateLimit-Limit", String(rule.max));
      res.setHeader("X-RateLimit-Remaining", String(result.remaining));
      if (!result.allowed) {
        res.setHeader("Retry-After", String(result.retryAfterSec));
        res.status(429).json({ message: "Too Many Requests" });
        return;
      }
    }
    next();
  };
}
