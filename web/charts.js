/**
 * charts.js — Plain SVG chart utilities. No dependencies.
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

/**
 * Draw one or more line series into a container element as a plain SVG.
 *
 * @param {HTMLElement} container  — Element to put the SVG into (replaces children).
 * @param {Array}       seriesList — [{ label, color, values: number[], times: string[] }]
 * @param {Object}      opts       — { width, height, yLabel, yMin, yMax, unit }
 */
function drawLineChart(container, seriesList, opts = {}) {
  const W    = opts.width  || 600;
  const H    = opts.height || 180;
  const PAD  = { top: 12, right: 16, bottom: 32, left: 44 };
  const cW   = W - PAD.left - PAD.right;
  const cH   = H - PAD.top  - PAD.bottom;
  const unit = opts.unit || "";

  /* Determine the visible Y range across all series. */
  let allVals = [];
  for (const s of seriesList) allVals = allVals.concat(s.values);
  const dataMin = allVals.length ? Math.min(...allVals) : 0;
  const dataMax = allVals.length ? Math.max(...allVals) : 100;
  const yMin = opts.yMin != null ? opts.yMin : Math.max(0, dataMin - (dataMax - dataMin) * 0.1);
  const yMax = opts.yMax != null ? opts.yMax : (dataMax > yMin ? dataMax * 1.1 : yMin + 10);

  /* Build 5 evenly spaced Y-axis grid lines. */
  const TICKS = 4;
  const yGridLines = [];
  for (let i = 0; i <= TICKS; i++) {
    const v = yMin + ((yMax - yMin) * i) / TICKS;
    const y = yScale(v, yMin, yMax, cH);
    yGridLines.push({ v, y });
  }

  /* Tooltip state shared by all series in this chart. */
  let tooltipEl = null;

  const ns = "http://www.w3.org/2000/svg";

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width",  "100%");
  svg.setAttribute("height", String(H));
  svg.style.display = "block";
  svg.style.overflow = "visible";

  /* Chart plot area group, offset by padding. */
  const g = document.createElementNS(ns, "g");
  g.setAttribute("transform", `translate(${PAD.left},${PAD.top})`);

  /* Background. */
  const bg = document.createElementNS(ns, "rect");
  bg.setAttribute("width",  String(cW));
  bg.setAttribute("height", String(cH));
  bg.setAttribute("fill",   "var(--surface-alt)");
  bg.setAttribute("rx",     "4");
  g.appendChild(bg);

  /* Y-axis grid lines and labels. */
  for (const { v, y } of yGridLines) {
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", "0");
    line.setAttribute("y1", y.toFixed(1));
    line.setAttribute("x2", String(cW));
    line.setAttribute("y2", y.toFixed(1));
    line.setAttribute("stroke", "var(--border)");
    line.setAttribute("stroke-width", "1");
    g.appendChild(line);

    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", "-6");
    label.setAttribute("y", (y + 4).toFixed(1));
    label.setAttribute("text-anchor", "end");
    label.setAttribute("font-size",   "10");
    label.setAttribute("fill",        "var(--text-muted)");
    label.textContent = fmtNum(v) + unit;
    g.appendChild(label);
  }

  /* Determine total samples (all series must share the same length). */
  const nPoints = seriesList.length ? seriesList[0].values.length : 0;

  /* X-axis time labels (first and last). */
  if (nPoints > 0 && seriesList[0].times && seriesList[0].times.length) {
    const times = seriesList[0].times;
    [[0, "start"], [nPoints - 1, "end"]].forEach(([idx, anchor]) => {
      const tx = xScale(idx, nPoints, cW);
      const tl = document.createElementNS(ns, "text");
      tl.setAttribute("x", tx.toFixed(1));
      tl.setAttribute("y", String(cH + 18));
      tl.setAttribute("text-anchor", anchor === "start" ? "start" : "end");
      tl.setAttribute("font-size", "10");
      tl.setAttribute("fill", "var(--text-muted)");
      tl.textContent = (times[idx] || "").slice(11, 19);
      g.appendChild(tl);
    });
  }

  /* Draw each series. */
  for (const series of seriesList) {
    const { values, times = [], color = "#3b82f6" } = series;
    if (!values.length) continue;

    /* Build coordinate pairs. */
    const coords = values.map((v, i) => [
      xScale(i, values.length, cW),
      yScale(v, yMin, yMax, cH)
    ]);

    /* Filled area under the line. */
    const areaPoints = [
      `0,${cH}`,
      ...coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`),
      `${cW},${cH}`
    ].join(" ");

    const area = document.createElementNS(ns, "polygon");
    area.setAttribute("points", areaPoints);
    area.setAttribute("fill",   color);
    area.setAttribute("opacity","0.12");
    g.appendChild(area);

    /* The line itself. */
    const polyline = document.createElementNS(ns, "polyline");
    polyline.setAttribute("points",       buildPoints(coords));
    polyline.setAttribute("fill",         "none");
    polyline.setAttribute("stroke",       color);
    polyline.setAttribute("stroke-width", "1.8");
    polyline.setAttribute("stroke-linejoin", "round");
    polyline.setAttribute("stroke-linecap",  "round");
    g.appendChild(polyline);

    /* Invisible wide overlay strip for hover detection per data point. */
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

          /* Draw a crosshair dot. */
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
      const dot = document.createElementNS(ns, "circle");
      dot.setAttribute("cx", String(lx + 5));
      dot.setAttribute("cy", String(cH + 26));
      dot.setAttribute("r",  "4");
      dot.setAttribute("fill", s.color || "#3b82f6");
      g.appendChild(dot);
      const lt = document.createElementNS(ns, "text");
      lt.setAttribute("x", String(lx + 13));
      lt.setAttribute("y", String(cH + 30));
      lt.setAttribute("font-size", "10");
      lt.setAttribute("fill", "var(--text-muted)");
      lt.textContent = s.label || "";
      g.appendChild(lt);
      lx += 80;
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
  const barH   = opts.barHeight || 22;
  const PAD    = { left: 140, right: 60 };
  const H      = rows.length * (barH + 6) + 8;
  const W      = 500;
  const maxVal = opts.maxValue || Math.max(...rows.map(r => r.value), 1);
  const unit   = opts.unit || "";
  const ns     = "http://www.w3.org/2000/svg";

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width",  "100%");
  svg.setAttribute("height", String(H));

  rows.forEach((row, i) => {
    const y   = i * (barH + 6) + 4;
    const barW = ((row.value || 0) / maxVal) * (W - PAD.left - PAD.right);

    /* Row label. */
    const lbl = document.createElementNS(ns, "text");
    lbl.setAttribute("x", String(PAD.left - 6));
    lbl.setAttribute("y", String(y + barH - 6));
    lbl.setAttribute("text-anchor", "end");
    lbl.setAttribute("font-size",   "11");
    lbl.setAttribute("fill",        "var(--text)");
    lbl.textContent = row.label.length > 18 ? row.label.slice(0, 17) + "…" : row.label;
    svg.appendChild(lbl);

    /* Background track. */
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x",      String(PAD.left));
    bg.setAttribute("y",      String(y));
    bg.setAttribute("width",  String(W - PAD.left - PAD.right));
    bg.setAttribute("height", String(barH));
    bg.setAttribute("fill",   "var(--surface-alt)");
    bg.setAttribute("rx",     "4");
    svg.appendChild(bg);

    /* Filled bar. */
    if (barW > 0) {
      const bar = document.createElementNS(ns, "rect");
      bar.setAttribute("x",      String(PAD.left));
      bar.setAttribute("y",      String(y));
      bar.setAttribute("width",  barW.toFixed(1));
      bar.setAttribute("height", String(barH));
      bar.setAttribute("fill",   row.color || "var(--accent)");
      bar.setAttribute("rx",     "4");
      svg.appendChild(bar);
    }

    /* Value label. */
    const vl = document.createElementNS(ns, "text");
    vl.setAttribute("x",           String(PAD.left + (W - PAD.left - PAD.right) + 6));
    vl.setAttribute("y",           String(y + barH - 6));
    vl.setAttribute("font-size",   "11");
    vl.setAttribute("fill",        "var(--text-muted)");
    vl.textContent = fmtNum(row.value) + unit;
    svg.appendChild(vl);
  });

  container.replaceChildren(svg);
}

/**
 * Draw a semicircular pressure meter gauge.
 * @param {HTMLElement} container
 * @param {number}      value   — 0–100 or -1 for N/A
 * @param {string}      label
 * @param {Object}      opts    — { width, fallbackText }
 */
function drawPressureMeter(container, value, label, opts = {}) {
  const W   = opts.width || 180;
  const H   = 100;
  const cx  = W / 2;
  const cy  = 88;
  const r   = 68;
  const ns  = "http://www.w3.org/2000/svg";
  const NA  = value < 0;

  /* Decide colour based on threshold. */
  let color = "#22c55e";
  if (NA || value === 0) {
    color = "#22c55e";
  } else if (value >= 30) {
    color = "#ef4444";
  } else if (value >= 10) {
    color = "#f59e0b";
  }

  /* Arc: 180° semicircle from -180° to 0° (left to right along the bottom). */
  const startAngle = Math.PI;
  const endAngle   = NA ? Math.PI : (Math.PI - (Math.min(value, 100) / 100) * Math.PI);
  const sweepAngle = startAngle - endAngle;

  /* Convert polar to cartesian. */
  function polar(angle) {
    return [cx + r * Math.cos(angle), cy - r * Math.sin(angle)];
  }

  const [sx, sy] = polar(startAngle);
  const [ex, ey] = polar(endAngle);
  const large    = sweepAngle > Math.PI ? 1 : 0;

  /* Background arc (always full semicircle). */
  const bgPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  /* Filled arc. */
  const fgPath = NA
    ? ""
    : `M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${ex.toFixed(1)} ${ey.toFixed(1)}`;

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width",   "100%");
  svg.setAttribute("height",  String(H));

  /* Background track. */
  const bgArc = document.createElementNS(ns, "path");
  bgArc.setAttribute("d", bgPath);
  bgArc.setAttribute("stroke",       "var(--border)");
  bgArc.setAttribute("stroke-width", "12");
  bgArc.setAttribute("fill",         "none");
  bgArc.setAttribute("stroke-linecap", "round");
  svg.appendChild(bgArc);

  /* Filled arc. */
  if (!NA && fgPath) {
    const fgArc = document.createElementNS(ns, "path");
    fgArc.setAttribute("d", fgPath);
    fgArc.setAttribute("stroke",       color);
    fgArc.setAttribute("stroke-width", "12");
    fgArc.setAttribute("fill",         "none");
    fgArc.setAttribute("stroke-linecap", "round");
    svg.appendChild(fgArc);
  }

  /* Centre value text. */
  const valTxt = document.createElementNS(ns, "text");
  valTxt.setAttribute("x",           String(cx));
  valTxt.setAttribute("y",           String(cy - 8));
  valTxt.setAttribute("text-anchor", "middle");
  valTxt.setAttribute("font-size",   "22");
  valTxt.setAttribute("font-weight", "700");
  valTxt.setAttribute("fill",        NA ? "var(--text-muted)" : color);
  valTxt.textContent = NA ? "N/A" : fmtNum(value) + "%";
  svg.appendChild(valTxt);

  /* Label below. */
  const lblTxt = document.createElementNS(ns, "text");
  lblTxt.setAttribute("x",           String(cx));
  lblTxt.setAttribute("y",           String(cy + 10));
  lblTxt.setAttribute("text-anchor", "middle");
  lblTxt.setAttribute("font-size",   "11");
  lblTxt.setAttribute("fill",        "var(--text-muted)");
  lblTxt.textContent = label;
  svg.appendChild(lblTxt);

  container.replaceChildren(svg);
}
