// SVG charts drawn at the container's real width, so text stays a constant size.
// They follow the app's Swift Charts styling: 3pt lines through a Catmull-Rom curve, coloured
// by value along the metric's scale, horizontal grid lines, a white dot on the latest reading
// and coloured dots on the high and the low.

import { colorFor } from "./colors.js?v=202612241300";
import { METRICS, scaleValue, fmt, hour, day, time, temp, deg, label as unitLabel } from "./units.js?v=202612241300";

let gid = 0;
const NS = 'xmlns="http://www.w3.org/2000/svg"';

function niceStep(span, target = 3) {
  const raw = span / target;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => raw <= s) ?? 10 * p;
}
function ticks(lo, hi, target) {
  const step = niceStep(hi - lo, target), out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return { step, out };
}
const decimals = (step) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

/** A vertical gradient whose colour at each height is the scale's colour for that value. */
function valueGradient(colorAt, vTop, vBot, yTop, yBot) {
  const id = `g${++gid}`;
  const stops = Array.from({ length: 13 }, (_, k) => {
    const v = vTop - ((vTop - vBot) * k) / 12;
    return `<stop offset="${(k / 12).toFixed(3)}" stop-color="${colorAt(v)}"/>`;
  }).join("");
  return { id, def: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${yTop}" x2="0" y2="${yBot === yTop ? yTop + 1 : yBot}">${stops}</linearGradient>` };
}

/**
 * A smooth line through the points that never doubles back or overshoots them: monotone
 * cubic interpolation (Fritsch–Carlson, Swift Charts' .monotone). Catmull-Rom curled into
 * hooks where readings sit unevenly in time.
 */
function smoothPath(xy) {
  const n = xy.length;
  if (n < 2) return "";
  const f = (v) => v.toFixed(1);
  let d = `M${f(xy[0][0])},${f(xy[0][1])}`;
  if (n === 2) return d + `L${f(xy[1][0])},${f(xy[1][1])}`;
  const dx = [], s = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = xy[i + 1][0] - xy[i][0];
    s[i] = dx[i] ? (xy[i + 1][1] - xy[i][1]) / dx[i] : 0;
  }
  const m = [s[0]];
  for (let i = 1; i < n - 1; i++) {
    if (s[i - 1] * s[i] <= 0) m[i] = 0;
    else { const w1 = 2 * dx[i] + dx[i - 1], w2 = dx[i] + 2 * dx[i - 1]; m[i] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i]); }
  }
  m[n - 1] = s[n - 2];
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${f(xy[i][0] + h)},${f(xy[i][1] + m[i] * h)} ${f(xy[i + 1][0] - h)},${f(xy[i + 1][1] - m[i + 1] * h)} ${f(xy[i + 1][0])},${f(xy[i + 1][1])}`;
  }
  return d;
}

/** Average readings into time buckets, so 5-minute whole-degree readings draw as a clean line. */
function bucket(pts, key, n) {
  if (pts.length <= n) return pts.map((p) => ({ t: p.t, v: p[key] }));
  const t0 = pts[0].t, span = pts[pts.length - 1].t - t0 || 1, out = [];
  let cur = null;
  for (const p of pts) {
    const b = Math.min(n - 1, Math.floor(((p.t - t0) / span) * n));
    if (!cur || cur.b !== b) { if (cur) out.push(cur); cur = { b, ts: 0, vs: 0, k: 0 }; }
    cur.ts += p.t; cur.vs += p[key]; cur.k++;
  }
  out.push(cur);
  const res = out.map((c) => ({ t: c.ts / c.k, v: c.vs / c.k }));
  // Keep the real first and last readings, so the line ends where the latest dot sits.
  res[0] = { t: pts[0].t, v: pts[0][key] };
  res[res.length - 1] = { t: pts[pts.length - 1].t, v: pts[pts.length - 1][key] };
  return res;
}

/** The navigation arrow the app uses for wind (location.north.fill), pointing downwind. */
function arrow(x, y, dir, size, color) {
  return `<path d="M0,-5L4,5L0,2.6L-4,5Z" fill="${color}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(dir + 180) % 360}) scale(${size / 10})"/>`;
}

/** Redraw when the container changes width. */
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

const tempLike = (m) => ["temperature", "dewPoint", "waterTemperature"].includes(m.scale);

/** How the app writes an axis value: "86.0°F" on the hero, "45°" elsewhere, "57%" for humidity. */
function axisLabel(metricId, v, step, withUnit) {
  const m = METRICS[metricId];
  const n = v.toFixed(decimals(step));
  if (tempLike(m)) return withUnit ? `${n}${m.unit()}` : `${n}°`;
  if (metricId === "humidity") return `${n}%`;
  return n;
}

function localMs(t, tz) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", hour12: false }).formatToParts(t);
  return ((+p.find((x) => x.type === "hour").value % 24) * 60 + +p.find((x) => x.type === "minute").value) * 60e3;
}

/**
 * Line chart of one metric over time.
 * opts.mode: "compact" (preview card: grid lines, no labels), "hero" (3 labelled ticks with
 *   units, an hourly grid, no time labels) or "full" (both axes labelled, high and low called out).
 * opts: height, tz, onRead(point|null), avg (dashed average rule), gap (ms), daily (points are
 *   days: label the x axis by date), maxPoints, endDot, marks (false: no high/low/latest dots).
 */
export function lineChart(el, points, metricId, opts = {}) {
  const m = METRICS[metricId];
  const mode = opts.mode ?? "full";
  const pts = points.filter((p) => p[m.key] != null && Number.isFinite(p[m.key]));
  const isWind = metricId === "wind" && mode !== "hero";
  const gusts = isWind ? points.filter((p) => p.gustMph != null && p.gustMph > 0) : [];
  const gustConv = (v) => METRICS.windGust.conv(v);
  sized(el, () => {
    const W = el._w, H = opts.height ?? 160;
    if (pts.length < 2) {
      el.innerHTML = `<div class="chart-empty" style="height:${H}px">No ${m.name.toLowerCase()} reported</div>`;
      return;
    }
    const conv = (v) => m.conv(v);
    const raw = pts.map((p) => conv(p[m.key]));
    const extra = gusts.map((p) => gustConv(p.gustMph));
    let lo = Math.min(...raw, ...extra), hi = Math.max(...raw, ...extra);

    // The app's y-domain rules (StationChartMath.yRange and heroChartYDomain).
    if (mode === "hero") {
      if (hi - lo < 0.5) { const mid = (hi + lo) / 2; lo = mid - 2; hi = mid + 2; }
      else { const pad = Math.max(0.5, (hi - lo) * 0.15); lo -= pad; hi += pad; }
    } else if (metricId === "humidity") { lo = 0; hi = 100; }
    else {
      const span = hi - lo;
      const pad = metricId === "pressure" ? Math.abs(conv(0.1) - conv(0))
        : metricId === "waterLevel" ? Math.max(0.05, span * 0.15)
        : metricId === "precipitation" || metricId === "uv" ? Math.max(Math.abs(conv(0.5) - conv(0)), span * 0.2)
        : Math.max(2, span * 0.15);
      const floor0 = ["wind", "windGust", "uv", "solar", "visibility"].includes(metricId);
      lo = metricId === "precipitation" ? 0 : floor0 ? Math.max(0, lo - pad) : lo - pad;
      hi += pad;
    }

    const yt = ticks(lo, hi, mode === "full" ? 4 : 3);
    const shown = yt.out.filter((v) => v >= lo && v <= hi);
    const labels = mode === "compact" ? [] : shown.map((v) => axisLabel(metricId, v, yt.step, mode === "hero"));
    const padL = mode === "compact" ? 2 : Math.max(...labels.map((s) => s.length), 2) * 6.2 + 10;
    const padR = mode === "compact" ? 6 : 10;
    const padT = mode === "full" ? 20 : 6;
    const windStrip = isWind ? 16 : 0;
    const padB = (mode === "full" ? 22 : 6) + windStrip;
    // The time axis spans every reading drawn, gusts included, so none fall off the edge.
    const t0 = Math.min(pts[0].t, gusts[0]?.t ?? Infinity), t1 = Math.max(pts[pts.length - 1].t, gusts[gusts.length - 1]?.t ?? -Infinity);
    const x = (t) => padL + ((t - t0) / (t1 - t0 || 1)) * (W - padL - padR);
    const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);

    // Colour by canonical value: display units are linear in canonical ones.
    const a = pts[0][m.key], b = conv(a), k = conv(a + 1) - b;
    const colorAtDisplay = (dv) => colorFor(m.scale, scaleValue(metricId, a + (dv - b) / (k || 1)));
    const dLo = Math.min(...raw), dHi = Math.max(...raw);
    const grad = valueGradient(colorAtDisplay, dHi, dLo, y(dHi), y(dLo));

    // Grid.
    let g = "";
    shown.forEach((v, i) => {
      const yy = y(v).toFixed(1);
      g += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
      if (mode !== "compact") g += `<text class="ax" x="${padL - 6}" y="${+yy + 3.5}" text-anchor="end">${labels[i]}</text>`;
    });
    if (mode === "hero") {
      for (let t = t1 - (localMs(t1, opts.tz) % 3600e3); t > t0; t -= 3600e3) {
        const xx = x(t).toFixed(1);
        g += `<line class="gl" x1="${xx}" x2="${xx}" y1="${padT}" y2="${H - padB}"/>`;
      }
    }
    if (mode === "full") g += timeAxis(x, t0, t1, W, H, padL, padR, padT, padB, opts);

    // The line: bucketed for drawing, broken across gaps.
    const cap = opts.maxPoints ?? (opts.daily ? pts.length : mode === "compact" ? 56 : (t1 - t0) > 2 * 86400e3 ? 168 : 144);
    const gap = opts.gap ?? 3 * 3600e3;
    const segs = [];
    let run = [];
    pts.forEach((p, i) => {
      if (i && p.t - pts[i - 1].t > gap) { segs.push(run); run = []; }
      run.push(p);
    });
    segs.push(run);
    let path = "", dots = "";
    for (const s of segs) {
      if (s.length === 1) {
        const v = conv(s[0][m.key]);
        dots += `<circle cx="${x(s[0].t).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.5" fill="${colorAtDisplay(v)}"/>`;
        continue;
      }
      const n = Math.max(8, Math.round((cap * s.length) / pts.length));
      path += smoothPath(bucket(s, m.key, Math.min(n, s.length)).map((q) => [x(q.t), y(conv(q.v))]));
    }

    // High, low and latest.
    let marks = "";
    if (mode !== "hero" && opts.marks !== false) {
      let iMax = 0, iMin = 0;
      raw.forEach((v, i) => { if (v > raw[iMax]) iMax = i; if (v < raw[iMin]) iMin = i; });
      // Only call out a high and a low when the line visibly moves between them.
      if (raw[iMax] - raw[iMin] > (hi - lo) * 0.04) {
        for (const [i, above] of [[iMax, true], [iMin, false]]) {
          const xx = x(pts[i].t), yy = y(raw[i]), c = colorAtDisplay(raw[i]);
          marks += `<circle cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" r="2.8" fill="${c}"/>`;
          if (mode === "full") {
            const anchor = xx < padL + 30 ? "start" : xx > W - padR - 30 ? "end" : "middle";
            marks += `<text class="ax ext" x="${xx.toFixed(1)}" y="${(above ? yy - 7 : yy + 14).toFixed(1)}" text-anchor="${anchor}" style="fill:${c}">${fmt(metricId, pts[i][m.key])}</text>`;
          }
        }
      }
      if (opts.endDot !== false) {
        const l = pts.length - 1;
        marks += `<circle cx="${x(pts[l].t).toFixed(1)}" cy="${y(raw[l]).toFixed(1)}" r="4" fill="#fff"/>`;
      }
    }

    // Wind: gusts as small arrows at their height, direction arrows along the bottom.
    let wind = "";
    if (isWind) {
      const withDir = points.filter((p) => p.windDir != null);
      const nearest = (t) => {
        let best = null;
        for (const p of withDir) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
        return best && Math.abs(best.t - t) <= 2 * 3600e3 ? best : null;
      };
      const every = Math.ceil(gusts.length / 48);
      gusts.forEach((p, i) => {
        if (i % every) return;
        const c = colorFor("windGust", p.gustMph), d = p.windDir ?? nearest(p.t)?.windDir;
        const xx = x(p.t), yy = y(gustConv(p.gustMph));
        wind += d == null ? `<circle cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" r="1.8" fill="${c}"/>` : arrow(xx, yy - 5, d, 7, c);
      });
      if (mode === "full" && gusts.length) {
        const top = gusts.reduce((a2, p) => (p.gustMph > a2.gustMph ? p : a2));
        const xx = x(top.t), anchor = xx < padL + 40 ? "start" : xx > W - padR - 40 ? "end" : "middle";
        wind += `<text class="ax ext" x="${xx.toFixed(1)}" y="${(y(gustConv(top.gustMph)) - 14).toFixed(1)}" text-anchor="${anchor}" style="fill:${colorFor("windGust", top.gustMph)}">${fmt("windGust", top.gustMph, { short: true })} gust</text>`;
      }
      const n = Math.max(3, Math.floor((W - padL - padR) / (mode === "compact" ? 16 : 22)));
      const yy = H - padB + windStrip / 2 + 2;
      for (let i = 0; i < n; i++) {
        const t = t0 + ((i + 0.5) / n) * (t1 - t0);
        const p = nearest(t);
        if (p) wind += arrow(x(t), yy, p.windDir, 10, colorFor("wind", p.windMph ?? 0));
      }
    }

    let avg = "";
    if (opts.avg && raw.length > 1) {
      const av = raw.reduce((s, v) => s + v, 0) / raw.length, yy = y(av).toFixed(1);
      avg = `<line class="avg" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>
        <text class="ax avg-l" x="${W - padR - 2}" y="${+yy - 5}" text-anchor="end">Avg ${fmt(metricId, canonical(av))}</text>`;
      function canonical(dv) { return a + (dv - b) / (k || 1); }
    }

    el.innerHTML = `<svg class="chart" ${NS} width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs>${grad.def}</defs>${g}${avg}
      <path d="${path}" fill="none" stroke="url(#${grad.id})" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}${wind}${marks}<g class="cursor"></g></svg>`;

    if (opts.onRead) {
      const svg = el.querySelector("svg"), cur = svg.querySelector(".cursor");
      let timer = 0;
      const show = (ev) => {
        clearTimeout(timer);
        const r = svg.getBoundingClientRect();
        const t = t0 + ((ev.clientX - r.left - padL) / (W - padL - padR)) * (t1 - t0);
        let best = 0;
        for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].t - t) < Math.abs(pts[best].t - t)) best = i;
        const p = pts[best], xx = x(p.t);
        cur.innerHTML = `<rect x="${(xx - 1).toFixed(1)}" y="${padT}" width="2" height="${H - padT - padB}" fill="rgba(142,142,147,.7)"/>
          <circle cx="${xx.toFixed(1)}" cy="${y(raw[best]).toFixed(1)}" r="5" fill="${colorAtDisplay(raw[best])}" stroke="#fff" stroke-width="2"/>`;
        opts.onRead(p);
      };
      const hide = () => { cur.innerHTML = ""; opts.onRead(null); };
      svg.addEventListener("pointermove", show);
      svg.addEventListener("pointerdown", (e) => { svg.setPointerCapture(e.pointerId); show(e); });
      svg.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hide(); });
      svg.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") timer = setTimeout(hide, 1500); });
    }
  });
}

