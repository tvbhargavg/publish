export type ThemePref = "light" | "dark" | "system";

export interface UserLimits {
  max_tunnels: number;
  max_reservations: number;
  monthly_bytes_limit: number | null;
}

export interface User {
  id: number;
  name: string;
  email: string;
  email_verified_at: string | null;
  is_admin: boolean;
  premium: boolean;
  tunnel_access: boolean;
  max_tunnels: number;
  max_reservations: number;
  monthly_bytes_limit: number | null;
  theme: ThemePref;
  disabled_at: string | null;
  created_at: string;
  limits: UserLimits;
}

export interface PublicConfig {
  base_domain: string;
  server_host: string;
  control_port: number;
  tls: boolean;
  allow_registration: boolean;
  free_max_tunnels: number;
  free_max_reservations: number;
  example_port: number;
  support_email: string | null;
}

export interface PaginationMeta {
  total: number;
  per_page: number;
  current_page: number;
  last_page: number;
  from: number;
  to: number;
}

export interface TunnelItem {
  id: string;
  subdomain: string;
  url: string;
  local_port: number;
  status: "active" | "closed";
  started_at: string;
  closed_at: string | null;
  close_reason: string | null;
  requests: number;
  bytes_in: number;
  bytes_out: number;
  last_heartbeat: number | null;
  online: boolean;
  user?: string;
}

export interface UsageSummary {
  period_start: string;
  requests: number;
  bytes_in: number;
  bytes_out: number;
  monthly_bytes_limit: number | null;
}

export interface TokenItem {
  id: number;
  name: string;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface ReservationItem {
  id: number;
  subdomain: string;
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  action: string;
  target_type: string | null;
  target_id: string | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  actor_email: string | null;
  created_at: string;
}

export interface InstallBinaryItem {
  key: string;
  label: string;
  file: string;
  ready: boolean;
  size_bytes: number | null;
}

export interface InstallInfo {
  items: InstallBinaryItem[];
  server: string;
  base: string;
  tls: boolean;
  example_port: number;
}
