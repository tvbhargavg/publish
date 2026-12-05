import { ValidationError } from "./errors.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= 190 && EMAIL_RE.test(email);
}

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function asRecord(body: unknown): Record<string, unknown> {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

export function reqString(
  obj: Record<string, unknown>,
  field: string,
  opts: { min?: number; max?: number; trim?: boolean } = {},
): string {
  const raw = obj[field];
  if (typeof raw !== "string") {
    throw new ValidationError({ [field]: [`The ${field} field is required.`] });
  }
  const value = opts.trim === false ? raw : raw.trim();
  if (value.length === 0) {
    throw new ValidationError({ [field]: [`The ${field} field is required.`] });
  }
  if (opts.min !== undefined && value.length < opts.min) {
    throw new ValidationError({
      [field]: [`The ${field} field must be at least ${opts.min} characters.`],
    });
  }
  if (opts.max !== undefined && value.length > opts.max) {
    throw new ValidationError({
      [field]: [`The ${field} field must not be greater than ${opts.max} characters.`],
    });
  }
  return value;
}

export function optString(
  obj: Record<string, unknown>,
  field: string,
  opts: { max?: number; trim?: boolean } = {},
): string | undefined {
  const raw = obj[field];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new ValidationError({ [field]: [`The ${field} field must be a string.`] });
  }
  const value = opts.trim === false ? raw : raw.trim();
  if (value === "") return undefined;
  if (opts.max !== undefined && value.length > opts.max) {
    throw new ValidationError({
      [field]: [`The ${field} field must not be greater than ${opts.max} characters.`],
    });
  }
  return value;
}

export function reqInt(
  obj: Record<string, unknown>,
  field: string,
  opts: { min?: number; max?: number } = {},
): number {
  const raw = obj[field];
  if (raw === undefined || raw === null || raw === "") {
    throw new ValidationError({ [field]: [`The ${field} field is required.`] });
  }
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n)) {
    throw new ValidationError({ [field]: [`The ${field} field must be an integer.`] });
  }
  if (opts.min !== undefined && n < opts.min) {
    throw new ValidationError({ [field]: [`The ${field} field must be at least ${opts.min}.`] });
  }
  if (opts.max !== undefined && n > opts.max) {
    throw new ValidationError({
      [field]: [`The ${field} field must not be greater than ${opts.max}.`],
    });
  }
  return n;
}

export function optInt(
  obj: Record<string, unknown>,
  field: string,
  opts: { min?: number; max?: number; nullable?: boolean } = {},
): number | null | undefined {
  if (!(field in obj) || obj[field] === undefined) return undefined;
  const raw = obj[field];
  if (raw === null || raw === "") {
    if (opts.nullable) return null;
    return undefined;
  }
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n)) {
    throw new ValidationError({ [field]: [`The ${field} field must be an integer.`] });
  }
  if (opts.min !== undefined && n < opts.min) {
    throw new ValidationError({ [field]: [`The ${field} field must be at least ${opts.min}.`] });
  }
  if (opts.max !== undefined && n > opts.max) {
    throw new ValidationError({
      [field]: [`The ${field} field must not be greater than ${opts.max}.`],
    });
  }
  return n;
}

export function optBool(obj: Record<string, unknown>, field: string): boolean | undefined {
  if (!(field in obj) || obj[field] === undefined) return undefined;
  const raw = obj[field];
  if (typeof raw === "boolean") return raw;
  if (raw === 1 || raw === "1" || raw === "true") return true;
  if (raw === 0 || raw === "0" || raw === "false") return false;
  throw new ValidationError({ [field]: [`The ${field} field must be true or false.`] });
}
