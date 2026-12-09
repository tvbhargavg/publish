import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(__dirname, "..");

dotenv.config({ path: path.join(apiRoot, ".env") });

function parseBool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v === "") return fallback;
  return ["1", "true", "yes", "on"].includes(v.trim().toLowerCase());
}

function parseIntOr(v: string | undefined, fallback: number): number {
  if (v === undefined || v === "") return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function buildDatabaseUrl(): string {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== "") {
    return process.env.DATABASE_URL.trim();
  }
  const host = process.env.DB_HOST || "127.0.0.1";
  const port = process.env.DB_PORT || "5432";
  const db = process.env.DB_DATABASE || "publish";
  const user = encodeURIComponent(process.env.DB_USERNAME || "publish");
  const pass = encodeURIComponent(process.env.DB_PASSWORD || "");
  return `postgresql://${user}:${pass}@${host}:${port}/${db}?schema=public`;
}

export interface AppConfig {
  appName: string;
  appEnv: string;
  isProduction: boolean;
  port: number;
  appUrl: string;
  sessionSecret: string;
  databaseUrl: string;
  redis: {
    host: string;
    port: number;
    password: string | undefined;
  };
  tunnel: {
    baseDomain: string;
    serverHost: string;
    controlPort: number;
    tls: boolean;
    publicPort: number;
    internalSecret: string;
    adminUrl: string;
    inspectorUrl: string;
    allowUnreservedCustom: boolean;
    allowRegistration: boolean;
    freeMaxTunnels: number;
    freeMaxReservations: number;
    premiumDefaultMaxTunnels: number;
    adminEmail: string;
    adminPassword: string;
    cliDistDir: string;
    examplePort: number;
    supportEmail: string;
    perPage: number;
    staleGraceSeconds: number;
    reserved: readonly string[];
  };
  mail: {
    host: string;
    port: number;
    username: string;
    password: string;
    fromAddress: string;
    fromName: string;
    verificationExpireMinutes: number;
  };
}

export function loadConfig(): AppConfig {
  const appEnv = process.env.APP_ENV || process.env.NODE_ENV || "local";
  const appName = process.env.APP_NAME || "Publish";
  const databaseUrl = buildDatabaseUrl();
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = databaseUrl;
  }

  return {
    appName,
    appEnv,
    isProduction: appEnv === "production",
    port: parseIntOr(process.env.PORT, 8000),
    appUrl: (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, ""),
    sessionSecret:
      process.env.SESSION_SECRET ||
      process.env.APP_KEY ||
      "dev-only-session-secret-change-me-in-prod",
    databaseUrl,
    redis: {
      host: process.env.REDIS_HOST || "127.0.0.1",
      port: parseIntOr(process.env.REDIS_PORT, 6379),
      password:
        process.env.REDIS_PASSWORD && process.env.REDIS_PASSWORD !== "null"
          ? process.env.REDIS_PASSWORD
          : undefined,
    },
    tunnel: {
      baseDomain: (process.env.TUNNEL_BASE_DOMAIN || "localhost").toLowerCase(),
      serverHost: process.env.TUNNEL_SERVER_HOST || "localhost",
      controlPort: parseIntOr(process.env.TUNNEL_CONTROL_PORT, 4443),
      tls: parseBool(process.env.TUNNEL_TLS, false),
      publicPort: parseIntOr(process.env.TUNNEL_PUBLIC_PORT, 443),
      internalSecret: process.env.INTERNAL_API_SECRET || "",
      adminUrl: (process.env.TUNNEL_SERVER_ADMIN_URL || "http://127.0.0.1:9090").replace(/\/+$/, ""),
      inspectorUrl: (process.env.TUNNEL_INSPECTOR_URL || "http://localhost:4040").replace(/\/+$/, ""),
      allowUnreservedCustom: parseBool(process.env.TUNNEL_ALLOW_UNRESERVED_CUSTOM, true),
      allowRegistration: parseBool(process.env.ALLOW_REGISTRATION, false),
      freeMaxTunnels: parseIntOr(process.env.FREE_MAX_TUNNELS, 1),
      freeMaxReservations: parseIntOr(process.env.FREE_MAX_RESERVATIONS, 1),
      premiumDefaultMaxTunnels: parseIntOr(process.env.PREMIUM_MAX_TUNNELS, 4),
      adminEmail: (process.env.ADMIN_EMAIL || "admin@example.com").trim().toLowerCase(),
      adminPassword: process.env.ADMIN_PASSWORD || "",
      cliDistDir: process.env.CLI_DIST_DIR || path.resolve(apiRoot, "../dist/cli"),
      examplePort: parseIntOr(process.env.CLI_EXAMPLE_PORT, 5003),
      supportEmail: process.env.SUPPORT_EMAIL || "",
      perPage: 10,
      staleGraceSeconds: 90,
      reserved: [
        "www",
        "api",
        "admin",
        "app",
        "dashboard",
        "mail",
        "ftp",
        "ns1",
        "ns2",
        "smtp",
        "tunnel",
        "tunnels",
        "status",
        "auth",
        "login",
        "static",
        "assets",
        "internal",
        "localhost",
        "root",
        "support",
        "help",
        "docs",
      ],
    },
    mail: {
      host: process.env.MAIL_HOST || "",
      port: parseIntOr(process.env.MAIL_PORT, 587),
      username: process.env.MAIL_USERNAME || "",
      password: process.env.MAIL_PASSWORD || "",
      fromAddress: process.env.MAIL_FROM_ADDRESS || "no-reply@example.com",
      fromName: process.env.MAIL_FROM_NAME || appName,
      verificationExpireMinutes: 60,
    },
  };
}

export const config: AppConfig = loadConfig();
