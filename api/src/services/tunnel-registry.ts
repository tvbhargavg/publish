import { Redis } from "ioredis";
import { config } from "../env.js";

export interface LiveTunnelEntry {
  tunnel_id: string;
  user_id: string;
  local_port: number;
  status: string;
  created_at: number;
  last_heartbeat: number;
}

export interface LiveUpstreamEntry {
  uuid: string;
  subdomain: string;
  target_url: string;
  preserve_host: boolean;
  updated_at: number;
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

export const EMPTY_INSPECT_STATS: InspectStats = {
  requests: 0,
  bytes_in: 0,
  bytes_out: 0,
  status_2xx: 0,
  status_3xx: 0,
  status_4xx: 0,
  status_5xx: 0,
  last_request_at: 0,
};

export interface TunnelRegistry {
  get(subdomain: string): Promise<LiveTunnelEntry | null>;
  remove(subdomain: string): Promise<void>;
  getUpstream(subdomain: string): Promise<LiveUpstreamEntry | null>;
  setUpstream(entry: LiveUpstreamEntry): Promise<void>;
  removeUpstream(subdomain: string): Promise<void>;
  syncUpstreams(entries: LiveUpstreamEntry[]): Promise<void>;
  getInspectStats(routeUuid: string): Promise<InspectStats>;
  listInspectLogs(routeUuid: string): Promise<InspectLogEntry[]>;
  clearInspectLogs(routeUuid: string): Promise<void>;
  trimInspectLogs(keep?: number): Promise<void>;
  close?(): Promise<void>;
}

export class RedisTunnelRegistry implements TunnelRegistry {
  private readonly redis: Redis;

  constructor(redis?: Redis) {
    this.redis =
      redis ??
      new Redis({
        host: config.redis.host,
        port: config.redis.port,
        password: config.redis.password,
        lazyConnect: true,
        maxRetriesPerRequest: 2,
      });
  }

  async get(subdomain: string): Promise<LiveTunnelEntry | null> {
    const h = await this.redis.hgetall(`tunnel:${subdomain}`);
    if (!h || Object.keys(h).length === 0) {
      return null;
    }
    return {
      tunnel_id: h.tunnel_id ?? "",
      user_id: h.user_id ?? "",
      local_port: Number.parseInt(h.local_port ?? "0", 10) || 0,
      status: h.status ?? "unknown",
      created_at: Number.parseInt(h.created_at ?? "0", 10) || 0,
      last_heartbeat: Number.parseInt(h.last_heartbeat ?? "0", 10) || 0,
    };
  }

  async remove(subdomain: string): Promise<void> {
    await this.redis.del(`tunnel:${subdomain}`);
  }

  async getUpstream(subdomain: string): Promise<LiveUpstreamEntry | null> {
    const h = await this.redis.hgetall(`upstream:${subdomain}`);
    if (!h || Object.keys(h).length === 0 || !h.target_url) {
      return null;
    }
    return {
      uuid: h.uuid ?? "",
      subdomain,
      target_url: h.target_url,
      preserve_host: h.preserve_host === "1" || h.preserve_host === "true",
      updated_at: Number.parseInt(h.updated_at ?? "0", 10) || 0,
    };
  }

  async setUpstream(entry: LiveUpstreamEntry): Promise<void> {
    await this.redis.hset(`upstream:${entry.subdomain}`, {
      uuid: entry.uuid,
      subdomain: entry.subdomain,
      target_url: entry.target_url,
      preserve_host: entry.preserve_host ? "1" : "0",
      updated_at: String(entry.updated_at),
    });
  }

  async removeUpstream(subdomain: string): Promise<void> {
    await this.redis.del(`upstream:${subdomain}`);
  }

  async syncUpstreams(entries: LiveUpstreamEntry[]): Promise<void> {
    const desired = new Set(entries.map((e) => `upstream:${e.subdomain}`));
    const existingKeys = await this.redis.keys("upstream:*");
    const stale = existingKeys.filter((k) => !desired.has(k));
    if (stale.length > 0) {
      await this.redis.del(...stale);
    }
    for (const entry of entries) {
      await this.setUpstream(entry);
    }
  }

  async getInspectStats(routeUuid: string): Promise<InspectStats> {
    const h = await this.redis.hgetall(`inspect:stats:${routeUuid}`);
    if (!h || Object.keys(h).length === 0) {
      return { ...EMPTY_INSPECT_STATS };
    }
    const p = (k: string) => Number.parseInt(h[k] ?? "0", 10) || 0;
    return {
      requests: p("requests"),
      bytes_in: p("bytes_in"),
      bytes_out: p("bytes_out"),
      status_2xx: p("status_2xx"),
      status_3xx: p("status_3xx"),
      status_4xx: p("status_4xx"),
      status_5xx: p("status_5xx"),
      last_request_at: p("last_request_at"),
    };
  }

