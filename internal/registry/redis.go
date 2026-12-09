package registry

import (
	"context"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	keyPrefix         = "tunnel:"
	upstreamKeyPrefix = "upstream:"
	inspectLogPrefix  = "inspect:logs:"
	inspectStatPrefix = "inspect:stats:"
	inspectRoutesSet  = "inspect:routes"
)

// Redis is the production Registry.
type Redis struct{ c *redis.Client }

func NewRedis(addr, password string) *Redis {
	return &Redis{c: redis.NewClient(&redis.Options{Addr: addr, Password: password, DialTimeout: 3 * time.Second, ReadTimeout: 2 * time.Second, WriteTimeout: 2 * time.Second})}
}

func (r *Redis) Close() error { return r.c.Close() }

var claimScript = redis.NewScript(`
local cur = redis.call('HGET', KEYS[1], 'user_id')
if cur and cur ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'user_id', ARGV[1], 'tunnel_id', ARGV[2], 'conn_id', ARGV[3],
  'local_port', ARGV[4], 'status', ARGV[5], 'created_at', ARGV[6], 'last_heartbeat', ARGV[6], 'subdomain', ARGV[8])
redis.call('PEXPIRE', KEYS[1], ARGV[7])
return 1`)

var touchScript = redis.NewScript(`
if redis.call('HGET', KEYS[1], 'tunnel_id') == ARGV[1] then
  redis.call('HSET', KEYS[1], 'last_heartbeat', ARGV[2])
  redis.call('PEXPIRE', KEYS[1], ARGV[3])
  return 1
end
return 0`)

var releaseScript = redis.NewScript(`
if redis.call('HGET', KEYS[1], 'tunnel_id') == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`)

func (r *Redis) Claim(ctx context.Context, e Entry, ttl time.Duration) error {
	n, err := claimScript.Run(ctx, r.c, []string{keyPrefix + e.Subdomain},
		e.UserID, e.TunnelID, e.ConnID, e.LocalPort, e.Status, time.Now().Unix(), ttl.Milliseconds(), e.Subdomain).Int()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrTaken
	}
	return nil
}

func (r *Redis) Touch(ctx context.Context, sub, tid string, ttl time.Duration) (bool, error) {
	n, err := touchScript.Run(ctx, r.c, []string{keyPrefix + sub}, tid, time.Now().Unix(), ttl.Milliseconds()).Int()
	return n == 1, err
}

func (r *Redis) Get(ctx context.Context, sub string) (*Entry, error) {
	m, err := r.c.HGetAll(ctx, keyPrefix+sub).Result()
	if err != nil {
		return nil, err
	}
	if len(m) == 0 {
		return nil, nil
	}
	port, _ := strconv.Atoi(m["local_port"])
	cr, _ := strconv.ParseInt(m["created_at"], 10, 64)
	hb, _ := strconv.ParseInt(m["last_heartbeat"], 10, 64)
	return &Entry{Subdomain: sub, TunnelID: m["tunnel_id"], ConnID: m["conn_id"], UserID: m["user_id"],
		LocalPort: port, Status: m["status"], CreatedAt: time.Unix(cr, 0), LastHeartbeat: time.Unix(hb, 0)}, nil
}

func (r *Redis) Release(ctx context.Context, sub, tid string) error {
	return releaseScript.Run(ctx, r.c, []string{keyPrefix + sub}, tid).Err()
}

func (r *Redis) GetUpstream(ctx context.Context, sub string) (*UpstreamEntry, error) {
	m, err := r.c.HGetAll(ctx, upstreamKeyPrefix+sub).Result()
	if err != nil {
		return nil, err
	}
	if len(m) == 0 || m["target_url"] == "" {
		return nil, nil
	}
	updated, _ := strconv.ParseInt(m["updated_at"], 10, 64)
	preserve := m["preserve_host"] == "1" || m["preserve_host"] == "true"
	return &UpstreamEntry{
		UUID:         m["uuid"],
		Subdomain:    sub,
		TargetURL:    m["target_url"],
		PreserveHost: preserve,
		UpdatedAt:    updated,
	}, nil
}

func statusClassField(status int) string {
	switch {
	case status >= 500:
		return "status_5xx"
	case status >= 400:
		return "status_4xx"
	case status >= 300:
		return "status_3xx"
	default:
		return "status_2xx"
	}
}

func (r *Redis) RecordInspect(ctx context.Context, routeUUID string, payload []byte, status int, bytesIn, bytesOut int64, ts int64) error {
	logKey := inspectLogPrefix + routeUUID
	statKey := inspectStatPrefix + routeUUID
	pipe := r.c.TxPipeline()
	pipe.LPush(ctx, logKey, payload)
	pipe.LTrim(ctx, logKey, 0, 99)
	pipe.SAdd(ctx, inspectRoutesSet, routeUUID)
	pipe.HIncrBy(ctx, statKey, "requests", 1)
	if bytesIn > 0 {
		pipe.HIncrBy(ctx, statKey, "bytes_in", bytesIn)
	}
	if bytesOut > 0 {
		pipe.HIncrBy(ctx, statKey, "bytes_out", bytesOut)
	}
	pipe.HIncrBy(ctx, statKey, statusClassField(status), 1)
	pipe.HSet(ctx, statKey, "last_request_at", ts)
	_, err := pipe.Exec(ctx)
	return err
}

func (r *Redis) ListInspect(ctx context.Context, routeUUID string) ([][]byte, error) {
	items, err := r.c.LRange(ctx, inspectLogPrefix+routeUUID, 0, 99).Result()
	if err != nil {
		return nil, err
	}
	out := make([][]byte, len(items))
	for i, s := range items {
		out[i] = []byte(s)
	}
	return out, nil
}

func (r *Redis) GetInspectStats(ctx context.Context, routeUUID string) (*InspectStats, error) {
	m, err := r.c.HGetAll(ctx, inspectStatPrefix+routeUUID).Result()
	if err != nil {
		return nil, err
	}
	p := func(k string) int64 {
		v, _ := strconv.ParseInt(m[k], 10, 64)
		return v
	}
	return &InspectStats{
		Requests:      p("requests"),
		BytesIn:       p("bytes_in"),
		BytesOut:      p("bytes_out"),
		Status2xx:     p("status_2xx"),
		Status3xx:     p("status_3xx"),
		Status4xx:     p("status_4xx"),
		Status5xx:     p("status_5xx"),
		LastRequestAt: p("last_request_at"),
	}, nil
}

func (r *Redis) ClearInspect(ctx context.Context, routeUUID string) error {
	pipe := r.c.TxPipeline()
	pipe.Del(ctx, inspectLogPrefix+routeUUID)
	pipe.SRem(ctx, inspectRoutesSet, routeUUID)
	_, err := pipe.Exec(ctx)
	return err
}

func (r *Redis) TrimInspectLogs(ctx context.Context, keep int64) error {
	routes, err := r.c.SMembers(ctx, inspectRoutesSet).Result()
	if err != nil || len(routes) == 0 {
		return err
	}
	if keep <= 0 {
		keep = 10
	}
	for _, routeUUID := range routes {
		logKey := inspectLogPrefix + routeUUID
		n, lerr := r.c.LLen(ctx, logKey).Result()
		if lerr != nil {
			continue
		}
		if n == 0 {
			_ = r.c.SRem(ctx, inspectRoutesSet, routeUUID).Err()
			continue
		}
		if n > keep {
			_ = r.c.LTrim(ctx, logKey, 0, keep-1).Err()
		}
	}
	return nil
}

func (r *Redis) Ping(ctx context.Context) error { return r.c.Ping(ctx).Err() }
