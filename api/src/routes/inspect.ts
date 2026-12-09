import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import {
  buildTunnelInspectDetails,
  buildUpstreamInspectDetails,
  replayViaTunnelServer,
  timingSafeTokenMatch,
} from "../services/inspect.js";
import type { TunnelRegistry } from "../services/tunnel-registry.js";
import { asRecord, isValidUuid, reqString } from "../utils/validate.js";

function extractShareToken(req: Request): string {
  const fromHeader = req.header("X-Inspect-Token");
  if (typeof fromHeader === "string" && fromHeader.trim() !== "") {
    return fromHeader.trim();
  }
  const q = req.query.token;
  return typeof q === "string" ? q.trim() : "";
}

async function resolvePublicTarget(uuid: string, givenToken: string) {
  if (!isValidUuid(uuid) || !givenToken) {
    return null;
  }

  const tunnel = await prisma.tunnel.findFirst({
    where: { id: uuid, status: "active" },
  });
  if (tunnel && timingSafeTokenMatch(tunnel.shareToken, givenToken)) {
    return { kind: "tunnel" as const, tunnel };
  }

  const upstream = await prisma.upstreamRoute.findFirst({
    where: { uuid, enabled: true },
  });
  if (upstream && timingSafeTokenMatch(upstream.shareToken, givenToken)) {
    return { kind: "upstream" as const, upstream };
  }

  return null;
}

export function createPublicInspectRouter(registry: TunnelRegistry): Router {
  const router = Router();

  router.get("/inspect/:uuid", async (req: Request, res: Response) => {
    const resolved = await resolvePublicTarget(
      String(req.params.uuid ?? ""),
      extractShareToken(req),
    );
    if (!resolved) {
      res.status(401).json({ message: "Valid route UUID and share token required" });
      return;
    }

    if (resolved.kind === "tunnel") {
      res.json(await buildTunnelInspectDetails(resolved.tunnel, registry, false));
      return;
    }
    res.json(await buildUpstreamInspectDetails(resolved.upstream, registry, false));
  });

  router.post("/inspect/:uuid/clear", async (req: Request, res: Response) => {
    const resolved = await resolvePublicTarget(
      String(req.params.uuid ?? ""),
      extractShareToken(req),
    );
    if (!resolved) {
      res.status(401).json({ message: "Valid route UUID and share token required" });
      return;
    }

    const routeUuid =
      resolved.kind === "tunnel" ? resolved.tunnel.id : resolved.upstream.uuid;
    await registry.clearInspectLogs(routeUuid);
    res.status(204).end();
  });

  router.post("/inspect/:uuid/replay", async (req: Request, res: Response) => {
    const resolved = await resolvePublicTarget(
      String(req.params.uuid ?? ""),
      extractShareToken(req),
    );
    if (!resolved) {
      res.status(401).json({ message: "Valid route UUID and share token required" });
      return;
    }

    const body = asRecord(req.body);
    const requestId = reqString(body, "request_id", { max: 64 });
    const routeUuid =
      resolved.kind === "tunnel" ? resolved.tunnel.id : resolved.upstream.uuid;
    const subdomain =
      resolved.kind === "tunnel" ? resolved.tunnel.subdomain : resolved.upstream.subdomain;

    res.json(await replayViaTunnelServer(routeUuid, subdomain, requestId));
  });

  return router;
}
