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
  inspector_url?: string | null;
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
  share_enabled?: boolean;
  stats?: InspectStats;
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

export interface UpstreamRouteItem {
  id: number;
  uuid: string;
  subdomain: string;
  url: string;
  target_url: string;
  preserve_host: boolean;
  enabled: boolean;
  description: string | null;
  created_by: string | null;
  share_enabled?: boolean;
  stats?: InspectStats;
  created_at: string;
  updated_at: string;
}

export interface InspectStats {
  requests: number;
  bytes_in: number;
  bytes_out: number;
  status_2xx: number;
  status_3xx: number;
  status_4xx: number;
  status_5xx: number;
  last_request_at: number;
}

export interface InspectLogEntry {
  id: string;
  route_uuid: string;
  subdomain: string;
  kind: "tunnel" | "upstream";
  timestamp: string;
  duration_ms: number;
  client_ip: string;
  method: string;
  path: string;
  protocol: string;
  request_headers: Record<string, string[]>;
  request_body: string;
  request_size: number;
  request_truncated: boolean;
  status: number;
  status_text: string;
  response_headers: Record<string, string[]>;
  response_body: string;
  response_size: number;
  response_truncated: boolean;
}

export interface InspectRouteDetails {
  uuid: string;
  kind: "tunnel" | "upstream";
  subdomain: string;
  url: string;
  target: string;
  status: string;
  online: boolean;
  preserve_host: boolean;
  description: string | null;
  started_at: string;
  share_enabled: boolean;
  share_token?: string | null;
  inspector_port_url?: string | null;
}

export interface InspectResponse {
  route: InspectRouteDetails;
  stats: InspectStats;
  requests: InspectLogEntry[];
}

export interface ShareTokenResult {
  share_enabled: boolean;
  share_token: string | null;
  inspector_port_url?: string | null;
}

export interface UpstreamCheckResult {
  reachable: boolean;
  status: number | null;
  latency_ms: number;
  location?: string | null;
  error?: string;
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
