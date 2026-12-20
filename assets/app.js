// Backyard Weather on the web — the shared layer.
//
// Everything the app decides about a reading (which colour it is, how it's written) is
// decided here too, in the same terms, so a number never reads differently on the web than
// it does on the phone.

// Point at the deployed API to go live; null keeps the site on its bundled fixtures.
export const API_ROOT = "https://xpgs1i3dg2.execute-api.us-east-1.amazonaws.com/prod/public";

export const el = (id) => document.getElementById(id);

export const F = (n, digits = 0) =>
  (n === null || n === undefined || Number.isNaN(Number(n))) ? null : Number(n).toFixed(digits);

/**
 * The app's Classic temperature scale, stop for stop (`MetricColorScales.defaultStops`,
 * °F), interpolated linearly between stops the way `gradientColorFromStops` does. This used
 * to be a six-stop approximation, which put a 20° day in blue on the web and lilac in the app.
 */
const RAMP = [
  [0, "#a020f0"], [20, "#add8e6"], [30, "#e0ffff"], [40, "#00ffff"],
  [50, "#b0e57c"], [60, "#008000"], [70, "#ffff00"], [80, "#ffa500"],
  [90, "#ff4500"], [100, "#ff0000"], [110, "#8b0000"],
];

function mix(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const out = pa.map((v, i) => Math.round(v + (pb[i] - v) * Math.max(0, Math.min(1, t))));
  return "#" + out.map((v) => v.toString(16).padStart(2, "0")).join("");
}

export function tempColor(f) {
  if (f === null || f === undefined || Number.isNaN(Number(f))) return "#98a0b8";
  const v = Number(f);
  if (v <= RAMP[0][0]) return RAMP[0][1];
  if (v >= RAMP[RAMP.length - 1][0]) return RAMP[RAMP.length - 1][1];
  for (let i = 1; i < RAMP.length; i++) {
    const [hi, hiC] = RAMP[i], [lo, loC] = RAMP[i - 1];
    if (v <= hi) return mix(loC, hiC, (v - lo) / (hi - lo));
  }
  return RAMP[RAMP.length - 1][1];
}

/** Station payload. `days` >= 2 returns daily rows instead of a dense series. */
export async function fetchStation(stationId, days = 1) {
  const safe = encodeURIComponent(String(stationId).toLowerCase());
  // "demo" stays on the bundled sample, so there's always a page to show what this looks like.
  const url = API_ROOT && safe !== "demo"
    ? `${API_ROOT}/station/${safe}${days >= 2 ? `?days=${days}` : ""}`
    : `data/stations/${safe}${days >= 2 ? `-${days}d` : ""}.json`;
  const res = await fetch(url, { cache: "no-store" });
  if (res.status === 404) throw new Error("It hasn't been shared, or its owner turned the page off.");
  if (!res.ok) throw new Error(`The server answered ${res.status}; try again in a minute.`);
  return res.json();
}

/** Airports in view, proxied by our API because aviationweather.gov sends no CORS headers. */
export async function fetchNearby(bounds) {
  if (!API_ROOT) return null;
  const bbox = [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()]
    .map((v) => v.toFixed(2)).join(",");
  const res = await fetch(`${API_ROOT}/nearby?bbox=${bbox}`);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).stations ?? [];
}

export function formatClock(date, timeZone, opts = {}) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone, ...opts })
    .format(date);
}

/** Evenly spaced subset, endpoints kept. */
export function downsample(rows, max) {
  if (rows.length <= max) return rows;
  const step = (rows.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => rows[i === max - 1 ? rows.length - 1 : Math.round(step * i)]);
}

// ── SVG chart primitives ──────────────────────────────────────────────────────
// Hand-drawn rather than pulled from a charting library: the app's charts colour every
// segment by its own value, which is a line of code here and a fight with a library there.

