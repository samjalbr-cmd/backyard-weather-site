// SVG charts drawn at the container's real width, so text stays a constant size.
// Lines and bars are coloured by value along the metric's scale, as the app's are.

import { colorFor } from "./colors.js";
import { METRICS, scaleValue, fmt, hour, day, time, temp, deg } from "./units.js";

// Smallest vertical span per metric, in canonical units (°F, %, mph, inHg, in, mi, ft).
const MIN_SPAN = { temperature: 4, feelsLike: 4, dewPoint: 4, waterTemp: 2, humidity: 10, wind: 6, windGust: 8,
  pressure: 0.06, precipitation: 0.1, visibility: 3, uv: 2, solar: 100, waterLevel: 0.5 };
let gid = 0;

function niceStep(span, target = 3) {
  const raw = span / target;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => raw <= s) ?? 10 * p;
}

/** A vertical gradient whose colour at each height is the scale's colour for that value. */
function valueGradient(scale, vTop, vBot, yTop, yBot, toScale = (v) => v) {
  const id = `g${++gid}`;
  const stops = Array.from({ length: 13 }, (_, k) => {
    const v = vTop - ((vTop - vBot) * k) / 12;
    return `<stop offset="${(k / 12).toFixed(3)}" stop-color="${colorFor(scale, toScale(v))}"/>`;
  }).join("");
  return { id, def: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${yTop}" x2="0" y2="${yBot}">${stops}</linearGradient>` };
}

/** Redraw when the container changes width. Returns the container's width now. */
function sized(el, draw) {
  if (!el._ro) {
    el._ro = new ResizeObserver(() => {
      const w = Math.round(el.clientWidth);
      if (w && w !== el._w) { el._w = w; el._draw?.(); }
    });
    el._ro.observe(el);
  }
  el._draw = draw;
  el._w = Math.round(el.clientWidth) || 320;
  draw();
}

/**
 * Line chart of one metric over time.
 * opts: height, axes (bool), interactive (bool), tz, readout (element for the drag readout),
 *       span ("day" | "week"), endDot (bool)
 */
export function lineChart(el, points, metricId, opts = {}) {
  const m = METRICS[metricId];
  const pts = points.filter((p) => p[m.key] != null && Number.isFinite(p[m.key]));
  sized(el, () => {
    const W = el._w, H = opts.height ?? 160;
    const axes = opts.axes !== false;
    const padL = axes ? 40 : 4, padR = axes ? 10 : 8, padT = 10, padB = axes ? 22 : 8;
    if (pts.length < 2) {
      el.innerHTML = `<div class="chart-empty" style="height:${H}px">No ${m.name.toLowerCase()} reported</div>`;
      return;
    }
    const vals = pts.map((p) => m.conv(p[m.key]));
    let lo = Math.min(...vals), hi = Math.max(...vals);
    // A floor on the vertical span, so a reading that barely moves draws flat instead of
    // being stretched into noise (NWS writes "10 miles" as both 16,090 m and 16,093 m).
    const minSpan = Math.abs(m.conv(MIN_SPAN[metricId] ?? 1) - m.conv(0));
    if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
    const padV = (hi - lo) * 0.1;
    lo -= padV; hi += padV;
    if (metricId === "precipitation" || metricId === "uv" || metricId === "solar") lo = Math.max(0, lo);
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const x = (t) => padL + ((t - t0) / (t1 - t0 || 1)) * (W - padL - padR);
    const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
    // Colour by canonical value: invert the display conversion through the endpoints.
    const canonOf = (dv) => {
      const a = pts[0][m.key], b = m.conv(a);
      const idx = vals.findIndex((v) => v !== b);
      if (idx < 0) return a;
      const a2 = pts[idx][m.key], b2 = vals[idx];
      return a + ((dv - b) * (a2 - a)) / (b2 - b);
    };
    const grad = valueGradient(m.scale, hi, lo, y(hi), y(lo), (dv) => scaleValue(metricId, canonOf(dv)));

    // Gaps over three hours break the line; a reading on its own (a lone gust) is a dot.
    let d = "", dots = "";
    const breakAt = (i) => i === 0 || pts[i].t - pts[i - 1].t > 3 * 3600e3;
    pts.forEach((p, i) => {
      const xx = x(p.t).toFixed(1), yy = y(vals[i]).toFixed(1);
      const alone = breakAt(i) && (i === pts.length - 1 || breakAt(i + 1));
      if (alone) dots += `<circle cx="${xx}" cy="${yy}" r="2.4" fill="url(#${grad.id})"/>`;
      else d += `${breakAt(i) ? "M" : "L"}${xx},${yy}`;
    });

    let grid = "";
    if (axes) {
      const step = niceStep(hi - lo);
      for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
        const yy = y(v).toFixed(1);
        grid += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
        grid += `<text class="ax" x="${padL - 6}" y="${+yy + 3.5}" text-anchor="end">${+v.toFixed(step < 1 ? (step < 0.1 ? 2 : 1) : 0)}${m.scale === "temperature" || m.scale === "dewPoint" || m.scale === "waterTemperature" ? "°" : ""}</text>`;
      }
      const span = t1 - t0;
      const stepT = span > 3 * 86400e3 ? 86400e3 : span > 12 * 3600e3 ? 6 * 3600e3 : span > 4 * 3600e3 ? 2 * 3600e3 : 3600e3;
      const tzOff = (t) => {
        // Align ticks to local hours/midnights in the station's zone.
        const parts = new Intl.DateTimeFormat("en-US", { timeZone: opts.tz, hour: "numeric", minute: "numeric", hour12: false }).formatToParts(t);
        const h = +parts.find((p) => p.type === "hour").value % 24, mi = +parts.find((p) => p.type === "minute").value;
        return (h * 60 + mi) * 60e3;
      };
      let first = t0 - (tzOff(t0) % stepT) + stepT;
      const ticks = [];
      for (let t = first; t < t1; t += stepT) ticks.push(t);
      const every = Math.ceil(ticks.length / Math.max(2, Math.floor((W - padL) / 64)));
      ticks.forEach((t, i) => {
        if (i % every) return;
        const xx = x(t).toFixed(1);
        grid += `<line class="gl dash" x1="${xx}" x2="${xx}" y1="${padT}" y2="${H - padB}"/>`;
        const lab = stepT >= 86400e3 ? day(t, opts.tz, { weekday: "short" }) : hour(t, opts.tz);
        grid += `<text class="ax" x="${xx}" y="${H - 6}" text-anchor="middle">${lab}</text>`;
      });
    }

    const last = pts.length - 1;
    const end = opts.endDot === false ? "" :
      `<circle cx="${x(pts[last].t).toFixed(1)}" cy="${y(vals[last]).toFixed(1)}" r="4" fill="#fff" stroke="#000" stroke-opacity=".25"/>`;
    el.innerHTML = `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs>${grad.def}</defs>${grid}
      <path d="${d}" fill="none" stroke="url(#${grad.id})" stroke-width="${axes ? 2.5 : 2.2}" stroke-linejoin="round" stroke-linecap="round"/>${dots}
      ${end}<g class="cursor"></g></svg>`;

    if (opts.interactive) {
      const svg = el.querySelector("svg"), cur = svg.querySelector(".cursor");
      const show = (ev) => {
        const r = svg.getBoundingClientRect();
        const px = ev.clientX - r.left;
        const t = t0 + ((px - padL) / (W - padL - padR)) * (t1 - t0);
        let best = 0;
        for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].t - t) < Math.abs(pts[best].t - t)) best = i;
        const p = pts[best], xx = x(p.t), yy = y(vals[best]);
        cur.innerHTML = `<line x1="${xx}" x2="${xx}" y1="${padT}" y2="${H - padB}" stroke="rgba(255,255,255,.45)"/>
          <circle cx="${xx}" cy="${yy}" r="5" fill="${colorFor(m.scale, scaleValue(metricId, p[m.key]))}" stroke="#fff" stroke-width="2"/>`;
        if (opts.readout) {
          const when = (t1 - t0) > 86400e3 * 1.5 ? `${day(p.t, opts.tz)}, ${time(p.t, opts.tz)}` : time(p.t, opts.tz);
          const wind = metricId === "wind" && p.windDir != null ? ` · ${Math.round(p.windDir)}°` : "";
          opts.readout.innerHTML = `<b style="color:${colorFor(m.scale, scaleValue(metricId, p[m.key]))}">${fmt(metricId, p[m.key])}</b>${wind} <span>${when}</span>`;
        }
      };
      const hide = () => { cur.innerHTML = ""; if (opts.readout) opts.readout.innerHTML = opts.readoutIdle ?? ""; };
      svg.addEventListener("pointermove", show);
      svg.addEventListener("pointerdown", (e) => { svg.setPointerCapture(e.pointerId); show(e); });
      svg.addEventListener("pointerleave", hide);
      svg.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") hide(); });
      hide();
    }
  });
}