/**
 * Labels for a run of days: dates across a month or two, month names (on the 1st) beyond.
 * `xOf(t)` places a day (noon UTC); returns grid lines and labels.
 */
function dayAxis(xOf, t0, t1, inner, H, padT, padB) {
  let out = "";
  const days = Math.round((t1 - t0) / 86400e3) + 1;
  const line = (xx) => `<line class="gl" x1="${xx}" x2="${xx}" y1="${padT}" y2="${H - padB}"/>`;
  if (days > 62) {
    const firsts = [];
    for (let t = t0; t <= t1 + 1; t += 86400e3) if (new Date(t).getUTCDate() === 1) firsts.push(t);
    const room = Math.max(2, Math.floor(inner / 44));
    const every = Math.ceil(firsts.length / room);
    firsts.forEach((t, i) => {
      if (i % every) return;
      const xx = xOf(t).toFixed(1);
      out += line(xx) + `<text class="ax" x="${(+xx + 4).toFixed(1)}" y="${H - 6}" text-anchor="start">${day(t, "UTC", { month: "short" })}</text>`;
    });
    return out;
  }
  const room = Math.max(2, Math.floor(inner / 70));
  const stepDays = [1, 2, 7, 14].find((s2) => days / s2 <= room) ?? 30;
  for (let t = t0; t <= t1 + 1; t += stepDays * 86400e3) {
    const xx = xOf(t).toFixed(1);
    out += line(xx) + `<text class="ax" x="${xx}" y="${H - 6}" text-anchor="middle">${day(t, "UTC", { month: "short", day: "numeric" })}</text>`;
  }
  return out;
}