export function lineChart(svg, points, { width = 720, height = 240, padL = 44, padR = 16, padT = 18, padB = 28, tz } = {}) {
  const pts = points
    .map((p) => ({ t: new Date(p.t), v: Number(p.v) }))
    .filter((p) => !Number.isNaN(p.t.getTime()) && !Number.isNaN(p.v))
    .sort((a, b) => a.t - b.t);
  if (pts.length < 2) return false;

  const values = pts.map((p) => p.v);
  const lo = Math.min(...values), hi = Math.max(...values);
  const pad = Math.max(2, (hi - lo) * 0.15);
  const yMin = lo - pad, yMax = hi + pad;
  const t0 = pts[0].t.getTime(), t1 = pts[pts.length - 1].t.getTime();
  const x = (t) => padL + ((t - t0) / (t1 - t0)) * (width - padL - padR);
  const y = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * (height - padT - padB);

  const parts = [];
  for (let i = 0; i <= 2; i++) {
    const v = yMin + ((yMax - yMin) * i) / 2;
    const yy = y(v);
    parts.push(`<line class="grid-line" x1="${padL}" y1="${yy.toFixed(1)}" x2="${width - padR}" y2="${yy.toFixed(1)}" />`);
    parts.push(`<text class="axis" x="${padL - 8}" y="${(yy + 3).toFixed(1)}" text-anchor="end">${Math.round(v)}°</text>`);
  }
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    parts.push(`<line x1="${x(a.t).toFixed(1)}" y1="${y(a.v).toFixed(1)}" x2="${x(b.t).toFixed(1)}" y2="${y(b.v).toFixed(1)}" stroke="${tempColor((a.v + b.v) / 2)}" stroke-width="3" stroke-linecap="round" />`);
  }
  const last = pts[pts.length - 1];
  const hiPt = pts.reduce((m, p) => (p.v > m.v ? p : m), pts[0]);
  const loPt = pts.reduce((m, p) => (p.v < m.v ? p : m), pts[0]);
  for (const [pt, dy] of [[hiPt, -10], [loPt, 18]]) {
    parts.push(`<circle cx="${x(pt.t).toFixed(1)}" cy="${y(pt.v).toFixed(1)}" r="3.5" fill="${tempColor(pt.v)}" />`);
    parts.push(`<text class="axis" x="${x(pt.t).toFixed(1)}" y="${(y(pt.v) + dy).toFixed(1)}" text-anchor="middle" fill="${tempColor(pt.v)}">${Math.round(pt.v)}°</text>`);
  }
  parts.push(`<circle cx="${x(last.t).toFixed(1)}" cy="${y(last.v).toFixed(1)}" r="5" fill="#fff" />`);

  const fmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", timeZone: tz });
  for (let i = 0; i < 3; i++) {
    const t = t0 + ((t1 - t0) * i) / 3;
    parts.push(`<text class="axis" x="${x(t).toFixed(1)}" y="${height - 8}" text-anchor="middle">${fmt.format(new Date(t))}</text>`);
  }
  svg.innerHTML = parts.join("");
  return true;
}

/** The History tab's daily high/low bands. */
export function rangeChart(svg, days, { width = 720, height = 260, padL = 44, padR = 16, padT = 18, padB = 30, tz, marks = false, monthTicks = false } = {}) {
  // Daily rows carry a bare "YYYY-MM-DD", which `Date` reads as UTC midnight. Formatted in a
  // US time zone that is the evening before, so every label read one day early. Bare dates
  // are therefore labelled in UTC, which is the calendar day the row actually names.
  const bareDates = days.length && /^\d{4}-\d{2}-\d{2}$/.test(String(days[0].date));
  if (bareDates) tz = "UTC";
  const rows = days
    .map((d) => ({ date: new Date(d.date), high: Number(d.highF), low: Number(d.lowF) }))
    .filter((d) => !Number.isNaN(d.date.getTime()) && !Number.isNaN(d.high) && !Number.isNaN(d.low))
    .sort((a, b) => a.date - b.date);
  if (!rows.length) return false;

  const hi = Math.max(...rows.map((r) => r.high));
  const lo = Math.min(...rows.map((r) => r.low));
  const pad = Math.max(2, (hi - lo) * (marks ? 0.16 : 0.1));
  const yMin = lo - pad, yMax = hi + pad;
  const y = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * (height - padT - padB);
  const slot = (width - padL - padR) / rows.length;
  const barW = Math.max(2, Math.min(14, slot * 0.6));

  const parts = [];
  // Round-number gridlines (…, 0°, 25°, 50°, …) rather than quarters of the padded range,
  // which landed on values like 19° and 66° that nobody reads a scale by.
  const span = yMax - yMin;
  const step = [5, 10, 20, 25, 50].find((s) => span / s <= 5) ?? 50;
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) {
    const yy = y(v);
    parts.push(`<line class="grid-line" x1="${padL}" y1="${yy.toFixed(1)}" x2="${width - padR}" y2="${yy.toFixed(1)}" />`);
    parts.push(`<text class="axis" x="${padL - 8}" y="${(yy + 3).toFixed(1)}" text-anchor="end">${v}°</text>`);
  }
  rows.forEach((r, i) => {
    const cx = padL + slot * (i + 0.5);
    const top = y(r.high), bottom = y(r.low);
    const id = `g${i}`;
    // Each day's bar is its own gradient, cold at the low end and warm at the high —
    // the same read as the app's high/low band.
    parts.push(`<defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0">
        <stop offset="0%" stop-color="${tempColor(r.low)}" />
        <stop offset="100%" stop-color="${tempColor(r.high)}" /></linearGradient></defs>`);
    parts.push(`<rect x="${(cx - barW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, bottom - top).toFixed(1)}" rx="${(barW / 2).toFixed(1)}" fill="url(#${id})" />`);
  });

  if (marks) {
    // The period's hottest high and coldest low, dotted and labelled in their own colour.
    const hot = rows.reduce((m, r) => (r.high > m.high ? r : m), rows[0]);
    const cold = rows.reduce((m, r) => (r.low < m.low ? r : m), rows[0]);
    for (const [r, v, dy] of [[hot, hot.high, -9], [cold, cold.low, 17]]) {
      const cx = padL + slot * (rows.indexOf(r) + 0.5), cy = y(v);
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${tempColor(v)}" stroke="#050a1c" stroke-width="1.5" />`);
      parts.push(`<text class="mark-label" x="${cx.toFixed(1)}" y="${(cy + dy).toFixed(1)}" text-anchor="middle" fill="${tempColor(v)}">${Math.round(v)}°</text>`);
    }
  }

  if (monthTicks) {
    // A year reads by month: a tick at the first of every other month.
    const fmtM = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: tz });
    let lastMonth = -1;
    rows.forEach((r, i) => {
      const m = tz === "UTC" ? r.date.getUTCMonth() : r.date.getMonth();
      if (m !== lastMonth) {
        lastMonth = m;
        if (m % 2 === 0) {
          const cx = padL + slot * (i + 0.5);
          parts.push(`<line class="grid-line" x1="${cx.toFixed(1)}" y1="${padT}" x2="${cx.toFixed(1)}" y2="${height - padB}" stroke-dasharray="2 3" />`);
          parts.push(`<text class="axis" x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="start">${fmtM.format(r.date)}</text>`);
        }
      }
    });
  } else {
    const fmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: tz });
    const ticks = Math.min(4, rows.length);
    for (let i = 0; i < ticks; i++) {
      const idx = Math.round((rows.length - 1) * (i / Math.max(1, ticks - 1)));
      const cx = padL + slot * (idx + 0.5);
      parts.push(`<text class="axis" x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle">${fmt.format(rows[idx].date)}</text>`);
    }
  }
  svg.innerHTML = parts.join("");
  return true;
}

