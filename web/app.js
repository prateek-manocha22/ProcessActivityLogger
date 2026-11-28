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
  pendingLiveCount: 0,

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
  seenCriticalTs: new Set(JSON.parse(localStorage.getItem("pal_seen_crit") || "[]")),
  pendingAlertCount: 0,
  lastAlertTs: "",
  unreadCount: 0,

  /* Logger status (from Last-Modified header of live.csv). */
  loggerAlive: false,
};

/* ── Helper: parse YYYY-MM-DD HH:MM:SS to ms since epoch ─────────────────── */
function parseTsMs(ts) {
  if (!ts) return 0;
  return new Date(ts.replace(" ", "T")).getTime();
}

/* ── Relative age string (e.g. "2m ago") ─────────────────────────────────── */
function relAge(ts) {
  const diff = Math.floor((Date.now() - parseTsMs(ts)) / 1000);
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

/* ── State-badge HTML ─────────────────────────────────────────────────────── */
function stateBadge(s) {
  const map = { R: "badge-green", S: "badge-grey", Z: "badge-red", T: "badge-orange", D: "badge-yellow" };
  return `<span class="badge ${map[s] || "badge-grey"}">${s}</span>`;
}

/* ── Workload-badge HTML ──────────────────────────────────────────────────── */
function workloadBadge(w) {
  if (!w || w === "-") return "";
  const map = { CPU_BOUND: "badge-red", IO_BOUND: "badge-orange", ACTIVE: "badge-blue", IDLE: "badge-grey" };
  const label = { CPU_BOUND: "CPU", IO_BOUND: "I/O", ACTIVE: "Active", IDLE: "Idle" };
  return `<span class="badge ${map[w] || "badge-grey"}">${label[w] || w}</span>`;
}

/* ── Severity-badge HTML ──────────────────────────────────────────────────── */
function severityBadge(sev) {
  const map = { CRITICAL: "badge-red", WARNING: "badge-yellow" };
  return `<span class="badge ${map[sev] || "badge-grey"}">${sev}</span>`;
}

/* ── App cell: friendly title bold + raw name small ──────────────────────── */
function appCell(raw, indent) {
  const { title } = friendlyName(raw);
  const pad = indent ? `<span class="tree-indent" style="width:${indent * 16}px;display:inline-block"></span>` : "";
  if (title !== raw) {
    return `${pad}<span class="app-title">${title}</span> <span class="app-raw">${raw}</span>`;
  }
  return `${pad}<span class="app-title">${raw}</span>`;
}

/* ── Parse a CSV text into an array of arrays (skipping header + bad lines) */
function parseCsv(text, expectedCols) {
  const lines = text.split("\n");
  const out = [];
  /* skip line 0 (header) */
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    const cols = l.split(",");
    if (expectedCols && cols.length < expectedCols) continue;
    out.push(cols);
  }
  return out;
}

/* ── Map live.csv cols to object ─────────────────────────────────────────── */
function liveRowToObj(c) {
  return {
    pid:         c[0],
    ppid:        c[1],
    name:        c[2],
    user:        c[3],
    state:       c[4],
    cpu_percent: parseFloat(c[5]) || 0,
    rss_kb:      parseInt(c[6])   || 0,
    threads:     parseInt(c[7])   || 0,
    priority:    c[8],
    nice:        c[9],
    start_time:  c[10],
    kind:        c[11] || "USER",
    workload:    c[12] || "-",
    io_read:     parseFloat(c[13]) || 0,
    io_write:    parseFloat(c[14]) || 0,
  };
}

/* ── Map events.csv cols to object ───────────────────────────────────────── */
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

/* ── Map alerts.csv cols to object ───────────────────────────────────────── */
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

/* ── Map system.csv cols to object ───────────────────────────────────────── */
function sysRowToObj(c) {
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
    psi_cpu:       parseFloat(c[9])  !== 0 ? parseFloat(c[9])  : (c[9] === "-1" ? -1 : 0),
    psi_mem:       parseFloat(c[10]) !== 0 ? parseFloat(c[10]) : (c[10] === "-1" ? -1 : 0),
    psi_mem_full:  parseFloat(c[11]),
    psi_io:        parseFloat(c[12]) !== 0 ? parseFloat(c[12]) : (c[12] === "-1" ? -1 : 0),
    procs:         parseInt(c[13])   || 0,
    running:       parseInt(c[14])   || 0,
    sleeping:      parseInt(c[15])   || 0,
    zombies:       parseInt(c[16])   || 0,
    threads:       parseInt(c[17])   || 0,
  };
}

