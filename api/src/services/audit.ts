import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

export async function recordAudit(params: {
  actorId?: number | null;
  action: string;
  targetType?: string | null;
  targetId?: string | number | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
}): Promise<void> {
  const hasMeta = params.metadata && Object.keys(params.metadata).length > 0;
  await prisma.auditLog.create({
    data: {
      actorId: params.actorId ?? null,
      action: params.action,
      targetType: params.targetType ?? null,
      targetId:
        params.targetId !== undefined && params.targetId !== null ? String(params.targetId) : null,
      metadata: hasMeta ? (params.metadata as Prisma.InputJsonValue) : undefined,
      ip: params.ip ? params.ip.slice(0, 45) : null,
    },
  });
}
