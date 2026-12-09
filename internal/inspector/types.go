// Package inspector captures, stores, replays, and serves HTTP traffic
// logs for active Publish tunnels and admin proxy routes.
package inspector

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	MaxCaptureBytes = 64 * 1024
	TrimKeepCount   = 10
	BurstCap        = 100
	CleanupInterval = time.Minute
)

// Entry captures a single proxied HTTP request and response pair.
type Entry struct {
	ID                string              `json:"id"`
	RouteUUID         string              `json:"route_uuid"`
	Subdomain         string              `json:"subdomain"`
	Kind              string              `json:"kind"`
	Timestamp         time.Time           `json:"timestamp"`
	DurationMs        float64             `json:"duration_ms"`
	ClientIP          string              `json:"client_ip"`
	Method            string              `json:"method"`
	Path              string              `json:"path"`
	Protocol          string              `json:"protocol"`
	RequestHeaders    map[string][]string `json:"request_headers"`
	RequestBodyB64    string              `json:"request_body"`
	RequestSize       int64               `json:"request_size"`
	RequestTruncated  bool                `json:"request_truncated"`
	Status            int                 `json:"status"`
	StatusText        string              `json:"status_text"`
	ResponseHeaders   map[string][]string `json:"response_headers"`
	ResponseBodyB64   string              `json:"response_body"`
	ResponseSize      int64               `json:"response_size"`
	ResponseTruncated bool                `json:"response_truncated"`
}

// Stats holds aggregate traffic counters for a route or tunnel.
type Stats struct {
	Requests      int64 `json:"requests"`
	BytesIn       int64 `json:"bytes_in"`
	BytesOut      int64 `json:"bytes_out"`
	Status2xx     int64 `json:"status_2xx"`
	Status3xx     int64 `json:"status_3xx"`
	Status4xx     int64 `json:"status_4xx"`
	Status5xx     int64 `json:"status_5xx"`
	LastRequestAt int64 `json:"last_request_at"`
}

// RouteInfo describes the inspected tunnel or proxy route shown in the header.
type RouteInfo struct {
	UUID         string `json:"uuid"`
	Kind         string `json:"kind"`
	Subdomain    string `json:"subdomain"`
	PublicURL    string `json:"public_url"`
	Target       string `json:"target"`
	Status       string `json:"status"`
	PreserveHost bool   `json:"preserve_host,omitempty"`
}

func NewID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// CloneHeaders creates a shallow copy of http.Header for safe concurrent JSON serialization.
func CloneHeaders(h http.Header) map[string][]string {
	out := make(map[string][]string, len(h))
	for k, vals := range h {
		cp := make([]string, len(vals))
		copy(cp, vals)
		out[k] = cp
	}
	return out
}

// EncodeBody encodes up to MaxCaptureBytes into base64.
func EncodeBody(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	return base64.StdEncoding.EncodeToString(b)
}

func headerFirst(headers map[string][]string, name string) string {
	for k, vals := range headers {
		if strings.EqualFold(k, name) && len(vals) > 0 {
			return strings.ToLower(strings.TrimSpace(vals[0]))
		}
	}
	return ""
}

// EncodeResponseBody decompresses gzip/deflate payloads up to MaxCaptureBytes
// so text/JSON/JS responses display cleanly in Summary and Raw inspector views.
func EncodeResponseBody(raw []byte, headers map[string][]string) (string, bool) {
	if len(raw) == 0 {
		return "", false
	}
	enc := headerFirst(headers, "content-encoding")
	var reader io.ReadCloser
	switch enc {
	case "gzip":
		gr, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return EncodeBody(raw), false
		}
		reader = gr
	case "deflate":
		reader = flate.NewReader(bytes.NewReader(raw))
	default:
		return EncodeBody(raw), false
	}
	defer reader.Close()
	buf, _ := io.ReadAll(io.LimitReader(reader, MaxCaptureBytes+1))
	if len(buf) == 0 {
		return EncodeBody(raw), false
	}
	if len(buf) > MaxCaptureBytes {
		return EncodeBody(buf[:MaxCaptureBytes]), true
	}
	return EncodeBody(buf), false
}

// ReadAndRestoreBody reads up to MaxCaptureBytes from r.Body while restoring the full stream.
func ReadAndRestoreBody(r *http.Request) (captured []byte, truncated bool, restored io.ReadCloser) {
	if r.Body == nil || r.Body == http.NoBody {
		return nil, false, http.NoBody
	}
	orig := r.Body
	buf := make([]byte, MaxCaptureBytes+1)
	n, err := io.ReadFull(orig, buf)
	if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
		return nil, false, orig
	}
	if n > MaxCaptureBytes {
		captured = buf[:MaxCaptureBytes]
		truncated = true
		restored = struct {
			io.Reader
			io.Closer
		}{
			Reader: io.MultiReader(bytes.NewReader(buf[:n]), orig),
			Closer: orig,
		}
		return captured, truncated, restored
	}
	captured = buf[:n]
	_ = orig.Close()
	return captured, false, io.NopCloser(bytes.NewReader(captured))
}

// ResponseRecorder wraps an http.ResponseWriter to capture headers, status, and up to MaxCaptureBytes.
type ResponseRecorder struct {
	http.ResponseWriter
	Status    int
	Bytes     int64
	Buf       bytes.Buffer
	Truncated bool
}

func (w *ResponseRecorder) WriteHeader(code int) {
	if w.Status == 0 {
		w.Status = code
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *ResponseRecorder) Write(p []byte) (int, error) {
	if w.Status == 0 {
		w.Status = http.StatusOK
	}
	n, err := w.ResponseWriter.Write(p)
	w.Bytes += int64(n)
	if w.Status != http.StatusSwitchingProtocols && !w.Truncated && n > 0 {
		remain := MaxCaptureBytes - w.Buf.Len()
		if remain > 0 {
			take := n
			if take > remain {
				take = remain
				w.Truncated = true
			}
			_, _ = w.Buf.Write(p[:take])
		} else {
			w.Truncated = true
		}
	}
	return n, err
}

func (w *ResponseRecorder) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// MemoryStore is used by the local CLI inspector and unit tests.
type MemoryStore struct {
	mu      sync.RWMutex
	entries []Entry
	stats   Stats
}

func NewMemoryStore() *MemoryStore { return &MemoryStore{} }

func (s *MemoryStore) Add(e Entry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entries = append([]Entry{e}, s.entries...)
	if len(s.entries) > BurstCap {
		s.entries = s.entries[:BurstCap]
	}
	s.stats.Requests++
	s.stats.BytesIn += e.RequestSize
	s.stats.BytesOut += e.ResponseSize
	s.stats.LastRequestAt = e.Timestamp.Unix()
	switch {
	case e.Status >= 500:
		s.stats.Status5xx++
	case e.Status >= 400:
		s.stats.Status4xx++
	case e.Status >= 300:
		s.stats.Status3xx++
	default:
		s.stats.Status2xx++
	}
}

func (s *MemoryStore) List() ([]Entry, Stats) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]Entry, len(s.entries))
	copy(out, s.entries)
	return out, s.stats
}

func (s *MemoryStore) Find(id string) (Entry, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, e := range s.entries {
		if e.ID == id {
			return e, true
		}
	}
	return Entry{}, false
}

func (s *MemoryStore) Trim(keep int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if keep >= 0 && len(s.entries) > keep {
		s.entries = s.entries[:keep]
	}
}

func (s *MemoryStore) Clear() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entries = nil
}
