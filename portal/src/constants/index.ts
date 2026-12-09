export const SESSION_COOKIE_NAME = "publish_session";

export const ROUTES = {
  HOME: "/",
  LOGIN: "/login",
  REGISTER: "/register",
  VERIFY_EMAIL: "/verify-email",
  DASHBOARD: "/dashboard",
  HISTORY: "/history",
  TOKENS: "/tokens",
  RESERVATIONS: "/reservations",
  INSTALL: "/install",
  PROFILE: "/profile",
  ADMIN: "/admin",
  ADMIN_TUNNELS: "/admin/tunnels",
  ADMIN_UPSTREAMS: "/admin/upstreams",
  ADMIN_AUDIT: "/admin/audit",
  TUNNEL_DETAIL: "/tunnels",
  INSPECT: "/inspect",
} as const;

export const PUBLIC_AUTH_ROUTES = new Set<string>([
  ROUTES.LOGIN,
  ROUTES.REGISTER,
  ROUTES.VERIFY_EMAIL,
]);

export const API_ENDPOINTS = {
  CONFIG: "/api/v1/config",
  SESSION: "/api/v1/auth/session",
  LOGIN: "/api/v1/auth/login",
  REGISTER: "/api/v1/auth/register",
  LOGOUT: "/api/v1/auth/logout",
  VERIFY_EMAIL: "/api/v1/auth/verify",
  RESEND_VERIFICATION: "/api/v1/auth/resend-verification",
  PROFILE: "/api/v1/profile",
  PROFILE_PASSWORD: "/api/v1/profile/password",
  PROFILE_THEME: "/api/v1/profile/theme",
  TOKENS: "/api/v1/tokens",
  RESERVATIONS: "/api/v1/reservations",
  TUNNELS: "/api/v1/tunnels",
  TUNNELS_HISTORY: "/api/v1/tunnels/history",
  USAGE: "/api/v1/usage",
  INSTALL: "/api/v1/install",
  INSPECT: "/api/v1/inspect",
  ADMIN_USERS: "/api/v1/admin/users",
  ADMIN_TUNNELS: "/api/v1/admin/tunnels",
  ADMIN_UPSTREAMS: "/api/v1/admin/upstreams",
  ADMIN_AUDIT: "/api/v1/admin/audit-logs",
} as const;