/* ── Detect "My Processes" current user from live rows ───────────────────── */
function detectCurrentUser(rows) {
  /* Use the user of the logger process if present. */
  const loggerRow = rows.find(r => r.name === "logger");
  if (loggerRow) return loggerRow.user;
  /* Fallback: most common user among USER-kind rows. */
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

/* ── Filter live rows by scope ───────────────────────────────────────────── */
function scopeFilter(rows, scope) {
  if (scope === "all")    return rows;
  if (scope === "kernel") return rows.filter(r => r.kind === "KERNEL");
  if (scope === "system") return rows.filter(r => r.kind === "SYSTEM");
  /* user: USER kind AND matching current user */
  return rows.filter(r => r.kind === "USER" && r.user === state.currentUser);
}

/* ── Filter events rows by scope (using their kind field) ────────────────── */
function evScopeFilter(rows, scope) {
  if (scope === "all")    return rows;
  if (scope === "kernel") return rows.filter(r => r.kind === "KERNEL");
  if (scope === "system") return rows.filter(r => r.kind === "SYSTEM");
  return rows.filter(r => r.kind === "USER" && r.user === state.currentUser);
}

/* ── Time range filter for events ────────────────────────────────────────── */
function timeRangeFilter(rows, range) {
  if (range === "all") return rows;
  const now = Date.now();
  const cutMs = range === "5min" ? 5 * 60e3 : range === "1h" ? 3600e3 : /* today */ 86400e3;
  /* For "today" use start of today in local time. */
  if (range === "today") {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    const startMs = d.getTime();
    return rows.filter(r => parseTsMs(r.timestamp) >= startMs);
  }
  return rows.filter(r => (now - parseTsMs(r.timestamp)) <= cutMs);
}

/* ── Notice helper (show/hide) ────────────────────────────────────────────── */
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

/* ── Clock in topbar ─────────────────────────────────────────────────────── */
function updateClock() {
  const el = document.getElementById("last-updated");
  if (el) el.textContent = `Last updated: ${new Date().toLocaleTimeString()}`;
}

/* ── Logger status dot ────────────────────────────────────────────────────── */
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

/* ── Unread badge ─────────────────────────────────────────────────────────── */
function updateUnreadBadge(n) {
  const badge = document.getElementById("unread-badge");
  if (!badge) return;
  if (n > 0) { badge.textContent = n > 99 ? "99+" : String(n); badge.classList.remove("hidden"); }
  else        { badge.classList.add("hidden"); }
}

/* ── Toast for CRITICAL alerts ────────────────────────────────────────────── */
function showToast(msg) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = "🔴 " + msg;
  container.appendChild(t);
  /* Remove the toast after 4 s. */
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
    setNotice("live-notice", "⚠ live.csv not found — start the logger to populate data.");
    updateStatusDot(false);
    return;
  }

  /* Logger alive if Last-Modified is within 8 s. */
  const lmMs = lastMod ? new Date(lastMod).getTime() : 0;
  updateStatusDot(lmMs > 0 && (Date.now() - lmMs) < 8000);

  /* Only re-render if data changed. */
  if (text === state.csvCache.live) return;
  state.csvCache.live = text;

  const raw = parseCsv(text, 15);
  const rows = raw.map(liveRowToObj);

  /* Detect current user. */
  state.currentUser = detectCurrentUser(rows);
  state.liveRows = rows;

  setNotice("live-notice", "");
  renderLive();
}

