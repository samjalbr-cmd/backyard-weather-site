// History tab, laid out as the app's Overview: the range pills, period summary, period
// records, the daily calendar coloured by a chosen metric, that metric's chart, and the
// monthly summary for the longer ranges. Up to a year back, free.

import { SOURCES } from "../sources.js?v=202612211300";
import { colorFor } from "../colors.js?v=202612211300";
import { calendar, rangeBars, lineChart } from "../charts.js?v=202612211300";
import { fmt, temp, precip, speed, ymd, day, METRICS, label as unit } from "../units.js?v=202612211300";
import { stationRow, wireStationRow, errorCard, loading, sheet } from "../ui.js?v=202612211300";
import { SMALL } from "../icons.js?v=202612211300";
import { settings } from "../store.js?v=202612211300";

// The ranges on offer. A personal station stays at a month: Weather Underground takes one
// request per day and limits a key to about 30 a minute, so a year would be 365 requests.
const RANGES = [[30, "1 Month"], [91, "3 Months"], [182, "6 Months"], [365, "1 Year"]];
const rangesFor = (st) => (st.type === "pws" ? RANGES.slice(0, 1) : RANGES);
// A shared link (#/history/year) opens on the year.
let DAYS = /^#\/history\/year/.test(location.hash) ? 365 : 30;
let token = 0; // the latest render; a slower, older request must not draw over it
const T = (f) => (f == null ? "—" : `${Math.round(temp(f))}${unit.temp()}`);
const avgOf = (r) => r.avgF ?? (r.highF != null && r.lowF != null ? (r.highF + r.lowF) / 2 : null);

// The app's calendar metrics (CalendarColorMetric), with the chart each one drives.
const CAL_METRICS = {
  high: { name: "High temp", title: "High Temperature", scale: "temperature", value: (r) => r.highF, label: T, bars: true },
  low: { name: "Low temp", title: "Low Temperature", scale: "temperature", value: (r) => r.lowF, label: T, bars: true },
  avg: { name: "Avg temp", title: "Average Temperature", scale: "temperature", value: avgOf, label: T, bars: true },
  rain: { name: "Rain", title: "Precipitation", scale: "precipitationChart", value: (r) => r.precipIn, metric: "precipitation", key: "precipIn",
    label: (v) => (precip(v) < 0.01 ? "" : precip(v).toFixed(precip(v) < 1 ? 2 : 1) + unit.precip()) },
  gust: { name: "Wind gust", title: "Wind Gust", scale: "windGust", value: (r) => r.gustMph, metric: "windGust", key: "gustMph",
    label: (v) => `${Math.round(speed(v))}${unit.speed()}` },
  humidity: { name: "Humidity", title: "Humidity", scale: "humidity", value: (r) => r.humidity, metric: "humidity", key: "humidity",
    label: (v) => `${Math.round(v)}%` },
  level: { name: "Water level", title: "Water Level", scale: "waterLevel", value: (r) => r.waterLevelFt, metric: "waterLevel", key: "waterLevelFt",
    label: (v) => `${v.toFixed(1)}ft` },
  water: { name: "Water temp", title: "Water Temperature", scale: "waterTemperature", value: (r) => r.waterTempF, metric: "waterTemp", key: "waterTempF", label: T },
};

let calMetric = "high";

/**
 * Keep only the fields the range really has. An airport's daily archive has no gusts or
 * humidity, so those exist only for the last week of readings; shown against a year they
 * would pass a week's figure off as the year's. A field counts when half the days have it.
 */
function covered(rows) {
  const keep = (k) => rows.filter((r) => r[k] != null).length >= rows.length / 2;
  const drop = ["gustMph", "humidity", "pressureInHg"].filter((k) => !keep(k));
  return drop.length ? rows.map((r) => { const c = { ...r }; drop.forEach((k) => delete c[k]); return c; }) : rows;
}