/** Time labels: hours across a day, weekdays across a week, dates across a month. */
function timeAxis(x, t0, t1, W, H, padL, padR, padT, padB, opts) {
  const span = t1 - t0, tz = opts.tz;
  let out = "";
  const room = Math.max(2, Math.floor((W - padL - padR) / 70));
  if (opts.daily) return dayAxis(x, t0, t1, W - padL - padR, H, padT, padB);
  if (span > 2 * 86400e3) {
    for (let t = t0 - localMs(t0, tz) + 86400e3; t < t1; t += 86400e3) {
      const xx = x(t);
      if (xx > W - padR - 24) break;
      out += `<line class="gl" x1="${xx.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${padT}" y2="${H - padB}"/>`;
      out += `<text class="ax" x="${(xx + 4).toFixed(1)}" y="${H - 6}" text-anchor="start">${day(t + 3600e3, tz, { weekday: "short" })}</text>`;
    }
    return out;
  }
  const stepH = [1, 2, 3, 4, 6, 12].find((h) => span / (h * 3600e3) <= Math.min(room, 5)) ?? 12;
  const stepT = stepH * 3600e3;
  const list = [];
  for (let t = t0 - (localMs(t0, tz) % stepT) + stepT; t < t1; t += stepT) list.push(t);
  list.forEach((t, i) => {
    const xx = x(t);
    const anchor = i === 0 && xx < padL + 20 ? "start" : i === list.length - 1 && xx > W - padR - 20 ? "end" : "middle";
    out += `<text class="ax" x="${xx.toFixed(1)}" y="${H - 6}" text-anchor="${anchor}">${hour(t, tz)}</text>`;
  });
  return out;
}

