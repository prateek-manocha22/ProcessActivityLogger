/* Store dashboard state across 2-second refreshes so filters and sorting persist. */
const LAST_READ_KEY = "pal_last_read_alert_ts";
const REFRESH_MS = 2000;

const state = {
  activeTab: "live",
  liveRows: [],
  liveError: "",
  liveSortKey: "cpu_percent",
  liveSortDir: "desc",
  liveSearch: "",

  eventRows: [],
  eventsError: "",
  eventTypeFilter: "",
  eventNameFilter: "",
  eventPidFilter: "",

  alertRows: [],
  alertsError: "",
  alertSeverityFilter: "",
  lastReadTs: localStorage.getItem(LAST_READ_KEY) || ""
};

/* Parse CSV text into rows while skipping header, blank lines, and short lines. */
function parseCsv(text, expectedColumns) {
  const lines = text.split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      continue;
    }
    const cols = line.split(",");
    if (cols.length < expectedColumns) {
      continue;
    }
    rows.push(cols);
  }
  return rows;
}

/* Format memory from kilobytes to megabytes with one decimal place. */
function formatMb(rssKb) {
  const num = Number(rssKb);
  if (!Number.isFinite(num)) {
    return "0.0";
  }
  return (num / 1024).toFixed(1);
}

/* Format duration seconds into human-friendly units such as "1m 20s". */
function formatDuration(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;

  if (hours > 0) {
    return `${hours}h ${mins}m ${rem}s`;
  }
  if (mins > 0) {
    return `${mins}m ${rem}s`;
  }
  return `${rem}s`;
}

/* Create a coloured pill badge element safely using textContent. */
function makeBadge(label, colorClass) {
  const span = document.createElement("span");
  span.className = `badge ${colorClass}`;
  span.textContent = label;
  return span;
}

/* Map Linux process state codes to badge colors. */
function stateBadgeClass(procState) {
  switch (procState) {
    case "R":
      return "badge-green";
    case "S":
      return "badge-grey";
    case "Z":
      return "badge-red";
    case "T":
      return "badge-orange";
    case "D":
      return "badge-yellow";
    default:
      return "badge-grey";
  }
}

/* Map lifecycle event names to badge colors. */
function eventBadgeClass(eventName) {
  switch (eventName) {
    case "STARTED":
      return "badge-green";
    case "TERMINATED":
      return "badge-red";
    case "STATE_CHANGED":
      return "badge-orange";
    default:
      return "badge-grey";
  }
}

/* Map alert severity levels to badge colors. */
function severityBadgeClass(severity) {
  switch (severity) {
    case "INFO":
      return "badge-blue";
    case "WARNING":
      return "badge-yellow";
    case "CRITICAL":
      return "badge-red";
    default:
      return "badge-grey";
  }
}

/* Switch between the three dashboard tabs. */
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });
}

/* Update the top-bar status dot based on live.csv's Last-Modified header. */
function updateLoggerStatus(isRunning) {
  const dot = document.getElementById("status-dot");
  const text = document.getElementById("status-text");
  if (isRunning) {
    dot.classList.remove("dot-red");
    dot.classList.add("dot-green");
    text.textContent = "Logger is running";
  } else {
    dot.classList.remove("dot-green");
    dot.classList.add("dot-red");
    text.textContent = "Logger is not running";
  }
}

/* Update the top-bar last-updated clock using local time. */
function updateLastUpdatedClock() {
  const el = document.getElementById("last-updated");
  const now = new Date();
  el.textContent = `Last updated: ${now.toLocaleTimeString()}`;
}

