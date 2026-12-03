/* app.js — Dashboard controller. Plain JS, no libraries. */

/* ── Persistent state across refreshes ───────────────────────────────────── */
const state = {
  paused: false,
  activeTab: "live",

  /* Raw CSV text cache — only re-render if text changed. */
  csvCache: { live: null, events: null, alerts: null, system: null },

  /* Parsed rows from each CSV. */
  liveRows: [], eventsRows: [], alertRows: [], systemRows: [],

  /* Live tab. */
  liveScope:   "user",   /* user | system | kernel | all */
  liveView:    "flat",   /* flat | tree */
  liveSortKey: "cpu_percent",
  liveSortDir: "desc",
  liveSearch:  "",
  liveCollapsed: new Set(),
  currentUser: null,

  /* Events tab. */
  evView:        "lifecycle", /* lifecycle | raw */
  evScope:       "user",
  evType:        "",
  evName:        "",
  evPid:         "",
  evTimeRange:   "5min",
  evWatchedOnly: false,
  evShownCount:  300,
  evGroupExpanded: new Set(),
  pendingEvCount: 0,
  lastEvTs: "",

  /* Alerts tab. */
  alertCategoryFilter: "",
  lastReadTs: localStorage.getItem("pal_last_read_ts") || "",
  readAlertKeys: new Set(JSON.parse(localStorage.getItem("pal_read_keys") || "[]")),
  seenCriticalTs: new Set(JSON.parse(localStorage.getItem("pal_seen_crit") || "[]")),
  pendingAlertCount: 0,
  lastAlertTs: "",
  unreadCount: 0,
  modalLastFocus: null,
  modalAlert: null,

  /* Performance tab. */
  perfRange: "5min", /* 1min | 5min | 10min | all */
};

/* ── Helper: parse YYYY-MM-DD HH:MM:SS to ms since epoch ─────────────────── */
function parseTsMs(ts) {
  if (!ts) return 0;
  return new Date(ts.replace(" ", "T")).getTime();
}

/* ── Relative age string (e.g. "2m ago") ─────────────────────────────────── */
function relAge(ts) {
  const ms = parseTsMs(ts);
  if (!ms) return "";
  const diff = Math.floor((Date.now() - ms) / 1000);
  if (diff < 60)    return `${diff}s ago`;
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

/* ── Format seconds as human duration ────────────────────────────────────── */
function fmtDuration(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  if (sec < 60)    return `${sec}s`;
  if (sec < 3600)  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}

/* ── Escape HTML ──────────────────────────────────────────────────────────── */
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ── State badge using PAL.stateWord, PAL.stateTone, PAL.stateHelp ───────── */
function stateBadge(code) {
  const word = PAL.stateWord(code);
  const tone = PAL.stateTone(code);
  const help = PAL.stateHelp(code);
  return `<span class="pal-badge tone-${tone}" title="${esc(help)}">${esc(word)}</span>`;
}

/* ── Workload badge using .pal-badge ─────────────────────────────────────── */
function workloadBadge(w) {
  if (!w || w === "-") return "";
  const map   = { CPU_BOUND: "crit", IO_BOUND: "rose", ACTIVE: "accent", IDLE: "idle" };
  const label = { CPU_BOUND: "CPU",  IO_BOUND: "I/O",  ACTIVE: "Active", IDLE: "Idle" };
  return `<span class="pal-badge tone-${map[w] || "idle"}">${label[w] || esc(w)}</span>`;
}

/* ── Severity badge using .pal-badge ─────────────────────────────────────── */
function severityBadge(sev) {
  const map = { CRITICAL: "crit", WARNING: "rose", INFO: "info" };
  return `<span class="pal-badge tone-${map[sev] || "idle"}">${esc(sev)}</span>`;
}

/* ── Event badge using .pal-badge ────────────────────────────────────────── */
function eventBadge(ev) {
  const map = { STARTED: "ok", TERMINATED: "idle", STATE_CHANGED: "rose" };
  const lbl = { STARTED: "STARTED", TERMINATED: "ENDED", STATE_CHANGED: "STATE" };
  return `<span class="pal-badge tone-${map[ev] || "idle"}">${lbl[ev] || esc(ev)}</span>`;
}

/* ── Inner HTML for the App cell (title bold + raw grey) ─────────────────── */
function appCellInner(raw, pid) {
  const { title } = friendlyName(raw, pid);
  if (title !== raw) {
    return `<span class="app-title">${esc(title)}</span> <span class="app-raw">${esc(raw)}</span>`;
  }
  return `<span class="app-title">${esc(raw)}</span>`;
}

/* ── Parse a CSV text into an array of arrays (skipping header + bad lines) */
function parseCsv(text, expectedCols) {
  const lines = text.split("\n");
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    const cols = l.split(",");
    if (expectedCols && cols.length < expectedCols) continue;
    out.push(cols);
  }
  return out;
}

/* ── Map CSV rows to objects ─────────────────────────────────────────────── */
function liveRowToObj(c) {
  return {
    pid:         c[0],
    ppid:        c[1],
    name:        c[2],
    user:        c[3],
    state:       c[4],
    cpu_percent: parseFloat(c[5]) || 0,
    rss_kb:      parseInt(c[6], 10) || 0,
    threads:     parseInt(c[7], 10) || 0,
    priority:    c[8],
    nice:        c[9],
    start_time:  c[10],
    kind:        c[11] || "USER",
    workload:    c[12] || "-",
    io_read:     parseFloat(c[13]) || 0,
    io_write:    parseFloat(c[14]) || 0,
  };
}

function evRowToObj(c) {
  return {
    timestamp:    c[0],
    event:        c[1],
    pid:          c[2],
    ppid:         c[3],
    name:         c[4],
    state:        c[5],
    old_state:    c[6],
    user:         c[7],
    kind:         c[8] || "USER",
    threads:      c[9],
    rss_kb:       c[10],
    start_time:   c[11],
    lifetime_sec: c[12],
    watched:      c[13] || "0",
  };
}

function alertRowToObj(c) {
  return {
    timestamp: c[0],
    severity:  c[1],
    category:  c[2],
    pid:       c[3],
    name:      c[4],
    count:     c[5],
    message:   c[6],
  };
}

function sysRowToObj(c) {
  const numOrNeg = v => (v === "-1" ? -1 : (parseFloat(v) || 0));
  return {
    timestamp:     c[0],
    cpu_percent:   parseFloat(c[1])  || 0,
    mem_total_mb:  parseFloat(c[2])  || 1,
    mem_used_mb:   parseFloat(c[3])  || 0,
    mem_avail_mb:  parseFloat(c[4])  || 0,
    cached_mb:     parseFloat(c[5])  || 0,
    swap_total_mb: parseFloat(c[6])  || 0,
    swap_used_mb:  parseFloat(c[7])  || 0,
    load1:         parseFloat(c[8])  || 0,
    psi_cpu:       numOrNeg(c[9]),
    psi_mem:       numOrNeg(c[10]),
    psi_mem_full:  numOrNeg(c[11]),
    psi_io:        numOrNeg(c[12]),
    procs:         parseInt(c[13], 10) || 0,
    running:       parseInt(c[14], 10) || 0,
    sleeping:      parseInt(c[15], 10) || 0,
    zombies:       parseInt(c[16], 10) || 0,
    threads:       parseInt(c[17], 10) || 0,
  };
}