/**
 * Daily high-to-low bars on the temperature scale: the app's period chart for temperature.
 * opts: height, onPick(row), avg (°F, drawn as the dashed average rule), onRead(row|null)
 */
export function rangeBars(el, rows, opts = {}) {
  const data = rows.filter((r) => r.highF != null && r.lowF != null);
  sized(el, () => {
    const W = el._w, H = opts.height ?? 200;
    if (!data.length) { el.innerHTML = `<div class="chart-empty" style="height:${H}px">No daily temperatures yet</div>`; return; }
    let lo = temp(Math.min(...data.map((r) => r.lowF))), hi = temp(Math.max(...data.map((r) => r.highF)));
    const pad = Math.max(2, (hi - lo) * 0.08);
    lo -= pad; hi += pad;
    const yt = ticks(lo, hi, 4);
    const u = unitLabel.temp();
    const shown = yt.out.filter((v) => v >= lo && v <= hi);
    const labs = shown.map((v) => `${v.toFixed(0)}${u}`);
    const padL = Math.max(...labs.map((s) => s.length)) * 6.2 + 12, padR = 8, padT = 16, padB = 22;
    const n = data.length;
    const dayT = (r) => Date.parse(r.date + "T12:00:00Z");
    const t0 = dayT(data[0]), t1 = dayT(data[n - 1]);
    const inner = W - padL - padR, slot = inner / Math.max(n, 1);
    const xt = (t) => padL + slot / 2 + ((t - t0) / (t1 - t0 || 1)) * (inner - slot);
    const y = (d) => padT + (1 - (d - lo) / (hi - lo)) * (H - padT - padB);
    const toF = (d) => (u === "°C" ? (d * 9) / 5 + 32 : d);
    const grad = valueGradient((d) => colorFor("temperature", toF(d)), hi, lo, y(hi), y(lo));
    let g = "";
    shown.forEach((v, i) => {
      const yy = y(v).toFixed(1);
      g += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/><text class="ax" x="${padL - 6}" y="${+yy + 3.5}" text-anchor="end">${labs[i]}</text>`;
    });
    g += dayAxis(xt, t0, t1, inner, H, padT, padB);
    // A month of bars has gaps between them; a year packs them edge to edge, as the app's does.
    const bw = slot >= 5 ? Math.min(16, slot * 0.62) : Math.max(1, slot * 0.9);
    const bars = data.map((r) => {
      const y1 = y(temp(r.highF)), y2 = y(temp(r.lowF)), xx = xt(dayT(r));
      return `<rect x="${(xx - bw / 2).toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(3, y2 - y1).toFixed(1)}" rx="${Math.min(bw / 2, 3)}" fill="url(#${grad.id})"/>`;
    }).join("");
    let avg = "";
    if (opts.avg != null) {
      const yy = y(temp(opts.avg)).toFixed(1);
      avg = `<line class="avg" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>
        <text class="ax avg-l" x="${W - padR - 2}" y="${+yy - 5}" text-anchor="end">Avg ${Math.round(temp(opts.avg))}${u}</text>`;
    }
    el.innerHTML = `<svg class="chart" ${NS} width="${W}" height="${H}"><defs>${grad.def}</defs>${g}${bars}${avg}<g class="cursor"></g></svg>`;
    const svg = el.querySelector("svg"), cur = svg.querySelector(".cursor");
    const at = (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      let best = 0;
      data.forEach((r, i) => { if (Math.abs(xt(dayT(r)) - px) < Math.abs(xt(dayT(data[best])) - px)) best = i; });
      return best;
    };
    if (opts.onPick) svg.addEventListener("click", (e) => opts.onPick(data[at(e)]));
    svg.addEventListener("pointermove", (e) => {
      const i = at(e), xx = xt(dayT(data[i]));
      cur.innerHTML = `<rect x="${(xx - slot / 2).toFixed(1)}" y="${padT}" width="${slot.toFixed(1)}" height="${H - padT - padB}" rx="3" fill="rgba(255,255,255,.08)"/>`;
      opts.onRead?.(data[i]);
    });
    svg.addEventListener("pointerleave", () => { cur.innerHTML = ""; opts.onRead?.(null); });
  });
}

/**
 * Month calendars, as the app's Daily Calendar draws them: a tile per day in the scale's
 * colour at 78%, the date in white and the value beneath it.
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
      if (v == null) cells += `<span class="cd none${key > todayKey || (from && key < from) ? " dim" : ""}"><b>${d}</b></span>`;
      else cells += `<button class="cd" data-date="${key}" style="--c:${colorFor(scale, v)}" title="${key}"><b>${d}</b><small>${label(v)}</small></button>`;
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

export { time, deg };