/* Render summary cards and the filtered, sorted Live Processes table. */
function renderLive() {
  const notice = document.getElementById("live-notice");
  const tbody = document.getElementById("live-tbody");
  const countEl = document.getElementById("live-count");

  let running = 0;
  let sleeping = 0;
  let zombies = 0;
  let totalThreads = 0;

  for (const row of state.liveRows) {
    if (row.state === "R") running++;
    if (row.state === "S") sleeping++;
    if (row.state === "Z") zombies++;
    totalThreads += row.threads;
  }

  document.getElementById("stat-total").textContent = String(state.liveRows.length);
  document.getElementById("stat-running").textContent = String(running);
  document.getElementById("stat-sleeping").textContent = String(sleeping);
  document.getElementById("stat-zombies").textContent = String(zombies);
  document.getElementById("stat-threads").textContent = String(totalThreads);

  if (state.liveError) {
    notice.textContent = state.liveError;
    notice.classList.remove("hidden");
  } else {
    notice.classList.add("hidden");
  }

  const query = state.liveSearch.trim().toLowerCase();
  const filtered = state.liveRows.filter((row) => {
    if (!query) {
      return true;
    }
    return (
      row.name.toLowerCase().includes(query) ||
      row.user.toLowerCase().includes(query) ||
      String(row.pid).includes(query)
    );
  });

  const key = state.liveSortKey;
  const dir = state.liveSortDir === "asc" ? 1 : -1;

  filtered.sort((a, b) => {
    const va = a[key];
    const vb = b[key];
    if (typeof va === "number" && typeof vb === "number") {
      if (va !== vb) {
        return (va - vb) * dir;
      }
      return a.pid - b.pid;
    }
    const cmp = String(va).localeCompare(String(vb));
    if (cmp !== 0) {
      return cmp * dir;
    }
    return a.pid - b.pid;
  });

  /* Refresh sort arrow indicators in table headers. */
  document.querySelectorAll("#live-table th.sortable").forEach((th) => {
    const arrow = th.querySelector(".sort-arrow");
    th.classList.remove("sorted-asc", "sorted-desc");
    if (th.dataset.sort === key) {
      th.classList.add(state.liveSortDir === "asc" ? "sorted-asc" : "sorted-desc");
      arrow.textContent = state.liveSortDir === "asc" ? "▲" : "▼";
    } else {
      arrow.textContent = "";
    }
  });

  const frag = document.createDocumentFragment();
  for (const row of filtered) {
    const tr = document.createElement("tr");

    const cells = [
      { text: String(row.pid), cls: "mono" },
      { text: String(row.ppid), cls: "mono" },
      { text: row.name },
      { text: row.user },
      { badge: makeBadge(row.state, stateBadgeClass(row.state)) },
      { text: row.cpu_percent.toFixed(1), cls: "mono" },
      { text: formatMb(row.rss_kb), cls: "mono" },
      { text: String(row.threads), cls: "mono" },
      { text: String(row.priority), cls: "mono" },
      { text: String(row.nice), cls: "mono" },
      { text: row.start_time, cls: "mono" }
    ];

    for (const cell of cells) {
      const td = document.createElement("td");
      if (cell.cls) {
        td.className = cell.cls;
      }
      if (cell.badge) {
        td.appendChild(cell.badge);
      } else {
        td.textContent = cell.text;
      }
      tr.appendChild(td);
    }

    frag.appendChild(tr);
  }

  tbody.replaceChildren(frag);
  countEl.textContent = `${filtered.length} of ${state.liveRows.length} processes`;
}

/* Render up to 500 newest matching events in Tab 2. */
function renderEvents() {
  const notice = document.getElementById("events-notice");
  const tbody = document.getElementById("events-tbody");
  const countEl = document.getElementById("events-count");

  if (state.eventsError) {
    notice.textContent = state.eventsError;
    notice.classList.remove("hidden");
  } else {
    notice.classList.add("hidden");
  }

  const typeFilter = state.eventTypeFilter;
  const nameFilter = state.eventNameFilter.trim().toLowerCase();
  const pidFilter = state.eventPidFilter.trim();

  /* Iterate newest-first and collect at most 500 matching events. */
  const matched = [];
  for (let i = state.eventRows.length - 1; i >= 0 && matched.length < 500; i--) {
    const ev = state.eventRows[i];
    if (typeFilter && ev.event !== typeFilter) {
      continue;
    }
    if (nameFilter && !ev.name.toLowerCase().includes(nameFilter)) {
      continue;
    }
    if (pidFilter && String(ev.pid) !== pidFilter) {
      continue;
    }
    matched.push(ev);
  }

  const frag = document.createDocumentFragment();
  for (const ev of matched) {
    const tr = document.createElement("tr");

    const tdTime = document.createElement("td");
    tdTime.className = "mono";
    tdTime.textContent = ev.timestamp;
    tr.appendChild(tdTime);

    const tdEvent = document.createElement("td");
    tdEvent.appendChild(makeBadge(ev.event, eventBadgeClass(ev.event)));
    tr.appendChild(tdEvent);

    /* Make PID clickable so users can inspect a process's complete lifecycle. */
    const tdPid = document.createElement("td");
    tdPid.className = "mono";
    const pidBtn = document.createElement("button");
    pidBtn.type = "button";
    pidBtn.className = "pid-link";
    pidBtn.textContent = String(ev.pid);
    pidBtn.title = "Filter events to this PID";
    pidBtn.addEventListener("click", () => {
      state.eventPidFilter = String(ev.pid);
      document.getElementById("event-pid-filter").value = state.eventPidFilter;
      renderEvents();
    });
    tdPid.appendChild(pidBtn);
    tr.appendChild(tdPid);

    const tdPpid = document.createElement("td");
    tdPpid.className = "mono";
    tdPpid.textContent = String(ev.ppid);
    tr.appendChild(tdPpid);

    const tdName = document.createElement("td");
    tdName.textContent = ev.name;
    tr.appendChild(tdName);

    const tdState = document.createElement("td");
    tdState.className = "mono";
    tdState.textContent = ev.event === "STATE_CHANGED" ? `${ev.old_state} -> ${ev.state}` : ev.state;
    tr.appendChild(tdState);

    const tdUser = document.createElement("td");
    tdUser.textContent = ev.user;
    tr.appendChild(tdUser);

    const tdThreads = document.createElement("td");
    tdThreads.className = "mono";
    tdThreads.textContent = String(ev.threads);
    tr.appendChild(tdThreads);

    const tdMem = document.createElement("td");
    tdMem.className = "mono";
    tdMem.textContent = formatMb(ev.rss_kb);
    tr.appendChild(tdMem);

    const tdLife = document.createElement("td");
    tdLife.className = "mono";
    tdLife.textContent = ev.event === "TERMINATED" ? formatDuration(ev.lifetime_sec) : "-";
    tr.appendChild(tdLife);

    frag.appendChild(tr);
  }

  tbody.replaceChildren(frag);
  countEl.textContent = `${matched.length} events shown`;
}

