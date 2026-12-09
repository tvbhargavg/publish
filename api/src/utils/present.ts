import type { Tunnel, UpstreamRoute, User } from "@prisma/client";
import { config } from "../env.js";
import type { InspectStats, LiveTunnelEntry } from "../services/tunnel-registry.js";
import { publicUrlFor, reservationLimit, tunnelLimit } from "../services/tunnel-authorizer.js";

export function presentUser(u: User) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    email_verified_at: u.emailVerifiedAt ? u.emailVerifiedAt.toISOString() : null,
    is_admin: u.isAdmin,
    premium: u.tunnelAccess,
    tunnel_access: u.tunnelAccess,
    max_tunnels: u.maxTunnels,
    max_reservations: u.maxReservations,
    monthly_bytes_limit: u.monthlyBytesLimit !== null ? Number(u.monthlyBytesLimit) : null,
    theme: u.theme,
    disabled_at: u.disabledAt ? u.disabledAt.toISOString() : null,
    created_at: u.createdAt.toISOString(),
    limits: {
      max_tunnels: tunnelLimit(u),
      max_reservations: reservationLimit(u),
      monthly_bytes_limit: u.monthlyBytesLimit !== null ? Number(u.monthlyBytesLimit) : null,
    },
  };
}

export function presentTunnel(
  t: Tunnel,
  live: LiveTunnelEntry | null = null,
  liveStats?: InspectStats,
) {
  const dbReq = Number(t.requests);
  const dbIn = Number(t.bytesIn);
  const dbOut = Number(t.bytesOut);
  const requests = t.status === "active" && liveStats ? Math.max(dbReq, liveStats.requests) : dbReq;
  const bytesIn = t.status === "active" && liveStats ? Math.max(dbIn, liveStats.bytes_in) : dbIn;
  const bytesOut = t.status === "active" && liveStats ? Math.max(dbOut, liveStats.bytes_out) : dbOut;

  return {
    id: t.id,
    subdomain: t.subdomain,
    url: publicUrlFor(t.subdomain),
    local_port: t.localPort,
    status: t.status,
    started_at: t.startedAt.toISOString(),
    closed_at: t.closedAt ? t.closedAt.toISOString() : null,
    close_reason: t.closeReason,
    requests,
    bytes_in: bytesIn,
    bytes_out: bytesOut,
    last_heartbeat: live ? live.last_heartbeat : null,
    online: Boolean(live),
    share_enabled: Boolean(t.shareToken),
    ...(liveStats ? { stats: liveStats } : {}),
  };
}

export function presentUpstreamRoute(
  route: UpstreamRoute & { createdBy?: { email: string } | null },
  stats?: InspectStats,
) {
  return {
    id: route.id,
    uuid: route.uuid,
    subdomain: route.subdomain,
    url: publicUrlFor(route.subdomain),
    target_url: route.targetUrl,
    preserve_host: route.preserveHost,
    enabled: route.enabled,
    description: route.description,
    created_by: route.createdBy?.email ?? null,
    share_enabled: Boolean(route.shareToken),
    ...(stats ? { stats } : {}),
    created_at: route.createdAt.toISOString(),
    updated_at: route.updatedAt.toISOString(),
  };
}

export function getPublicConfig() {
  return {
    base_domain: config.tunnel.baseDomain,
    server_host: config.tunnel.serverHost,
    control_port: config.tunnel.controlPort,
    tls: config.tunnel.tls,
    inspector_url: config.tunnel.inspectorUrl || null,
    allow_registration: config.tunnel.allowRegistration,
    free_max_tunnels: config.tunnel.freeMaxTunnels,
    free_max_reservations: config.tunnel.freeMaxReservations,
    example_port: config.tunnel.examplePort,
    support_email: config.tunnel.supportEmail || null,
  };
}
