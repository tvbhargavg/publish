# Architecture
Components: CLI (Go) ⇄ Tunnel Server (Go, data plane) ⇄ Redis (active registry); Express + Prisma API (`api/`, control plane) + Next.js 16 Portal (`portal/`, web UI) + PostgreSQL (source of truth). The control plane is never in the per-request tunnel path; `tunnel-server` calls `api/` only to validate tokens, authorize tunnels and report usage.

```
CLI --TLS+yamux--> tunnel-server :4443            visitor --HTTPS--> tunnel-server :443  (Host: abc123.BASE_DOMAIN)
tunnel-server <-> Redis  tunnel:{subdomain}  (hash, TTL refreshed by heartbeat; verified per request)
tunnel-server --> Nginx :8080 /internal/v1/* --> api/ (Express + Prisma) --> PostgreSQL (users, tokens, reservations, tunnel history, audit)
browser --> app.BASE_DOMAIN --(tunnel-server host proxy, /internal blocked)--> Nginx :8080 --> portal/ (Next.js) + api/ (/api/v1/*)
```
Request flow: rate limit → Host validation → local session lookup → registry verification → per-tunnel stream cap → new yamux stream → client dials 127.0.0.1:port → response streamed back; usage counted per tunnel and reported when it closes.
Control flow: hello(token) → `/internal/v1/auth/validate` → register → `/internal/v1/tunnels/authorize` (policy, subdomain, DB row) → Redis claim → registered. Heartbeats refresh Redis; removing the Redis key (portal "disconnect") or revoking the token ends the tunnel.
Config: everything via env (`.env.example`); the domain is `BASE_DOMAIN` only. Package boundaries: `cmd/*` entrypoints; `internal/client` and `internal/server` never import each other; both share `pkg/protocol`, `internal/config`, `internal/logging`. Control plane API lives under `api/`, web dashboard under `portal/`.
Multiplexer: hashicorp/yamux behind `protocol.Session` (swappable).
