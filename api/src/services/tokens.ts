import crypto from "node:crypto";
import type { PersonalAccessToken, User } from "@prisma/client";
import { prisma } from "../db.js";
import { config } from "../env.js";

export const SESSION_COOKIE_NAME = "publish_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashSha256(plain: string): string {
  return crypto.createHash("sha256").update(plain).digest("hex");
}

export async function createApiToken(
  userId: number,
  name: string,
  expiresAt: Date | null = null,
): Promise<{ accessToken: PersonalAccessToken; plainTextToken: string }> {
  const secret = crypto.randomBytes(24).toString("hex");
  const tokenHash = hashSha256(secret);
  const accessToken = await prisma.personalAccessToken.create({
    data: {
      userId,
      name,
      token: tokenHash,
      expiresAt,
    },
  });
  return {
    accessToken,
    plainTextToken: `${accessToken.id}|${secret}`,
  };
}

export async function findValidApiToken(
  plainTextToken: string,
): Promise<{ token: PersonalAccessToken; user: User } | null> {
  if (!plainTextToken || plainTextToken.length >= 256) {
    return null;
  }
  const sep = plainTextToken.indexOf("|");
  let tokenRecord: (PersonalAccessToken & { user: User }) | null = null;

  if (sep > 0) {
    const id = Number.parseInt(plainTextToken.slice(0, sep), 10);
    const secret = plainTextToken.slice(sep + 1);
    if (!Number.isInteger(id) || id <= 0 || !secret) {
      return null;
    }
    const found = await prisma.personalAccessToken.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!found) return null;
    const candidateHash = hashSha256(secret);
    const a = Buffer.from(found.token, "utf8");
    const b = Buffer.from(candidateHash, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    tokenRecord = found;
  } else {
    tokenRecord = await prisma.personalAccessToken.findUnique({
      where: { token: hashSha256(plainTextToken) },
      include: { user: true },
    });
  }

  if (!tokenRecord) return null;
  if (tokenRecord.expiresAt && tokenRecord.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return { token: tokenRecord, user: tokenRecord.user };
}

function signSessionId(rawId: string): string {
  return crypto.createHmac("sha256", config.sessionSecret).update(rawId).digest("hex");
}

export function packSessionCookie(rawId: string): string {
  return `${rawId}.${signSessionId(rawId)}`;
}

export function unpackSessionCookie(cookieVal: string | undefined): string | null {
  if (!cookieVal) return null;
  const dot = cookieVal.indexOf(".");
  if (dot <= 0) return null;
  const rawId = cookieVal.slice(0, dot);
  const sig = cookieVal.slice(dot + 1);
  const expected = signSessionId(rawId);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return rawId;
}

export async function createWebSession(userId: number): Promise<{
  cookieValue: string;
  expiresAt: Date;
}> {
  const rawId = crypto.randomBytes(32).toString("hex");
  const hashedId = hashSha256(rawId);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.webSession.create({
    data: {
      id: hashedId,
      userId,
      expiresAt,
    },
  });
  return {
    cookieValue: packSessionCookie(rawId),
    expiresAt,
  };
}

export async function findValidWebSession(
  cookieVal: string | undefined,
): Promise<{ sessionId: string; user: User } | null> {
  const rawId = unpackSessionCookie(cookieVal);
  if (!rawId) return null;
  const hashedId = hashSha256(rawId);
  const sess = await prisma.webSession.findUnique({
    where: { id: hashedId },
    include: { user: true },
  });
  if (!sess) return null;
  if (sess.expiresAt.getTime() <= Date.now()) {
    await prisma.webSession.delete({ where: { id: hashedId } }).catch(() => {});
    return null;
  }
  return { sessionId: hashedId, user: sess.user };
}

export async function deleteWebSession(cookieVal: string | undefined): Promise<void> {
  const rawId = unpackSessionCookie(cookieVal);
  if (!rawId) return;
  await prisma.webSession.deleteMany({ where: { id: hashSha256(rawId) } });
}
