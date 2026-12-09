package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/techvoot/mytunnel/internal/client"
	"github.com/techvoot/mytunnel/internal/inspector"
	"github.com/techvoot/mytunnel/pkg/protocol"
)

var version = "0.1.0"

// defaultServer is the tunnel server host:port. Release builds bake in the production
// address with: -ldflags "-X main.defaultServer=tunnel.example.com:4443"
var defaultServer = "localhost:4443"

func confDir() string {
	d, err := os.UserConfigDir()
	if err != nil {
		d = os.TempDir()
	}
	return filepath.Join(d, "publish")
}

func credPath() string   { return filepath.Join(confDir(), "credentials") }
func serverPath() string { return filepath.Join(confDir(), "server") }
func noTLSPath() string  { return filepath.Join(confDir(), "notls") }

// savedNoTLS is true when `publish config tls off` was run (local development servers).
func savedNoTLS() bool { _, err := os.Stat(noTLSPath()); return err == nil }

// savedServer returns the server remembered by `publish login --server`, else the built-in default.
func savedServer() string {
	if b, err := os.ReadFile(serverPath()); err == nil {
		if v := strings.TrimSpace(string(b)); v != "" {
			return v
		}
	}
	return defaultServer
}

func loadToken() string {
	if t := os.Getenv("PUBLISH_TOKEN"); t != "" {
		return t
	}
	b, err := os.ReadFile(credPath())
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	switch os.Args[1] {
	case "version":
		fmt.Println("publish", version)
	case "login":
		login(os.Args[2:])
	case "config":
		configCmd(os.Args[2:])
	case "logout":
		if err := os.Remove(credPath()); err != nil && !os.IsNotExist(err) {
			fatal(err)
		}
		fmt.Println("Logged out")
	case "http":
		httpCmd(os.Args[2:])
	case "status":
		sts := client.ListStates(confDir())
		if len(sts) == 0 {
			fmt.Println("No active tunnels")
			return
		}
		for _, s := range sts {
			fmt.Printf("pid=%d port=%d status=%s url=%s since=%s\n", s.PID, s.LocalPort, s.Status, s.URL, s.StartedAt.Format(time.RFC3339))
		}
	case "stop":
		stopCmd(os.Args[2:])
	default:
		usage()
		os.Exit(2)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: publish <login [--server host:port]|http <port> [--subdomain name] [--host-header rewrite]|status|stop [port]|config|logout|version>")
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "error:", err)
	os.Exit(1)
}

// configCmd: `publish config show | server <host:port> | tls on|off` (used by the installer scripts).
func configCmd(args []string) {
	usage := func() { fatal(fmt.Errorf("usage: publish config show | server <host:port> | tls on|off")) }
	if len(args) == 0 {
		usage()
	}
	if err := os.MkdirAll(confDir(), 0o700); err != nil {
		fatal(err)
	}
	switch args[0] {
	case "show":
		fmt.Println("server:", savedServer())
		fmt.Println("tls:   ", !savedNoTLS())
		fmt.Println("login: ", loadToken() != "")
	case "server":
		if len(args) != 2 || strings.TrimSpace(args[1]) == "" {
			usage()
		}
		if err := os.WriteFile(serverPath(), []byte(strings.TrimSpace(args[1])+"\n"), 0o600); err != nil {
			fatal(err)
		}
		fmt.Println("Server set to", savedServer())
	case "tls":
		if len(args) != 2 {
			usage()
		}
		switch args[1] {
		case "on":
			if err := os.Remove(noTLSPath()); err != nil && !os.IsNotExist(err) {
				fatal(err)
			}
			fmt.Println("TLS on")
		case "off":
			if err := os.WriteFile(noTLSPath(), []byte("1\n"), 0o600); err != nil {
				fatal(err)
			}
			fmt.Println("TLS off (local development only)")
		default:
			usage()
		}
	default:
		usage()
	}
}

func stopCmd(args []string) {
	sts := client.ListStates(confDir())
	n := 0
	for _, s := range sts {
		if len(args) == 1 && strconv.Itoa(s.LocalPort) != args[0] {
			continue
		}
		if err := client.Stop(s.PID); err == nil {
			fmt.Printf("Stopped tunnel for port %d (pid %d)\n", s.LocalPort, s.PID)
			n++
		}
	}
	if n == 0 {
		fmt.Println("No matching tunnels")
	}
}

func login(args []string) {
	fs := flag.NewFlagSet("login", flag.ExitOnError)
	srv := fs.String("server", "", "tunnel server host:port to remember (default: built-in)")
	_ = fs.Parse(args)
	tok := os.Getenv("PUBLISH_TOKEN")
	if tok == "" {
		fmt.Fprint(os.Stderr, "Enter auth token: ")
		line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
		tok = strings.TrimSpace(line)
	}
	if tok == "" {
		fatal(fmt.Errorf("empty token"))
	}
	if err := os.MkdirAll(confDir(), 0o700); err != nil {
		fatal(err)
	}
	if err := os.WriteFile(credPath(), []byte(tok+"\n"), 0o600); err != nil {
		fatal(err)
	}
	if *srv != "" {
		if err := os.WriteFile(serverPath(), []byte(*srv+"\n"), 0o600); err != nil {
			fatal(err)
		}
	}
	fmt.Println("Token saved. Server:", savedServer())
}

