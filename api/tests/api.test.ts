import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.js";
import { config } from "../src/env.js";
import { createApiToken } from "../src/services/tokens.js";
import {
  bearerFor,
  createTestHarness,
  createUser,
  internalHeaders,
  resetDatabase,
} from "./helpers.js";

describe("API & Internal Tunnel Contract", () => {
  let harness: ReturnType<typeof createTestHarness>;

  beforeEach(async () => {
    await resetDatabase();
    config.tunnel.allowUnreservedCustom = true;
    harness = createTestHarness();
  });

  it("login returns token and records audit without leaking secret", async () => {
    const u = await createUser({ email: "a@example.com", password: "correct-horse-123" });
    const res = await request(harness.app)
      .post("/api/v1/auth/login")
      .send({ email: "a@example.com", password: "correct-horse-123" })
      .expect(201);

    expect(res.body.token).toContain("|");
    const audits = await prisma.auditLog.findMany({ where: { actorId: u.id } });
    expect(audits.some((a) => a.action === "auth.login")).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(res.body.token);
  });

  it("login rejects bad password and disabled user", async () => {
    const u = await createUser({ email: "b@example.com", password: "correct-horse-123" });
    await request(harness.app)
      .post("/api/v1/auth/login")
      .send({ email: "b@example.com", password: "nope" })
      .expect(422);

    await prisma.user.update({ where: { id: u.id }, data: { disabledAt: new Date() } });
    await request(harness.app)
      .post("/api/v1/auth/login")
      .send({ email: "b@example.com", password: "correct-horse-123" })
      .expect(422);
  });

  it("protected api endpoints require auth", async () => {
    await request(harness.app).get("/api/v1/me").expect(401);
    await request(harness.app).get("/api/v1/tunnels").expect(401);
    await request(harness.app).get("/api/v1/admin/users").expect(401);
  });

  it("returns public config without internal secret", async () => {
    const res = await request(harness.app).get("/api/v1/config").expect(200);
    expect(res.body).toHaveProperty("base_domain");
    expect(res.body).toHaveProperty("server_host");
    expect(res.body).toHaveProperty("control_port");
    expect(res.body).toHaveProperty("tls");
    expect(res.body).not.toHaveProperty("internal_secret");
  });

  it("token lifecycle and isolation", async () => {
    const u = await createUser();
    const other = await createUser();
    const b = await bearerFor(u.id);

    const created = await request(harness.app)
      .post("/api/v1/tokens")
      .set(b.header)
      .send({ name: "laptop" })
      .expect(201);

    const list = await request(harness.app).get("/api/v1/tokens").set(b.header).expect(200);
    expect(JSON.stringify(list.body)).not.toContain(created.body.token);

    const otherTok = await createApiToken(other.id, "other-tok");
    await request(harness.app)
      .delete(`/api/v1/tokens/${otherTok.accessToken.id}`)
      .set(b.header)
      .expect(404);

    await request(harness.app)
      .delete(`/api/v1/tokens/${created.body.id}`)
      .set(b.header)
      .expect(204);

    const gone = await prisma.personalAccessToken.findUnique({ where: { id: created.body.id } });
    expect(gone).toBeNull();
  });

  it("internal routes require shared secret", async () => {
    await request(harness.app).post("/internal/v1/auth/validate").send({ token: "x" }).expect(401);
    await request(harness.app)
      .post("/internal/v1/auth/validate")
      .set("X-Internal-Secret", "wrong")
      .send({ token: "x" })
      .expect(401);
    await request(harness.app).get("/internal/v1/auth/validate").set(internalHeaders()).expect(404);
  });

  it("validate token handles valid, expired, disabled, and revoked tokens", async () => {
    const u = await createUser();
    const tok = await createApiToken(u.id, "cli");

    const ok = await request(harness.app)
      .post("/internal/v1/auth/validate")
      .set(internalHeaders())
      .send({ token: tok.plainTextToken })
      .expect(200);
    expect(ok.body.user_id).toBe(String(u.id));

    await request(harness.app)
      .post("/internal/v1/auth/validate")
      .set(internalHeaders())
      .send({ token: "garbage" })
      .expect(401);

    const expired = await createApiToken(u.id, "exp", new Date(Date.now() - 60_000));
    await request(harness.app)
      .post("/internal/v1/auth/validate")
      .set(internalHeaders())
      .send({ token: expired.plainTextToken })
      .expect(401);

    await prisma.user.update({ where: { id: u.id }, data: { disabledAt: new Date() } });
    await request(harness.app)
      .post("/internal/v1/auth/validate")
      .set(internalHeaders())
      .send({ token: tok.plainTextToken })
      .expect(401);

    await prisma.user.update({ where: { id: u.id }, data: { disabledAt: null } });
    await prisma.personalAccessToken.delete({ where: { id: tok.accessToken.id } });
    await request(harness.app)
      .post("/internal/v1/auth/validate")
      .set(internalHeaders())
      .send({ token: tok.plainTextToken })
      .expect(401);
  });

  it("authorize allocates random and custom subdomains", async () => {
    const u = await createUser({ tunnelAccess: true });
    const r = await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), local_port: 8000 })
      .expect(200);
    expect(r.body.subdomain).toMatch(/^[a-z0-9]{8}$/);

    const dbTunnel = await prisma.tunnel.findUnique({ where: { id: r.body.tunnel_id } });
    expect(dbTunnel?.status).toBe("active");

    const custom = await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), local_port: 1, requested_subdomain: "My-App" })
      .expect(200);
    expect(custom.body.subdomain).toBe("my-app");
  });

  it("authorize rejects reserved, invalid, and foreign subdomains", async () => {
    const a = await createUser({ tunnelAccess: true });
    const b = await createUser({ tunnelAccess: true });
    await prisma.subdomainReservation.create({ data: { userId: a.id, subdomain: "alice-app" } });

    for (const bad of ["admin", "x", "bad_name", "-nope-"]) {
      await request(harness.app)
        .post("/internal/v1/tunnels/authorize")
        .set(internalHeaders())
        .send({ user_id: String(b.id), local_port: 1, requested_subdomain: bad })
        .expect(422);
    }

    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(b.id), local_port: 1, requested_subdomain: "alice-app" })
      .expect(409);

    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(a.id), local_port: 1, requested_subdomain: "alice-app" })
      .expect(200);

    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(b.id), local_port: 1, requested_subdomain: "alice-app" })
      .expect(409);
  });

  it("unreserved custom subdomains can be disabled by policy", async () => {
    config.tunnel.allowUnreservedCustom = false;
    const u = await createUser({ tunnelAccess: true });

    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), local_port: 1, requested_subdomain: "freeform" })
      .expect(409);

    await prisma.subdomainReservation.create({ data: { userId: u.id, subdomain: "freeform" } });
    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), local_port: 1, requested_subdomain: "freeform" })
      .expect(200);
  });

  it("enforces tunnel limit and reconnect replacement", async () => {
    const u = await createUser({ tunnelAccess: true, maxTunnels: 2 });
    const authz = (extra: Record<string, unknown>) =>
      request(harness.app)
        .post("/internal/v1/tunnels/authorize")
        .set(internalHeaders())
        .send({ user_id: String(u.id), local_port: 1, ...extra });

    await authz({ requested_subdomain: "one-app" }).expect(200);
    const first = await authz({ requested_subdomain: "two-app" }).expect(200);
    await authz({}).expect(429);

    const re = await authz({ requested_subdomain: "two-app" }).expect(200);
    expect(re.body.tunnel_id).not.toBe(first.body.tunnel_id);

    const oldRow = await prisma.tunnel.findUnique({ where: { id: first.body.tunnel_id } });
    expect(oldRow?.status).toBe("closed");
    expect(oldRow?.closeReason).toBe("replaced");
    expect(await prisma.tunnel.count({ where: { userId: u.id, status: "active" } })).toBe(2);
  });

  it("blocks disabled users and monthly bandwidth limits", async () => {
    const u = await createUser({ monthlyBytesLimit: 100n });
    await prisma.tunnel.create({
      data: {
        userId: u.id,
        subdomain: "old-one",
        localPort: 1,
        status: "closed",
        startedAt: new Date(),
        bytesIn: 60n,
        bytesOut: 60n,
      },
    });

    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), local_port: 1 })
      .expect(429);

    await prisma.user.update({
      where: { id: u.id },
      data: { monthlyBytesLimit: null, disabledAt: new Date() },
    });
    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), local_port: 1 })
      .expect(403);
  });

  it("closed records usage and shows in history and usage", async () => {
    const u = await createUser();
    const authRes = await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), local_port: 1 })
      .expect(200);

    await request(harness.app)
      .post(`/internal/v1/tunnels/${authRes.body.tunnel_id}/closed`)
      .set(internalHeaders())
      .send({ requests: 5, bytes_in: 10, bytes_out: 20, reason: "disconnected" })
      .expect(204);

    const b = await bearerFor(u.id);
    const hist = await request(harness.app)
      .get("/api/v1/tunnels/history")
      .set(b.header)
      .expect(200);
    expect(hist.body.data[0].requests).toBe(5);

    const usage = await request(harness.app).get("/api/v1/usage").set(b.header).expect(200);
    expect(usage.body.requests).toBe(5);
    expect(usage.body.bytes_out).toBe(20);
  });

  it("isolates tunnel listing and disconnect by user", async () => {
    const a = await createUser();
    const b = await createUser();
    const t = await prisma.tunnel.create({
      data: { userId: a.id, subdomain: "alpha-app", localPort: 1, startedAt: new Date() },
    });
    harness.registry.put("alpha-app", t.id, String(a.id));

    const ba = await bearerFor(a.id);
    const bb = await bearerFor(b.id);

    const la = await request(harness.app).get("/api/v1/tunnels").set(ba.header).expect(200);
    expect(la.body.data).toHaveLength(1);
    expect(la.body.data[0].subdomain).toBe("alpha-app");

    const lb = await request(harness.app).get("/api/v1/tunnels").set(bb.header).expect(200);
    expect(lb.body.data).toHaveLength(0);

    await request(harness.app).delete(`/api/v1/tunnels/${t.id}`).set(bb.header).expect(404);
    expect(harness.registry.removed).toEqual([]);

    await request(harness.app).delete(`/api/v1/tunnels/${t.id}`).set(ba.header).expect(204);
    expect(harness.registry.removed).toEqual(["alpha-app"]);
  });

  it("reaper closes stale rows only", async () => {
    const u = await createUser();
    const tenMinsAgo = new Date(Date.now() - 10 * 60_000);
    const stale = await prisma.tunnel.create({
      data: { userId: u.id, subdomain: "stale-one", localPort: 1, startedAt: tenMinsAgo },
    });
    const live = await prisma.tunnel.create({
      data: { userId: u.id, subdomain: "live-one", localPort: 1, startedAt: tenMinsAgo },
    });
    const fresh = await prisma.tunnel.create({
      data: { userId: u.id, subdomain: "fresh-one", localPort: 1, startedAt: new Date() },
    });
    harness.registry.put("live-one", live.id);

    await harness.authorizer.reapStale();

    expect((await prisma.tunnel.findUnique({ where: { id: stale.id } }))?.status).toBe("closed");
    expect((await prisma.tunnel.findUnique({ where: { id: live.id } }))?.status).toBe("active");
    expect((await prisma.tunnel.findUnique({ where: { id: fresh.id } }))?.status).toBe("active");
  });

  it("reservations enforce limits and ownership", async () => {
    const a = await createUser({ tunnelAccess: true, maxReservations: 1 });
    const b = await createUser({ tunnelAccess: true });
    const ba = await bearerFor(a.id);
    const bb = await bearerFor(b.id);

    await request(harness.app)
      .post("/api/v1/reservations")
      .set(ba.header)
      .send({ subdomain: "admin" })
      .expect(422);

    const created = await request(harness.app)
      .post("/api/v1/reservations")
      .set(ba.header)
      .send({ subdomain: "my-name" })
      .expect(201);

    await request(harness.app)
      .post("/api/v1/reservations")
      .set(ba.header)
      .send({ subdomain: "second-name" })
      .expect(429);

    await request(harness.app)
      .post("/api/v1/reservations")
      .set(bb.header)
      .send({ subdomain: "my-name" })
      .expect(409);

    await request(harness.app)
      .delete(`/api/v1/reservations/${created.body.id}`)
      .set(bb.header)
      .expect(404);

    await request(harness.app)
      .delete(`/api/v1/reservations/${created.body.id}`)
      .set(ba.header)
      .expect(204);
  });

  it("admin endpoints require admin and can disable user and disconnect tunnel", async () => {
    const u = await createUser();
    const adm = await createUser({ isAdmin: true });
    const bu = await bearerFor(u.id);
    const ba = await bearerFor(adm.id);

    await request(harness.app).get("/api/v1/admin/users").set(bu.header).expect(403);
    await request(harness.app).get("/api/v1/admin/audit-logs").set(bu.header).expect(403);
    await request(harness.app).get("/api/v1/admin/tunnels").set(bu.header).expect(403);
    await request(harness.app).get("/api/v1/admin/users").set(ba.header).expect(200);

    await createApiToken(u.id, "extra");
    await request(harness.app)
      .patch(`/api/v1/admin/users/${u.id}`)
      .set(ba.header)
      .send({ disabled: true, max_tunnels: 1 })
      .expect(204);

    const updatedU = await prisma.user.findUnique({ where: { id: u.id } });
    expect(updatedU?.disabledAt).not.toBeNull();
    expect(await prisma.personalAccessToken.count({ where: { userId: u.id } })).toBe(0);

    await request(harness.app)
      .patch(`/api/v1/admin/users/${adm.id}`)
      .set(ba.header)
      .send({ disabled: true })
      .expect(422);

    const t = await prisma.tunnel.create({
      data: { userId: u.id, subdomain: "target-app", localPort: 1, startedAt: new Date() },
    });
    harness.registry.put("target-app", t.id);

    await request(harness.app).delete(`/api/v1/admin/tunnels/${t.id}`).set(ba.header).expect(204);
    expect(harness.registry.removed).toContain("target-app");
  });

  it("disabled user api token is rejected", async () => {
    const u = await createUser();
    const b = await bearerFor(u.id);
    await prisma.user.update({ where: { id: u.id }, data: { disabledAt: new Date() } });
    await request(harness.app).get("/api/v1/me").set(b.header).expect(403);
  });
});
