/**
 * charts.js — Plain SVG chart utilities. No dependencies.
 * Reads theme colours via PAL.cssVar(...) at draw time.
 *
 * Exported helpers:
 *   drawLineChart(container, seriesList, opts)
 *   drawHBar(container, rows, opts)
 *   drawPressureMeter(container, value, label, opts)
 */

/* Return a text representation of a number rounded to 1 decimal. */
function fmtNum(v) {
  return Number.isFinite(v) ? v.toFixed(1) : "0.0";
}

/* Resolve a CSS variable name (or return raw color if not a --var). */
function resolveColor(tokenOrVar) {
  if (!tokenOrVar) return PAL.cssVar("--accent");
  if (tokenOrVar.startsWith("--")) return PAL.cssVar(tokenOrVar);
  const m = /^var\((--[^)]+)\)$/.exec(tokenOrVar);
  if (m) return PAL.cssVar(m[1]);
  return tokenOrVar;
}

/* Map a data value to an SVG Y coordinate given the chart viewport. */
function yScale(value, minVal, maxVal, chartH) {
  if (maxVal <= minVal) return chartH;
  return chartH - ((value - minVal) / (maxVal - minVal)) * chartH;
}

/* Map an index to an SVG X coordinate. */
function xScale(i, total, chartW) {
  if (total <= 1) return 0;
  return (i / (total - 1)) * chartW;
}