// ── Calendar ──────────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Month calendars with every day coloured by its high — the History Calendar widget, for
 * the web. `rows` are daily rows with a bare `date` ("YYYY-MM-DD"), `highF` and `lowF`.
 * `months` is a list of [year, month] (month 1–12) to draw; the year's hottest high and
 * coldest low are ringed when `marks` is set.
 */
export function calendar(container, rows, { months, marks = true } = {}) {
  const byDate = new Map(rows
    .filter((r) => Number.isFinite(Number(r.highF)))
    .map((r) => [String(r.date).slice(0, 10), r]));
  if (!byDate.size) return false;

  const marked = new Set();
  if (marks) {
    const list = [...byDate.values()];
    const hot = list.reduce((m, r) => (Number(r.highF) > Number(m.highF) ? r : m), list[0]);
    const cold = list.filter((r) => Number.isFinite(Number(r.lowF)))
      .reduce((m, r) => (Number(r.lowF) < Number(m.lowF) ? r : m), hot);
    marked.add(String(hot.date).slice(0, 10)).add(String(cold.date).slice(0, 10));
  }

  const html = months.map(([yr, mo]) => {
    const lead = new Date(Date.UTC(yr, mo - 1, 1)).getUTCDay();
    const count = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(`<span class="cal-blank"></span>`);
    for (let d = 1; d <= count; d++) {
      const key = `${yr}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const r = byDate.get(key);
      if (!r) { cells.push(`<span class="cal-day empty"></span>`); continue; }
      const hi = Number(r.highF), lo = Number(r.lowF);
      const tip = `${MONTHS[mo - 1]} ${d}: high ${Math.round(hi)}°` + (Number.isFinite(lo) ? `, low ${Math.round(lo)}°` : "");
      cells.push(`<span class="cal-day${marked.has(key) ? " mark" : ""}" style="background:${tempColor(hi)}" title="${tip}">${Math.round(hi)}</span>`);
    }
    return `<div class="cal-month"><div class="cal-name">${MONTHS[mo - 1]}</div><div class="cal-grid">${cells.join("")}</div></div>`;
  }).join("");

  container.innerHTML = html;
  container.classList.add("cal");
  return true;
}

/** Coldest-to-hottest bar: the period's span on the temperature scale. */
export function extremesBar(container, rows) {
  const list = rows.filter((r) => Number.isFinite(Number(r.highF)) && Number.isFinite(Number(r.lowF)));
  if (!list.length) return false;
  const hot = list.reduce((m, r) => (Number(r.highF) > Number(m.highF) ? r : m), list[0]);
  const cold = list.reduce((m, r) => (Number(r.lowF) < Number(m.lowF) ? r : m), list[0]);
  const day = (r) => {
    const [y, m, d] = String(r.date).slice(0, 10).split("-").map(Number);
    return `${MONTHS[m - 1]} ${d}`;
  };
  const lo = Number(cold.lowF), hi = Number(hot.highF);
  const stops = [];
  for (let i = 0; i <= 10; i++) stops.push(`${tempColor(lo + ((hi - lo) * i) / 10)} ${i * 10}%`);
  container.innerHTML = `
    <div class="ext"><span class="ext-label">Coldest</span><span class="ext-val" style="color:${tempColor(lo)}">${Math.round(lo)}°</span><span class="ext-date">${day(cold)}</span></div>
    <div class="ext-bar" style="background:linear-gradient(90deg, ${stops.join(", ")})"></div>
    <div class="ext right"><span class="ext-label">Hottest</span><span class="ext-val" style="color:${tempColor(hi)}">${Math.round(hi)}°</span><span class="ext-date">${day(hot)}</span></div>`;
  container.classList.add("extremes");
  return true;
}
