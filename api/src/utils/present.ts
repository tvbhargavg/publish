import type { Tunnel, User } from "@prisma/client";
import { config } from "../env.js";
import type { LiveTunnelEntry } from "../services/tunnel-registry.js";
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

export function presentTunnel(t: Tunnel, live: LiveTunnelEntry | null = null) {
  return {
    id: t.id,
    subdomain: t.subdomain,
    url: publicUrlFor(t.subdomain),
    local_port: t.localPort,
    status: t.status,
    started_at: t.startedAt.toISOString(),
    closed_at: t.closedAt ? t.closedAt.toISOString() : null,
    close_reason: t.closeReason,
    requests: Number(t.requests),
    bytes_in: Number(t.bytesIn),
    bytes_out: Number(t.bytesOut),
    last_heartbeat: live ? live.last_heartbeat : null,
    online: Boolean(live),
  };
}

export function getPublicConfig() {
  return {
    base_domain: config.tunnel.baseDomain,
    server_host: config.tunnel.serverHost,
    control_port: config.tunnel.controlPort,
    tls: config.tunnel.tls,
    allow_registration: config.tunnel.allowRegistration,
    free_max_tunnels: config.tunnel.freeMaxTunnels,
    free_max_reservations: config.tunnel.freeMaxReservations,
    example_port: config.tunnel.examplePort,
    support_email: config.tunnel.supportEmail || null,
  };
}