func httpCmd(args []string) {
	fs := flag.NewFlagSet("http", flag.ExitOnError)
	server := fs.String("server", envOr("PUBLISH_SERVER", savedServer()), "tunnel server host:port")
	noTLS := fs.Bool("no-tls", os.Getenv("PUBLISH_NO_TLS") == "1" || savedNoTLS(), "connect without TLS (local development only)")
	caFile := fs.String("ca-file", os.Getenv("PUBLISH_CA_FILE"), "extra CA certificate (PEM) to trust, for dev certs")
	sub := fs.String("subdomain", "", "request a specific subdomain")
	hostHeader := fs.String("host-header", "", "Host header sent to your app: `rewrite` (localhost:<port>) or a custom value")
	inspectAddr := fs.String("inspect-addr", envOr("PUBLISH_INSPECT_ADDR", "127.0.0.1:4040"), "local web inspector address (`off` to disable)")
	// allow `http 8000 --flag` as well as `http --flag 8000`
	var pos []string
	rest := args
	for len(rest) > 0 {
		_ = fs.Parse(rest)
		if fs.NArg() == 0 {
			break
		}
		pos = append(pos, fs.Arg(0))
		rest = fs.Args()[1:]
	}
	if len(pos) != 1 {
		fatal(fmt.Errorf("usage: publish http <port>"))
	}
	port, err := strconv.Atoi(pos[0])
	if err != nil || port < 1 || port > 65535 {
		fatal(fmt.Errorf("invalid port %q", pos[0]))
	}
	tok := loadToken()
	if tok == "" {
		fatal(fmt.Errorf("not logged in: run `publish login`"))
	}
	var tc *tls.Config
	if !*noTLS {
		tc = &tls.Config{MinVersion: tls.VersionTLS12}
		if *caFile != "" {
			tc.RootCAs = loadCA(*caFile)
		}
	} else {
		fmt.Fprintln(os.Stderr, "WARNING: TLS disabled; use only for local development")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var hinted atomic.Bool
	st := client.State{PID: os.Getpid(), LocalPort: port, Status: "connecting", StartedAt: time.Now()}
	save := func() { _ = client.WriteState(confDir(), st) }
	save()
	defer client.RemoveState(confDir(), st.PID)

	var routeMu sync.RWMutex
	routeInfo := inspector.RouteInfo{
		Kind:   "tunnel",
		Target: fmt.Sprintf("http://127.0.0.1:%d", port),
		Status: "connecting",
	}
	opts := client.Options{
		ServerAddr: *server, Token: tok, LocalPort: port, TLS: tc, Version: version, RequestedSubdomain: *sub, HostHeader: *hostHeader,
	}
	var inspectURL string
	if *inspectAddr != "" && !strings.EqualFold(*inspectAddr, "off") {
		store := inspector.NewMemoryStore()
		opts.Inspector = store
		if bound, ierr := client.StartInspector(ctx, *inspectAddr, &opts, func() inspector.RouteInfo {
			routeMu.RLock()
			defer routeMu.RUnlock()
			return routeInfo
		}, store); ierr == nil {
			inspectURL = "http://" + bound + "/inspect/http"
		} else {
			fmt.Fprintf(os.Stderr, "Inspector disabled: %v\n", ierr)
		}
	}

	opts.OnConnect = func(reg protocol.Registered) {
		st.URL, st.Status = reg.URL, "online"
		save()
		routeMu.Lock()
		routeInfo.UUID = reg.TunnelID
		routeInfo.Subdomain = reg.Subdomain
		routeInfo.PublicURL = reg.URL
		routeInfo.Status = "online"
		routeMu.Unlock()
		fmt.Println("Tunnel connected")
		fmt.Printf("Forwarding %s -> http://localhost:%d\n", reg.URL, port)
		if inspectURL != "" {
			fmt.Printf("Inspector  %s\n", inspectURL)
		}
	}
	opts.OnStatus = func(s string) {
		if strings.HasPrefix(s, "reconnecting") {
			st.Status = "reconnecting"
			save()
			routeMu.Lock()
			routeInfo.Status = "reconnecting"
			routeMu.Unlock()
			fmt.Println(s)
		}
	}
	opts.OnRequest = func(m, p string, status int, d time.Duration) {
		fmt.Printf("%s %-6s %s %d (%s)\n", time.Now().Format("15:04:05"), m, p, status, d.Round(time.Millisecond))
		if (status == 400 || status == 403) && *hostHeader == "" && hinted.CompareAndSwap(false, true) {
			fmt.Printf("Tip: if your app says \"Invalid host header\", run: publish http %d --host-header rewrite\n", port)
		}
	}

	err = client.RunForever(ctx, opts)
	if err != nil {
		fatal(err)
	}
	fmt.Println("Tunnel closed")
}

func envOr(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
