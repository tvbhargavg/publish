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

export interface TunnelRegistry {
  get(subdomain: string): Promise<LiveTunnelEntry | null>;
  remove(subdomain: string): Promise<void>;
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

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

export class MemoryTunnelRegistry implements TunnelRegistry {
  private readonly entries = new Map<string, LiveTunnelEntry>();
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
}
