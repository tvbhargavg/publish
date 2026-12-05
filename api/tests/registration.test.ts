import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.js";
import { config } from "../src/env.js";
import { seedAdmin } from "../src/scripts/seed.js";
import { createApiToken } from "../src/services/tokens.js";
import {
  bearerFor,
  createTestHarness,
  createUser,
  internalHeaders,
  resetDatabase,
} from "./helpers.js";

describe("Registration, Verification, Profile, Filters & Installers", () => {
  let harness: ReturnType<typeof createTestHarness>;

  beforeEach(async () => {
    await resetDatabase();
    config.tunnel.allowRegistration = true;
    config.tunnel.freeMaxTunnels = 1;
    config.tunnel.freeMaxReservations = 1;
    config.tunnel.premiumDefaultMaxTunnels = 4;
    harness = createTestHarness();
  });

  it("registration creates unverified free user, normalizes email, and prevents privilege escalation", async () => {
    const res = await request(harness.app)
      .post("/api/v1/auth/register")
      .send({
        name: "N",
        email: "New@Example.com",
        password: "long-enough-pw",
        is_admin: true,
        tunnel_access: true,
        max_tunnels: 999,
      })
      .expect(201);

    const u = await prisma.user.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(u.email).toBe("new@example.com");
    expect(u.isAdmin).toBe(false);
    expect(u.tunnelAccess).toBe(false);
    expect(u.maxTunnels).toBe(4);
    expect(u.emailVerifiedAt).toBeNull();
    expect(harness.mailer.sent).toHaveLength(1);

    await request(harness.app)
      .post("/api/v1/auth/register")
      .send({
        name: "Dup",
        email: "NEW@EXAMPLE.COM",
        password: "long-enough-pw",
      })
      .expect(422);
  });

  it("registration respects rate limit and allow_registration toggle", async () => {
    for (let i = 0; i < 5; i++) {
      await request(harness.app)
        .post("/api/v1/auth/register")
        .send({ name: "X", email: `u${i}@example.com`, password: "long-enough-pw" })
        .expect(201);
    }
    await request(harness.app)
      .post("/api/v1/auth/register")
      .send({ name: "X", email: "u9@example.com", password: "long-enough-pw" })
      .expect(429);

    config.tunnel.allowRegistration = false;
    await request(harness.app).post("/api/v1/auth/register").send({}).expect(404);
  });

  it("email verification link verifies user and rejects tampered links", async () => {
    const u = await createUser({ email: "verify@example.com", emailVerifiedAt: null });
    await request(harness.app)
      .post("/api/v1/auth/login")
      .send({ email: "verify@example.com", password: "correct-horse-123" })
      .expect(403);

    const tok = await createApiToken(u.id, "t");
    await request(harness.app)
      .post("/internal/v1/auth/validate")
      .set(internalHeaders())
      .send({ token: tok.plainTextToken })
      .expect(401);
    await request(harness.app)
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${tok.plainTextToken}`)
      .expect(403);

    await harness.mailer.sendVerificationEmail(u);
    const sentUrl = new URL(harness.mailer.sent[0].url);

    await request(harness.app)
      .get(
        `/api/v1/auth/verify?id=${u.id}&hash=${sentUrl.searchParams.get("hash")}&expires=${sentUrl.searchParams.get("expires")}&signature=bad`,
      )
      .expect(403);

    await request(harness.app).get(`/api/v1/auth/verify${sentUrl.search}`).expect(200);

    const verifiedUser = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(verifiedUser.emailVerifiedAt).not.toBeNull();
  });

  it("free user gets 1 tunnel and always uses reserved subdomain; premium uses admin limit", async () => {
    const u = await createUser({ tunnelAccess: false, maxTunnels: 4 });
    await prisma.subdomainReservation.create({ data: { userId: u.id, subdomain: "mine" } });
    const tok = await createApiToken(u.id, "t");

    const r1 = await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({
        user_id: String(u.id),
        token_id: tok.accessToken.id,
        requested_subdomain: "other",
        local_port: 80,
      })
      .expect(200);
    expect(r1.body.subdomain).toBe("mine");

    await prisma.user.update({ where: { id: u.id }, data: { tunnelAccess: true } });
    for (let i = 0; i < 3; i++) {
      await request(harness.app)
        .post("/internal/v1/tunnels/authorize")
        .set(internalHeaders())
        .send({ user_id: String(u.id), token_id: tok.accessToken.id, local_port: 80 })
        .expect(200);
    }
    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), token_id: tok.accessToken.id, local_port: 80 })
      .expect(429);
  });

  it("seeder creates admin idempotently and never promotes non-admin", async () => {
    config.tunnel.adminEmail = "boss@example.com";
    config.tunnel.adminPassword = "seed-password-123";
    await seedAdmin();
    await seedAdmin();
    expect(await prisma.user.count({ where: { email: "boss@example.com" } })).toBe(1);
    const adm = await prisma.user.findUniqueOrThrow({ where: { email: "boss@example.com" } });
    expect(adm.isAdmin).toBe(true);
    expect(adm.tunnelAccess).toBe(true);

    await resetDatabase();
    const victim = await createUser({ email: "boss@example.com", isAdmin: false });
    await seedAdmin();
    const after = await prisma.user.findUniqueOrThrow({ where: { id: victim.id } });
    expect(after.isAdmin).toBe(false);
  });

  it("profile updates name while keeping email unchangeable, updates password, and validates theme", async () => {
    const agent = request.agent(harness.app);
    const u = await createUser({ email: "prof@example.com", password: "long-enough-pw" });
    await agent
      .post("/api/v1/auth/login")
      .send({ email: "prof@example.com", password: "long-enough-pw", mode: "web" })
      .expect(200);

    await agent
      .patch("/api/v1/profile")
      .send({ name: "New Name", email: "Changed@Example.com" })
      .expect(200);

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(updated.name).toBe("New Name");
    expect(updated.email).toBe("prof@example.com");
    expect(updated.emailVerifiedAt).not.toBeNull();

    await agent
      .put("/api/v1/profile/password")
      .send({ current_password: "wrong", password: "brand-new-pass-1" })
      .expect(422);

    await agent
      .put("/api/v1/profile/password")
      .send({ current_password: "long-enough-pw", password: "brand-new-pass-1" })
      .expect(200);

    const pwUpdated = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(await bcrypt.compare("brand-new-pass-1", pwUpdated.password)).toBe(true);

    await agent.put("/api/v1/profile/theme").send({ theme: "dark" }).expect(204);
    await agent.put("/api/v1/profile/theme").send({ theme: "neon" }).expect(422);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).theme).toBe("dark");
  });

  it("list pagination and per_page whitelist", async () => {
    const u = await createUser();
    const b = await bearerFor(u.id);
    for (let i = 0; i < 12; i++) {
      await createApiToken(u.id, `tok-${i}`);
    }

    const p1 = await request(harness.app).get("/api/v1/tokens").set(b.header).expect(200);
    expect(p1.body.meta.total).toBe(13); // 12 + bearerFor token
    expect(p1.body.data).toHaveLength(10);

    const p25 = await request(harness.app)
      .get("/api/v1/tokens?per_page=25")
      .set(b.header)
      .expect(200);
    expect(p25.body.data).toHaveLength(13);

    const bogus = await request(harness.app)
      .get("/api/v1/tokens?per_page=999999")
      .set(b.header)
      .expect(200);
    expect(bogus.body.data).toHaveLength(10);
  });

  it("installers and whitelisted cli downloads", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-test-"));
    fs.writeFileSync(path.join(tmpDir, "publish-linux-amd64"), "BIN");
    config.tunnel.cliDistDir = tmpDir;
    config.appUrl = "https://app.mydomain.test";
    config.tunnel.serverHost = "tunnel.mydomain.test";
    config.tunnel.controlPort = 4443;
    config.tunnel.tls = true;

    await request(harness.app).get("/downloads/publish-linux-amd64").expect(200);
    await request(harness.app).get("/downloads/publish-darwin-arm64").expect(404);
    await request(harness.app).get("/downloads/..%2F..%2F.env").expect(404);
    await request(harness.app).get("/downloads/.env").expect(404);

    const sh = await request(harness.app).get("/install.sh").expect(200);
    expect(sh.text).toContain("BASE='https://app.mydomain.test'");
    expect(sh.text).toContain("SERVER='tunnel.mydomain.test:4443'");
    expect(sh.text).toContain("config tls on");

    const ps1 = await request(harness.app).get("/install.ps1").expect(200);
    expect(ps1.text).toContain("$base = 'https://app.mydomain.test'");

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
