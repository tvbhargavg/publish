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
    const tenMinsAgo = new Date(Date.now() - (10 * 60_000));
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

  it("admin upstream routes CRUD, registry sync, collisions, and internal lookup", async () => {
    const u = await createUser({ tunnelAccess: true });
    const adm = await createUser({ isAdmin: true });
    const bu = await bearerFor(u.id);
    const ba = await bearerFor(adm.id);

    // Non-admins are blocked
    await request(harness.app).get("/api/v1/admin/upstreams").set(bu.header).expect(403);
    await request(harness.app)
      .post("/api/v1/admin/upstreams")
      .set(bu.header)
      .send({ subdomain: "erp-demo", target_url: "72.61.224.2:5006" })
      .expect(403);

    // Validation rejects path or metadata IP or reserved subdomains
    await request(harness.app)
      .post("/api/v1/admin/upstreams")
      .set(ba.header)
      .send({ subdomain: "erp-demo", target_url: "http://72.61.224.2:5006/login" })
      .expect(422);
    await request(harness.app)
      .post("/api/v1/admin/upstreams")
      .set(ba.header)
      .send({ subdomain: "erp-demo", target_url: "http://169.254.169.254" })
      .expect(422);
    await request(harness.app)
      .post("/api/v1/admin/upstreams")
      .set(ba.header)
      .send({ subdomain: "admin", target_url: "72.61.224.2:5006" })
      .expect(422);

    // Creating route normalizes scheme + trailing slash and syncs registry
    const created = await request(harness.app)
      .post("/api/v1/admin/upstreams")
      .set(ba.header)
      .send({
        subdomain: "fincaro-os",
        target_url: "72.61.224.2:5006/",
        description: "Internal app",
      })
      .expect(201);

    expect(created.body.target_url).toBe("http://72.61.224.2:5006");
    expect(created.body.enabled).toBe(true);
    expect(await harness.registry.getUpstream("fincaro-os")).toMatchObject({
      subdomain: "fincaro-os",
      target_url: "http://72.61.224.2:5006",
      preserve_host: false,
    });

    // Internal lookup resolves active upstream route
    const internalHit = await request(harness.app)
      .get("/internal/v1/upstreams/fincaro-os")
      .set(internalHeaders())
      .expect(200);
    expect(internalHit.body.target_url).toBe("http://72.61.224.2:5006");

    // Collisions: users cannot reserve or claim CLI tunnel on mapped subdomain
    await request(harness.app)
      .post("/api/v1/reservations")
      .set(bu.header)
      .send({ subdomain: "fincaro-os" })
      .expect(409);
    await request(harness.app)
      .post("/internal/v1/tunnels/authorize")
      .set(internalHeaders())
      .send({ user_id: String(u.id), requested_subdomain: "fincaro-os", local_port: 5000 })
      .expect(409);

    // Admin cannot map a subdomain already reserved by a user
    await request(harness.app)
      .post("/api/v1/reservations")
      .set(bu.header)
      .send({ subdomain: "user-box" })
      .expect(201);
    await request(harness.app)
      .post("/api/v1/admin/upstreams")
      .set(ba.header)
      .send({ subdomain: "user-box", target_url: "http://72.61.224.2:5006" })
      .expect(409);

    // Disabling removes from Redis and makes internal lookup return 404
    const disabled = await request(harness.app)
      .patch(`/api/v1/admin/upstreams/${created.body.id}`)
      .set(ba.header)
      .send({ enabled: false, preserve_host: true })
      .expect(200);
    expect(disabled.body.enabled).toBe(false);
    expect(await harness.registry.getUpstream("fincaro-os")).toBeNull();
    await request(harness.app)
      .get("/internal/v1/upstreams/fincaro-os")
      .set(internalHeaders())
      .expect(404);

    // Re-enabling restores Redis entry
    await request(harness.app)
      .patch(`/api/v1/admin/upstreams/${created.body.id}`)
      .set(ba.header)
      .send({ enabled: true })
      .expect(200);
    expect(await harness.registry.getUpstream("fincaro-os")).toMatchObject({
      preserve_host: true,
    });

    // Listing & search + delete
    const listed = await request(harness.app)
      .get("/api/v1/admin/upstreams?q=72.61.224.2")
      .set(ba.header)
      .expect(200);
    expect(listed.body.data).toHaveLength(1);

    await request(harness.app)
      .delete(`/api/v1/admin/upstreams/${created.body.id}`)
      .set(ba.header)
      .expect(204);
    expect(await harness.registry.getUpstream("fincaro-os")).toBeNull();
  });

  it("inspector logs, stats, 10-record trim, close cleanup, and UUID share token isolation", async () => {
    const u = await createUser({ tunnelAccess: true });
    const other = await createUser({ tunnelAccess: true });
    const adm = await createUser({ isAdmin: true });
    const bu = await bearerFor(u.id);
    const bo = await bearerFor(other.id);
    const ba = await bearerFor(adm.id);

    const upRes = await request(harness.app)
      .post("/api/v1/admin/upstreams")
      .set(ba.header)
      .send({ subdomain: "erp-inspect", target_url: "http://72.61.224.2:5006" })
      .expect(201);
    const upUuid = upRes.body.uuid as string;
    expect(upUuid).toMatch(/^[0-9a-f-]{36}$/i);

    for (let i = 1; i <= 12; i += 1) {
      harness.registry.putInspectLog(upUuid, {
        id: `req-${i}`,
        route_uuid: upUuid,
        subdomain: "erp-inspect",
        kind: "upstream",
        timestamp: new Date().toISOString(),
        duration_ms: 12.5,
        client_ip: "10.0.0.1",
        method: "GET",
        path: `/login?step=${i}`,
        protocol: "HTTP/1.1",
        request_headers: { Host: ["erp-inspect.example.test"] },
        request_body: "",
        request_size: 10,
        request_truncated: false,
        status: 200,
        status_text: "200 OK",
        response_headers: { "Content-Type": ["text/html"] },
        response_body: Buffer.from("ok").toString("base64"),
        response_size: 20,
        response_truncated: false,
      });
    }

    // Periodic trim retains only the last 10 records.
    await harness.registry.trimInspectLogs(10);
    const adminInspect = await request(harness.app)
      .get(`/api/v1/admin/upstreams/${upUuid}/inspect`)
      .set(ba.header)
      .expect(200);
    expect(adminInspect.body.stats.requests).toBe(12);
    expect(adminInspect.body.requests).toHaveLength(10);

    // Public share access denied before token is generated.
    await request(harness.app).get(`/api/v1/inspect/${upUuid}`).expect(401);

    // Enable share token -> unauthenticated visitor can fetch isolated route details & logs.
    const shareRes = await request(harness.app)
      .post(`/api/v1/admin/upstreams/${upUuid}/share`)
      .set(ba.header)
      .expect(200);
    const shareToken = shareRes.body.share_token as string;
    expect(shareToken.length).toBeGreaterThan(10);

    const pubInspect = await request(harness.app)
      .get(`/api/v1/inspect/${upUuid}?token=${shareToken}`)
      .expect(200);
    expect(pubInspect.body.route.uuid).toBe(upUuid);
    expect(pubInspect.body.route.share_token).toBeUndefined();
    expect(pubInspect.body.requests).toHaveLength(10);

    // Wrong token rejected.
    await request(harness.app)
      .get(`/api/v1/inspect/${upUuid}?token=wrong-token`)
      .expect(401);

    // Disabling upstream clears all logs immediately.
    await request(harness.app)
      .patch(`/api/v1/admin/upstreams/${upUuid}`)
      .set(ba.header)
      .send({ enabled: false })
      .expect(200);
    expect(await harness.registry.listInspectLogs(upUuid)).toHaveLength(0);

    // Tunnel owner vs other user isolation & close cleanup.
    const tun = await prisma.tunnel.create({
      data: { userId: u.id, subdomain: "dev-tun", localPort: 5003, status: "active" },
    });
    harness.registry.put(tun.subdomain, tun.id, String(u.id), 5003);
    harness.registry.putInspectLog(tun.id, {
      id: "t-req-1",
      route_uuid: tun.id,
      subdomain: "dev-tun",
      kind: "tunnel",
      timestamp: new Date().toISOString(),
      duration_ms: 4.2,
      client_ip: "127.0.0.1",
      method: "GET",
      path: "/health",
      protocol: "HTTP/1.1",
      request_headers: {},
      request_body: "",
      request_size: 0,
      request_truncated: false,
      status: 200,
      status_text: "200 OK",
      response_headers: {},
      response_body: "",
      response_size: 5,
      response_truncated: false,
    });

    await request(harness.app).get(`/api/v1/tunnels/${tun.id}/inspect`).set(bo.header).expect(404);
    const ownerInspect = await request(harness.app)
      .get(`/api/v1/tunnels/${tun.id}/inspect`)
      .set(bu.header)
      .expect(200);
    expect(ownerInspect.body.requests).toHaveLength(1);

    await request(harness.app).delete(`/api/v1/tunnels/${tun.id}`).set(bu.header).expect(204);
    expect(await harness.registry.listInspectLogs(tun.id)).toHaveLength(0);
  });
});