/* Determine whether an alert timestamp is newer than the last read timestamp. */
function isAlertUnread(alertTimestamp) {
  if (!state.lastReadTs) {
    return true;
  }
  return alertTimestamp > state.lastReadTs;
}

/* Render unread badge count and the newest-first Notifications list in Tab 3. */
function renderAlerts() {
  const notice = document.getElementById("alerts-notice");
  const listEl = document.getElementById("alerts-list");
  const countEl = document.getElementById("alerts-count");
  const badgeEl = document.getElementById("unread-badge");

  if (state.alertsError) {
    notice.textContent = state.alertsError;
    notice.classList.remove("hidden");
  } else {
    notice.classList.add("hidden");
  }

  let unreadTotal = 0;
  for (const al of state.alertRows) {
    if (isAlertUnread(al.timestamp)) {
      unreadTotal++;
    }
  }

  if (unreadTotal > 0) {
    badgeEl.textContent = unreadTotal > 99 ? "99+" : String(unreadTotal);
    badgeEl.classList.remove("hidden");
  } else {
    badgeEl.classList.add("hidden");
  }

  const sevFilter = state.alertSeverityFilter;
  const filtered = [];
  for (let i = state.alertRows.length - 1; i >= 0; i--) {
    const al = state.alertRows[i];
    if (sevFilter && al.severity !== sevFilter) {
      continue;
    }
    filtered.push(al);
  }

  const frag = document.createDocumentFragment();
  for (const al of filtered) {
    const item = document.createElement("div");
    item.className = `alert-item${isAlertUnread(al.timestamp) ? " unread" : ""}`;

    item.appendChild(makeBadge(al.severity, severityBadgeClass(al.severity)));

    const timeEl = document.createElement("span");
    timeEl.className = "alert-time mono";
    timeEl.textContent = al.timestamp;
    item.appendChild(timeEl);

    const msgEl = document.createElement("span");
    msgEl.className = "alert-message";
    msgEl.textContent = al.message;
    item.appendChild(msgEl);

    frag.appendChild(item);
  }

  listEl.replaceChildren(frag);
  countEl.textContent = `${filtered.length} alerts (${unreadTotal} unread)`;
}

/* Fetch logs/live.csv, parse process rows, and check logger liveness. */
async function fetchLive() {
  try {
    const res = await fetch("../logs/live.csv", { cache: "no-store" });
    if (!res.ok) {
      state.liveRows = [];
      state.liveError = "logs/live.csv not found. Start the C logger (./build/logger) to view live processes.";
      updateLoggerStatus(false);
      renderLive();
      return;
    }

    const lastModified = res.headers.get("Last-Modified");
    let isFresh = false;
    if (lastModified) {
      const modMs = Date.parse(lastModified);
      if (!Number.isNaN(modMs) && Date.now() - modMs <= 8000) {
        isFresh = true;
      }
    }
    updateLoggerStatus(isFresh);

    const text = await res.text();
    const rawRows = parseCsv(text, 11);
    state.liveRows = rawRows.map((c) => ({
      pid: Number(c[0]) || 0,
      ppid: Number(c[1]) || 0,
      name: c[2],
      user: c[3],
      state: c[4],
      cpu_percent: Number(c[5]) || 0,
      rss_kb: Number(c[6]) || 0,
      threads: Number(c[7]) || 0,
      priority: Number(c[8]) || 0,
      nice: Number(c[9]) || 0,
      start_time: c[10]
    }));
    state.liveError = "";
  } catch (err) {
    state.liveRows = [];
    state.liveError = "Unable to read logs/live.csv. Make sure the HTTP server is running from the project root.";
    updateLoggerStatus(false);
  }
  renderLive();
}