async function fetchEvents() {
  let text;
  try {
    const r = await fetch("../logs/events.csv", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    text = await r.text();
  } catch {
    setNotice("events-notice", "⚠ events.csv not found — start the logger to populate data.");
    return;
  }

  if (text === state.csvCache.events) return;
  state.csvCache.events = text;

  const raw = parseCsv(text, 14);
  state.eventsRows = raw.map(evRowToObj);

  /* Track new arrivals for the banner. */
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
    setNotice("alerts-notice", "⚠ alerts.csv not found — start the logger to populate data.");
    return;
  }

  if (text === state.csvCache.alerts) return;
  state.csvCache.alerts = text;

  const raw = parseCsv(text, 7);
  state.alertRows = raw.map(alertRowToObj);

  /* Detect new CRITICAL alerts not yet seen → toast. */
  for (const a of state.alertRows) {
    if (a.severity === "CRITICAL" && !state.seenCriticalTs.has(a.timestamp)) {
      state.seenCriticalTs.add(a.timestamp);
      showToast(`${a.category}: ${a.message}`);
    }
  }
  localStorage.setItem("pal_seen_crit", JSON.stringify([...state.seenCriticalTs]));

  /* Count unread (timestamp > lastReadTs) among WARNING+CRITICAL. */
  const unread = state.alertRows.filter(
    a => (a.severity === "WARNING" || a.severity === "CRITICAL") && a.timestamp > state.lastReadTs
  ).length;
  state.unreadCount = unread;
  updateUnreadBadge(unread);

  /* Track new arrivals for banner. */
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

/* ── Fetch all CSVs in parallel ───────────────────────────────────────────── */
async function fetchAll() {
  if (state.paused) return;
  await Promise.all([fetchLive(), fetchEvents(), fetchAlerts(), fetchSystem()]);
  updateClock();
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: LIVE PROCESSES                                                    */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderLive() {
  /* Filter by scope. */
  const scoped = scopeFilter(state.liveRows, state.liveScope);

  /* Update scope count badges. */
  document.getElementById("scope-count-user").textContent   = scopeFilter(state.liveRows, "user").length;
  document.getElementById("scope-count-system").textContent = scopeFilter(state.liveRows, "system").length;
  document.getElementById("scope-count-kernel").textContent = scopeFilter(state.liveRows, "kernel").length;
  document.getElementById("scope-count-all").textContent    = state.liveRows.length;

  /* Summary cards (within scope). */
  document.getElementById("stat-total").textContent    = scoped.length;
  document.getElementById("stat-running").textContent  = scoped.filter(r => r.state === "R").length;
  document.getElementById("stat-sleeping").textContent = scoped.filter(r => r.state === "S").length;
  document.getElementById("stat-zombies").textContent  = scoped.filter(r => r.state === "Z").length;
  document.getElementById("stat-threads").textContent  = scoped.reduce((s, r) => s + r.threads, 0);

  /* Apply search filter. */
  const q = state.liveSearch.toLowerCase();
  let filtered = q
    ? scoped.filter(r => r.name.toLowerCase().includes(q) || r.user.toLowerCase().includes(q) || r.pid.includes(q))
    : scoped;

  /* Sort. */
  const key = state.liveSortKey;
  const dir = state.liveSortDir === "asc" ? 1 : -1;
  filtered = [...filtered].sort((a, b) => {
    const av = isNaN(a[key]) ? String(a[key] || "") : Number(a[key]);
    const bv = isNaN(b[key]) ? String(b[key] || "") : Number(b[key]);
    if (av < bv) return -dir;
    if (av > bv) return  dir;
    return 0;
  });

  /* Update sort arrows in thead. */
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

  /* Row count label. */
  document.getElementById("live-count").textContent = `${filtered.length} processes`;

  const tbody = document.getElementById("live-tbody");
  /* Preserve scroll position when re-rendering. */
  const box = tbody.closest(".table-box");
  const scrollTop = box ? box.scrollTop : 0;

  /* Build rows (flat or tree). */
  const rows = state.liveView === "tree"
    ? buildTreeRows(filtered, state.liveRows)
    : filtered.map(r => makeLiveRow(r, 0));

  tbody.replaceChildren(...rows);
  if (box) box.scrollTop = scrollTop;
}

/* Build tree-view rows, returning tr elements. */
function buildTreeRows(scoped, allRows) {
  /* Map pid → object for all rows (for looking up parents). */
  const byPid = {};
  for (const r of allRows) byPid[r.pid] = r;

  /* Determine which pids are in-scope. */
  const inScope = new Set(scoped.map(r => r.pid));

  /* Build children map within scope. */
  const children = {};
  const roots = [];
  for (const r of scoped) {
    if (inScope.has(r.ppid)) {
      (children[r.ppid] = children[r.ppid] || []).push(r);
    } else {
      roots.push(r);
    }
  }

  /* Sort roots by sort key. */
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

/* Build a single <tr> for the live table. */
function makeLiveRow(r, depth) {
  const tr = document.createElement("tr");
  tr.dataset.pid = r.pid;

  const hasChildren = state.liveView === "tree" && state.liveRows.some(c => c.ppid === r.pid);
  const collapsed   = state.liveCollapsed.has(r.pid);
  const toggleHtml  = hasChildren
    ? `<span class="tree-toggle" data-pid="${r.pid}">${collapsed ? "▶" : "▼"}</span> `
    : (depth > 0 ? '<span class="tree-leaf">└ </span>' : "");

  const indentPx = depth * 16;
  const appHtml  = `<span style="display:inline-flex;align-items:center;gap:4px;">
    <span style="width:${indentPx}px;display:inline-block;flex-shrink:0"></span>
    ${toggleHtml}${appCellInner(r.name)}
  </span>`;

  const memMb = (r.rss_kb / 1024).toFixed(1);

  tr.innerHTML = `
    <td class="app-cell">${appHtml}</td>
    <td>${r.pid}</td>
    <td>${r.ppid}</td>
    <td>${r.user}</td>
    <td>${stateBadge(r.state)}</td>
    <td>${workloadBadge(r.workload)}</td>
    <td>${r.cpu_percent.toFixed(1)}</td>
    <td>${memMb}</td>
    <td>${r.threads}</td>
    <td>${r.priority}</td>
    <td>${r.nice}</td>
    <td><span title="${relAge(r.start_time)}">${r.start_time}</span></td>
  `;

  /* Toggle collapse on tree-toggle click. */
  const tog = tr.querySelector(".tree-toggle");
  if (tog) {
    tog.addEventListener("click", e => {
      e.stopPropagation();
      const pid = e.target.dataset.pid;
      if (state.liveCollapsed.has(pid)) state.liveCollapsed.delete(pid);
      else state.liveCollapsed.add(pid);
      renderLive();
    });
  }
  return tr;
}

/* Inner HTML for the App cell (title bold + raw grey). */
function appCellInner(raw) {
  const { title } = friendlyName(raw);
  if (title !== raw) {
    return `<span class="app-title">${title}</span> <span class="app-raw">${raw}</span>`;
  }
  return `<span class="app-title">${raw}</span>`;
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: EVENT LOG                                                         */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderEvents() {
  /* Apply scope, time, watched, type, name, pid filters. */
  let rows = evScopeFilter(state.eventsRows, state.evScope);
  rows = timeRangeFilter(rows, state.evTimeRange);
  if (state.evWatchedOnly) rows = rows.filter(r => r.watched === "1");
  if (state.evType)        rows = rows.filter(r => r.event === state.evType);
  if (state.evName)        rows = rows.filter(r => r.name.toLowerCase().includes(state.evName.toLowerCase()));
  if (state.evPid)         rows = rows.filter(r => r.pid === state.evPid);

  /* Newest first. */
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

  /* Show-more bar. */
  const showMoreBar = document.getElementById("events-show-more");
  if (showMoreBar) {
    if (count > state.evShownCount) showMoreBar.classList.remove("hidden");
    else                             showMoreBar.classList.add("hidden");
  }
}

/* Lifecycle view: one row per unique (pid, start_time) identity. */
function renderLifecycle(rows, thead, tbody) {
  /* Build thead. */
  thead.innerHTML = `<tr>
    <th>App</th><th>PID</th><th>Parent</th><th>User</th><th>Kind</th>
    <th>Started</th><th>Ended</th><th>Lifetime</th><th>Memory</th><th>Status</th>
  </tr>`;

  /* Group by pid+start_time. */
  const groups = {};
  for (const r of rows) {
    const key = `${r.pid}:${r.start_time}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(r);
  }

  /* Build rows — most recently started first (sort by start_time desc). */
  const identities = Object.values(groups);
  identities.sort((a, b) => {
    const ta = parseTsMs(a[0].start_time);
    const tb = parseTsMs(b[0].start_time);
    return tb - ta;
  });

  /* Limit display. */
  const slice = identities.slice(0, state.evShownCount);

  const trs = slice.map(group => {
    const r0  = group[0];
    const started    = group.find(r => r.event === "STARTED");
    const terminated = group.find(r => r.event === "TERMINATED");

    const startedTs  = started    ? started.timestamp    : "started before logging began";
    const endedTs    = terminated ? terminated.timestamp : "still running";
    const lifeSec    = terminated ? terminated.lifetime_sec : "";
    const rss        = terminated ? terminated.rss_kb : (started ? started.rss_kb : r0.rss_kb);

    /* Parent friendly name from live.csv if known. */
    const parentRow  = state.liveRows.find(lr => lr.pid === r0.ppid);
    const parentName = parentRow ? friendlyName(parentRow.name).title : "";
    const parentCell = parentName ? `${r0.ppid} <span class="app-raw">${parentName}</span>` : r0.ppid;

    /* Status badge. */
    let statusHtml = "";
    if (r0.state === "Z")  statusHtml = `<span class="badge badge-red">Zombie</span>`;
    else if (terminated)   statusHtml = `<span class="badge badge-grey">Ended</span>`;
    else                   statusHtml = `<span class="badge badge-green">Running</span>`;

    const memMb  = rss ? (parseInt(rss) / 1024).toFixed(1) + " MB" : "—";
    const lifeStr = lifeSec ? fmtDuration(lifeSec) : "—";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="app-cell">${appCellInner(r0.name)}</td>
      <td><span class="pid-link" data-pid="${r0.pid}">${r0.pid}</span></td>
      <td>${parentCell}</td>
      <td>${r0.user}</td>
      <td><span class="badge badge-grey">${r0.kind}</span></td>
      <td><span title="${relAge(startedTs)}">${startedTs}</span></td>
      <td><span title="${terminated ? relAge(endedTs) : ""}">${endedTs}</span></td>
      <td>${lifeStr}</td>
      <td>${memMb}</td>
      <td>${statusHtml}</td>
    `;
    return tr;
  });

  tbody.replaceChildren(...trs);
  /* Wire PID links. */
  tbody.querySelectorAll(".pid-link").forEach(el => {
    el.style.cursor = "pointer";
    el.style.color  = "var(--accent)";
    el.addEventListener("click", () => {
      state.evPid = el.dataset.pid;
      document.getElementById("event-pid-filter").value = el.dataset.pid;
      renderEvents();
    });
  });
}

/* Raw view: one row per event, grouped in same second by name+ppid+event. */
function renderRaw(rows, thead, tbody) {
  thead.innerHTML = `<tr>
    <th>Time</th><th>Event</th><th>App</th><th>PID</th><th>User</th><th>Kind</th>
    <th>State</th><th>Threads</th><th>Mem MB</th><th>Lifetime</th>
  </tr>`;

  /* Group consecutive rows with same name+ppid+event within the same second. */
  const groups = [];
  for (const r of rows.slice(0, state.evShownCount)) {
    const bucket = r.timestamp.slice(0, 19);
    const key    = `${r.name}|${r.ppid}|${r.event}|${bucket}`;
    const last   = groups[groups.length - 1];
    if (last && last.key === key) {
      last.rows.push(r);
    } else {
      groups.push({ key, rows: [r] });
    }
  }

  const trs = [];
  for (const g of groups) {
    const r   = g.rows[0];
    const cnt = g.rows.length;
    const isExpanded = state.evGroupExpanded.has(g.key);

    const stateHtml = r.event === "STATE_CHANGED"
      ? `${r.old_state} → ${r.state}`
      : stateBadge(r.state);

    const memMb   = r.rss_kb ? (parseInt(r.rss_kb) / 1024).toFixed(1) : "—";
    const lifeStr = r.lifetime_sec ? fmtDuration(r.lifetime_sec) : "—";

    const evBadge = r.event === "STARTED"
      ? `<span class="badge badge-green">STARTED</span>`
      : r.event === "TERMINATED"
        ? `<span class="badge badge-grey">ENDED</span>`
        : `<span class="badge badge-blue">STATE</span>`;

    if (cnt > 1 && !isExpanded) {
      /* Collapsed group row. */
      const tr = document.createElement("tr");
      tr.className = "group-row";
      tr.innerHTML = `
        <td><span title="${relAge(r.timestamp)}">${r.timestamp.slice(11,19)}</span></td>
        <td>${evBadge}</td>
        <td class="app-cell">${appCellInner(r.name)} <span class="app-raw">×${cnt}</span>
          <span class="group-expand" data-key="${g.key}" style="cursor:pointer;color:var(--accent);margin-left:4px;">▶ expand</span>
        </td>
        <td>—</td><td>${r.user}</td><td><span class="badge badge-grey">${r.kind}</span></td>
        <td>—</td><td>—</td><td>—</td><td>—</td>
      `;
      trs.push(tr);
    } else {
      /* Show each row in the group (or single row). */
      const rowsToShow = cnt > 1 ? g.rows : [r];
      const isFirst    = true;
      rowsToShow.forEach((row, idx) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><span title="${relAge(row.timestamp)}">${row.timestamp.slice(11,19)}</span></td>
          <td>${evBadge}</td>
          <td class="app-cell">${appCellInner(row.name)}${idx === 0 && cnt > 1 ? ` <span class="group-collapse" data-key="${g.key}" style="cursor:pointer;color:var(--accent);margin-left:4px;">▼ collapse</span>` : ""}</td>
          <td><span class="pid-link" data-pid="${row.pid}" style="cursor:pointer;color:var(--accent)">${row.pid}</span></td>
          <td>${row.user}</td>
          <td><span class="badge badge-grey">${row.kind}</span></td>
          <td>${row.event === "STATE_CHANGED" ? `${row.old_state}→${row.state}` : stateBadge(row.state)}</td>
          <td>${row.threads}</td>
          <td>${(parseInt(row.rss_kb || 0) / 1024).toFixed(1)}</td>
          <td>${row.lifetime_sec ? fmtDuration(row.lifetime_sec) : "—"}</td>
        `;
        trs.push(tr);
      });
    }
  }

  tbody.replaceChildren(...trs);

  /* Wire expand/collapse and PID links. */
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
  tbody.querySelectorAll(".pid-link").forEach(el => {
    el.addEventListener("click", () => {
      state.evPid = el.dataset.pid;
      document.getElementById("event-pid-filter").value = el.dataset.pid;
      renderEvents();
    });
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: NOTIFICATIONS (ALERTS)                                            */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderAlerts() {
  /* Filter: WARNING and CRITICAL only, then by category. */
  let rows = state.alertRows.filter(a => a.severity === "WARNING" || a.severity === "CRITICAL");
  if (state.alertCategoryFilter) rows = rows.filter(a => a.category === state.alertCategoryFilter);

  /* Newest first. */
  rows = [...rows].reverse();

  document.getElementById("alerts-count").textContent = `${rows.length} alerts`;

  const list = document.getElementById("alerts-list");
  if (!list) return;

  if (!rows.length) {
    list.innerHTML = `<div class="empty-state">No important alerts. Everything looks normal.</div>`;
    return;
  }

  const cards = rows.map(a => {
    const isUnread = a.timestamp > state.lastReadTs;
    const { title: fName } = friendlyName(a.name);
    const countHtml = parseInt(a.count) > 1 ? ` <span class="app-raw">×${a.count}</span>` : "";

    const div = document.createElement("div");
    div.className = `alert-item${isUnread ? " alert-unread" : ""}`;

    div.innerHTML = `
      <div class="alert-header">
        ${severityBadge(a.severity)}
        <span class="alert-category">${a.category}</span>
        <span class="alert-name">${fName}${countHtml}</span>
        <span class="alert-time" title="${a.timestamp}">${relAge(a.timestamp)}</span>
      </div>
      <div class="alert-message">${a.message}</div>
      <div class="alert-actions">
        <button class="btn btn-secondary show-proc-btn"
          data-pid="${a.pid}" data-name="${a.name}">Show process activity</button>
      </div>
    `;
    return div;
  });

  list.replaceChildren(...cards);

  /* Wire "Show process activity" buttons. */
  list.querySelectorAll(".show-proc-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const pid  = btn.dataset.pid;
      const name = btn.dataset.name;
      state.evScope = "all";
      if (pid && pid !== "0") {
        state.evPid  = pid;
        state.evName = "";
        document.getElementById("event-pid-filter").value  = pid;
        document.getElementById("event-name-filter").value = "";
      } else {
        state.evName = name;
        state.evPid  = "";
        document.getElementById("event-name-filter").value = name;
        document.getElementById("event-pid-filter").value  = "";
      }
      document.getElementById("ev-scope-filter").value = "all";
      switchTab("events");
      renderEvents();
    });
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* RENDER: KERNEL & SYSTEM                                                   */
/* ══════════════════════════════════════════════════════════════════════════ */

function renderKernel() {
  const rows = state.liveRows;

  /* ── Kernel thread families ──────────────────────────────────────────── */
  const families = [
    { prefix: "kworker/",   key: "kworker"   },
    { prefix: "ksoftirqd/", key: "ksoftirqd" },
    { prefix: "rcu_",       key: "rcu"       },
    { prefix: "migration/", key: "migration" },
    { prefix: "cpuhp/",     key: "cpuhp"     },
  ];

  /* Bucket kernel rows into families; "other" catches the rest. */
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
    const { title, description } = friendlyName(list[0]?.name || "") || {};
    /* Use prefix rule description if available. */
    const { title: fTitle, description: fDesc } = f.key !== "other"
      ? (PREFIX_RULES.find(p => p.prefix === f.prefix) || { title: f.key, description: "" })
      : { title: "Other Kernel Threads", description: "Miscellaneous kernel threads not matching a known family." };

    const totalCpu = list.reduce((s, r) => s + r.cpu_percent, 0);
    const div = document.createElement("div");
    div.className = "kernel-family-card card";
    div.innerHTML = `
      <div class="kf-header">
        <strong>${fTitle}</strong>
        <span class="kf-count">${list.length} threads</span>
        <span class="kf-cpu">${totalCpu.toFixed(1)}% CPU</span>
      </div>
      <div class="kf-desc">${fDesc}</div>
    `;
    return div;
  });
  container.replaceChildren(...cards);

  /* ── System services table ────────────────────────────────────────────── */
  const sysRows = rows.filter(r => r.kind === "SYSTEM")
    .sort((a, b) => b.cpu_percent - a.cpu_percent);

  const tbody = document.getElementById("system-services-tbody");
  if (!tbody) return;

  const trs = sysRows.map(r => {
    const { title } = friendlyName(r.name);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="app-cell">${title !== r.name ? `<span class="app-title">${title}</span> <span class="app-raw">${r.name}</span>` : r.name}</td>
      <td>${r.pid}</td>
      <td>${r.user}</td>
      <td>${stateBadge(r.state)}</td>
      <td>${r.cpu_percent.toFixed(1)}</td>
      <td>${(r.rss_kb / 1024).toFixed(1)}</td>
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

  /* Latest snapshot for big numbers and meters. */
  const latest = sysRows[sysRows.length - 1];

  /* ── Big numbers ─────────────────────────────────────────────────────── */
  document.getElementById("big-cpu").textContent  = `${latest.cpu_percent.toFixed(1)}%`;
  document.getElementById("big-mem").textContent  =
    `${(latest.mem_used_mb / 1024).toFixed(2)} GB / ${(latest.mem_total_mb / 1024).toFixed(2)} GB`;
  document.getElementById("big-swap").textContent = `${latest.swap_used_mb.toFixed(0)} MB`;
  document.getElementById("big-load").textContent = latest.load1.toFixed(2);

  /* ── Pressure meters ─────────────────────────────────────────────────── */
  drawPressureMeter(document.getElementById("meter-cpu"), latest.psi_cpu,  "CPU Pressure");
  drawPressureMeter(document.getElementById("meter-mem"), latest.psi_mem,  "Memory Pressure");
  drawPressureMeter(document.getElementById("meter-io"),  latest.psi_io,   "I/O Pressure");

  /* Notes for unavailable PSI. */
  document.getElementById("psi-cpu-note").textContent = latest.psi_cpu < 0 ? "Pressure data not available on this kernel." : "";
  document.getElementById("psi-mem-note").textContent = latest.psi_mem < 0 ? "Pressure data not available on this kernel." : "";
  document.getElementById("psi-io-note").textContent  = latest.psi_io  < 0 ? "Pressure data not available on this kernel." : "";

  /* ── Line charts — use all rows (up to 600) ──────────────────────────── */
  const slice = sysRows.slice(-600);
  const times = slice.map(r => r.timestamp);

  drawLineChart(document.getElementById("chart-cpu"), [{
    label: "CPU %", color: "#ef4444",
    values: slice.map(r => r.cpu_percent), times,
  }], { yMin: 0, yMax: 100, unit: "%" });

  drawLineChart(document.getElementById("chart-mem"), [{
    label: "Mem %", color: "#3b82f6",
    values: slice.map(r => r.mem_total_mb > 0 ? (r.mem_used_mb / r.mem_total_mb * 100) : 0), times,
  }], { yMin: 0, yMax: 100, unit: "%" });

  drawLineChart(document.getElementById("chart-swap"), [{
    label: "Swap MB", color: "#f59e0b",
    values: slice.map(r => r.swap_used_mb), times,
  }], { unit: " MB" });

  /* Pressure chart: clamp -1 to 0, draw multi-series. */
  const clamp = v => v < 0 ? 0 : v;
  drawLineChart(document.getElementById("chart-pressure"), [
    { label: "CPU",  color: "#ef4444", values: slice.map(r => clamp(r.psi_cpu)), times },
    { label: "Mem",  color: "#3b82f6", values: slice.map(r => clamp(r.psi_mem)), times },
    { label: "I/O",  color: "#f59e0b", values: slice.map(r => clamp(r.psi_io)),  times },
  ], { yMin: 0, unit: "%" });

  /* ── Top 10 CPU / Mem horizontal bars ───────────────────────────────── */
  const liveRows = state.liveRows;

  const topCpu = [...liveRows].sort((a, b) => b.cpu_percent - a.cpu_percent).slice(0, 10);
  drawHBar(document.getElementById("hbar-cpu"),
    topCpu.map(r => ({ label: friendlyName(r.name).title, value: r.cpu_percent, color: "#ef4444" })),
    { unit: "%" }
  );

  const topMem = [...liveRows].sort((a, b) => b.rss_kb - a.rss_kb).slice(0, 10);
  drawHBar(document.getElementById("hbar-mem"),
    topMem.map(r => ({ label: friendlyName(r.name).title, value: r.rss_kb / 1024, color: "#3b82f6" })),
    { unit: " MB" }
  );

  /* ── Workload breakdown (excluding KERNEL, skip "-") ─────────────────── */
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
/* TAB SWITCHING                                                             */
/* ══════════════════════════════════════════════════════════════════════════ */

function switchTab(name) {
  state.activeTab = name;

  /* Update tab button active class. */
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === name);
  });
  /* Show the right panel. */
  document.querySelectorAll(".tab-panel").forEach(panel => {
    panel.classList.toggle("active", panel.id === `tab-${name}`);
  });

  /* Trigger a render of the newly active tab if we have data. */
  if (name === "live"   && state.liveRows.length)   renderLive();
  if (name === "events" && state.eventsRows.length)  renderEvents();
  if (name === "alerts" && state.alertRows.length)   renderAlerts();
  if (name === "kernel" && state.liveRows.length)    renderKernel();
  if (name === "perf"   && state.systemRows.length)  renderPerf();
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* INIT & EVENT WIRING                                                       */
/* ══════════════════════════════════════════════════════════════════════════ */

function initDashboard() {
  /* Tab buttons. */
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  /* Bell opens notifications tab and marks all read. */
  document.getElementById("bell-btn")?.addEventListener("click", () => {
    switchTab("alerts");
  });

  /* Pause toggle. */
  document.getElementById("pause-toggle")?.addEventListener("change", e => {
    state.paused = e.target.checked;
  });

  /* ── Live tab controls ─────────────────────────────────────────────── */

  /* Scope buttons. */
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

  /* View toggle button (Flat / Tree). */
  const viewToggleBtn = document.getElementById("live-view-toggle");
  if (viewToggleBtn) {
    viewToggleBtn.addEventListener("click", () => {
      state.liveView = state.liveView === "flat" ? "tree" : "flat";
      viewToggleBtn.textContent = state.liveView === "flat" ? "🌲 Tree view" : "☰ Flat view";
      state.liveCollapsed.clear();
      renderLive();
    });
  }

  /* Search box — preserve across refreshes. */
  const searchInput = document.getElementById("live-search");
  if (searchInput) {
    searchInput.addEventListener("input", e => {
      state.liveSearch = e.target.value;
      renderLive();
    });
  }

  /* Sortable column headers. */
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

  /* ── Events tab controls ───────────────────────────────────────────── */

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
    state.evScope = e.target.value;
    renderEvents();
  });
  document.getElementById("event-type-filter")?.addEventListener("change", e => {
    state.evType = e.target.value;
    renderEvents();
  });
  document.getElementById("event-name-filter")?.addEventListener("input", e => {
    state.evName = e.target.value;
    renderEvents();
  });
  document.getElementById("event-pid-filter")?.addEventListener("input", e => {
    state.evPid = e.target.value;
    renderEvents();
  });
  document.getElementById("event-time-filter")?.addEventListener("change", e => {
    state.evTimeRange = e.target.value;
    renderEvents();
  });
  document.getElementById("event-watched-filter")?.addEventListener("change", e => {
    state.evWatchedOnly = e.target.checked;
    renderEvents();
  });

  document.getElementById("event-clear-filters")?.addEventListener("click", () => {
    state.evType = ""; state.evName = ""; state.evPid = "";
    state.evWatchedOnly = false; state.evTimeRange = "5min"; state.evScope = "user";
    document.getElementById("ev-scope-filter").value      = "user";
    document.getElementById("event-type-filter").value    = "";
    document.getElementById("event-name-filter").value    = "";
    document.getElementById("event-pid-filter").value     = "";
    document.getElementById("event-time-filter").value    = "5min";
    document.getElementById("event-watched-filter").checked = false;
    renderEvents();
  });

  /* Show-more button. */
  document.getElementById("events-show-more-btn")?.addEventListener("click", () => {
    state.evShownCount += 300;
    renderEvents();
  });

  /* ── Alerts tab controls ───────────────────────────────────────────── */

  document.getElementById("alert-category-filter")?.addEventListener("change", e => {
    state.alertCategoryFilter = e.target.value;
    renderAlerts();
  });

  document.getElementById("mark-read-btn")?.addEventListener("click", () => {
    /* Mark all current alerts as read by advancing lastReadTs. */
    if (state.alertRows.length) {
      const latest = [...state.alertRows].sort((a, b) => a.timestamp < b.timestamp ? 1 : -1)[0];
      state.lastReadTs = latest.timestamp;
      localStorage.setItem("pal_last_read_ts", state.lastReadTs);
      state.unreadCount = 0;
      updateUnreadBadge(0);
      renderAlerts();
    }
  });

  /* ── Start polling ─────────────────────────────────────────────────── */
  fetchAll();
  setInterval(fetchAll, 2000);
}

/* Start when the DOM is ready. */
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDashboard);
} else {
  initDashboard();
}