/* ── Detect "My Processes" current user from live rows ───────────────────── */
function detectCurrentUser(rows) {
  const loggerRow = rows.find(r => r.name === "logger");
  if (loggerRow) return loggerRow.user;
  const freq = {};
  for (const r of rows) {
    if (r.kind === "USER" && r.user) freq[r.user] = (freq[r.user] || 0) + 1;
  }
  let best = null, bestN = 0;
  for (const [u, n] of Object.entries(freq)) {
    if (n > bestN) { bestN = n; best = u; }
  }
  return best;
}

/* ── Scope filters ────────────────────────────────────────────────────────── */
function scopeFilter(rows, scope) {
  if (scope === "all")    return rows;
  if (scope === "kernel") return rows.filter(r => r.kind === "KERNEL");
  if (scope === "system") return rows.filter(r => r.kind === "SYSTEM");
  return rows.filter(r => r.kind === "USER" && r.user === state.currentUser);
}

function evScopeFilter(rows, scope) {
  if (scope === "all")    return rows;
  if (scope === "kernel") return rows.filter(r => r.kind === "KERNEL");
  if (scope === "system") return rows.filter(r => r.kind === "SYSTEM");
  return rows.filter(r => r.kind === "USER" && r.user === state.currentUser);
}

/* ── Time range filter ───────────────────────────────────────────────────── */
function timeRangeFilter(rows, range) {
  if (range === "all") return rows;
  const now = Date.now();
  if (range === "today") {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    const startMs = d.getTime();
    return rows.filter(r => parseTsMs(r.timestamp) >= startMs);
  }
  const cutMs = range === "1min" ? 60e3
              : range === "5min" ? 5 * 60e3
              : range === "10min" ? 10 * 60e3
              : 3600e3;
  return rows.filter(r => (now - parseTsMs(r.timestamp)) <= cutMs);
}

/* ── Notice helper ────────────────────────────────────────────────────────── */
function setNotice(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  if (msg) { el.textContent = msg; el.classList.remove("hidden"); }
  else     { el.textContent = "";  el.classList.add("hidden"); }
}

/* ── New-items banner ─────────────────────────────────────────────────────── */
function showNewBar(barId, count, unit, onShow) {
  const bar = document.getElementById(barId);
  if (!bar) return;
  if (count <= 0) { bar.classList.add("hidden"); return; }
  bar.classList.remove("hidden");
  bar.textContent = `${count} new ${unit} — click to show`;
  bar.onclick = () => {
    bar.classList.add("hidden");
    if (onShow) onShow();
  };
}

/* ── Clock & status dot ──────────────────────────────────────────────────── */
function updateClock() {
  const el = document.getElementById("last-updated");
  if (el) el.textContent = `Last updated: ${new Date().toLocaleTimeString()}`;
}

function updateStatusDot(alive) {
  const dot  = document.getElementById("status-dot");
  const text = document.getElementById("status-text");
  if (!dot || !text) return;
  if (alive) {
    dot.className  = "status-dot dot-green";
    text.textContent = "Logger is running";
  } else {
    dot.className  = "status-dot dot-red";
    text.textContent = "Logger is not running";
  }
}

/* ── Alert read helpers ──────────────────────────────────────────────────── */
function alertKey(a) {
  return `${a.timestamp}|${a.category}|${a.pid}|${a.name}`;
}

function isAlertUnread(a) {
  if (state.lastReadTs && a.timestamp <= state.lastReadTs) return false;
  return !state.readAlertKeys.has(alertKey(a));
}

function updateUnreadBadge() {
  const unread = state.alertRows.filter(
    a => (a.severity === "WARNING" || a.severity === "CRITICAL") && isAlertUnread(a)
  ).length;
  state.unreadCount = unread;
  const badge = document.getElementById("unread-badge");
  if (!badge) return;
  if (unread > 0) { badge.textContent = unread > 99 ? "99+" : String(unread); badge.classList.remove("hidden"); }
  else            { badge.classList.add("hidden"); }
}

/* ── Toast for CRITICAL alerts ────────────────────────────────────────────── */
function showToast(msg) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = "CRITICAL: " + msg;
  container.appendChild(t);
  setTimeout(() => { t.remove(); }, 4000);
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* FETCH FUNCTIONS                                                           */
/* ══════════════════════════════════════════════════════════════════════════ */

