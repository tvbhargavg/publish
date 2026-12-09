// Package registry stores active tunnel mappings (subdomain -> tunnel/session).
// Redis is the production store; Memory is used for dev/tests. PostgreSQL
// (via the Laravel API) remains the source of truth for accounts.
package registry

import (
	"context"
	"errors"
	"sync"
	"time"
)

var ErrTaken = errors.New("subdomain held by another user")

type Entry struct {
	Subdomain     string
	TunnelID      string
	ConnID        string
	UserID        string
	LocalPort     int
	Status        string // "online"
	CreatedAt     time.Time
	LastHeartbeat time.Time
}

type UpstreamEntry struct {
	UUID         string
	Subdomain    string
	TargetURL    string
	PreserveHost bool
	UpdatedAt    int64
}

type InspectStats struct {
	Requests      int64 `json:"requests"`
	BytesIn       int64 `json:"bytes_in"`
	BytesOut      int64 `json:"bytes_out"`
	Status2xx     int64 `json:"status_2xx"`
	Status3xx     int64 `json:"status_3xx"`
	Status4xx     int64 `json:"status_4xx"`
	Status5xx     int64 `json:"status_5xx"`
	LastRequestAt int64 `json:"last_request_at"`
}

type Registry interface {
	// Claim registers e. It fails with ErrTaken if the subdomain is held by a
	// different user; the same user replaces its own (reconnect).
	Claim(ctx context.Context, e Entry, ttl time.Duration) error
	// Touch refreshes the heartbeat/TTL. Returns false if the entry is gone or
	// now belongs to a different tunnel (revoked, replaced or expired).
	Touch(ctx context.Context, sub, tunnelID string, ttl time.Duration) (bool, error)
	Get(ctx context.Context, sub string) (*Entry, error)
	// GetUpstream looks up an admin-configured direct upstream route.
	GetUpstream(ctx context.Context, sub string) (*UpstreamEntry, error)
	// RecordInspect appends a serialized request entry (burst capped) and increments traffic stats.
	RecordInspect(ctx context.Context, routeUUID string, payload []byte, status int, bytesIn, bytesOut int64, ts int64) error
	ListInspect(ctx context.Context, routeUUID string) ([][]byte, error)
	GetInspectStats(ctx context.Context, routeUUID string) (*InspectStats, error)
	ClearInspect(ctx context.Context, routeUUID string) error
	TrimInspectLogs(ctx context.Context, keep int64) error
	// Release deletes the entry only if it still belongs to tunnelID.
	Release(ctx context.Context, sub, tunnelID string) error
	Ping(ctx context.Context) error
}

// Memory is an in-process Registry.
type Memory struct {
	mu           sync.Mutex
	m            map[string]memEntry
	upstreams    map[string]UpstreamEntry
	inspectLogs  map[string][][]byte
	inspectStats map[string]*InspectStats
}

type memEntry struct {
	e   Entry
	exp time.Time
}

func NewMemory() *Memory {
	return &Memory{
		m:            map[string]memEntry{},
		upstreams:    map[string]UpstreamEntry{},
		inspectLogs:  map[string][][]byte{},
		inspectStats: map[string]*InspectStats{},
	}
}

func (r *Memory) live(sub string) (memEntry, bool) {
	me, ok := r.m[sub]
	if ok && time.Now().After(me.exp) {
		delete(r.m, sub)
		return memEntry{}, false
	}
	return me, ok
}

func (r *Memory) Claim(_ context.Context, e Entry, ttl time.Duration) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if cur, ok := r.live(e.Subdomain); ok && cur.e.UserID != e.UserID {
		return ErrTaken
	}
	e.LastHeartbeat = time.Now()
	r.m[e.Subdomain] = memEntry{e, time.Now().Add(ttl)}
	return nil
}

func (r *Memory) Touch(_ context.Context, sub, tid string, ttl time.Duration) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	cur, ok := r.live(sub)
	if !ok || cur.e.TunnelID != tid {
		return false, nil
	}
	cur.e.LastHeartbeat = time.Now()
	cur.exp = time.Now().Add(ttl)
	r.m[sub] = cur
	return true, nil
}

func (r *Memory) Get(_ context.Context, sub string) (*Entry, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	cur, ok := r.live(sub)
	if !ok {
		return nil, nil
	}
	e := cur.e
	return &e, nil
}

func (r *Memory) Release(_ context.Context, sub, tid string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if cur, ok := r.live(sub); ok && cur.e.TunnelID == tid {
		delete(r.m, sub)
	}
	return nil
}

func (r *Memory) Ping(context.Context) error { return nil }

func (r *Memory) GetUpstream(_ context.Context, sub string) (*UpstreamEntry, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	u, ok := r.upstreams[sub]
	if !ok {
		return nil, nil
	}
	return &u, nil
}

func (r *Memory) SetUpstream(u UpstreamEntry) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.upstreams == nil {
		r.upstreams = map[string]UpstreamEntry{}
	}
	r.upstreams[u.Subdomain] = u
}

func (r *Memory) DeleteUpstream(sub string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.upstreams, sub)
}

func (r *Memory) RecordInspect(_ context.Context, routeUUID string, payload []byte, status int, bytesIn, bytesOut int64, ts int64) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.inspectLogs == nil {
		r.inspectLogs = map[string][][]byte{}
	}
	if r.inspectStats == nil {
		r.inspectStats = map[string]*InspectStats{}
	}
	cp := make([]byte, len(payload))
	copy(cp, payload)
	logs := append([][]byte{cp}, r.inspectLogs[routeUUID]...)
	if len(logs) > 100 {
		logs = logs[:100]
	}
	r.inspectLogs[routeUUID] = logs

	st := r.inspectStats[routeUUID]
	if st == nil {
		st = &InspectStats{}
		r.inspectStats[routeUUID] = st
	}
	st.Requests++
	st.BytesIn += bytesIn
	st.BytesOut += bytesOut
	st.LastRequestAt = ts
	switch {
	case status >= 500:
		st.Status5xx++
	case status >= 400:
		st.Status4xx++
	case status >= 300:
		st.Status3xx++
	default:
		st.Status2xx++
	}
	return nil
}

func (r *Memory) ListInspect(_ context.Context, routeUUID string) ([][]byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	src := r.inspectLogs[routeUUID]
	out := make([][]byte, len(src))
	for i, item := range src {
		cp := make([]byte, len(item))
		copy(cp, item)
		out[i] = cp
	}
	return out, nil
}

func (r *Memory) GetInspectStats(_ context.Context, routeUUID string) (*InspectStats, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	st := r.inspectStats[routeUUID]
	if st == nil {
		return &InspectStats{}, nil
	}
	cp := *st
	return &cp, nil
}

func (r *Memory) ClearInspect(_ context.Context, routeUUID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.inspectLogs, routeUUID)
	return nil
}

func (r *Memory) TrimInspectLogs(_ context.Context, keep int64) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	k := int(keep)
	for uuid, logs := range r.inspectLogs {
		if k >= 0 && len(logs) > k {
			r.inspectLogs[uuid] = logs[:k]
		}
	}
	return nil
}
