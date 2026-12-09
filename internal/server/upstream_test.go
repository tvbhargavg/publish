package server

import (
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
	"github.com/techvoot/mytunnel/internal/registry"
)

func TestUpstreamReverseProxyAndRedirectRewrite(t *testing.T) {
	backendSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/redirect":
			w.Header().Set("Location", "http://"+r.Host+"/login")
			w.WriteHeader(http.StatusTemporaryRedirect)
		case "/cookie":
			hostOnly := strings.Split(r.Host, ":")[0]
			w.Header().Add("Set-Cookie", "sid=abc123; Path=/; Domain="+hostOnly+"; HttpOnly")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("cookie-ok"))
		default:
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("hello:" + r.URL.Path + "|xfh=" + r.Header.Get("X-Forwarded-Host")))
		}
	}))
	defer backendSrv.Close()

	cfg := &config.Config{
		BaseDomain:     "localhost",
		TLSMode:        "none",
		MaxBodyBytes:   1 << 20,
		RequestTimeout: 5 * time.Second,
		RateLimitPerIP: 100,
	}
	reg := registry.NewMemory()
	reg.SetUpstream(registry.UpstreamEntry{
		Subdomain: "erp",
		TargetURL: backendSrv.URL,
		UpdatedAt: 1,
	})

	srv := New(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), authclient.NewStatic("tok"), reg)
	pub := httptest.NewServer(srv.PublicHandler())
	defer pub.Close()

	pubURL, _ := url.Parse(pub.URL)
	client := &http.Client{
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}

	// 1. Proxies request path & X-Forwarded-Host cleanly.
	req, _ := http.NewRequest("GET", pub.URL+"/login", nil)
	req.Host = "erp.localhost:" + pubURL.Port()
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", resp.StatusCode, string(body))
	}
	if !strings.Contains(string(body), "hello:/login|xfh=erp.localhost:"+pubURL.Port()) {
		t.Fatalf("unexpected body: %q", string(body))
	}

	// 2. Rewrites absolute Location redirect targeting backend back to public host.
	req2, _ := http.NewRequest("GET", pub.URL+"/redirect", nil)
	req2.Host = "erp.localhost:" + pubURL.Port()
	resp2, err := client.Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	resp2.Body.Close()
	expectedLoc := "http://erp.localhost:" + pubURL.Port() + "/login"
	if got := resp2.Header.Get("Location"); got != expectedLoc {
		t.Fatalf("expected Location %q, got %q", expectedLoc, got)
	}

	// 3. Strips target Host from Set-Cookie Domain so browser accepts cookie on subdomain.
	req3, _ := http.NewRequest("GET", pub.URL+"/cookie", nil)
	req3.Host = "erp.localhost:" + pubURL.Port()
	resp3, err := client.Do(req3)
	if err != nil {
		t.Fatal(err)
	}
	resp3.Body.Close()
	if sc := resp3.Header.Get("Set-Cookie"); strings.Contains(strings.ToLower(sc), "domain=") {
		t.Fatalf("expected target Domain stripped from Set-Cookie, got %q", sc)
	}

	// 4. Removing upstream stops routing immediately (404).
	reg.DeleteUpstream("erp")
	req4, _ := http.NewRequest("GET", pub.URL+"/login", nil)
	req4.Host = "erp.localhost:" + pubURL.Port()
	resp4, err := client.Do(req4)
	if err != nil {
		t.Fatal(err)
	}
	resp4.Body.Close()
	if resp4.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 after delete, got %d", resp4.StatusCode)
	}
}