/* Build an SVG polyline points string from an array of [x,y] pairs. */
function buildPoints(pairs) {
  return pairs.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

let gradSeq = 0;

/**
 * Draw one or more line series into a container element as a plain SVG.
 *
 * @param {HTMLElement} container  — Element to put the SVG into (replaces children).
 * @param {Array}       seriesList — [{ label, color, values: number[], times: string[] }]
 * @param {Object}      opts       — { width, height, yMin, yMax, unit, emptyMessage }
 */
function drawLineChart(container, seriesList, opts = {}) {
  if (!container) return;
  const W    = opts.width  || 600;
  const H    = opts.height || 220;
  const PAD  = { top: 14, right: 16, bottom: 38, left: 52 };
  const cW   = W - PAD.left - PAD.right;
  const cH   = H - PAD.top  - PAD.bottom;
  const unit = opts.unit || "";

  const borderCol = PAL.cssVar("--border");
  const mutedCol  = PAL.cssVar("--muted");
  const panelCol  = PAL.cssVar("--panel-strong");

  /* Determine the visible Y range across all series. */
  let allVals = [];
  for (const s of seriesList) allVals = allVals.concat(s.values);
  const dataMin = allVals.length ? Math.min(...allVals) : 0;
  const dataMax = allVals.length ? Math.max(...allVals) : 0;
  const yMin = opts.yMin != null ? opts.yMin : Math.max(0, dataMin - (dataMax - dataMin) * 0.1);
  let   yMax = opts.yMax != null ? opts.yMax : (dataMax > yMin ? dataMax * 1.15 : yMin + 10);
  if (opts.minYMax != null && yMax < opts.minYMax) yMax = opts.minYMax;

  /* 4 horizontal grid lines (5 ticks including min and max). */
  const TICKS = 4;
  const yGridLines = [];
  for (let i = 0; i <= TICKS; i++) {
    const v = yMin + ((yMax - yMin) * i) / TICKS;
    const y = yScale(v, yMin, yMax, cH);
    yGridLines.push({ v, y });
  }

  let tooltipEl = null;
  const ns = "http://www.w3.org/2000/svg";

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width",  "100%");
  svg.setAttribute("height", String(H));
  svg.style.display = "block";
  svg.style.overflow = "visible";

  const defs = document.createElementNS(ns, "defs");
  svg.appendChild(defs);

  const g = document.createElementNS(ns, "g");
  g.setAttribute("transform", `translate(${PAD.left},${PAD.top})`);

  /* Background. */
  const bg = document.createElementNS(ns, "rect");
  bg.setAttribute("width",  String(cW));
  bg.setAttribute("height", String(cH));
  bg.setAttribute("fill",   panelCol);
  bg.setAttribute("rx",     "6");
  g.appendChild(bg);

  /* Y-axis grid lines and 12px labels. */
  for (const { v, y } of yGridLines) {
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", "0");
    line.setAttribute("y1", y.toFixed(1));
    line.setAttribute("x2", String(cW));
    line.setAttribute("y2", y.toFixed(1));
    line.setAttribute("stroke", borderCol);
    line.setAttribute("stroke-width", "1");
    g.appendChild(line);

    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", "-8");
    label.setAttribute("y", (y + 4).toFixed(1));
    label.setAttribute("text-anchor", "end");
    label.setAttribute("font-size",   "12");
    label.setAttribute("fill",        mutedCol);
    label.textContent = fmtNum(v) + unit;
    g.appendChild(label);
  }

  const nPoints = seriesList.length ? seriesList[0].values.length : 0;

  /* X-axis 12px time labels (first and last). */
  if (nPoints > 0 && seriesList[0].times && seriesList[0].times.length) {
    const times = seriesList[0].times;
    [[0, "start"], [nPoints - 1, "end"]].forEach(([idx, anchor]) => {
      const tx = xScale(idx, nPoints, cW);
      const tl = document.createElementNS(ns, "text");
      tl.setAttribute("x", tx.toFixed(1));
      tl.setAttribute("y", String(cH + 18));
      tl.setAttribute("text-anchor", anchor === "start" ? "start" : "end");
      tl.setAttribute("font-size", "12");
      tl.setAttribute("fill", mutedCol);
      tl.textContent = (times[idx] || "").slice(11, 19);
      g.appendChild(tl);
    });
  }

  /* Optional empty message when all values are 0. */
  if (opts.emptyMessage && allVals.length && allVals.every(v => v === 0)) {
    const msg = document.createElementNS(ns, "text");
    msg.setAttribute("x", String(cW / 2));
    msg.setAttribute("y", String(cH / 2));
    msg.setAttribute("text-anchor", "middle");
    msg.setAttribute("font-size", "12");
    msg.setAttribute("fill", mutedCol);
    msg.textContent = opts.emptyMessage;
    g.appendChild(msg);
  }

  /* Crosshair line shared across series. */
  const crosshair = document.createElementNS(ns, "line");
  crosshair.setAttribute("y1", "0");
  crosshair.setAttribute("y2", String(cH));
  crosshair.setAttribute("stroke", mutedCol);
  crosshair.setAttribute("stroke-width", "1");
  crosshair.setAttribute("stroke-dasharray", "3 3");
  crosshair.style.display = "none";
  g.appendChild(crosshair);

  /* Draw each series. */
  for (const series of seriesList) {
    const { values, times = [] } = series;
    const color = resolveColor(series.color);
    if (!values.length) continue;

    const coords = values.map((v, i) => [
      xScale(i, values.length, cW),
      yScale(v, yMin, yMax, cH)
    ]);

    /* Soft gradient area under the line. */
    const gradId = `pal-grad-${++gradSeq}`;
    const grad = document.createElementNS(ns, "linearGradient");
    grad.setAttribute("id", gradId);
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "0");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "1");

    const stop1 = document.createElementNS(ns, "stop");
    stop1.setAttribute("offset", "0%");
    stop1.setAttribute("stop-color", color);
    stop1.setAttribute("stop-opacity", "0.26");

    const stop2 = document.createElementNS(ns, "stop");
    stop2.setAttribute("offset", "100%");
    stop2.setAttribute("stop-color", color);
    stop2.setAttribute("stop-opacity", "0");

    grad.appendChild(stop1);
    grad.appendChild(stop2);
    defs.appendChild(grad);

    const areaPoints = [
      `0,${cH}`,
      ...coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`),
      `${cW},${cH}`
    ].join(" ");

    const area = document.createElementNS(ns, "polygon");
    area.setAttribute("points", areaPoints);
    area.setAttribute("fill",   `url(#${gradId})`);
    g.appendChild(area);

    /* 2px line with rounded joins. */
    const polyline = document.createElementNS(ns, "polyline");
    polyline.setAttribute("points",          buildPoints(coords));
    polyline.setAttribute("fill",            "none");
    polyline.setAttribute("stroke",          color);
    polyline.setAttribute("stroke-width",    "2");
    polyline.setAttribute("stroke-linejoin", "round");
    polyline.setAttribute("stroke-linecap",  "round");
    g.appendChild(polyline);

    /* Hover overlay strip per data point. */
    if (nPoints > 0) {
      const slotW = cW / Math.max(nPoints - 1, 1);
      for (let i = 0; i < values.length; i++) {
        const cx = xScale(i, values.length, cW);
        const cy = yScale(values[i], yMin, yMax, cH);
        const hit = document.createElementNS(ns, "rect");
        hit.setAttribute("x",       String(cx - slotW / 2));
        hit.setAttribute("y",       "0");
        hit.setAttribute("width",   String(slotW));
        hit.setAttribute("height",  String(cH));
        hit.setAttribute("fill",    "transparent");
        hit.style.cursor = "crosshair";
        hit.addEventListener("mouseenter", () => {
          if (!tooltipEl) {
            tooltipEl = document.createElement("div");
            tooltipEl.className = "chart-tooltip";
            document.body.appendChild(tooltipEl);
          }
          tooltipEl.textContent = `${series.label}: ${fmtNum(values[i])}${unit}  ${(times[i] || "").slice(11, 19)}`;
          tooltipEl.style.display = "block";

          crosshair.setAttribute("x1", cx.toFixed(1));
          crosshair.setAttribute("x2", cx.toFixed(1));
          crosshair.style.display = "block";

          const existing = g.querySelector(".chart-dot");
          if (existing) existing.remove();
          const dot = document.createElementNS(ns, "circle");
          dot.setAttribute("cx", cx.toFixed(1));
          dot.setAttribute("cy", cy.toFixed(1));
          dot.setAttribute("r", "4");
          dot.setAttribute("fill", color);
          dot.setAttribute("class", "chart-dot");
          g.appendChild(dot);
        });
        hit.addEventListener("mousemove", (e) => {
          if (tooltipEl) {
            tooltipEl.style.left = `${e.clientX + 12}px`;
            tooltipEl.style.top  = `${e.clientY - 28}px`;
          }
        });
        hit.addEventListener("mouseleave", () => {
          if (tooltipEl) tooltipEl.style.display = "none";
          crosshair.style.display = "none";
          const dot = g.querySelector(".chart-dot");
          if (dot) dot.remove();
        });
        g.appendChild(hit);
      }
    }
  }

  /* Legend for multi-series charts. */
  if (seriesList.length > 1) {
    let lx = 4;
    for (const s of seriesList) {
      const col = resolveColor(s.color);
      const dot = document.createElementNS(ns, "circle");
      dot.setAttribute("cx", String(lx + 5));
      dot.setAttribute("cy", String(cH + 31));
      dot.setAttribute("r",  "4");
      dot.setAttribute("fill", col);
      g.appendChild(dot);
      const lt = document.createElementNS(ns, "text");
      lt.setAttribute("x", String(lx + 14));
      lt.setAttribute("y", String(cH + 35));
      lt.setAttribute("font-size", "12");
      lt.setAttribute("fill", mutedCol);
      lt.textContent = s.label || "";
      g.appendChild(lt);
      lx += 86;
    }
  }

  svg.appendChild(g);
  container.replaceChildren(svg);
}

/**
 * Draw a horizontal bar chart into container.
 * @param {HTMLElement} container
 * @param {Array}       rows  — [{ label, value, color }] sorted descending
 * @param {Object}      opts  — { maxValue, unit, barHeight }
 */
function drawHBar(container, rows, opts = {}) {
  if (!container) return;
  const barH   = opts.barHeight || 22;
  const PAD    = { left: 145, right: 64 };
  const H      = Math.max(rows.length * (barH + 6) + 8, 30);
  const W      = 500;
  const maxVal = opts.maxValue || Math.max(...rows.map(r => r.value), 1);
  const unit   = opts.unit || "";
  const ns     = "http://www.w3.org/2000/svg";

  const textCol  = PAL.cssVar("--text");
  const mutedCol = PAL.cssVar("--muted");
  const trackCol = PAL.cssVar("--panel-strong");

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width",  "100%");
  svg.setAttribute("height", String(H));

  rows.forEach((row, i) => {
    const y    = i * (barH + 6) + 4;
    const barW = ((row.value || 0) / maxVal) * (W - PAD.left - PAD.right);
    const col  = resolveColor(row.color);

    /* Row label. */
    const lbl = document.createElementNS(ns, "text");
    lbl.setAttribute("x", String(PAD.left - 8));
    lbl.setAttribute("y", String(y + barH - 6));
    lbl.setAttribute("text-anchor", "end");
    lbl.setAttribute("font-size",   "12");
    lbl.setAttribute("fill",        textCol);
    lbl.textContent = row.label.length > 18 ? row.label.slice(0, 17) + "…" : row.label;
    svg.appendChild(lbl);

    /* Background track. */
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x",      String(PAD.left));
    bg.setAttribute("y",      String(y));
    bg.setAttribute("width",  String(W - PAD.left - PAD.right));
    bg.setAttribute("height", String(barH));
    bg.setAttribute("fill",   trackCol);
    bg.setAttribute("rx",     "4");
    svg.appendChild(bg);

    /* Filled bar. */
    if (barW > 0) {
      const bar = document.createElementNS(ns, "rect");
      bar.setAttribute("x",      String(PAD.left));
      bar.setAttribute("y",      String(y));
      bar.setAttribute("width",  barW.toFixed(1));
      bar.setAttribute("height", String(barH));
      bar.setAttribute("fill",   col);
      bar.setAttribute("rx",     "4");
      svg.appendChild(bar);
    }

    /* Value label. */
    const vl = document.createElementNS(ns, "text");
    vl.setAttribute("x",         String(PAD.left + (W - PAD.left - PAD.right) + 8));
    vl.setAttribute("y",         String(y + barH - 6));
    vl.setAttribute("font-size", "12");
    vl.setAttribute("fill",      mutedCol);
    vl.textContent = fmtNum(row.value) + unit;
    svg.appendChild(vl);
  });

  container.replaceChildren(svg);
}

/**
 * Draw a semicircular pressure meter gauge (without duplicate title).
 * @param {HTMLElement} container
 * @param {number}      value   — 0–100 or -1 for N/A
 * @param {string}      label
 * @param {Object}      opts    — { width }
 */
function drawPressureMeter(container, value, label, opts = {}) {
  if (!container) return;
  const W   = opts.width || 180;
  const H   = 96;
  const cx  = W / 2;
  const cy  = 82;
  const r   = 64;
  const ns  = "http://www.w3.org/2000/svg";
  const NA  = value < 0;

  const borderCol = PAL.cssVar("--border");
  const mutedCol  = PAL.cssVar("--muted");

  let color = PAL.cssVar("--ok");
  if (NA || value === 0) {
    color = PAL.cssVar("--ok");
  } else if (value >= 30) {
    color = PAL.cssVar("--crit");
  } else if (value >= 10) {
    color = PAL.cssVar("--rose");
  }

  const startAngle = Math.PI;
  const endAngle   = NA ? Math.PI : (Math.PI - (Math.min(value, 100) / 100) * Math.PI);
  const sweepAngle = startAngle - endAngle;

  function polar(angle) {
    return [cx + r * Math.cos(angle), cy - r * Math.sin(angle)];
  }

  const [sx, sy] = polar(startAngle);
  const [ex, ey] = polar(endAngle);
  const large    = sweepAngle > Math.PI ? 1 : 0;

  const bgPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const fgPath = NA
    ? ""
    : `M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${ex.toFixed(1)} ${ey.toFixed(1)}`;

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width",   "100%");
  svg.setAttribute("height",  String(H));
  if (label) svg.setAttribute("aria-label", label);

  const bgArc = document.createElementNS(ns, "path");
  bgArc.setAttribute("d", bgPath);
  bgArc.setAttribute("stroke",         borderCol);
  bgArc.setAttribute("stroke-width",   "12");
  bgArc.setAttribute("fill",           "none");
  bgArc.setAttribute("stroke-linecap", "round");
  svg.appendChild(bgArc);

  if (!NA && fgPath) {
    const fgArc = document.createElementNS(ns, "path");
    fgArc.setAttribute("d", fgPath);
    fgArc.setAttribute("stroke",         color);
    fgArc.setAttribute("stroke-width",   "12");
    fgArc.setAttribute("fill",           "none");
    fgArc.setAttribute("stroke-linecap", "round");
    svg.appendChild(fgArc);
  }

  const valTxt = document.createElementNS(ns, "text");
  valTxt.setAttribute("x",           String(cx));
  valTxt.setAttribute("y",           String(cy - 6));
  valTxt.setAttribute("text-anchor", "middle");
  valTxt.setAttribute("font-size",   "22");
  valTxt.setAttribute("font-weight", "700");
  valTxt.setAttribute("fill",        NA ? mutedCol : color);
  valTxt.textContent = NA ? "N/A" : fmtNum(value) + "%";
  svg.appendChild(valTxt);

  container.replaceChildren(svg);
}