/* Fetch logs/events.csv and parse process lifecycle rows. */
async function fetchEvents() {
  try {
    const res = await fetch("../logs/events.csv", { cache: "no-store" });
    if (!res.ok) {
      state.eventRows = [];
      state.eventsError = "No event log found yet (logs/events.csv). Events appear once processes start or stop.";
      renderEvents();
      return;
    }

    const text = await res.text();
    const rawRows = parseCsv(text, 11);
    state.eventRows = rawRows.map((c) => ({
      timestamp: c[0],
      event: c[1],
      pid: Number(c[2]) || 0,
      ppid: Number(c[3]) || 0,
      name: c[4],
      state: c[5],
      old_state: c[6],
      user: c[7],
      threads: Number(c[8]) || 0,
      rss_kb: Number(c[9]) || 0,
      lifetime_sec: Number(c[10]) || 0
    }));
    state.eventsError = "";
  } catch (err) {
    state.eventRows = [];
    state.eventsError = "Unable to read logs/events.csv.";
  }
  renderEvents();
}

/* Fetch logs/alerts.csv and parse alert notifications. */
async function fetchAlerts() {
  try {
    const res = await fetch("../logs/alerts.csv", { cache: "no-store" });
    if (!res.ok) {
      state.alertRows = [];
      state.alertsError = "No alerts recorded yet (logs/alerts.csv).";
      renderAlerts();
      return;
    }

    const text = await res.text();
    const rawRows = parseCsv(text, 3);
    state.alertRows = rawRows.map((c) => ({
      timestamp: c[0],
      severity: c[1],
      message: c[2]
    }));
    state.alertsError = "";
  } catch (err) {
    state.alertRows = [];
    state.alertsError = "Unable to read logs/alerts.csv.";
  }
  renderAlerts();
}

/* Refresh all three CSV sources in parallel every polling cycle. */
async function refreshAll() {
  await Promise.all([fetchLive(), fetchEvents(), fetchAlerts()]);
  updateLastUpdatedClock();
}

/* Wire up tab navigation, sorting, filtering, bell shortcut, and polling timer. */
function initDashboard() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("bell-btn").addEventListener("click", () => {
    switchTab("alerts");
  });

  document.getElementById("live-search").addEventListener("input", (e) => {
    state.liveSearch = e.target.value;
    renderLive();
  });

  document.querySelectorAll("#live-table th.sortable").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (state.liveSortKey === key) {
        state.liveSortDir = state.liveSortDir === "asc" ? "desc" : "asc";
      } else {
        state.liveSortKey = key;
        state.liveSortDir = key === "name" || key === "user" || key === "state" ? "asc" : "desc";
      }
      renderLive();
    });
  });

  document.getElementById("event-type-filter").addEventListener("change", (e) => {
    state.eventTypeFilter = e.target.value;
    renderEvents();
  });

  document.getElementById("event-name-filter").addEventListener("input", (e) => {
    state.eventNameFilter = e.target.value;
    renderEvents();
  });

  document.getElementById("event-pid-filter").addEventListener("input", (e) => {
    state.eventPidFilter = e.target.value;
    renderEvents();
  });

  document.getElementById("event-clear-filters").addEventListener("click", () => {
    state.eventTypeFilter = "";
    state.eventNameFilter = "";
    state.eventPidFilter = "";
    document.getElementById("event-type-filter").value = "";
    document.getElementById("event-name-filter").value = "";
    document.getElementById("event-pid-filter").value = "";
    renderEvents();
  });

  document.getElementById("alert-severity-filter").addEventListener("change", (e) => {
    state.alertSeverityFilter = e.target.value;
    renderAlerts();
  });

  document.getElementById("mark-read-btn").addEventListener("click", () => {
    if (state.alertRows.length === 0) {
      return;
    }
    let newestTs = state.lastReadTs;
    for (const al of state.alertRows) {
      if (!newestTs || al.timestamp > newestTs) {
        newestTs = al.timestamp;
      }
    }
    state.lastReadTs = newestTs;
    localStorage.setItem(LAST_READ_KEY, newestTs);
    renderAlerts();
  });

  refreshAll();
  setInterval(refreshAll, REFRESH_MS);
}

document.addEventListener("DOMContentLoaded", initDashboard);