const SHARE_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>`;
const pills = (st, ready) => `<div class="pill-row"><div class="pills">${rangesFor(st).map(([d, name]) => `<button class="pill${d === DAYS ? " on" : ""}" data-days="${d}">${name}</button>`).join("")}</div>${ready && DAYS === 365 ? `<button class="share-btn" data-action="share" aria-label="Share this year">${SHARE_ICON}<span>Share</span></button>` : ""}</div>`;
function wirePills(root, st, isCurrent) {
  root.querySelectorAll("[data-days]").forEach((b) => b.addEventListener("click", () => {
    if (+b.dataset.days === DAYS) return;
    DAYS = +b.dataset.days;
    render(root, st, isCurrent);
  }));
}

export async function render(root, st, isCurrent) {
  if (!rangesFor(st).some(([d]) => d === DAYS)) DAYS = 30;
  const mine = ++token;
  const live = () => isCurrent() && mine === token;
  const label = RANGES.find(([d]) => d === DAYS)[1].toLowerCase();
  root.innerHTML = stationRow(st) + pills(st) + loading(`Loading ${label} of history…`);
  wirePills(root, st, isCurrent);
  wireStationRow(root);
  let rows;
  try { rows = await SOURCES[st.type].daily(st, DAYS); } catch (e) {
    if (!live()) return;
    root.innerHTML = stationRow(st) + errorCard(e);
    wireStationRow(root);
    root.querySelector('[data-action="retry"]')?.addEventListener("click", () => render(root, st, isCurrent));
    return;
  }
  if (!live()) return;
  // The day sheet keeps every figure a day has; the range-wide views use only covered ones.
  const byDate = new Map(rows.map((r) => [r.date, r]));
  rows = covered(rows);
  const available = Object.entries(CAL_METRICS).filter(([, m]) => rows.some((r) => m.value(r) != null)).map(([k]) => k);
  if (!available.includes(calMetric)) calMetric = available[0] ?? "high";

  // Months the range touches, oldest first.
  const months = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = ymd(Date.now() - i * 86400e3, st.tz);
    const ym = [+d.slice(0, 4), +d.slice(5, 7)];
    if (!months.some(([y, m]) => y === ym[0] && m === ym[1])) months.push(ym);
  }

  root.innerHTML = `
    ${stationRow(st)}
    ${pills(st, true)}
    <div class="hist-top">${summary(rows)}${periodRecords(rows)}</div>
    <div class="card cal-card">
      <div class="card-head"><span class="card-label">${SMALL.calendar}Daily Calendar</span>
        <label class="menu">${CAL_METRICS[calMetric].name}<select aria-label="Calendar colours">${available.map((k) => `<option value="${k}" ${k === calMetric ? "selected" : ""}>${CAL_METRICS[k].name}</option>`).join("")}</select>${SMALL.updown}</label></div>
      <p class="hint">Tap any day for details</p>
      <div class="cal${months.length > 3 ? " many" : ""}"></div>
    </div>
    <div class="card metric-card">
      <div class="card-head"><span class="card-label metric-title"></span><span class="read"></span></div>
      <div class="metric-chart"></div>
    </div>
    ${DAYS > 91 ? monthlyTable(months, rows) : ""}
    <p class="source muted small">${st.type === "metar" ? "Daily highs, lows and rain from NOAA's daily records; gusts from National Weather Service readings." : st.type === "noaa" ? "Daily figures worked out from NOAA Tides &amp; Currents readings." : "Daily summaries from Weather Underground."}</p>`;
  wireStationRow(root);
  wirePills(root, st, isCurrent);
  root.querySelector('[data-action="share"]')?.addEventListener("click", (e) => shareYear(st, rows, e.currentTarget));

  const pick = (d) => openDay(st, typeof d === "string" ? byDate.get(d) : d);
  const draw = () => {
    const cm = CAL_METRICS[calMetric];
    calendar(root.querySelector(".cal"), months, byDate, { ...cm, from: ymd(Date.now() - (DAYS - 1) * 86400e3, st.tz), onPick: pick });
    root.querySelector(".metric-title").textContent = cm.title;
    root.querySelector(".menu").firstChild.textContent = cm.name;
    const el = root.querySelector(".metric-chart"), read = root.querySelector(".read");
    const vals = rows.map(cm.value).filter((v) => v != null);
    const avg = vals.length > 1 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    if (cm.bars) {
      rangeBars(el, rows, {
        height: 220, avg, onPick: pick,
        onRead: (r) => { read.innerHTML = r ? `<b style="color:${colorFor("temperature", r.highF)}">${T(r.highF)}</b> / <b style="color:${colorFor("temperature", r.lowF)}">${T(r.lowF)}</b> <span>${short(r.date)}</span>` : ""; },
      });
    } else {
      const pts = rows.filter((r) => cm.value(r) != null).map((r) => ({ t: Date.parse(r.date + "T12:00:00Z"), [cm.key]: cm.value(r), date: r.date }));
      let under = null; // the day under the pointer, for a click to open
      lineChart(el, pts, cm.metric, {
        mode: "full", height: 220, tz: "UTC", daily: true, gap: 2.5 * 86400e3, avg: true, marks: false,
        onRead: (p) => {
          if (p) under = p.date;
          read.innerHTML = p ? `<b style="color:${colorFor(cm.scale, p[cm.key])}">${fmt(cm.metric, p[cm.key])}</b> <span>${short(p.date)}</span>` : "";
        },
      });
      el.onclick = () => { if (under) pick(under); };
    }
  };
  draw();
  root.querySelector(".menu select").addEventListener("change", (e) => { calMetric = e.target.value; draw(); });
}

const short = (d) => day(Date.parse(d + "T12:00:00Z"), "UTC", { month: "short", day: "numeric" });

/** The app's Monthly Summary: each month's extremes, average and rain, coloured by value. */
function monthlyTable(months, rows) {
  const hasGust = rows.some((r) => r.gustMph != null);
  const hasRain = rows.some((r) => r.precipIn != null);
  const body = [...months].reverse().map(([y, m]) => {
    const mr = rows.filter((r) => r.date.startsWith(`${y}-${String(m).padStart(2, "0")}`));
    if (!mr.length) return "";
    const vals = (f) => mr.map(f).filter((v) => v != null);
    const max = (f) => { const v = vals(f); return v.length ? Math.max(...v) : null; };
    const min = (f) => { const v = vals(f); return v.length ? Math.min(...v) : null; };
    const mean = (f) => { const v = vals(f); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const rain = hasRain ? mr.reduce((a, r) => a + (r.precipIn ?? 0), 0) : null;
    const td = (v, color, text) => `<td style="color:${v == null ? "var(--muted)" : color}">${v == null ? "—" : text}</td>`;
    const hi = max((r) => r.highF), lo = min((r) => r.lowF), av = mean(avgOf), g = max((r) => r.gustMph);
    const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString(undefined, { month: "short", year: "numeric", timeZone: "UTC" });
    return `<tr><td>${name}</td>${td(hi, colorFor("temperature", hi), T(hi))}${td(lo, colorFor("temperature", lo), T(lo))}
      ${hasRain ? td(rain, colorFor("precipitationChart", rain), fmt("precipitation", rain)) : ""}
      ${hasGust ? td(g, colorFor("windGust", g), `${Math.round(speed(g ?? 0))} ${unit.speed()}`) : ""}
      ${td(av, colorFor("temperature", av), T(av))}</tr>`;
  }).join("");
  return `<div class="card mtable-card"><div class="card-head"><span class="card-label">${SMALL.calendar}Monthly Summary</span></div>
    <div class="mtable-wrap"><table class="mtable"><thead><tr><th>Month</th><th>High</th><th>Low</th>${hasRain ? "<th>Rain</th>" : ""}${hasGust ? "<th>Gust</th>" : ""}<th>Avg temp</th></tr></thead>
    <tbody>${body}</tbody></table></div></div>`;
}

/** The app's period summary: average temperature, humidity and total rain, in one card. */
function summary(rows) {
  const temps = rows.map(avgOf).filter((v) => v != null);
  const hums = rows.map((r) => r.humidity).filter((v) => v != null);
  const rain = rows.some((r) => r.precipIn != null) ? rows.reduce((a, r) => a + (r.precipIn ?? 0), 0) : null;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const cells = [];
  if (temps.length) { const v = mean(temps); cells.push(`<div><b style="color:${colorFor("temperature", v)}">${T(v)}</b><span>Avg Temp</span></div>`); }
  if (hums.length) { const v = mean(hums); cells.push(`<div><b style="color:${colorFor("humidity", v)}">${Math.round(v)}%</b><span>Humidity</span></div>`); }
  if (rain != null) cells.push(`<div><b style="color:${colorFor("precipitationChart", rain)}">${fmt("precipitation", rain)}</b><span>Total Rain</span></div>`);
  return cells.length ? `<div class="card summary">${cells.join("")}</div>` : "";
}

/** The app's Period Records: hottest, coldest, peak gust and most rain, each with its date. */
function periodRecords(rows) {
  const best = (f, cmp) => rows.filter((r) => f(r) != null).reduce((a, r) => (!a || cmp(f(r), f(a)) ? r : a), null);
  const hot = best((r) => r.highF, (a, b) => a > b), cold = best((r) => r.lowF, (a, b) => a < b);
  const gust = best((r) => r.gustMph, (a, b) => a > b), wet = best((r) => r.precipIn, (a, b) => a > b);
  const cell = (label, value, color, date) => `<div class="rcell"><b style="color:${color}">${value}</b><span>${label}</span><small>${short(date)}</small></div>`;
  const cells = [
    hot && cell("Hottest", T(hot.highF), colorFor("temperature", hot.highF), hot.date),
    cold && cell("Coldest", T(cold.lowF), colorFor("temperature", cold.lowF), cold.date),
    gust && cell("Peak Gust", `${Math.round(speed(gust.gustMph))} ${unit.speed()}`, colorFor("wind", gust.gustMph), gust.date),
    wet && wet.precipIn > 0 && cell("Most Rain", fmt("precipitation", wet.precipIn), colorFor("precipitationChart", wet.precipIn), wet.date),
  ].filter(Boolean);
  return cells.length ? `<div class="card period"><div class="card-head"><span class="card-label">${SMALL.trophyFill}Period Records</span></div><div class="rgrid">${cells.join("")}</div></div>` : "";
}

/** One day, as the app's day sheet: high, low and average, the day's figures, its hourly charts. */
async function openDay(st, r) {
  if (!r) return;
  const title = day(Date.parse(r.date + "T12:00:00Z"), "UTC", { weekday: "long", month: "long", day: "numeric" });
  const avg = avgOf(r);
  const badge = (label, f) => `<div><b style="color:${colorFor("temperature", f)}">${T(f)}</b><span>${label}</span></div>`;
  const stat = (label, value, color) => (value == null ? "" : `<div class="stat"><b style="color:${color}">${value}</b><span>${label}</span></div>`);
  const s = sheet(title, `
    ${r.highF != null ? `<div class="card summary">${badge("High", r.highF)}${badge("Low", r.lowF)}${badge("Avg", avg)}</div>` : ""}
    <div class="stat-grid">
      ${stat("Humidity", r.humidity == null ? null : `${Math.round(r.humidity)}%`, colorFor("humidity", r.humidity))}
      ${stat("Peak Gust", r.gustMph == null ? null : `${Math.round(speed(r.gustMph))} ${unit.speed()}`, colorFor("wind", r.gustMph))}
      ${stat("Precipitation", r.precipIn == null ? null : fmt("precipitation", r.precipIn), colorFor("precipitationChart", r.precipIn))}
      ${stat("Pressure", r.pressureInHg == null ? null : fmt("pressure", r.pressureInHg), colorFor("pressure", r.pressureInHg * 33.8639))}
      ${stat("Water Temp", r.waterTempF == null ? null : fmt("waterTemp", r.waterTempF), colorFor("waterTemperature", r.waterTempF))}
    </div>
    <div class="day-charts"></div>`, { wide: true });
  const box = s.el.querySelector(".day-charts");
  box.innerHTML = loading("Loading hourly data…");
  try {
    const pts = await SOURCES[st.type].day(st, r.date);
    if (!s.el.isConnected) return;
    const list = ["temperature", "feelsLike", "dewPoint", "humidity", "wind", "pressure", "precipitation", "uv", "solar", "visibility", "waterTemp", "waterLevel"]
      .filter((m) => pts.filter((p) => p[METRICS[m].key] != null).length > 1);
    box.innerHTML = list.map((m) => `<div class="card day-chart"><div class="card-head"><span class="card-label">${SMALL[METRICS[m].icon]}${METRICS[m].name}</span><span class="read"></span></div><div class="dc"></div></div>`).join("");
    box.querySelectorAll(".day-chart").forEach((card, i) => {
      const m = list[i], read = card.querySelector(".read");
      lineChart(card.querySelector(".dc"), pts, m, {
        mode: "full", height: 170, tz: st.tz,
        onRead: (p) => { read.innerHTML = p ? `<b style="color:${colorFor(METRICS[m].scale, m === "pressure" ? p[METRICS[m].key] * 33.8639 : p[METRICS[m].key])}">${fmt(m, p[METRICS[m].key])}</b>` : ""; },
      });
    });
    if (!list.length) box.innerHTML = `<p class="muted small pad">No hour-by-hour readings were archived for this day.</p>`;
  } catch {
    box.innerHTML = `<p class="muted small pad">The hour-by-hour readings for this day couldn't be loaded. Try again in a moment.</p>`;
  }
}