/** Daily high-to-low bars on the temperature scale, like the app's range charts. */
export function rangeBars(el, rows, opts = {}) {
  const data = rows.filter((r) => r.highF != null && r.lowF != null);
  sized(el, () => {
    const W = el._w, H = opts.height ?? 200, padL = 36, padR = 8, padT = 10, padB = 22;
    if (!data.length) { el.innerHTML = `<div class="chart-empty" style="height:${H}px">No daily temperatures yet</div>`; return; }
    let lo = Math.min(...data.map((r) => r.lowF)), hi = Math.max(...data.map((r) => r.highF));
    const pad = Math.max(2, (hi - lo) * 0.08);
    lo -= pad; hi += pad;
    const n = data.length;
    const slot = (W - padL - padR) / n;
    const bw = Math.max(3, Math.min(14, slot * 0.6));
    const xc = (i) => padL + slot * (i + 0.5);
    const y = (f) => padT + (1 - (f - lo) / (hi - lo)) * (H - padT - padB);
    const grad = valueGradient("temperature", hi, lo, y(hi), y(lo));
    let g = "";
    const loD = temp(lo), hiD = temp(hi), step = niceStep(hiD - loD);
    for (let v = Math.ceil(loD / step) * step; v <= hiD; v += step) {
      const f = opts.celsius ? v : v; // display units; convert back for position
      const fv = temp(32) === 0 ? (v * 9) / 5 + 32 : v;
      const yy = y(fv).toFixed(1);
      g += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/><text class="ax" x="${padL - 6}" y="${+yy + 3.5}" text-anchor="end">${f}°</text>`;
    }
    const every = Math.ceil(n / Math.max(2, Math.floor((W - padL) / 56)));
    data.forEach((r, i) => {
      if (i % every) return;
      const t = Date.parse(r.date + "T12:00:00Z");
      g += `<text class="ax" x="${xc(i)}" y="${H - 6}" text-anchor="middle">${day(t, "UTC", { month: "short", day: "numeric" })}</text>`;
    });
    const bars = data.map((r, i) => {
      const y1 = y(r.highF), y2 = y(r.lowF);
      return `<rect data-i="${i}" x="${(xc(i) - bw / 2).toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, y2 - y1).toFixed(1)}" rx="${Math.min(bw / 2, 4)}" fill="url(#${grad.id})"/>`;
    }).join("");
    el.innerHTML = `<svg class="chart" width="${W}" height="${H}"><defs>${grad.def}</defs>${g}${bars}<g class="cursor"></g></svg>`;
    if (opts.onPick) {
      const svg = el.querySelector("svg");
      svg.addEventListener("click", (e) => {
        const i = Math.floor((e.clientX - svg.getBoundingClientRect().left - padL) / slot);
        if (data[i]) opts.onPick(data[i]);
      });
    }
    if (opts.readout) {
      const svg = el.querySelector("svg"), cur = svg.querySelector(".cursor");
      svg.addEventListener("pointermove", (e) => {
        const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - svg.getBoundingClientRect().left - padL) / slot)));
        const r = data[i];
        cur.innerHTML = `<rect x="${xc(i) - slot / 2}" y="${padT}" width="${slot}" height="${H - padT - padB}" fill="rgba(255,255,255,.07)"/>`;
        opts.readout.innerHTML = `<b style="color:${colorFor("temperature", r.highF)}">${deg(r.highF)}</b> / <b style="color:${colorFor("temperature", r.lowF)}">${deg(r.lowF)}</b> <span>${day(Date.parse(r.date + "T12:00:00Z"), "UTC")}</span>`;
      });
      svg.addEventListener("pointerleave", () => { cur.innerHTML = ""; opts.readout.innerHTML = opts.readoutIdle ?? ""; });
    }
  });
}

/**
 * Month calendars. `value(row)` gives the canonical value to colour and print for a day,
 * `scale` names the colour scale. Days without data are dim, future days blank.
 */
export function calendar(el, months, rowsByDate, { value, scale, label, onPick, from }) {
  const todayKey = new Date().toISOString().slice(0, 10);
  el.innerHTML = months.map(([y, m]) => {
    const first = new Date(Date.UTC(y, m - 1, 1));
    const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let cells = "";
    for (let i = 0; i < first.getUTCDay(); i++) cells += `<span class="cd pad"></span>`;
    for (let d = 1; d <= daysIn; d++) {
      const key = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const r = rowsByDate.get(key);
      const v = r ? value(r) : null;
      if (v == null) cells += `<span class="cd ${key > todayKey ? "future" : from && key < from ? "out" : "none"}"></span>`;
      else {
        const c = colorFor(scale, v);
        cells += `<button class="cd" data-date="${key}" style="background:${c};color:${ink(c)}" title="${key}">${label(v)}</button>`;
      }
    }
    const name = first.toLocaleString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
    return `<div class="cal-m"><div class="cal-h">${name}</div><div class="cal-dow">${["S", "M", "T", "W", "T", "F", "S"].map((d) => `<span>${d}</span>`).join("")}</div><div class="cal-g">${cells}</div></div>`;
  }).join("");
  if (onPick) el.querySelectorAll("button.cd").forEach((b) => b.addEventListener("click", () => onPick(b.dataset.date)));
}

/** Dark or light text, whichever reads on this fill. */
export function ink(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.6 ? "#111" : "#fff";
}
