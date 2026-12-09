package server

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	"github.com/techvoot/mytunnel/internal/authclient"
	"github.com/techvoot/mytunnel/internal/inspector"
)

func (s *Server) proxyWithInspect(
	w http.ResponseWriter,
	r *http.Request,
	handler http.Handler,
	routeUUID, subdomain, kind string,
	onDone func(bytesIn, bytesOut int64),
) {
	started := time.Now()
	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxBodyBytes)

	var reqCap []byte
	var reqTrunc bool
	var reqBytes int64
	if routeUUID != "" {
		reqCap, reqTrunc, r.Body = inspector.ReadAndRestoreBody(r)
		reqBytes = int64(len(reqCap))
		if r.ContentLength > reqBytes {
			reqBytes = r.ContentLength
		}
	}
	reqHeaders := inspector.CloneHeaders(r.Header)
	var inCounter atomic.Int64
	if routeUUID == "" {
		r.Body = countingBody{r.Body, &inCounter}
	}

	rec := &inspector.ResponseRecorder{ResponseWriter: w}
	handler.ServeHTTP(rec, r)

	status := rec.Status
	if status == 0 {
		status = http.StatusOK
	}
	actualIn := reqBytes
	if routeUUID == "" {
		actualIn = inCounter.Load()
	}
	if onDone != nil {
		onDone(actualIn, rec.Bytes)
	}
	s.Metrics.BytesIn.Add(actualIn)

	if routeUUID == "" {
		return
	}

	statusText := http.StatusText(status)
	if statusText != "" {
		statusText = fmt.Sprintf("%d %s", status, statusText)
	} else {
		statusText = fmt.Sprintf("%d", status)
	}
	respHeaders := inspector.CloneHeaders(rec.Header())
	respB64, respDecompTrunc := inspector.EncodeResponseBody(rec.Buf.Bytes(), respHeaders)
	entry := inspector.Entry{
		ID:                inspector.NewID(),
		RouteUUID:         routeUUID,
		Subdomain:         subdomain,
		Kind:              kind,
		Timestamp:         started,
		DurationMs:        float64(time.Since(started).Microseconds()) / 1000.0,
		ClientIP:          ipOf(r.RemoteAddr),
		Method:            r.Method,
		Path:              r.URL.RequestURI(),
		Protocol:          r.Proto,
		RequestHeaders:    reqHeaders,
		RequestBodyB64:    inspector.EncodeBody(reqCap),
		RequestSize:       actualIn,
		RequestTruncated:  reqTrunc,
		Status:            status,
		StatusText:        statusText,
		ResponseHeaders:   respHeaders,
		ResponseBodyB64:   respB64,
		ResponseSize:      rec.Bytes,
		ResponseTruncated: rec.Truncated || respDecompTrunc,
	}
	payload, err := json.Marshal(entry)
	if err != nil {
		return
	}
	ictx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = s.reg.RecordInspect(ictx, routeUUID, payload, status, actualIn, rec.Bytes, started.Unix())
}

// StartInspectCleaner periodically trims per-route logs down to the latest 10 entries.
func (s *Server) StartInspectCleaner(ctx context.Context) {
	tk := time.NewTicker(inspector.CleanupInterval)
	defer tk.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tk.C:
			cctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			_ = s.reg.TrimInspectLogs(cctx, inspector.TrimKeepCount)
			cancel()
		}
	}
}

func (s *Server) listInspectEntries(ctx context.Context, routeUUID string) ([]inspector.Entry, error) {
	raws, err := s.reg.ListInspect(ctx, routeUUID)
	if err != nil {
		return nil, err
	}
	entries := make([]inspector.Entry, 0, len(raws))
	for _, raw := range raws {
		var e inspector.Entry
		if json.Unmarshal(raw, &e) == nil {
			entries = append(entries, e)
		}
	}
	return entries, nil
}

func isHopHeader(name string) bool {
	switch strings.ToLower(name) {
	case "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
		"te", "trailers", "transfer-encoding", "upgrade", "content-length", "host":
		return true
	}
	return false
}

func (s *Server) executeReplay(ctx context.Context, routeUUID, reqID string, subdomain string) (*inspector.Entry, error) {
	entries, err := s.listInspectEntries(ctx, routeUUID)
	if err != nil {
		return nil, err
	}
	var target *inspector.Entry
	for i := range entries {
		if entries[i].ID == reqID {
			target = &entries[i]
			break
		}
	}
	if target == nil {
		return nil, errReplayNotFound
	}

	rawBody, err := base64.StdEncoding.DecodeString(target.RequestBodyB64)
	if err != nil {
		rawBody = nil
	}
	parsedPath := target.Path
	if parsedPath == "" {
		parsedPath = "/"
	}
	reqURL := "http://" + subdomain + "." + s.cfg.BaseDomain + parsedPath
	req, err := http.NewRequestWithContext(ctx, target.Method, reqURL, bytes.NewReader(rawBody))
	if err != nil {
		return nil, err
	}
	for k, vals := range target.RequestHeaders {
		if isHopHeader(k) {
			continue
		}
		for _, v := range vals {
			req.Header.Add(k, v)
		}
	}
	req.Header.Set("X-Publish-Replay", "1")
	pubHost := s.publicHostHeader(subdomain)
	req.Host = pubHost
	req.RemoteAddr = "127.0.0.1:0"

	rr := httptest.NewRecorder()
	s.PublicHandler().ServeHTTP(rr, req)

	updated, err := s.listInspectEntries(ctx, routeUUID)
	if err == nil && len(updated) > 0 {
		return &updated[0], nil
	}
	return nil, nil
}