// ───────────────────────── Sharing the year ─────────────────────────

const shareLink = (st) => `${location.origin}${location.pathname}?station=${st.type === "metar" ? st.id : `${st.type}:${st.id}`}#/history/year`;

/**
 * The year as a picture: every day's high as a coloured square, week by week, with the
 * year's hottest, coldest and wettest under it. Drawn on a canvas so it can go straight
 * into the share sheet (Messages, Instagram, a group chat) as an image.
 */
function yearImage(st, rows) {
  const W = 1200, H = 640, pad = 64;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const font = (w, px) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif`;
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);

  g.fillStyle = "#fff"; g.font = font(700, 44);
  g.fillText(st.name.length > 40 ? st.name.slice(0, 39) + "…" : st.name, pad, pad + 40);
  const first = rows[0]?.date, last = rows[rows.length - 1]?.date;
  const md = (d) => day(Date.parse(d + "T12:00:00Z"), "UTC", { month: "short", year: "numeric" });
  g.fillStyle = "rgba(235,235,245,.6)"; g.font = font(500, 24);
  g.fillText(first ? `A year of daily highs · ${md(first)} – ${md(last)}` : "A year of daily highs", pad, pad + 82);

  // Weeks run left to right, Sunday at the top, as a contribution grid.
  const top = pad + 160, gap = 3;
  const start = new Date(Date.parse(first + "T12:00:00Z"));
  const weeks = Math.ceil((rows.length + start.getUTCDay()) / 7);
  const cell = Math.floor((W - pad * 2 - gap * (weeks - 1)) / weeks);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  for (let i = 0; i < weeks * 7; i++) {
    const t = start.getTime() + (i - start.getUTCDay()) * 86400e3;
    const date = new Date(t).toISOString().slice(0, 10);
    if (date < first || date > last) continue;
    const r = byDate.get(date);
    g.fillStyle = r?.highF != null ? colorFor("temperature", r.highF) : "#1c1c1e";
    const x = pad + Math.floor(i / 7) * (cell + gap), y = top + (i % 7) * (cell + gap);
    g.beginPath(); g.roundRect(x, y, cell, cell, Math.max(2, cell * 0.22)); g.fill();
    // The month's name over the week its 1st falls in.
    // The opening month is named only when it has two weeks or more, so it can't run into the next.
    if (date.endsWith("-01") || (date === first && +first.slice(8) <= 14)) {
      g.fillStyle = "rgba(235,235,245,.6)"; g.font = font(500, 18);
      g.fillText(day(t, "UTC", { month: "short" }), x, top - 14);
    }
  }

  // The year's figures, in the app's coloured style.
  const hot = rows.filter((r) => r.highF != null).reduce((a, b) => (b.highF > a.highF ? b : a), { highF: -Infinity });
  const cold = rows.filter((r) => r.lowF != null).reduce((a, b) => (b.lowF < a.lowF ? b : a), { lowF: Infinity });
  const rain = rows.reduce((a, r) => a + (r.precipIn ?? 0), 0);
  const hasRain = rows.some((r) => r.precipIn != null);
  const short = (d) => day(Date.parse(d + "T12:00:00Z"), "UTC", { month: "short", day: "numeric" });
  const stats = [
    hot.date && [T(hot.highF), `Hottest · ${short(hot.date)}`, colorFor("temperature", hot.highF)],
    cold.date && [T(cold.lowF), `Coldest · ${short(cold.date)}`, colorFor("temperature", cold.lowF)],
    hasRain && rain > 0 && [fmt("precipitation", rain), "Total rain", colorFor("precipitationChart", Math.min(rain / 12, 4))],
  ].filter(Boolean);
  const sy = top + 7 * (cell + gap) + 56, sw = (W - pad * 2) / Math.max(stats.length, 1);
  stats.forEach(([v, l, col], i) => {
    g.fillStyle = col; g.font = font(700, 52); g.fillText(v, pad + i * sw, sy + 40);
    g.fillStyle = "rgba(235,235,245,.6)"; g.font = font(500, 22); g.fillText(l, pad + i * sw, sy + 76);
  });

  g.fillStyle = "rgba(235,235,245,.6)"; g.font = font(600, 22);
  g.fillText("Backyard Weather", pad, H - 40);
  g.textAlign = "right"; g.font = font(500, 20);
  g.fillText(st.type === "noaa" ? "Data: NOAA Tides & Currents" : "Data: NOAA daily records", W - pad, H - 40);
  return new Promise((res) => c.toBlob(res, "image/png"));
}

async function shareYear(st, rows, btn) {
  const url = shareLink(st);
  const text = `A year of weather at ${st.name}`;
  const label = btn.innerHTML;
  const say = (msg) => { btn.textContent = msg; setTimeout(() => (btn.innerHTML = label), 1800); };
  let file = null;
  try {
    const blob = await yearImage(st, rows);
    if (blob) file = new File([blob], `${st.id}-year.png`, { type: "image/png" });
  } catch { /* the link alone still shares */ }
  try {
    if (file && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: text, text: `${text}: ${url}` });
    if (navigator.share) return await navigator.share({ title: text, text, url });
  } catch (e) {
    if (e?.name === "AbortError") return; // closed the share sheet
  }
  // A desktop browser without a share sheet: save the picture and copy the link.
  if (file) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  try { await navigator.clipboard.writeText(url); say(file ? "Image saved · link copied" : "Link copied"); }
  catch { say(file ? "Image saved" : "Couldn't share"); }
}