  async listInspectLogs(routeUuid: string): Promise<InspectLogEntry[]> {
    const items = await this.redis.lrange(`inspect:logs:${routeUuid}`, 0, 99);
    const out: InspectLogEntry[] = [];
    for (const item of items) {
      try {
        out.push(JSON.parse(item) as InspectLogEntry);
      } catch {
        // skip malformed log
      }
    }
    return out;
  }

  async clearInspectLogs(routeUuid: string): Promise<void> {
    await this.redis.del(`inspect:logs:${routeUuid}`);
    await this.redis.srem("inspect:routes", routeUuid);
  }

  async trimInspectLogs(keep = 10): Promise<void> {
    const routes = await this.redis.smembers("inspect:routes");
    const maxIndex = Math.max(0, keep - 1);
    for (const routeUuid of routes) {
      const key = `inspect:logs:${routeUuid}`;
      const len = await this.redis.llen(key);
      if (len === 0) {
        await this.redis.srem("inspect:routes", routeUuid);
      } else if (len > keep) {
        await this.redis.ltrim(key, 0, maxIndex);
      }
    }
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

export class MemoryTunnelRegistry implements TunnelRegistry {
  private readonly entries = new Map<string, LiveTunnelEntry>();
  private readonly upstreams = new Map<string, LiveUpstreamEntry>();
  private readonly inspectLogs = new Map<string, InspectLogEntry[]>();
  private readonly inspectStats = new Map<string, InspectStats>();
  public readonly removed: string[] = [];

  put(subdomain: string, tunnelId: string, userId = "", localPort = 8000): void {
    const now = Math.floor(Date.now() / 1000);
    this.entries.set(subdomain, {
      tunnel_id: tunnelId,
      user_id: userId,
      local_port: localPort,
      status: "online",
      created_at: now,
      last_heartbeat: now,
    });
  }

  async get(subdomain: string): Promise<LiveTunnelEntry | null> {
    return this.entries.get(subdomain) ?? null;
  }

  async remove(subdomain: string): Promise<void> {
    this.entries.delete(subdomain);
    this.removed.push(subdomain);
  }

  async getUpstream(subdomain: string): Promise<LiveUpstreamEntry | null> {
    return this.upstreams.get(subdomain) ?? null;
  }

  async setUpstream(entry: LiveUpstreamEntry): Promise<void> {
    this.upstreams.set(entry.subdomain, entry);
  }

  async removeUpstream(subdomain: string): Promise<void> {
    this.upstreams.delete(subdomain);
  }

  async syncUpstreams(entries: LiveUpstreamEntry[]): Promise<void> {
    this.upstreams.clear();
    for (const entry of entries) {
      this.upstreams.set(entry.subdomain, entry);
    }
  }

  putInspectLog(routeUuid: string, entry: InspectLogEntry): void {
    const cur = [entry, ...(this.inspectLogs.get(routeUuid) ?? [])].slice(0, 100);
    this.inspectLogs.set(routeUuid, cur);
    const st = this.inspectStats.get(routeUuid) ?? { ...EMPTY_INSPECT_STATS };
    st.requests += 1;
    st.bytes_in += entry.request_size;
    st.bytes_out += entry.response_size;
    st.last_request_at = Math.floor(new Date(entry.timestamp).getTime() / 1000);
    if (entry.status >= 500) st.status_5xx += 1;
    else if (entry.status >= 400) st.status_4xx += 1;
    else if (entry.status >= 300) st.status_3xx += 1;
    else st.status_2xx += 1;
    this.inspectStats.set(routeUuid, st);
  }

  async getInspectStats(routeUuid: string): Promise<InspectStats> {
    return { ...(this.inspectStats.get(routeUuid) ?? EMPTY_INSPECT_STATS) };
  }

  async listInspectLogs(routeUuid: string): Promise<InspectLogEntry[]> {
    return [...(this.inspectLogs.get(routeUuid) ?? [])];
  }

  async clearInspectLogs(routeUuid: string): Promise<void> {
    this.inspectLogs.delete(routeUuid);
  }

  async trimInspectLogs(keep = 10): Promise<void> {
    for (const [uuid, items] of this.inspectLogs.entries()) {
      if (items.length > keep) {
        this.inspectLogs.set(uuid, items.slice(0, keep));
      }
    }
  }
}
