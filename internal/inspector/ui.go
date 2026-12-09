package inspector

import (
	"bytes"
	"encoding/json"
	"html/template"
	"net/http"
)

type PageBoot struct {
	Mode       string `json:"mode"`
	APIBase    string `json:"api_base"`
	Title      string `json:"title"`
	Subdomain  string `json:"subdomain"`
	PublicURL  string `json:"public_url"`
	Target     string `json:"target"`
	Status     string `json:"status"`
	RouteUUID  string `json:"route_uuid"`
}

var pageTmpl = template.Must(template.New("inspector").Parse(inspectorHTML))

func RenderPage(w http.ResponseWriter, boot PageBoot) {
	raw, _ := json.Marshal(boot)
	var buf bytes.Buffer
	if err := pageTmpl.Execute(&buf, struct {
		BootJSON template.JS
		Title    string
	}{
		BootJSON: template.JS(raw),
		Title:    boot.Title,
	}); err != nil {
		http.Error(w, "render error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(buf.Bytes())
}

const inspectorHTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{{.Title}} · Publish Inspector</title>
<style>
  :root {
    --bg: #f8fafc; --card: #ffffff; --muted: #f1f5f9; --border: #e2e8f0;
    --fg: #0f172a; --muted-fg: #64748b; --primary: #2563eb; --primary-fg: #ffffff;
    --ok-bg: #dcfce7; --ok-fg: #166534; --warn-bg: #fef3c7; --warn-fg: #92400e;
    --err-bg: #fee2e2; --err-fg: #991b1b; --info-bg: #dbeafe; --info-fg: #1e40af;
    --hover: #eff6ff;
  }
  html.dark {
    --bg: #090d16; --card: #111827; --muted: #1e293b; --border: #1f2937;
    --fg: #f8fafc; --muted-fg: #94a3b8; --primary: #3b82f6; --primary-fg: #ffffff;
    --ok-bg: rgba(34,197,94,.15); --ok-fg: #4ade80;
    --warn-bg: rgba(245,158,11,.15); --warn-fg: #fbbf24;
    --err-bg: rgba(239,68,68,.15); --err-fg: #f87171;
    --info-bg: rgba(59,130,246,.15); --info-fg: #60a5fa;
    --hover: rgba(59,130,246,.12);
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--fg); }
  code, pre, .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  .header { position: sticky; top: 0; z-index: 20; background: var(--card); border-bottom: 1px solid var(--border); padding: 10px 20px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 16px; }
  .badge { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; background: var(--muted); color: var(--fg); }
  .badge.ok { background: var(--ok-bg); color: var(--ok-fg); }
  .badge.info { background: var(--info-bg); color: var(--info-fg); }
  .badge.warn { background: var(--warn-bg); color: var(--warn-fg); }
  .badge.err { background: var(--err-bg); color: var(--err-fg); }
  .meta-line { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12px; color: var(--muted-fg); }
  .meta-line a { color: var(--primary); text-decoration: none; font-weight: 600; }
  .meta-line a:hover { text-decoration: underline; }
  .right-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .btn { cursor: pointer; border: 1px solid var(--border); background: var(--card); color: var(--fg); font-size: 13px; font-weight: 600; border-radius: 8px; padding: 6px 12px; display: inline-flex; align-items: center; gap: 6px; }
  .btn:hover { background: var(--muted); }
  .btn.primary { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }
  .btn.primary:hover { filter: brightness(1.08); }
  .btn:disabled { opacity: .55; cursor: not-allowed; }
  .wrap { max-width: 1360px; margin: 0 auto; padding: 16px 20px 28px; display: grid; gap: 14px; }
  .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
  .stat-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; }
  .stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted-fg); font-weight: 600; }
  .stat-val { font-size: 20px; font-weight: 700; margin-top: 4px; }
  .stat-sub { font-size: 11px; color: var(--muted-fg); margin-top: 2px; }
  .inspector-shell { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--border); }
  .search { flex: 1; min-width: 220px; height: 34px; border: 1px solid var(--border); border-radius: 8px; padding: 0 10px; background: var(--bg); color: var(--fg); font-size: 13px; }
  .split { display: grid; grid-template-columns: minmax(290px, 40%) 1fr; min-height: 520px; }
  @media (max-width: 860px) { .split { grid-template-columns: 1fr; } }
  .req-list { border-right: 1px solid var(--border); overflow-y: auto; max-height: 68vh; }
  .req-list-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-bottom: 1px solid var(--border); font-size: 13px; font-weight: 600; color: var(--muted-fg); }
  .req-row { cursor: pointer; display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--border); font-size: 13px; }
  .req-row:hover { background: var(--muted); }
  .req-row.active { background: var(--hover); border-left: 3px solid var(--primary); padding-left: 11px; }
  .req-path { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .detail { padding: 16px 18px; overflow-y: auto; max-height: 68vh; display: grid; gap: 16px; align-content: start; }
  .detail-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--muted-fg); }
  .section { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
  .section-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px; background: var(--muted); border-bottom: 1px solid var(--border); }
  .tabs { display: flex; gap: 4px; }
  .tab { cursor: pointer; border: 0; background: transparent; color: var(--muted-fg); font-size: 12px; font-weight: 600; padding: 5px 10px; border-radius: 6px; }
  .tab.active { background: var(--card); color: var(--fg); box-shadow: 0 1px 2px rgba(0,0,0,.08); }
  .section-body { padding: 12px 14px; font-size: 12.5px; overflow-x: auto; }
  pre { margin: 0; white-space: pre-wrap; word-break: break-word; font-size: 12px; line-height: 1.5; }
  table.kv { width: 100%; border-collapse: collapse; font-size: 12px; }
  table.kv td { padding: 5px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
  table.kv td:first-child { width: 200px; font-weight: 600; color: var(--muted-fg); word-break: break-word; }
  .empty { padding: 48px 20px; text-align: center; color: var(--muted-fg); font-size: 13px; }
</style>
</head>
<body>
<header class="header">
  <div class="brand">
    <svg width="24" height="24" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <rect width="36" height="36" rx="10" fill="#2563eb"/>
      <path d="M10 18h16M18 10l8 8-8 8" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <span>Publish</span>
    <span id="status-badge" class="badge ok">online</span>
  </div>
  <div class="meta-line">
    <span>Route: <a id="public-url" href="#" target="_blank" rel="noopener noreferrer">—</a></span>
    <span>Target: <code id="target-url">—</code></span>
    <span class="badge">Retention: latest 10 every 1m · clears on close</span>
  </div>
  <div class="right-actions">
    <button id="theme-btn" class="btn" type="button">Theme</button>
  </div>
</header>

<main class="wrap">
  <section class="stats-grid">
    <div class="stat-card">
      <div class="stat-label">Requests</div>
      <div id="stat-requests" class="stat-val">0</div>
      <div id="stat-codes" class="stat-sub">2xx: 0 · 3xx: 0 · 4xx: 0 · 5xx: 0</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Traffic In</div>
      <div id="stat-in" class="stat-val">0 B</div>
      <div class="stat-sub">Request payloads</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Traffic Out</div>
      <div id="stat-out" class="stat-val">0 B</div>
      <div class="stat-sub">Response payloads</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Buffered Logs</div>
      <div id="stat-buffered" class="stat-val">0</div>
      <div id="stat-last" class="stat-sub">Waiting for traffic</div>
    </div>
  </section>

  <section class="inspector-shell">
    <div class="toolbar">
      <input id="filter-input" class="search" type="search" placeholder="Filter by method, path, or status..." />
      <button id="pause-btn" class="btn" type="button">Auto-refresh: ON</button>
      <button id="clear-btn" class="btn" type="button">Clear Requests</button>
    </div>
    <div class="split">
      <div class="req-list">
        <div class="req-list-head">
          <span>All Requests</span>
          <span id="visible-count">0</span>
        </div>
        <div id="req-items"></div>
      </div>
      <div id="detail-pane" class="detail">
        <div class="empty">Select a request on the left to inspect headers, body, and replay it.</div>
      </div>
    </div>
  </section>
</main>

<script>
const BOOT = {{.BootJSON}};
const htmlEl = document.documentElement;
if (localStorage.getItem("publish-inspector-theme") === "dark" ||
    (!localStorage.getItem("publish-inspector-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
  htmlEl.classList.add("dark");
}
document.getElementById("theme-btn").onclick = () => {
  htmlEl.classList.toggle("dark");
  localStorage.setItem("publish-inspector-theme", htmlEl.classList.contains("dark") ? "dark" : "light");
};

let state = { entries: [], stats: {}, route: null, selectedId: null, reqTab: "summary", resTab: "summary", paused: false, filter: "" };

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]));
}
function fmtBytes(n) {
  n = Number(n || 0);
  if (n < 1024) return n + " B";
  const u = ["KB","MB","GB"];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(1) + " " + u[i];
}
function relTime(iso) {
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 5) return "just now";
  if (sec < 60) return sec + "s ago";
  if (sec < 3600) return Math.floor(sec / 60) + "m ago";
  return Math.floor(sec / 3600) + "h ago";
}
function statusBadgeClass(code) {
  if (code >= 500) return "err";
  if (code >= 400) return "warn";
  if (code >= 300) return "info";
  return "ok";
}
function decodeB64Bytes(b64) {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function decodeText(b64) {
  if (!b64) return "";
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(decodeB64Bytes(b64));
  } catch { return ""; }
}
function isBinaryBytes(bytes) {
  if (!bytes || !bytes.length) return false;
  const sample = bytes.slice(0, 512);
  let ctrl = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0) return true;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) ctrl++;
  }
  return (ctrl / sample.length) > 0.1;
}
function toHexDump(b64) {
  const bytes = decodeB64Bytes(b64);
  if (!bytes.length) return "(empty body)";
  const lines = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const slice = bytes.slice(i, i + 16);
    const hex = Array.from(slice).map(b => b.toString(16).padStart(2, "0")).join(" ");
    const ascii = Array.from(slice).map(b => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
    lines.push(i.toString(16).padStart(6, "0") + "  " + hex.padEnd(47, " ") + "  " + ascii);
  }
  return lines.join("\n");
}
function formatPayload(b64, tab, startLine, headers, truncated, totalSize) {
  if (tab === "headers") {
    const keys = Object.keys(headers || {}).sort();
    if (!keys.length) return '<div class="stat-sub">No headers captured</div>';
    return '<table class="kv">' + keys.map(k =>
      '<tr><td>' + esc(k) + '</td><td class="mono">' + esc((headers[k] || []).join(", ")) + '</td></tr>'
    ).join("") + '</table>';
  }
  const bytes = decodeB64Bytes(b64);
  const binary = isBinaryBytes(bytes);
  const text = binary ? "" : decodeText(b64);
  if (tab === "raw") {
    const hdrText = Object.keys(headers || {}).map(k => k + ": " + (headers[k] || []).join(", ")).join("\n");
    const rawBody = binary ? "[Binary payload " + fmtBytes(totalSize) + " — switch to Binary tab]" : text;
    return '<pre>' + esc(startLine + "\n" + hdrText + (rawBody ? "\n\n" + rawBody : "")) + '</pre>';
  }
  if (tab === "binary") {
    return '<pre>' + esc(toHexDump(b64)) + '</pre>';
  }
  const loc = headers && (headers.Location || headers.location);
  const ct = headers && (headers["Content-Type"] || headers["content-type"]);
  const ce = headers && (headers["Content-Encoding"] || headers["content-encoding"]);
  const truncNote = truncated ? '<div class="stat-sub" style="margin-bottom:6px">Showing first 64 KB of ' + fmtBytes(totalSize) + '</div>' : '';
  const locLine = loc && loc.length ? '<div class="stat-sub" style="margin-bottom:6px">Location: <code>' + esc(loc[0]) + '</code></div>' : '';
  if (binary) {
    const details = [ct && ct[0], ce && ("encoding: " + ce[0]), fmtBytes(totalSize)].filter(Boolean).join(" · ");
    return truncNote + locLine + '<div class="stat-sub">Binary or encoded payload (' + esc(details) + '). Switch to the <strong>Binary</strong> tab to inspect raw bytes.</div>';
  }
  let bodyPreview = text;
  try {
    if (text.trim().startsWith("{") || text.trim().startsWith("[")) {
      bodyPreview = JSON.stringify(JSON.parse(text), null, 2);
    }
  } catch {}
  return truncNote + locLine + '<pre>' + esc(bodyPreview || "(empty body)") + '</pre>';
}

