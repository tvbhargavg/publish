import crypto from "node:crypto";
import type { Tunnel, UpstreamRoute } from "@prisma/client";
import type { Request, Response, Router } from "express";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { HttpError } from "../utils/errors.js";
import { asRecord, isValidUuid, reqString } from "../utils/validate.js";
import { publicUrlFor } from "./tunnel-authorizer.js";
import type { InspectLogEntry, InspectStats, TunnelRegistry } from "./tunnel-registry.js";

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

export function generateShareToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function timingSafeTokenMatch(expected: string | null | undefined, given: string): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(given, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function inspectorPortUrlFor(uuid: string, shareToken: string | null): string | null {
  if (!shareToken || !config.tunnel.inspectorUrl) return null;
  return `${config.tunnel.inspectorUrl}/inspect/${uuid}?token=${encodeURIComponent(shareToken)}`;
}

export async function buildTunnelInspectDetails(
  tunnel: Tunnel,
  registry: TunnelRegistry,
  includeSecret: boolean,
): Promise<{ route: InspectRouteDetails; stats: InspectStats; requests: InspectLogEntry[] }> {
  const [live, stats, requests] = await Promise.all([
    registry.get(tunnel.subdomain),
    registry.getInspectStats(tunnel.id),
    registry.listInspectLogs(tunnel.id),
  ]);
  return {
    route: {
      uuid: tunnel.id,
      kind: "tunnel",
      subdomain: tunnel.subdomain,
      url: publicUrlFor(tunnel.subdomain),
      target: `http://127.0.0.1:${tunnel.localPort}`,
      status: live ? "online" : tunnel.status,
      online: Boolean(live),
      preserve_host: true,
      description: null,
      started_at: tunnel.startedAt.toISOString(),
      share_enabled: Boolean(tunnel.shareToken),
      ...(includeSecret
        ? {
            share_token: tunnel.shareToken,
            inspector_port_url: inspectorPortUrlFor(tunnel.id, tunnel.shareToken),
          }
        : {}),
    },
    stats,
    requests,
  };
}

export async function buildUpstreamInspectDetails(
  upstream: UpstreamRoute,
  registry: TunnelRegistry,
  includeSecret: boolean,
): Promise<{ route: InspectRouteDetails; stats: InspectStats; requests: InspectLogEntry[] }> {
  const [stats, requests] = await Promise.all([
    registry.getInspectStats(upstream.uuid),
    registry.listInspectLogs(upstream.uuid),
  ]);
  return {
    route: {
      uuid: upstream.uuid,
      kind: "upstream",
      subdomain: upstream.subdomain,
      url: publicUrlFor(upstream.subdomain),
      target: upstream.targetUrl,
      status: upstream.enabled ? "enabled" : "disabled",
      online: upstream.enabled,
      preserve_host: upstream.preserveHost,
      description: upstream.description,
      started_at: upstream.createdAt.toISOString(),
      share_enabled: Boolean(upstream.shareToken),
      ...(includeSecret
        ? {
            share_token: upstream.shareToken,
            inspector_port_url: inspectorPortUrlFor(upstream.uuid, upstream.shareToken),
          }
        : {}),
    },
    stats,
    requests,
  };
}

export async function replayViaTunnelServer(
  routeUuid: string,
  subdomain: string,
  requestId: string,
): Promise<{ ok: boolean; entry?: InspectLogEntry | null }> {
  let resp: globalThis.Response;
  try {
    resp = await fetch(`${config.tunnel.adminUrl}/internal/replay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Secret": config.tunnel.internalSecret,
      },
      body: JSON.stringify({
        route_uuid: routeUuid,
        subdomain,
        request_id: requestId,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(502, "Tunnel server replay endpoint is unavailable");
  }

  if (resp.status === 404) {
    throw new HttpError(404, "Captured request entry not found or already cleaned up");
  }
  if (!resp.ok) {
    throw new HttpError(502, "Replay failed via tunnel server");
  }
  return (await resp.json()) as { ok: boolean; entry?: InspectLogEntry | null };
}

async function resolveTunnelForRequest(req: Request, requireOwner: boolean): Promise<Tunnel | null> {
  const id = req.params.id as string;
  if (!isValidUuid(id)) return null;
  return prisma.tunnel.findFirst({
    where: {
      id,
      ...(requireOwner ? { userId: req.auth!.user.id } : {}),
    },
  });
}

export function attachTunnelInspectRoutes(
  router: Router,
  basePath: string,
  registry: TunnelRegistry,
  requireOwner: boolean,
): void {
  router.get(`${basePath}/:id/inspect`, async (req: Request, res: Response) => {
    const tunnel = await resolveTunnelForRequest(req, requireOwner);
    if (!tunnel) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    res.json(await buildTunnelInspectDetails(tunnel, registry, true));
  });

  router.post(`${basePath}/:id/inspect/clear`, async (req: Request, res: Response) => {
    const tunnel = await resolveTunnelForRequest(req, requireOwner);
    if (!tunnel) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    await registry.clearInspectLogs(tunnel.id);
    res.status(204).end();
  });

  router.post(`${basePath}/:id/inspect/replay`, async (req: Request, res: Response) => {
    const tunnel = await resolveTunnelForRequest(req, requireOwner);
    if (!tunnel) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    const body = asRecord(req.body);
    const requestId = reqString(body, "request_id", { max: 64 });
    res.json(await replayViaTunnelServer(tunnel.id, tunnel.subdomain, requestId));
  });

  router.post(`${basePath}/:id/share`, async (req: Request, res: Response) => {
    const tunnel = await resolveTunnelForRequest(req, requireOwner);
    if (!tunnel) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    const updated = await prisma.tunnel.update({
      where: { id: tunnel.id },
      data: { shareToken: generateShareToken() },
    });
    res.json({
      share_enabled: true,
      share_token: updated.shareToken,
      inspector_port_url: inspectorPortUrlFor(updated.id, updated.shareToken),
    });
  });

  router.delete(`${basePath}/:id/share`, async (req: Request, res: Response) => {
    const tunnel = await resolveTunnelForRequest(req, requireOwner);
    if (!tunnel) {
      res.status(404).json({ message: "Not Found" });
      return;
    }
    await prisma.tunnel.update({
      where: { id: tunnel.id },
      data: { shareToken: null },
    });
    res.status(204).end();
  });
}
