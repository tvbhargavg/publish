import bcrypt from "bcryptjs";
import { beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db.js";
import { config } from "../src/env.js";
import { MemoryMailer } from "../src/services/mailer.js";
import { MemoryRateLimiter } from "../src/services/rate-limit.js";
import { createApiToken } from "../src/services/tokens.js";
import { MemoryTunnelRegistry } from "../src/services/tunnel-registry.js";

export function createTestHarness() {
  const registry = new MemoryTunnelRegistry();
  const mailer = new MemoryMailer();
  const limiter = new MemoryRateLimiter();
  const { app, authorizer } = createApp({ registry, mailer, limiter });
  return { app, registry, mailer, limiter, authorizer };
}

export async function resetDatabase() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE upstream_routes, audit_logs, tunnels, subdomain_reservations, personal_access_tokens, web_sessions, users RESTART IDENTITY CASCADE`,
  );
}

export async function createUser(
  overrides: Partial<{
    name: string;
    email: string;
    password: string;
    emailVerifiedAt: Date | null;
    isAdmin: boolean;
    tunnelAccess: boolean;
    maxTunnels: number;
    maxReservations: number;
    monthlyBytesLimit: bigint | null;
    disabledAt: Date | null;
    theme: string;
  }> = {},
) {
  const idx = Math.random().toString(36).slice(2, 8);
  const passwordHash = await bcrypt.hash(overrides.password ?? "correct-horse-123", 4);
  return prisma.user.create({
    data: {
      name: overrides.name ?? "Test User",
      email: (overrides.email ?? `user-${idx}@example.com`).toLowerCase(),
      password: passwordHash,
      emailVerifiedAt:
        overrides.emailVerifiedAt === undefined ? new Date() : overrides.emailVerifiedAt,
      isAdmin: overrides.isAdmin ?? false,
      tunnelAccess: overrides.tunnelAccess ?? false,
      maxTunnels: overrides.maxTunnels ?? 4,
      maxReservations: overrides.maxReservations ?? 3,
      monthlyBytesLimit: overrides.monthlyBytesLimit ?? null,
      disabledAt: overrides.disabledAt ?? null,
      theme: overrides.theme ?? "system",
    },
  });
}

export async function bearerFor(userId: number, name = "test-token") {
  const created = await createApiToken(userId, name);
  return {
    header: { Authorization: `Bearer ${created.plainTextToken}` },
    plain: created.plainTextToken,
    id: created.accessToken.id,
  };
}

export function internalHeaders() {
  return { "X-Internal-Secret": config.tunnel.internalSecret };
}

beforeAll(() => {
  config.tunnel.internalSecret = "test-internal-secret-0123456789abcdef";
  config.tunnel.baseDomain = "example.test";
  config.tunnel.allowRegistration = true;
  config.tunnel.allowUnreservedCustom = true;
});