function apiUrl(suffix) {
  const sep = suffix.includes("?") ? "&" : "?";
  const q = new URLSearchParams(window.location.search).get("token");
  return BOOT.api_base + suffix + (q ? sep + "token=" + encodeURIComponent(q) : "");
}

async function fetchData() {
  try {
    const r = await fetch(apiUrl("/requests"));
    if (!r.ok) return;
    const data = await r.json();
    state.entries = data.requests || [];
    state.stats = data.stats || {};
    state.route = data.route || null;
    if (!state.selectedId && state.entries.length) {
      state.selectedId = state.entries[0].id;
    } else if (state.selectedId && !state.entries.some(e => e.id === state.selectedId)) {
      state.selectedId = state.entries.length ? state.entries[0].id : null;
    }
    render();
  } catch {}
}

function render() {
  const r = state.route || BOOT;
  const pubEl = document.getElementById("public-url");
  pubEl.textContent = r.public_url || "-";
  pubEl.href = r.public_url || "#";
  document.getElementById("target-url").textContent = r.target || "-";
  document.getElementById("status-badge").textContent = r.status || "online";

  const st = state.stats || {};
  document.getElementById("stat-requests").textContent = String(st.requests || 0);
  document.getElementById("stat-codes").textContent =
    "2xx: " + (st.status_2xx||0) + " · 3xx: " + (st.status_3xx||0) + " · 4xx: " + (st.status_4xx||0) + " · 5xx: " + (st.status_5xx||0);
  document.getElementById("stat-in").textContent = fmtBytes(st.bytes_in);
  document.getElementById("stat-out").textContent = fmtBytes(st.bytes_out);
  document.getElementById("stat-buffered").textContent = String(state.entries.length);
  document.getElementById("stat-last").textContent = st.last_request_at
    ? "Last hit " + relTime(new Date(st.last_request_at * 1000).toISOString())
    : "Waiting for traffic";

  const term = state.filter.trim().toLowerCase();
  const filtered = state.entries.filter(e =>
    !term ||
    e.method.toLowerCase().includes(term) ||
    e.path.toLowerCase().includes(term) ||
    String(e.status).includes(term)
  );
  document.getElementById("visible-count").textContent = String(filtered.length);

  const listEl = document.getElementById("req-items");
  if (!filtered.length) {
    listEl.innerHTML = '<div class="empty">No matching requests captured yet.</div>';
  } else {
    listEl.innerHTML = filtered.map(e => {
      const cls = statusBadgeClass(e.status);
      const act = e.id === state.selectedId ? " active" : "";
      return '<div class="req-row' + act + '" data-id="' + esc(e.id) + '">' +
        '<div class="req-path mono">' + esc(e.method) + ' ' + esc(e.path) + '</div>' +
        '<span class="badge ' + cls + '">' + esc(e.status) + '</span>' +
        '<span class="mono" style="font-size:12px;color:var(--muted-fg)">' + Number(e.duration_ms || 0).toFixed(2) + 'ms</span>' +
      '</div>';
    }).join("");
    listEl.querySelectorAll(".req-row").forEach(el => {
      el.onclick = () => { state.selectedId = el.getAttribute("data-id"); render(); };
    });
  }

  const pane = document.getElementById("detail-pane");
  const cur = state.entries.find(e => e.id === state.selectedId);
  if (!cur) {
    pane.innerHTML = '<div class="empty">Select a request on the left to inspect headers, body, and replay it.</div>';
    return;
  }

  const tabsHtml = (group, active) => ["summary","headers","raw","binary"].map(t =>
    '<button type="button" class="tab' + (active === t ? ' active' : '') + '" data-group="' + group + '" data-tab="' + t + '">' +
    t.charAt(0).toUpperCase() + t.slice(1) + '</button>'
  ).join("");

  pane.innerHTML =
    '<div class="detail-top">' +
      '<div>' + esc(relTime(cur.timestamp)) + ' · Duration <strong>' + Number(cur.duration_ms||0).toFixed(2) + 'ms</strong> · IP <code>' + esc(cur.client_ip || "-") + '</code></div>' +
      '<button id="replay-btn" class="btn primary" type="button">Replay</button>' +
    '</div>' +
    '<div class="section">' +
      '<div class="section-head">' +
        '<strong class="mono">' + esc(cur.method) + ' ' + esc(cur.path) + '</strong>' +
        '<div class="tabs">' + tabsHtml("req", state.reqTab) + '</div>' +
      '</div>' +
      '<div class="section-body">' +
        formatPayload(cur.request_body, state.reqTab, cur.method + " " + cur.path + " " + (cur.protocol || "HTTP/1.1"), cur.request_headers, cur.request_truncated, cur.request_size) +
      '</div>' +
    '</div>' +
    '<div class="section">' +
      '<div class="section-head">' +
        '<div><span class="badge ' + statusBadgeClass(cur.status) + '">' + esc(cur.status_text || cur.status) + '</span> <span class="stat-sub">' + fmtBytes(cur.response_size) + '</span></div>' +
        '<div class="tabs">' + tabsHtml("res", state.resTab) + '</div>' +
      '</div>' +
      '<div class="section-body">' +
        formatPayload(cur.response_body, state.resTab, (cur.protocol || "HTTP/1.1") + " " + (cur.status_text || cur.status), cur.response_headers, cur.response_truncated, cur.response_size) +
      '</div>' +
    '</div>';

  pane.querySelectorAll(".tab").forEach(btn => {
    btn.onclick = () => {
      const g = btn.getAttribute("data-group");
      const tab = btn.getAttribute("data-tab");
      if (g === "req") state.reqTab = tab; else state.resTab = tab;
      render();
    };
  });

  document.getElementById("replay-btn").onclick = async () => {
    const btn = document.getElementById("replay-btn");
    btn.disabled = true;
    btn.textContent = "Replaying...";
    try {
      const r = await fetch(apiUrl("/replay/" + encodeURIComponent(cur.id)), { method: "POST" });
      if (r.ok) {
        const res = await r.json();
        if (res.entry && res.entry.id) state.selectedId = res.entry.id;
        await fetchData();
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Replay";
    }
  };
}

document.getElementById("filter-input").oninput = (ev) => { state.filter = ev.target.value; render(); };
document.getElementById("pause-btn").onclick = () => {
  state.paused = !state.paused;
  document.getElementById("pause-btn").textContent = "Auto-refresh: " + (state.paused ? "OFF" : "ON");
};
document.getElementById("clear-btn").onclick = async () => {
  await fetch(apiUrl("/clear"), { method: "POST" });
  state.selectedId = null;
  await fetchData();
};

fetchData();
setInterval(() => { if (!state.paused) fetchData(); }, 2500);
</script>
</body>
</html>`
