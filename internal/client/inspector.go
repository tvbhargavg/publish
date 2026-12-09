package client

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/techvoot/mytunnel/internal/inspector"
)

type teeBody struct {
	rc        io.ReadCloser
	buf       bytes.Buffer
	total     int64
	truncated bool
}

func (t *teeBody) Read(p []byte) (int, error) {
	n, err := t.rc.Read(p)
	if n > 0 {
		t.total += int64(n)
		if !t.truncated {
			remain := inspector.MaxCaptureBytes - t.buf.Len()
			if remain > 0 {
				take := n
				if take > remain {
					take = remain
					t.truncated = true
				}
				_, _ = t.buf.Write(p[:take])
			} else {
				t.truncated = true
			}
		}
	}
	return n, err
}

func (t *teeBody) Close() error {
	return t.rc.Close()
}

func listenInspector(preferred string) (net.Listener, string, error) {
	if preferred != "127.0.0.1:4040" {
		ln, err := net.Listen("tcp", preferred)
		if err != nil {
			return nil, "", err
		}
		return ln, ln.Addr().String(), nil
	}
	for p := 4040; p <= 4049; p++ {
		addr := fmt.Sprintf("127.0.0.1:%d", p)
		ln, err := net.Listen("tcp", addr)
		if err == nil {
			return ln, ln.Addr().String(), nil
		}
	}
	return nil, "", fmt.Errorf("no available inspector port in 4040-4049")
}

// StartInspector serves the local ngrok-style HTTP inspector UI (port 4040)
// with 1-minute rolling cleanup (last 10 records) and clear-on-close semantics.
func StartInspector(
	ctx context.Context,
	preferredAddr string,
	o *Options,
	getRoute func() inspector.RouteInfo,
	store *inspector.MemoryStore,
) (string, error) {
	ln, bound, err := listenInspector(preferredAddr)
	if err != nil {
		return "", err
	}

	var replayMu sync.Mutex
	localClient := &http.Client{
		Timeout: 30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			http.Redirect(w, r, "/inspect/http", http.StatusFound)
			return
		}
		http.NotFound(w, r)
	})

	mux.HandleFunc("/inspect/http", func(w http.ResponseWriter, _ *http.Request) {
		info := getRoute()
		inspector.RenderPage(w, inspector.PageBoot{
			Mode:      "cli",
			APIBase:   "/api/inspect/http",
			Title:     info.Subdomain,
			Subdomain: info.Subdomain,
			PublicURL: info.PublicURL,
			Target:    info.Target,
			Status:    info.Status,
			RouteUUID: info.UUID,
		})
	})

	mux.HandleFunc("/api/inspect/http/requests", func(w http.ResponseWriter, _ *http.Request) {
		entries, stats := store.List()
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"route":    getRoute(),
			"stats":    stats,
			"requests": entries,
		})
	})

	mux.HandleFunc("/api/inspect/http/clear", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		store.Clear()
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write([]byte(`{"ok":true}`))
	})

	mux.HandleFunc("/api/inspect/http/replay/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		reqID := strings.TrimPrefix(r.URL.Path, "/api/inspect/http/replay/")
		orig, ok := store.Find(reqID)
		if !ok {
			http.Error(w, `{"error":"request not found"}`, http.StatusNotFound)
			return
		}

		replayMu.Lock()
		defer replayMu.Unlock()

		rawBody, _ := base64.StdEncoding.DecodeString(orig.RequestBodyB64)
		targetURL := fmt.Sprintf("http://127.0.0.1:%d%s", o.LocalPort, orig.Path)
		replayReq, rerr := http.NewRequestWithContext(r.Context(), orig.Method, targetURL, bytes.NewReader(rawBody))
		if rerr != nil {
			http.Error(w, rerr.Error(), http.StatusBadRequest)
			return
		}
		var origHost string
		for k, vals := range orig.RequestHeaders {
			lk := strings.ToLower(k)
			if lk == "host" && len(vals) > 0 {
				origHost = vals[0]
				continue
			}
			if lk == "content-length" || lk == "connection" || lk == "transfer-encoding" {
				continue
			}
			for _, v := range vals {
				replayReq.Header.Add(k, v)
			}
		}
		replayReq.Host = localHost(*o, origHost)
		replayReq.Header.Set("X-Publish-Replay", "1")

		started := time.Now()
		resp, derr := localClient.Do(replayReq)
		entry := inspector.Entry{
			ID:               inspector.NewID(),
			RouteUUID:        orig.RouteUUID,
			Subdomain:        orig.Subdomain,
			Kind:             "tunnel",
			Timestamp:        started,
			DurationMs:       float64(time.Since(started).Microseconds()) / 1000.0,
			ClientIP:         "127.0.0.1",
			Method:           orig.Method,
			Path:             orig.Path,
			Protocol:         "HTTP/1.1",
			RequestHeaders:   inspector.CloneHeaders(replayReq.Header),
			RequestBodyB64:   orig.RequestBodyB64,
			RequestSize:      int64(len(rawBody)),
			RequestTruncated: orig.RequestTruncated,
		}
		if derr != nil {
			entry.Status = http.StatusBadGateway
			entry.StatusText = "502 Bad Gateway"
		} else {
			defer resp.Body.Close()
			entry.Status = resp.StatusCode
			entry.StatusText = fmt.Sprintf("%d %s", resp.StatusCode, http.StatusText(resp.StatusCode))
			entry.ResponseHeaders = inspector.CloneHeaders(resp.Header)
			rb, _ := io.ReadAll(io.LimitReader(resp.Body, inspector.MaxCaptureBytes+1))
			if len(rb) > inspector.MaxCaptureBytes {
				entry.ResponseTruncated = true
				entry.ResponseSize = int64(len(rb))
				rb = rb[:inspector.MaxCaptureBytes]
			} else {
				entry.ResponseSize = int64(len(rb))
			}
			respB64, decompTrunc := inspector.EncodeResponseBody(rb, entry.ResponseHeaders)
			entry.ResponseBodyB64 = respB64
			entry.ResponseTruncated = entry.ResponseTruncated || decompTrunc
		}
		store.Add(entry)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "entry": entry})
	})

	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		tk := time.NewTicker(inspector.CleanupInterval)
		defer tk.Stop()
		for {
			select {
			case <-ctx.Done():
				store.Clear()
				sctx, c := context.WithTimeout(context.Background(), 2*time.Second)
				_ = srv.Shutdown(sctx)
				c()
				return
			case <-tk.C:
				store.Trim(inspector.TrimKeepCount)
			}
		}
	}()
	go func() { _ = srv.Serve(ln) }()

	return bound, nil
}
