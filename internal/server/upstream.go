package server

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"

	"github.com/techvoot/mytunnel/internal/config"
	"github.com/techvoot/mytunnel/internal/registry"
	"github.com/techvoot/mytunnel/internal/security"
)

type upstreamProxy struct {
	uuid         string
	sub          string
	targetURL    string
	preserveHost bool
	updatedAt    int64
	proxy        *httputil.ReverseProxy
}

func (s *Server) lookupUpstream(ctx context.Context, host string) (*upstreamProxy, int) {
	sub, ok := security.TunnelSubdomain(host, s.cfg.BaseDomain)
	if !ok {
		return nil, http.StatusNotFound
	}

	entry, err := s.reg.GetUpstream(ctx, sub)
	if err != nil {
		s.log.Warn("upstream redis lookup failed, falling back to api", "subdomain", sub, "error", err)
		entry = nil
	}
	if entry == nil {
		route, berr := s.auth.LookupUpstream(ctx, sub)
		if berr != nil {
			if err != nil {
				return nil, http.StatusServiceUnavailable
			}
			return nil, http.StatusBadGateway
		}
		if route != nil {
			entry = &registry.UpstreamEntry{
				UUID:         route.UUID,
				Subdomain:    route.Subdomain,
				TargetURL:    route.TargetURL,
				PreserveHost: route.PreserveHost,
				UpdatedAt:    route.UpdatedAt,
			}
		}
	}

	if entry == nil {
		s.upstreamMu.Lock()
		delete(s.upstreams, sub)
		s.upstreamMu.Unlock()
		return nil, http.StatusNotFound
	}

	s.upstreamMu.RLock()
	cached := s.upstreams[sub]
	s.upstreamMu.RUnlock()
	if cached != nil &&
		cached.uuid == entry.UUID &&
		cached.targetURL == entry.TargetURL &&
		cached.preserveHost == entry.PreserveHost &&
		cached.updatedAt == entry.UpdatedAt {
		return cached, 0
	}

	proxy, perr := newUpstreamProxy(s.cfg, entry.TargetURL, entry.PreserveHost)
	if perr != nil {
		s.log.Error("invalid upstream target", "subdomain", sub, "target", entry.TargetURL, "error", perr)
		return nil, http.StatusBadGateway
	}

	up := &upstreamProxy{
		uuid:         entry.UUID,
		sub:          sub,
		targetURL:    entry.TargetURL,
		preserveHost: entry.PreserveHost,
		updatedAt:    entry.UpdatedAt,
		proxy:        proxy,
	}
	s.upstreamMu.Lock()
	s.upstreams[sub] = up
	s.upstreamMu.Unlock()

	return up, 0
}

func stripCookieDomain(rawCookie, targetHost string) string {
	parts := strings.Split(rawCookie, ";")
	kept := make([]string, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if len(trimmed) >= 7 && strings.EqualFold(trimmed[:7], "domain=") {
			val := strings.TrimPrefix(strings.TrimSpace(trimmed[7:]), ".")
			if strings.EqualFold(val, targetHost) {
				continue
			}
		}
		kept = append(kept, part)
	}
	return strings.Join(kept, ";")
}

func newUpstreamProxy(cfg *config.Config, targetURL string, preserveHost bool) (*httputil.ReverseProxy, error) {
	u, err := url.Parse(targetURL)
	if err != nil || u.Host == "" {
		return nil, errors.New("invalid target URL")
	}

	tr := &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: (&net.Dialer{
			Timeout:   10 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          100,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: cfg.RequestTimeout,
	}

	targetHostname := u.Hostname()
	return &httputil.ReverseProxy{
		Transport: tr,
		Rewrite: func(pr *httputil.ProxyRequest) {
			publicHost := pr.In.Host
			for _, h := range []string{"Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "X-Real-Ip"} {
				pr.Out.Header.Del(h)
			}
			pr.SetURL(u)
			if preserveHost {
				pr.Out.Host = publicHost
			} else {
				pr.Out.Host = u.Host
			}
			pr.SetXForwarded()
			if cfg.TLSMode != "none" || pr.In.TLS != nil {
				pr.Out.Header.Set("X-Forwarded-Proto", "https")
			}
		},
		ModifyResponse: func(resp *http.Response) error {
			if resp.Request != nil {
				pubHost := resp.Request.Header.Get("X-Forwarded-Host")
				pubProto := resp.Request.Header.Get("X-Forwarded-Proto")
				if pubProto == "" {
					pubProto = "http"
				}
				if loc := resp.Header.Get("Location"); loc != "" && pubHost != "" {
					if locURL, lerr := url.Parse(loc); lerr == nil && strings.EqualFold(locURL.Host, u.Host) {
						locURL.Scheme = pubProto
						locURL.Host = pubHost
						resp.Header.Set("Location", locURL.String())
					}
				}
			}
			if targetHostname != "" {
				cookies := resp.Header.Values("Set-Cookie")
				if len(cookies) > 0 {
					resp.Header.Del("Set-Cookie")
					for _, c := range cookies {
						resp.Header.Add("Set-Cookie", stripCookieDomain(c, targetHostname))
					}
				}
			}
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, perr error) {
			var mbe *http.MaxBytesError
			switch {
			case errors.As(perr, &mbe):
				http.Error(w, "Request too large", http.StatusRequestEntityTooLarge)
			case errors.Is(perr, context.DeadlineExceeded) || strings.Contains(perr.Error(), "timeout"):
				http.Error(w, "Gateway timeout", http.StatusGatewayTimeout)
			default:
				http.Error(w, "Upstream unavailable", http.StatusBadGateway)
			}
		},
	}, nil
}
