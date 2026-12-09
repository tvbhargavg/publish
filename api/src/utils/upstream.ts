import net from "node:net";
import { ValidationError } from "./errors.js";

function isDisallowedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "0.0.0.0" || h === "::") {
    return true;
  }
  if (net.isIPv4(h) && h.startsWith("169.254.")) {
    return true;
  }
  return false;
}

export function normalizeTargetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new ValidationError({
      target_url: ["The target address is required (e.g. http://72.61.224.2:5006)."],
    });
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new ValidationError({
      target_url: ["Enter a valid HTTP or HTTPS server address (e.g. http://72.61.224.2:5006)."],
    });
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ValidationError({
      target_url: ["Only http:// and https:// upstream targets are supported."],
    });
  }

  if (parsed.username || parsed.password) {
    throw new ValidationError({
      target_url: ["Target address must not contain embedded credentials."],
    });
  }

  if (!parsed.hostname || isDisallowedHost(parsed.hostname)) {
    throw new ValidationError({
      target_url: ["Target host is invalid or disallowed."],
    });
  }

  if ((parsed.pathname !== "" && parsed.pathname !== "/") || parsed.search || parsed.hash) {
    throw new ValidationError({
      target_url: [
        "Enter the base server origin only (e.g. http://72.61.224.2:5006) without a path or query string.",
      ],
    });
  }

  if (parsed.port) {
    const portNum = Number.parseInt(parsed.port, 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new ValidationError({
        target_url: ["Port must be between 1 and 65535."],
      });
    }
  }

  return `${parsed.protocol}//${parsed.host}`;
}