async function fetchLive() {
  let text, lastMod;
  try {
    const r = await fetch("../logs/live.csv", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    text    = await r.text();
    lastMod = r.headers.get("Last-Modified");
  } catch {
    setNotice("live-notice", "live.csv not found — start the logger to populate data.");
    updateStatusDot(false);
    return;
  }

  const lmMs = lastMod ? new Date(lastMod).getTime() : 0;
  updateStatusDot(lmMs > 0 && (Date.now() - lmMs) < 8000);

  if (text === state.csvCache.live) return;
  state.csvCache.live = text;

  const raw  = parseCsv(text, 15);
  const rows = raw.map(liveRowToObj);

  state.currentUser = detectCurrentUser(rows);
  state.liveRows    = rows;

  setNotice("live-notice", "");
  if (state.activeTab === "live")   renderLive();
  if (state.activeTab === "kernel") renderKernel();
  if (state.activeTab === "perf")   renderPerf();
}

async function fetchEvents() {
  let text;
  try {
    const r = await fetch("../logs/events.csv", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    text = await r.text();
  } catch {
    setNotice("events-notice", "events.csv not found — start the logger to populate data.");
    return;
  }

  if (text === state.csvCache.events) return;
  state.csvCache.events = text;

  const raw = parseCsv(text, 14);
  state.eventsRows = raw.map(evRowToObj);

  const latestTs = state.eventsRows.length ? state.eventsRows[state.eventsRows.length - 1].timestamp : "";
  if (state.lastEvTs && latestTs > state.lastEvTs && state.activeTab !== "events") {
    state.pendingEvCount++;
    showNewBar("events-new-bar", state.pendingEvCount, "events", () => {
      state.pendingEvCount = 0;
      renderEvents();
    });
  }
  state.lastEvTs = latestTs;

  setNotice("events-notice", "");
  if (state.activeTab === "events") renderEvents();
}

async function fetchAlerts() {
  let text;
  try {
    const r = await fetch("../logs/alerts.csv", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    text = await r.text();
  } catch {
    setNotice("alerts-notice", "alerts.csv not found — start the logger to populate data.");
    return;
  }

  if (text === state.csvCache.alerts) return;
  state.csvCache.alerts = text;

  const raw = parseCsv(text, 7);
  state.alertRows = raw.map(alertRowToObj);

  for (const a of state.alertRows) {
    if (a.severity === "CRITICAL" && !state.seenCriticalTs.has(a.timestamp)) {
      state.seenCriticalTs.add(a.timestamp);
      showToast(`${a.category}: ${a.message}`);
    }
  }
  localStorage.setItem("pal_seen_crit", JSON.stringify([...state.seenCriticalTs]));

  updateUnreadBadge();

  const latestTs = state.alertRows.length ? state.alertRows[state.alertRows.length - 1].timestamp : "";
  if (state.lastAlertTs && latestTs > state.lastAlertTs && state.activeTab !== "alerts") {
    state.pendingAlertCount++;
    showNewBar("alerts-new-bar", state.pendingAlertCount, "alerts", () => {
      state.pendingAlertCount = 0;
      renderAlerts();
    });
  }
  state.lastAlertTs = latestTs;

  setNotice("alerts-notice", "");
  if (state.activeTab === "alerts") renderAlerts();
}

async function fetchSystem() {
  let text;
  try {
    const r = await fetch("../logs/system.csv", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    text = await r.text();
  } catch {
    return;
  }

  if (text === state.csvCache.system) return;
  state.csvCache.system = text;

  const raw = parseCsv(text, 18);
  state.systemRows = raw.map(sysRowToObj);

  if (state.activeTab === "perf")   renderPerf();
  if (state.activeTab === "kernel") renderKernel();
}

async function fetchAll() {
  if (state.paused) return;
  await Promise.all([fetchLive(), fetchEvents(), fetchAlerts(), fetchSystem()]);
  updateClock();
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: LIVE PROCESSES                                                    */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderLive() {
  const scoped = scopeFilter(state.liveRows, state.liveScope);

  document.getElementById("scope-count-user").textContent   = scopeFilter(state.liveRows, "user").length;
  document.getElementById("scope-count-system").textContent = scopeFilter(state.liveRows, "system").length;
  document.getElementById("scope-count-kernel").textContent = scopeFilter(state.liveRows, "kernel").length;
  document.getElementById("scope-count-all").textContent    = state.liveRows.length;

  document.getElementById("stat-total").textContent    = scoped.length;
  document.getElementById("stat-running").textContent  = scoped.filter(r => r.state === "R").length;
  document.getElementById("stat-sleeping").textContent = scoped.filter(r => r.state === "S").length;
  document.getElementById("stat-zombies").textContent  = scoped.filter(r => r.state === "Z").length;
  document.getElementById("stat-threads").textContent  = scoped.reduce((s, r) => s + r.threads, 0);

  const q = state.liveSearch.toLowerCase();
  let filtered = q
    ? scoped.filter(r =>
        r.name.toLowerCase().includes(q) ||
        friendlyName(r.name, r.pid).title.toLowerCase().includes(q) ||
        r.user.toLowerCase().includes(q) ||
        r.pid.includes(q)
      )
    : scoped;

  const key = state.liveSortKey;
  const dir = state.liveSortDir === "asc" ? 1 : -1;
  filtered = [...filtered].sort((a, b) => {
    const av = isNaN(a[key]) ? String(a[key] || "") : Number(a[key]);
    const bv = isNaN(b[key]) ? String(b[key] || "") : Number(b[key]);
    if (av < bv) return -dir;
    if (av > bv) return  dir;
    return 0;
  });

  document.querySelectorAll("#live-table th.sortable").forEach(th => {
    const arrow = th.querySelector(".sort-arrow");
    if (th.dataset.sort === key) {
      arrow.textContent = dir === -1 ? "▼" : "▲";
      th.classList.add(dir === -1 ? "sorted-desc" : "sorted-asc");
      th.classList.remove(dir === -1 ? "sorted-asc" : "sorted-desc");
    } else {
      if (arrow) arrow.textContent = "";
      th.classList.remove("sorted-asc", "sorted-desc");
    }
  });

  document.getElementById("live-count").textContent = `${filtered.length} processes`;

  const tbody = document.getElementById("live-tbody");
  const box = tbody.closest(".table-box");
  const scrollTop = box ? box.scrollTop : 0;

  const rows = state.liveView === "tree"
    ? buildTreeRows(filtered, state.liveRows)
    : filtered.map(r => makeLiveRow(r, 0));

  tbody.replaceChildren(...rows);
  if (box) box.scrollTop = scrollTop;
}

function buildTreeRows(scoped, allRows) {
  const inScope = new Set(scoped.map(r => r.pid));
  const children = {};
  const roots = [];
  for (const r of scoped) {
    if (inScope.has(r.ppid)) {
      (children[r.ppid] = children[r.ppid] || []).push(r);
    } else {
      roots.push(r);
    }
  }

  const key = state.liveSortKey;
  const dir = state.liveSortDir === "asc" ? 1 : -1;
  function sortRows(arr) {
    return [...arr].sort((a, b) => {
      const av = isNaN(a[key]) ? String(a[key] || "") : Number(a[key]);
      const bv = isNaN(b[key]) ? String(b[key] || "") : Number(b[key]);
      return av < bv ? -dir : av > bv ? dir : 0;
    });
  }

  const trs = [];
  function walk(r, depth) {
    trs.push(makeLiveRow(r, depth));
    if (state.liveCollapsed.has(r.pid)) return;
    const ch = children[r.pid];
    if (ch) {
      for (const c of sortRows(ch)) walk(c, depth + 1);
    }
  }
  for (const r of sortRows(roots)) walk(r, 0);
  return trs;
}

function makeLiveRow(r, depth) {
  const tr = document.createElement("tr");
  tr.dataset.pid = r.pid;

  const hasChildren = state.liveView === "tree" && state.liveRows.some(c => c.ppid === r.pid);
  const collapsed   = state.liveCollapsed.has(r.pid);
  const toggleHtml  = hasChildren
    ? `<button type="button" class="tree-toggle" data-pid="${esc(r.pid)}" aria-label="Toggle children">${collapsed ? "▶" : "▼"}</button>`
    : (depth > 0 ? '<span class="tree-leaf">└ </span>' : "");

  const indentPx = depth * 16;
  const appHtml  = `<span style="display:inline-flex;align-items:center;gap:4px;">
    <span style="width:${indentPx}px;display:inline-block;flex-shrink:0"></span>
    ${toggleHtml}${appCellInner(r.name, r.pid)}
  </span>`;

  const memMb = (r.rss_kb / 1024).toFixed(1);

  tr.innerHTML = `
    <td class="app-cell">${appHtml}</td>
    <td class="mono">${esc(r.pid)}</td>
    <td class="mono">${esc(r.ppid)}</td>
    <td>${esc(r.user)}</td>
    <td>${stateBadge(r.state)}</td>
    <td>${workloadBadge(r.workload)}</td>
    <td class="mono">${r.cpu_percent.toFixed(1)}</td>
    <td class="mono">${memMb}</td>
    <td class="mono">${r.threads}</td>
    <td class="mono">${esc(r.priority)}</td>
    <td class="mono">${esc(r.nice)}</td>
    <td><span title="${esc(relAge(r.start_time))}">${esc(r.start_time)}</span></td>
  `;

  const tog = tr.querySelector(".tree-toggle");
  if (tog) {
    tog.addEventListener("click", e => {
      e.stopPropagation();
      const pid = e.currentTarget.dataset.pid;
      if (state.liveCollapsed.has(pid)) state.liveCollapsed.delete(pid);
      else state.liveCollapsed.add(pid);
      renderLive();
    });
  }
  return tr;
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: EVENT LOG                                                         */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderEvents() {
  let rows = evScopeFilter(state.eventsRows, state.evScope);
  rows = timeRangeFilter(rows, state.evTimeRange);
  if (state.evWatchedOnly) rows = rows.filter(r => r.watched === "1");
  if (state.evType)        rows = rows.filter(r => r.event === state.evType);
  if (state.evName)        rows = rows.filter(r => {
    const q = state.evName.toLowerCase();
    return r.name.toLowerCase().includes(q) || friendlyName(r.name, r.pid).title.toLowerCase().includes(q);
  });
  if (state.evPid)         rows = rows.filter(r => r.pid === state.evPid);

  rows = [...rows].reverse();

  const count = rows.length;
  document.getElementById("events-count").textContent = `${count} events`;

  const thead = document.getElementById("events-thead");
  const tbody = document.getElementById("events-tbody");
  const box   = tbody.closest(".table-box");
  const scrollTop = box ? box.scrollTop : 0;

  if (state.evView === "lifecycle") {
    renderLifecycle(rows, thead, tbody);
  } else {
    renderRaw(rows, thead, tbody);
  }

  if (box) box.scrollTop = scrollTop;

  const showMoreBar = document.getElementById("events-show-more");
  if (showMoreBar) {
    if (count > state.evShownCount) showMoreBar.classList.remove("hidden");
    else                             showMoreBar.classList.add("hidden");
  }
}

/* Lifecycle view: one row per (pid, start_time), then grouped by
   (friendlyName, ppid, endedSecond) for terminated processes. */
function renderLifecycle(rows, thead, tbody) {
  thead.innerHTML = `<tr>
    <th>App</th><th>PID</th><th>Parent</th><th>User</th><th>Kind</th>
    <th>Started</th><th>Ended</th><th>Lifetime</th><th>Memory</th><th>Status</th>
  </tr>`;

  const byIdentity = {};
  for (const r of rows) {
    const key = `${r.pid}:${r.start_time}`;
    if (!byIdentity[key]) byIdentity[key] = [];
    byIdentity[key].push(r);
  }

  const identities = Object.values(byIdentity).map(group => {
    const r0         = group[0];
    const started    = group.find(r => r.event === "STARTED");
    const terminated = group.find(r => r.event === "TERMINATED");
    const startedTs  = started    ? started.timestamp    : "started before logging began";
    const endedTs    = terminated ? terminated.timestamp : "still running";
    const endedSec   = terminated ? terminated.timestamp.slice(0, 19) : "";
    const lifeSec    = terminated ? terminated.lifetime_sec : "";
    const rss        = terminated ? terminated.rss_kb : (started ? started.rss_kb : r0.rss_kb);
    const fTitle     = friendlyName(r0.name, r0.pid).title;
    return { r0, started, terminated, startedTs, endedTs, endedSec, lifeSec, rss, fTitle };
  });

  identities.sort((a, b) => parseTsMs(b.r0.start_time) - parseTsMs(a.r0.start_time));

  /* Group terminated rows with the same friendly name, same parent PID, and same ended second. */
  const groups = [];
  const groupMap = {};
  for (const item of identities.slice(0, state.evShownCount)) {
    if (item.endedSec) {
      const gKey = `lc|${item.fTitle}|${item.r0.ppid}|${item.endedSec}`;
      if (groupMap[gKey]) {
        groupMap[gKey].items.push(item);
      } else {
        const entry = { key: gKey, items: [item] };
        groupMap[gKey] = entry;
        groups.push(entry);
      }
    } else {
      groups.push({ key: `lc-single|${item.r0.pid}|${item.r0.start_time}`, items: [item] });
    }
  }

  function makeLifecycleTr(item, groupKey, idx, total) {
    const { r0, terminated, startedTs, endedTs, lifeSec, rss } = item;
    const parentRow  = state.liveRows.find(lr => lr.pid === r0.ppid);
    const parentName = parentRow ? friendlyName(parentRow.name, parentRow.pid).title : "";
    const parentCell = parentName
      ? `${esc(r0.ppid)} <span class="app-raw">${esc(parentName)}</span>`
      : esc(r0.ppid);

    let statusHtml = "";
    if (r0.state === "Z") statusHtml = stateBadge("Z");
    else if (terminated)  statusHtml = `<span class="pal-badge tone-idle">Ended</span>`;
    else                  statusHtml = `<span class="pal-badge tone-ok">Running</span>`;

    const memMb   = rss ? (parseInt(rss, 10) / 1024).toFixed(1) + " MB" : "—";
    const lifeStr = lifeSec ? fmtDuration(lifeSec) : "—";
    const collapseLink = idx === 0 && total > 1
      ? ` <button type="button" class="pid-link group-collapse" data-key="${esc(groupKey)}">▼ collapse</button>`
      : "";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="app-cell">${appCellInner(r0.name, r0.pid)}${collapseLink}</td>
      <td><button type="button" class="pid-link" data-pid="${esc(r0.pid)}">${esc(r0.pid)}</button></td>
      <td>${parentCell}</td>
      <td>${esc(r0.user)}</td>
      <td><span class="pal-badge tone-idle">${esc(r0.kind)}</span></td>
      <td><span title="${esc(relAge(startedTs))}">${esc(startedTs)}</span></td>
      <td><span title="${terminated ? esc(relAge(endedTs)) : ""}">${esc(endedTs)}</span></td>
      <td>${esc(lifeStr)}</td>
      <td class="mono">${esc(memMb)}</td>
      <td>${statusHtml}</td>
    `;
    return tr;
  }

  const trs = [];
  for (const g of groups) {
    const cnt = g.items.length;
    const isExpanded = state.evGroupExpanded.has(g.key);
    if (cnt > 1 && !isExpanded) {
      const first = g.items[0];
      const r0    = first.r0;
      const parentRow  = state.liveRows.find(lr => lr.pid === r0.ppid);
      const parentName = parentRow ? friendlyName(parentRow.name, parentRow.pid).title : "";
      const parentCell = parentName
        ? `${esc(r0.ppid)} <span class="app-raw">${esc(parentName)}</span>`
        : esc(r0.ppid);

      const tr = document.createElement("tr");
      tr.className = "group-row";
      tr.innerHTML = `
        <td class="app-cell">
          <span><span class="app-title">${esc(first.fTitle)}</span> <span class="app-raw">×${cnt}</span>
            <button type="button" class="pid-link group-expand" data-key="${esc(g.key)}" style="margin-left:6px;">▶ expand</button>
          </span>
        </td>
        <td>—</td>
        <td>${parentCell}</td>
        <td>${esc(r0.user)}</td>
        <td><span class="pal-badge tone-idle">${esc(r0.kind)}</span></td>
        <td>—</td>
        <td><span title="${esc(relAge(first.endedTs))}">${esc(first.endedTs)}</span></td>
        <td>—</td>
        <td>—</td>
        <td><span class="pal-badge tone-idle">Ended</span></td>
      `;
      trs.push(tr);
    } else {
      g.items.forEach((item, idx) => trs.push(makeLifecycleTr(item, g.key, idx, cnt)));
    }
  }

  tbody.replaceChildren(...trs);
  wireEventTableActions(tbody);
}

/* Raw view: group rows with same friendly name, same parent PID, same event, and same second. */
function renderRaw(rows, thead, tbody) {
  thead.innerHTML = `<tr>
    <th>Time</th><th>Event</th><th>App</th><th>PID</th><th>User</th><th>Kind</th>
    <th>State</th><th>Threads</th><th>Mem MB</th><th>Lifetime</th>
  </tr>`;

  const groups = [];
  const groupMap = {};
  for (const r of rows.slice(0, state.evShownCount)) {
    const sec    = r.timestamp.slice(0, 19);
    const fTitle = friendlyName(r.name, r.pid).title;
    const key    = `raw|${fTitle}|${r.ppid}|${r.event}|${sec}`;
    if (groupMap[key]) {
      groupMap[key].rows.push(r);
    } else {
      const entry = { key, fTitle, rows: [r] };
      groupMap[key] = entry;
      groups.push(entry);
    }
  }

  const trs = [];
  for (const g of groups) {
    const r   = g.rows[0];
    const cnt = g.rows.length;
    const isExpanded = state.evGroupExpanded.has(g.key);

    if (cnt > 1 && !isExpanded) {
      const tr = document.createElement("tr");
      tr.className = "group-row";
      tr.innerHTML = `
        <td><span title="${esc(relAge(r.timestamp))}">${esc(r.timestamp.slice(11, 19))}</span></td>
        <td>${eventBadge(r.event)}</td>
        <td class="app-cell">
          <span><span class="app-title">${esc(g.fTitle)}</span> <span class="app-raw">×${cnt}</span>
            <button type="button" class="pid-link group-expand" data-key="${esc(g.key)}" style="margin-left:6px;">▶ expand</button>
          </span>
        </td>
        <td>—</td><td>${esc(r.user)}</td><td><span class="pal-badge tone-idle">${esc(r.kind)}</span></td>
        <td>—</td><td>—</td><td>—</td><td>—</td>
      `;
      trs.push(tr);
    } else {
      g.rows.forEach((row, idx) => {
        const stateHtml = row.event === "STATE_CHANGED"
          ? `${stateBadge(row.old_state)} → ${stateBadge(row.state)}`
          : stateBadge(row.state);
        const collapseLink = idx === 0 && cnt > 1
          ? ` <button type="button" class="pid-link group-collapse" data-key="${esc(g.key)}">▼ collapse</button>`
          : "";

        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><span title="${esc(relAge(row.timestamp))}">${esc(row.timestamp.slice(11, 19))}</span></td>
          <td>${eventBadge(row.event)}</td>
          <td class="app-cell">${appCellInner(row.name, row.pid)}${collapseLink}</td>
          <td><button type="button" class="pid-link" data-pid="${esc(row.pid)}">${esc(row.pid)}</button></td>
          <td>${esc(row.user)}</td>
          <td><span class="pal-badge tone-idle">${esc(row.kind)}</span></td>
          <td>${stateHtml}</td>
          <td class="mono">${esc(row.threads)}</td>
          <td class="mono">${(parseInt(row.rss_kb || "0", 10) / 1024).toFixed(1)}</td>
          <td>${row.lifetime_sec ? esc(fmtDuration(row.lifetime_sec)) : "—"}</td>
        `;
        trs.push(tr);
      });
    }
  }

  tbody.replaceChildren(...trs);
  wireEventTableActions(tbody);
}

function wireEventTableActions(tbody) {
  tbody.querySelectorAll(".group-expand").forEach(el => {
    el.addEventListener("click", () => {
      state.evGroupExpanded.add(el.dataset.key);
      renderEvents();
    });
  });
  tbody.querySelectorAll(".group-collapse").forEach(el => {
    el.addEventListener("click", () => {
      state.evGroupExpanded.delete(el.dataset.key);
      renderEvents();
    });
  });
  tbody.querySelectorAll(".pid-link[data-pid]").forEach(el => {
    el.addEventListener("click", () => {
      state.evPid = el.dataset.pid;
      document.getElementById("event-pid-filter").value = el.dataset.pid;
      renderEvents();
    });
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: NOTIFICATIONS (ALERTS GRID + MODAL)                               */
/* ══════════════════════════════════════════════════════════════════════════ */

const ALERT_MEANINGS = {
  ZOMBIE:
    "A process finished running, but its parent program has not collected its exit result yet. A few short-lived zombies are normal, though many lingering ones can point to a buggy parent.",
  HIGH_CPU:
    "This process has been using a large share of the CPU for several seconds, which can make other programs feel sluggish.",
  HIGH_MEMORY:
    "This process is holding a large amount of RAM. If memory fills up, the system may slow down or start moving data to swap.",
  FORK_STORM:
    "A program created many child processes in a very short burst. This can happen during builds or scripts, or when a program loops out of control.",
  THRASHING:
    "The system is spending heavy effort moving memory pages between RAM and disk, which usually slows everything down.",
  MEMORY_PRESSURE:
    "Programs are waiting on memory allocation or reclaim because free RAM is running low.",
  CPU_PRESSURE:
    "More programs want CPU time than the available cores can serve at once, so some are waiting in line.",
};

function renderAlerts() {
  let rows = state.alertRows.filter(a => a.severity === "WARNING" || a.severity === "CRITICAL");
  if (state.alertCategoryFilter) rows = rows.filter(a => a.category === state.alertCategoryFilter);

  rows = [...rows].reverse();
  document.getElementById("alerts-count").textContent = `${rows.length} alerts`;

  const list = document.getElementById("alerts-list");
  if (!list) return;

  if (!rows.length) {
    list.innerHTML = `<div class="empty-state">No important alerts. Everything looks normal.</div>`;
    return;
  }

  const cards = rows.map(a => {
    const unread = isAlertUnread(a);
    const { title: fName } = friendlyName(a.name, a.pid);
    const countNum  = parseInt(a.count, 10) || 1;
    const countHtml = countNum > 1 ? `<span>× ${countNum}</span>` : "";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `alert-card${unread ? " alert-unread" : ""}`;
    btn.innerHTML = `
      <div class="alert-card-top">
        ${unread ? '<span class="unread-dot" aria-label="Unread"></span>' : ""}
        ${severityBadge(a.severity)}
        <span class="alert-category">${esc(a.category)}</span>
      </div>
      <div class="alert-card-title">${esc(fName)}</div>
      <div class="alert-card-msg">${esc(a.message)}</div>
      <div class="alert-card-foot">
        ${countHtml}
        <span title="${esc(a.timestamp)}">${esc(relAge(a.timestamp))}</span>
        <span class="alert-chevron" aria-hidden="true">›</span>
      </div>
    `;
    btn.addEventListener("click", () => openAlertModal(a, btn));
    return btn;
  });

  list.replaceChildren(...cards);
}

function openAlertModal(a, triggerEl) {
  state.modalLastFocus = triggerEl || document.activeElement;
  state.modalAlert = a;

  /* Mark this alert as read. */
  state.readAlertKeys.add(alertKey(a));
  localStorage.setItem("pal_read_keys", JSON.stringify([...state.readAlertKeys].slice(-500)));
  updateUnreadBadge();
  renderAlerts();

  const { title: fName } = friendlyName(a.name, a.pid);
  const meaning = ALERT_MEANINGS[a.category] ||
    "The logger noticed unusual activity for this process or system resource.";

  /* Look up parent from live.csv or events.csv. */
  const liveMatch = a.pid && a.pid !== "0" ? state.liveRows.find(r => r.pid === a.pid) : null;
  const evMatch   = a.pid && a.pid !== "0" ? state.eventsRows.find(r => r.pid === a.pid) : null;
  const ppid      = liveMatch ? liveMatch.ppid : (evMatch ? evMatch.ppid : "");
  const parentRow = ppid ? state.liveRows.find(r => r.pid === ppid) : null;
  const parentStr = ppid
    ? (parentRow ? `${friendlyName(parentRow.name, parentRow.pid).title} (PID ${ppid})` : `PID ${ppid}`)
    : "Unknown";

  const statusHtml = liveMatch
    ? `${stateBadge(liveMatch.state)} · ${liveMatch.cpu_percent.toFixed(1)}% CPU · ${(liveMatch.rss_kb / 1024).toFixed(1)} MB · ${liveMatch.threads} threads · ${esc(liveMatch.user)}`
    : "This process has already ended";

  document.getElementById("alert-modal-badges").innerHTML =
    `${severityBadge(a.severity)} <span class="alert-category">${esc(a.category)}</span>`;
  document.getElementById("alert-modal-title").textContent   = fName;
  document.getElementById("alert-modal-message").textContent = a.message;
  document.getElementById("alert-modal-meaning").textContent = meaning;

  const procText = fName !== a.name ? `${fName} (${a.name})` : a.name;
  document.getElementById("alert-modal-details").innerHTML = `
    <div><dt>Process</dt><dd>${esc(procText)}</dd></div>
    <div><dt>PID</dt><dd class="mono">${esc(a.pid || "—")}</dd></div>
    <div><dt>Parent</dt><dd>${esc(parentStr)}</dd></div>
    <div><dt>Count</dt><dd class="mono">${esc(a.count || "1")}</dd></div>
    <div><dt>When</dt><dd>${esc(a.timestamp)} (${esc(relAge(a.timestamp))})</dd></div>
    <div><dt>Current status</dt><dd>${statusHtml}</dd></div>
  `;

  const backdrop = document.getElementById("alert-modal-backdrop");
  backdrop.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  document.getElementById("alert-modal-close").focus();
}

function closeAlertModal() {
  const backdrop = document.getElementById("alert-modal-backdrop");
  if (!backdrop || backdrop.classList.contains("hidden")) return;
  backdrop.classList.add("hidden");
  document.body.style.overflow = "";
  if (state.modalLastFocus && typeof state.modalLastFocus.focus === "function") {
    state.modalLastFocus.focus();
  }
  state.modalLastFocus = null;
  state.modalAlert = null;
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: KERNEL & SYSTEM                                                   */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderKernel() {
  const rows = state.liveRows;

  const families = [
    { prefix: "kworker/",   key: "kworker"   },
    { prefix: "ksoftirqd/", key: "ksoftirqd" },
    { prefix: "rcu_",       key: "rcu"       },
    { prefix: "migration/", key: "migration" },
    { prefix: "cpuhp/",     key: "cpuhp"     },
  ];

  const buckets = {};
  for (const f of families) buckets[f.key] = [];
  buckets.other = [];

  for (const r of rows.filter(r => r.kind === "KERNEL")) {
    let matched = false;
    for (const f of families) {
      if (r.name.startsWith(f.prefix)) { buckets[f.key].push(r); matched = true; break; }
    }
    if (!matched) buckets.other.push(r);
  }

  const container = document.getElementById("kernel-families");
  if (!container) return;

  const allFamilies = [...families, { key: "other", prefix: "" }];
  const cards = allFamilies.map(f => {
    const list = buckets[f.key];
    const rule = f.key !== "other"
      ? (PREFIX_RULES.find(p => p.prefix === f.prefix) || { title: f.key, description: "" })
      : { title: "Other Kernel Threads", description: "Miscellaneous kernel threads not matching a known family." };

    const totalCpu = list.reduce((s, r) => s + r.cpu_percent, 0);
    const div = document.createElement("div");
    div.className = "kernel-family-card pal-card";
    div.innerHTML = `
      <div class="kf-header">
        <strong>${esc(rule.title)}</strong>
        <span class="kf-count">${list.length} threads</span>
        <span class="kf-cpu mono">${totalCpu.toFixed(1)}% CPU</span>
      </div>
      <div class="kf-desc">${esc(rule.description)}</div>
    `;
    return div;
  });
  container.replaceChildren(...cards);

  const sysRows = rows.filter(r => r.kind === "SYSTEM")
    .sort((a, b) => b.cpu_percent - a.cpu_percent);

  const tbody = document.getElementById("system-services-tbody");
  if (!tbody) return;

  const trs = sysRows.map(r => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="app-cell">${appCellInner(r.name, r.pid)}</td>
      <td class="mono">${esc(r.pid)}</td>
      <td>${esc(r.user)}</td>
      <td>${stateBadge(r.state)}</td>
      <td class="mono">${r.cpu_percent.toFixed(1)}</td>
      <td class="mono">${(r.rss_kb / 1024).toFixed(1)}</td>
    `;
    return tr;
  });
  tbody.replaceChildren(...trs);
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: PERFORMANCE                                                       */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderPerf() {
  const sysRows = state.systemRows;
  if (!sysRows.length) return;

  const latest = sysRows[sysRows.length - 1];
  const ranged = timeRangeFilter(sysRows, state.perfRange);
  const slice  = (ranged.length ? ranged : sysRows.slice(-1)).slice(-600);
  const times  = slice.map(r => r.timestamp);

  /* Big numbers. */
  document.getElementById("big-cpu").textContent  = `${latest.cpu_percent.toFixed(1)}%`;
  document.getElementById("big-mem").textContent  =
    `${(latest.mem_used_mb / 1024).toFixed(2)} GB / ${(latest.mem_total_mb / 1024).toFixed(2)} GB`;
  document.getElementById("big-swap").textContent = `${latest.swap_used_mb.toFixed(0)} MB`;
  document.getElementById("big-load").textContent = latest.load1.toFixed(2);

  /* Pressure meters (memory falls back to mem_used% when psi_mem is -1). */
  const memFallbackPct = latest.mem_total_mb > 0
    ? (latest.mem_used_mb / latest.mem_total_mb) * 100
    : 0;
  const memMeterVal = latest.psi_mem < 0 ? memFallbackPct : latest.psi_mem;

  drawPressureMeter(document.getElementById("meter-cpu"), latest.psi_cpu, "CPU Pressure");
  drawPressureMeter(document.getElementById("meter-mem"), memMeterVal,    "Memory Pressure");
  drawPressureMeter(document.getElementById("meter-io"),  latest.psi_io,  "I/O Pressure");

  document.getElementById("psi-cpu-note").textContent = latest.psi_cpu < 0 ? "Pressure data not available on this kernel." : "";
  document.getElementById("psi-mem-note").textContent = latest.psi_mem < 0 ? "Pressure data not available (showing memory used %)." : "";
  document.getElementById("psi-io-note").textContent  = latest.psi_io  < 0 ? "Pressure data not available on this kernel." : "";

  /* Peak in this range per gauge. */
  function peakText(vals) {
    const valid = vals.filter(v => v >= 0);
    if (!valid.length) return "Peak in this range: N/A";
    return `Peak in this range: ${Math.max(...valid).toFixed(1)}%`;
  }
  document.getElementById("psi-cpu-peak").textContent = peakText(slice.map(r => r.psi_cpu));
  document.getElementById("psi-mem-peak").textContent = latest.psi_mem < 0
    ? peakText(slice.map(r => (r.mem_total_mb > 0 ? (r.mem_used_mb / r.mem_total_mb) * 100 : 0)))
    : peakText(slice.map(r => r.psi_mem));
  document.getElementById("psi-io-peak").textContent  = peakText(slice.map(r => r.psi_io));

  /* Line charts with resolved theme colours. */
  const colAccent = PAL.cssVar("--accent");
  const colInfo   = PAL.cssVar("--info");
  const colRose   = PAL.cssVar("--rose");
  const colOk     = PAL.cssVar("--ok");

  drawLineChart(document.getElementById("chart-cpu"), [{
    label: "CPU %", color: colAccent,
    values: slice.map(r => r.cpu_percent), times,
  }], { yMin: 0, yMax: 100, unit: "%" });

  drawLineChart(document.getElementById("chart-mem"), [{
    label: "Mem %", color: colInfo,
    values: slice.map(r => r.mem_total_mb > 0 ? (r.mem_used_mb / r.mem_total_mb * 100) : 0), times,
  }], { yMin: 0, yMax: 100, unit: "%" });

  drawLineChart(document.getElementById("chart-swap"), [{
    label: "Swap MB", color: colRose,
    values: slice.map(r => r.swap_used_mb), times,
  }], { unit: " MB" });

  const clamp = v => v < 0 ? 0 : v;
  drawLineChart(document.getElementById("chart-pressure"), [
    { label: "CPU", color: colAccent, values: slice.map(r => clamp(r.psi_cpu)), times },
    { label: "Mem", color: colInfo,   values: slice.map(r => clamp(r.psi_mem)), times },
    { label: "I/O", color: colOk,     values: slice.map(r => clamp(r.psi_io)),  times },
  ], { yMin: 0, minYMax: 5, unit: "%", emptyMessage: "No pressure recorded in this range" });

  /* Top 10 CPU / Mem horizontal bars. */
  const liveRows = state.liveRows;

  const topCpu = [...liveRows].sort((a, b) => b.cpu_percent - a.cpu_percent).slice(0, 10);
  drawHBar(document.getElementById("hbar-cpu"),
    topCpu.map(r => ({ label: friendlyName(r.name, r.pid).title, value: r.cpu_percent, color: colAccent })),
    { unit: "%" }
  );

  const topMem = [...liveRows].sort((a, b) => b.rss_kb - a.rss_kb).slice(0, 10);
  drawHBar(document.getElementById("hbar-mem"),
    topMem.map(r => ({ label: friendlyName(r.name, r.pid).title, value: r.rss_kb / 1024, color: colInfo })),
    { unit: " MB" }
  );

  /* Workload breakdown (excluding KERNEL, skip "-"). */
  const wl = { CPU_BOUND: 0, IO_BOUND: 0, ACTIVE: 0, IDLE: 0 };
  for (const r of liveRows) {
    if (r.kind === "KERNEL" || !r.workload || r.workload === "-") continue;
    if (wl[r.workload] !== undefined) wl[r.workload]++;
  }
  document.getElementById("wl-cpu").textContent    = wl.CPU_BOUND;
  document.getElementById("wl-io").textContent     = wl.IO_BOUND;
  document.getElementById("wl-active").textContent = wl.ACTIVE;
  document.getElementById("wl-idle").textContent   = wl.IDLE;
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* TAB SWITCHING & HASH ROUTING                                              */
/* ══════════════════════════════════════════════════════════════════════════ */

const HASH_TO_TAB = {
  live:          "live",
  events:        "events",
  notifications: "alerts",
  alerts:        "alerts",
  system:        "kernel",
  kernel:        "kernel",
  performance:   "perf",
  perf:          "perf",
};
const TAB_TO_HASH = {
  live:   "live",
  events: "events",
  alerts: "notifications",
  kernel: "system",
  perf:   "performance",
};

function switchTab(name, skipHash) {
  state.activeTab = name;

  if (!skipHash) {
    const targetHash = "#" + (TAB_TO_HASH[name] || name);
    if (location.hash !== targetHash) {
      location.hash = targetHash;
    }
  }

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === name);
  });
  document.querySelectorAll(".tab-panel").forEach(panel => {
    panel.classList.toggle("active", panel.id === `tab-${name}`);
  });

  if (name === "live"   && state.liveRows.length)   renderLive();
  if (name === "events" && state.eventsRows.length) renderEvents();
  if (name === "alerts" && state.alertRows.length)  renderAlerts();
  if (name === "kernel" && state.liveRows.length)   renderKernel();
  if (name === "perf"   && state.systemRows.length) renderPerf();
}

function applyHashRoute() {
  const h = (location.hash || "").replace("#", "").toLowerCase();
  const tab = HASH_TO_TAB[h] || "live";
  if (!h) location.hash = "#live";
  if (tab !== state.activeTab) {
    switchTab(tab, true);
  }
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* INIT & EVENT WIRING                                                       */
/* ══════════════════════════════════════════════════════════════════════════ */

function initDashboard() {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("bell-btn")?.addEventListener("click", () => {
    switchTab("alerts");
  });

  document.getElementById("pause-toggle")?.addEventListener("change", e => {
    state.paused = e.target.checked;
  });

  /* Live tab controls. */
  document.querySelectorAll("#live-scope-bar .scope-btn[data-scope]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.liveScope = btn.dataset.scope;
      document.querySelectorAll("#live-scope-bar .scope-btn[data-scope]").forEach(b => {
        b.classList.toggle("active", b.dataset.scope === state.liveScope);
      });
      state.liveCollapsed.clear();
      renderLive();
    });
  });

  const viewToggleBtn = document.getElementById("live-view-toggle");
  if (viewToggleBtn) {
    viewToggleBtn.addEventListener("click", () => {
      state.liveView = state.liveView === "flat" ? "tree" : "flat";
      viewToggleBtn.textContent = state.liveView === "flat" ? "🌲 Tree view" : "☰ Flat view";
      state.liveCollapsed.clear();
      renderLive();
    });
  }

  document.getElementById("live-search")?.addEventListener("input", e => {
    state.liveSearch = e.target.value;
    renderLive();
  });

  document.querySelectorAll("#live-table th.sortable").forEach(th => {
    th.style.cursor = "pointer";
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (state.liveSortKey === key) {
        state.liveSortDir = state.liveSortDir === "asc" ? "desc" : "asc";
      } else {
        state.liveSortKey = key;
        state.liveSortDir = "desc";
      }
      renderLive();
    });
  });

  /* Events tab controls. */
  document.getElementById("evbtn-lifecycle")?.addEventListener("click", () => {
    state.evView = "lifecycle";
    document.getElementById("evbtn-lifecycle").classList.add("active");
    document.getElementById("evbtn-raw").classList.remove("active");
    renderEvents();
  });
  document.getElementById("evbtn-raw")?.addEventListener("click", () => {
    state.evView = "raw";
    document.getElementById("evbtn-raw").classList.add("active");
    document.getElementById("evbtn-lifecycle").classList.remove("active");
    renderEvents();
  });

  document.getElementById("ev-scope-filter")?.addEventListener("change", e => {
    state.evScope = e.target.value; renderEvents();
  });
  document.getElementById("event-type-filter")?.addEventListener("change", e => {
    state.evType = e.target.value; renderEvents();
  });
  document.getElementById("event-name-filter")?.addEventListener("input", e => {
    state.evName = e.target.value; renderEvents();
  });
  document.getElementById("event-pid-filter")?.addEventListener("input", e => {
    state.evPid = e.target.value; renderEvents();
  });
  document.getElementById("event-time-filter")?.addEventListener("change", e => {
    state.evTimeRange = e.target.value; renderEvents();
  });
  document.getElementById("event-watched-filter")?.addEventListener("change", e => {
    state.evWatchedOnly = e.target.checked; renderEvents();
  });

  document.getElementById("event-clear-filters")?.addEventListener("click", () => {
    state.evType = ""; state.evName = ""; state.evPid = "";
    state.evWatchedOnly = false; state.evTimeRange = "5min"; state.evScope = "user";
    document.getElementById("ev-scope-filter").value       = "user";
    document.getElementById("event-type-filter").value     = "";
    document.getElementById("event-name-filter").value     = "";
    document.getElementById("event-pid-filter").value      = "";
    document.getElementById("event-time-filter").value     = "5min";
    document.getElementById("event-watched-filter").checked = false;
    renderEvents();
  });

  document.getElementById("events-show-more-btn")?.addEventListener("click", () => {
    state.evShownCount += 300;
    renderEvents();
  });

  /* Alerts tab controls. */
  document.getElementById("alert-category-filter")?.addEventListener("change", e => {
    state.alertCategoryFilter = e.target.value;
    renderAlerts();
  });

  document.getElementById("mark-read-btn")?.addEventListener("click", () => {
    if (state.alertRows.length) {
      const latest = [...state.alertRows].sort((a, b) => a.timestamp < b.timestamp ? 1 : -1)[0];
      state.lastReadTs = latest.timestamp;
      localStorage.setItem("pal_last_read_ts", state.lastReadTs);
      updateUnreadBadge();
      renderAlerts();
    }
  });

  /* Alert modal wiring. */
  document.getElementById("alert-modal-close")?.addEventListener("click", closeAlertModal);
  document.getElementById("alert-modal-x")?.addEventListener("click", closeAlertModal);
  document.getElementById("alert-modal-backdrop")?.addEventListener("click", e => {
    if (e.target.id === "alert-modal-backdrop") closeAlertModal();
  });
  document.getElementById("alert-modal-activity")?.addEventListener("click", () => {
    const a = state.modalAlert;
    if (!a) return;
    closeAlertModal();
    state.evScope = "all";
    if (a.pid && a.pid !== "0") {
      state.evPid  = a.pid;
      state.evName = "";
      document.getElementById("event-pid-filter").value  = a.pid;
      document.getElementById("event-name-filter").value = "";
    } else {
      state.evName = a.name;
      state.evPid  = "";
      document.getElementById("event-name-filter").value = a.name;
      document.getElementById("event-pid-filter").value  = "";
    }
    document.getElementById("ev-scope-filter").value = "all";
    switchTab("events");
    renderEvents();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeAlertModal();
  });

  /* Performance range buttons. */
  document.querySelectorAll("#perf-range-bar .scope-btn[data-range]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.perfRange = btn.dataset.range;
      document.querySelectorAll("#perf-range-bar .scope-btn[data-range]").forEach(b => {
        b.classList.toggle("active", b.dataset.range === state.perfRange);
      });
      renderPerf();
    });
  });

  /* Redraw charts & gauges when theme changes. */
  window.addEventListener("pal-theme", () => {
    if (state.systemRows.length) renderPerf();
  });

  /* Hash routing. */
  applyHashRoute();
  window.addEventListener("hashchange", applyHashRoute);

  /* Start polling. */
  fetchAll();
  setInterval(fetchAll, 2000);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDashboard);
} else {
  initDashboard();
}