var errReplayNotFound = fmt.Errorf("request log entry not found")

func (s *Server) publicHostHeader(sub string) string {
	u, err := url.Parse(s.publicURL(sub))
	if err == nil && u.Host != "" {
		return u.Host
	}
	return sub + "." + s.cfg.BaseDomain
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) authenticateShareInspect(ctx context.Context, routeUUID, givenToken string) (*authclient.InspectTarget, int) {
	if routeUUID == "" || givenToken == "" {
		return nil, http.StatusUnauthorized
	}
	target, err := s.auth.LookupInspect(ctx, routeUUID)
	if err != nil {
		return nil, http.StatusBadGateway
	}
	if target == nil || target.ShareToken == "" {
		return nil, http.StatusUnauthorized
	}
	if subtle.ConstantTimeCompare([]byte(target.ShareToken), []byte(givenToken)) != 1 {
		return nil, http.StatusUnauthorized
	}
	return target, http.StatusOK
}

// InspectorHandler serves the per-route traffic inspector UI & API on port 4040.
// Access is scoped strictly to a single route UUID authenticated by its secret share token.
func (s *Server) InspectorHandler() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("/inspect/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		routeUUID := strings.TrimPrefix(r.URL.Path, "/inspect/")
		routeUUID = strings.Trim(routeUUID, "/")
		token := r.URL.Query().Get("token")
		target, code := s.authenticateShareInspect(r.Context(), routeUUID, token)
		if code != http.StatusOK || target == nil {
			http.Error(w, "Valid route UUID and share token required", code)
			return
		}
		inspector.RenderPage(w, inspector.PageBoot{
			Mode:      "server",
			APIBase:   "/api/inspect/" + routeUUID,
			Title:     target.Subdomain,
			Subdomain: target.Subdomain,
			PublicURL: s.publicURL(target.Subdomain),
			Target:    target.Target,
			Status:    target.Status,
			RouteUUID: target.UUID,
		})
	})

	mux.HandleFunc("/api/inspect/", func(w http.ResponseWriter, r *http.Request) {
		rest := strings.TrimPrefix(r.URL.Path, "/api/inspect/")
		parts := strings.Split(strings.Trim(rest, "/"), "/")
		if len(parts) < 2 {
			http.NotFound(w, r)
			return
		}
		routeUUID := parts[0]
		action := parts[1]
		token := r.URL.Query().Get("token")
		target, code := s.authenticateShareInspect(r.Context(), routeUUID, token)
		if code != http.StatusOK || target == nil {
			writeJSON(w, code, map[string]string{"error": "unauthorized"})
			return
		}

		switch {
		case action == "requests" && r.Method == http.MethodGet:
			entries, err := s.listInspectEntries(r.Context(), routeUUID)
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load logs"})
				return
			}
			stats, _ := s.reg.GetInspectStats(r.Context(), routeUUID)
			writeJSON(w, http.StatusOK, map[string]any{
				"route": inspector.RouteInfo{
					UUID:         target.UUID,
					Kind:         target.Kind,
					Subdomain:    target.Subdomain,
					PublicURL:    s.publicURL(target.Subdomain),
					Target:       target.Target,
					Status:       target.Status,
					PreserveHost: target.PreserveHost,
				},
				"stats":    stats,
				"requests": entries,
			})
		case action == "clear" && r.Method == http.MethodPost:
			if err := s.reg.ClearInspect(r.Context(), routeUUID); err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "clear failed"})
				return
			}
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		case action == "replay" && len(parts) == 3 && r.Method == http.MethodPost:
			entry, err := s.executeReplay(r.Context(), routeUUID, parts[2], target.Subdomain)
			if err == errReplayNotFound {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "request not found"})
				return
			}
			if err != nil {
				writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "entry": entry})
		default:
			http.NotFound(w, r)
		}
	})

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "Specify /inspect/<uuid>?token=<share_token>", http.StatusUnauthorized)
	})

	return mux
}

func (s *Server) handleInternalReplay(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	expected := s.cfg.InternalSecret
	given := r.Header.Get("X-Internal-Secret")
	if expected == "" || len(expected) != len(given) || subtle.ConstantTimeCompare([]byte(expected), []byte(given)) != 1 {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var body struct {
		RouteUUID string `json:"route_uuid"`
		RequestID string `json:"request_id"`
		Subdomain string `json:"subdomain"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	if body.RouteUUID == "" || body.RequestID == "" || body.Subdomain == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing fields"})
		return
	}
	entry, err := s.executeReplay(r.Context(), body.RouteUUID, body.RequestID, body.Subdomain)
	if err == errReplayNotFound {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "request not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "entry": entry})
}
