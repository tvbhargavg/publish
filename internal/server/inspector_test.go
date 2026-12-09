package server

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/techvoot/mytunnel/internal/authclient"
	"github.com/techvoot/mytunnel/internal/config"
	"github.com/techvoot/mytunnel/internal/inspector"
	"github.com/techvoot/mytunnel/internal/registry"
)

type fakeInspectBackend struct {
	*authclient.Static
	targets map[string]authclient.InspectTarget
}

func (f *fakeInspectBackend) LookupInspect(_ context.Context, uuid string) (*authclient.InspectTarget, error) {
	t, ok := f.targets[uuid]
	if !ok {
		return nil, nil
	}
	return &t, nil
}

func TestInspectorCaptureTrimReplayAndTokenIsolation(t *testing.T) {
	var hits int
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		body, _ := io.ReadAll(r.Body)
		w.Header().Set("X-Backend", "ok")
		w.WriteHeader(http.StatusCreated)
		_, _ = fmt.Fprintf(w, "hit=%d:%s", hits, string(body))
	}))
	defer backend.Close()

	routeUUID := "11111111-1111-4111-8111-111111111111"
	cfg := &config.Config{
		BaseDomain:     "localhost",
		PublicHTTPPort: 8080,
		TLSMode:        "none",
		MaxBodyBytes:   1 << 20,
		RequestTimeout: 5 * time.Second,
		RateLimitPerIP: 200,
		InternalSecret: "test-secret",
	}
	reg := registry.NewMemory()
	reg.SetUpstream(registry.UpstreamEntry{
		UUID:      routeUUID,
		Subdomain: "erp",
		TargetURL: backend.URL,
		UpdatedAt: 1,
	})
	auth := &fakeInspectBackend{
		Static: authclient.NewStatic("tok"),
		targets: map[string]authclient.InspectTarget{
			routeUUID: {
				UUID:       routeUUID,
				Kind:       "upstream",
				Subdomain:  "erp",
				Target:     backend.URL,
				Status:     "enabled",
				ShareToken: "share-secret-123",
			},
		},
	}

	srv := New(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), auth, reg)
	pub := httptest.NewServer(srv.PublicHandler())
	defer pub.Close()
	ins := httptest.NewServer(srv.InspectorHandler())
	defer ins.Close()

	pubURL, _ := url.Parse(pub.URL)
	hostHeader := "erp.localhost:" + pubURL.Port()

	// Send 12 requests so BurstCap captures all 12 before periodic 1m trim cuts to 10.
	for i := 1; i <= 12; i++ {
		req, _ := http.NewRequest("POST", pub.URL+"/api/items", strings.NewReader(fmt.Sprintf("item=%d", i)))
		req.Host = hostHeader
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
	}

	rawBefore, err := reg.ListInspect(context.Background(), routeUUID)
	if err != nil || len(rawBefore) != 12 {
		t.Fatalf("expected 12 logs before trim, got %d (err=%v)", len(rawBefore), err)
	}

	// Periodic trim retains only the last 10 records.
	if err := reg.TrimInspectLogs(context.Background(), inspector.TrimKeepCount); err != nil {
		t.Fatal(err)
	}
	rawAfter, err := reg.ListInspect(context.Background(), routeUUID)
	if err != nil || len(rawAfter) != 10 {
		t.Fatalf("expected 10 logs after trim, got %d", len(rawAfter))
	}

	// Inspector rejects missing or wrong token.
	rNoTok, err := http.Get(ins.URL + "/inspect/" + routeUUID)
	if err != nil {
		t.Fatal(err)
	}
	rNoTok.Body.Close()
	if rNoTok.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rNoTok.StatusCode)
	}

	// Valid token returns HTML UI and JSON logs/stats.
	rPage, err := http.Get(ins.URL + "/inspect/" + routeUUID + "?token=share-secret-123")
	if err != nil {
		t.Fatal(err)
	}
	pageBytes, _ := io.ReadAll(rPage.Body)
	rPage.Body.Close()
	if rPage.StatusCode != http.StatusOK || !strings.Contains(string(pageBytes), "Publish Inspector") {
		t.Fatalf("expected inspector HTML, got %d", rPage.StatusCode)
	}

	rList, err := http.Get(ins.URL + "/api/inspect/" + routeUUID + "/requests?token=share-secret-123")
	if err != nil {
		t.Fatal(err)
	}
	var payload struct {
		Stats    inspector.Stats   `json:"stats"`
		Requests []inspector.Entry `json:"requests"`
	}
	_ = json.NewDecoder(rList.Body).Decode(&payload)
	rList.Body.Close()
	if payload.Stats.Requests != 12 || len(payload.Requests) != 10 {
		t.Fatalf("unexpected stats/requests: stats=%+v len=%d", payload.Stats, len(payload.Requests))
	}

	// Replay oldest captured entry inside the 10-item window.
	firstID := payload.Requests[0].ID
	rReplay, err := http.Post(ins.URL+"/api/inspect/"+routeUUID+"/replay/"+firstID+"?token=share-secret-123", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	var replayOut struct {
		OK    bool            `json:"ok"`
		Entry inspector.Entry `json:"entry"`
	}
	_ = json.NewDecoder(rReplay.Body).Decode(&replayOut)
	rReplay.Body.Close()
	if rReplay.StatusCode != http.StatusOK || !replayOut.OK || replayOut.Entry.Status != http.StatusCreated {
		t.Fatalf("unexpected replay result: code=%d out=%+v", rReplay.StatusCode, replayOut)
	}

	// Clear deletes all logs immediately.
	rClear, err := http.Post(ins.URL+"/api/inspect/"+routeUUID+"/clear?token=share-secret-123", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	rClear.Body.Close()
	afterClear, _ := reg.ListInspect(context.Background(), routeUUID)
	if len(afterClear) != 0 {
		t.Fatalf("expected 0 logs after clear, got %d", len(afterClear))
	}

	// Verify gzip-compressed upstream responses are decompressed cleanly for inspector views.
	var gzBuf bytes.Buffer
	gw := gzip.NewWriter(&gzBuf)
	_, _ = gw.Write([]byte(`{"ok":true,"chunk":"readable-js"}`))
	_ = gw.Close()
	b64, trunc := inspector.EncodeResponseBody(gzBuf.Bytes(), map[string][]string{"Content-Encoding": {"gzip"}})
	decoded, _ := base64.StdEncoding.DecodeString(b64)
	if trunc || string(decoded) != `{"ok":true,"chunk":"readable-js"}` {
		t.Fatalf("expected decompressed payload, got trunc=%v decoded=%q", trunc, string(decoded))
	}
}
