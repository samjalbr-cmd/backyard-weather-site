// History tab, laid out as the app's Overview: the range pills, period summary, period
// records, the daily calendar coloured by a chosen metric, that metric's chart, and the
// monthly summary for the longer ranges. Up to a year back, free.

import { SOURCES } from "../sources.js?v=202612232300";
import { colorFor } from "../colors.js?v=202612232300";
import { calendar, rangeBars, lineChart } from "../charts.js?v=202612232300";
import { fmt, temp, precip, speed, ymd, day, METRICS, label as unit } from "../units.js?v=202612232300";
import { stationRow, wireStationRow, errorCard, loading, sheet } from "../ui.js?v=202612232300";
import { SMALL } from "../icons.js?v=202612232300";
import { settings, SITE } from "../store.js?v=202612232300";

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
  high: { words: ["Avg High", "Hottest", "Coolest High"], name: "High temp", title: "High Temperature", scale: "temperature", value: (r) => r.highF, label: T, bars: true },
  low: { words: ["Avg Low", "Warmest Low", "Coldest"], name: "Low temp", title: "Low Temperature", scale: "temperature", value: (r) => r.lowF, label: T, bars: true },
  avg: { words: ["Avg Temp", "Warmest Day", "Coldest Day"], name: "Avg temp", title: "Average Temperature", scale: "temperature", value: avgOf, label: T, bars: true },
  rain: { words: ["Total Rain", "Wettest Day"], name: "Rain", title: "Precipitation", scale: "precipitationChart", value: (r) => r.precipIn, metric: "precipitation", key: "precipIn",
    label: (v) => (precip(v) < 0.01 ? "" : precip(v).toFixed(precip(v) < 1 ? 2 : 1) + unit.precip()) },
  gust: { words: ["Avg Peak Gust", "Windiest Day", "Calmest Day"], name: "Wind gust", title: "Wind Gust", scale: "windGust", value: (r) => r.gustMph, metric: "windGust", key: "gustMph",
    label: (v) => `${Math.round(speed(v))}${unit.speed()}` },
  humidity: { words: ["Avg Humidity", "Most Humid", "Driest"], name: "Humidity", title: "Humidity", scale: "humidity", value: (r) => r.humidity, metric: "humidity", key: "humidity",
    label: (v) => `${Math.round(v)}%` },
  level: { words: ["Avg Water Level", "Highest", "Lowest"], name: "Water level", title: "Water Level", scale: "waterLevel", value: (r) => r.waterLevelFt, metric: "waterLevel", key: "waterLevelFt",
    label: (v) => `${v.toFixed(1)}ft` },
  water: { words: ["Avg Water Temp", "Warmest", "Coldest"], name: "Water temp", title: "Water Temperature", scale: "waterTemperature", value: (r) => r.waterTempF, metric: "waterTemp", key: "waterTempF", label: T },
};

let calMetric = "high";

/** A metric's value written out in full, for the summary, records and monthly table. */
function show(cm, v) {
  if (v == null) return "—";
  if (cm.scale === "temperature" || cm.metric === "waterTemp") return T(v);
  if (cm.metric === "windGust") return `${Math.round(speed(v))} ${unit.speed()}`;
  if (cm.metric === "humidity") return `${Math.round(v)}%`;
  return fmt(cm.metric, v);
}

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
  // Past a month, ranges are whole calendar months ending with this one — 1 Year is
  // January to December, not a stray ten days of last December — as the share card is.
  const months = [];
  const today = ymd(Date.now(), st.tz);
  const count = { 91: 3, 182: 6, 365: 12 }[DAYS];
  if (count) {
    for (let k = count - 1; k >= 0; k--) {
      const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - k, 1));
      months.push([d.getUTCFullYear(), d.getUTCMonth() + 1]);
    }
  } else {
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = ymd(Date.now() - i * 86400e3, st.tz);
      const ym = [+d.slice(0, 4), +d.slice(5, 7)];
      if (!months.some(([y, m]) => y === ym[0] && m === ym[1])) months.push(ym);
    }
  }
  const from = count ? `${months[0][0]}-${String(months[0][1]).padStart(2, "0")}-01` : ymd(Date.now() - (DAYS - 1) * 86400e3, st.tz);
  rows = rows.filter((r) => r.date >= from);

  // The day sheet keeps every figure a day has; the range-wide views use only covered ones.
  const byDate = new Map(rows.map((r) => [r.date, r]));
  rows = covered(rows);
  const available = Object.entries(CAL_METRICS).filter(([, m]) => rows.some((r) => m.value(r) != null)).map(([k]) => k);
  if (!available.includes(calMetric)) calMetric = available[0] ?? "high";


  root.innerHTML = `
    ${stationRow(st)}
    ${pills(st, true)}
    <div class="hist-top"></div>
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
    ${DAYS > 91 ? `<div class="mtable-slot"></div>` : ""}
    <p class="source muted small">${st.type === "metar" ? "Daily highs, lows and rain from NOAA's daily records; gusts from National Weather Service readings." : st.type === "noaa" ? "Daily figures worked out from NOAA Tides &amp; Currents readings." : "Daily summaries from Weather Underground."}</p>`;
  wireStationRow(root);
  wirePills(root, st, isCurrent);
  root.querySelector('[data-action="share"]')?.addEventListener("click", () => shareYear(st, rows));

  const pick = (d) => openDay(st, typeof d === "string" ? byDate.get(d) : d);
  const draw = () => {
    const cm = CAL_METRICS[calMetric];
    calendar(root.querySelector(".cal"), months, byDate, { ...cm, from, onPick: pick });
    root.querySelector(".metric-title").textContent = cm.title;
    // Everything above and below the calendar speaks of the chosen metric only.
    root.querySelector(".hist-top").innerHTML = summary(rows, cm) + periodRecords(rows, cm);
    const slot = root.querySelector(".mtable-slot");
    if (slot) slot.innerHTML = monthlyTable(months, rows, cm);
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

const isRain = (cm) => cm.metric === "precipitation";
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/** The Monthly Summary for the chosen metric: each month's average and extremes, or for rain its total, rainy days and wettest day. */
function monthlyTable(months, rows, cm) {
  const rain = isRain(cm);
  const td = (v, text = show(cm, v)) => `<td style="color:${v == null ? "var(--muted)" : colorFor(cm.scale, v)}">${v == null ? "—" : text}</td>`;
  const body = [...months].reverse().map(([y, m]) => {
    const v = rows.filter((r) => r.date.startsWith(`${y}-${String(m).padStart(2, "0")}`)).map(cm.value).filter((x) => x != null);
    if (!v.length) return "";
    const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString(undefined, { month: "short", year: "numeric", timeZone: "UTC" });
    if (rain) {
      const days = v.filter((x) => x >= 0.01).length;
      return `<tr><td>${name}</td>${td(v.reduce((a, b) => a + b, 0))}<td>${days}</td>${td(Math.max(...v))}</tr>`;
    }
    return `<tr><td>${name}</td>${td(mean(v))}${td(Math.max(...v))}${td(Math.min(...v))}</tr>`;
  }).join("");
  const heads = rain ? ["Total", "Rainy days", "Wettest day"] : ["Average", "Highest", "Lowest"];
  return `<div class="card mtable-card"><div class="card-head"><span class="card-label">${SMALL.calendar}Monthly Summary</span><span class="muted small">${cm.name}</span></div>
    <div class="mtable-wrap"><table class="mtable"><thead><tr><th>Month</th>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
    <tbody>${body}</tbody></table></div></div>`;
}

/** The period summary for the chosen metric: its average, or for rain the total and rainy days. */
function summary(rows, cm) {
  const v = rows.map(cm.value).filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return "";
  const icon = { temperature: SMALL.thermo, precipitationChart: SMALL.rain, windGust: SMALL.wind, humidity: SMALL.drop, waterLevel: SMALL.wave, waterTemperature: SMALL.wave }[cm.scale] || SMALL.calendar;
  const head = (label) => `<div class="card-head"><span class="card-label">${icon}${label}</span></div>`;
  const lo = v[0], hi = v[v.length - 1];
  // The track runs through the metric's own colours from the period's lowest day to its highest.
  const grad = `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((f) => `${colorFor(cm.scale, lo + (hi - lo) * f)} ${f * 100}%`).join(", ")})`;
  const at = (x) => (hi > lo ? ((x - lo) / (hi - lo)) * 100 : 50);
  if (isRain(cm)) {
    const total = v.reduce((a, b) => a + b, 0);
    const wet = v.filter((x) => x >= 0.01);
    const share = Math.round((wet.length / v.length) * 100);
    const perWet = wet.length ? wet.reduce((a, b) => a + b, 0) / wet.length : 0;
    return `<div class="card hsum">${head("Total")}
      <div class="sum-big"><b style="color:${colorFor(cm.scale, perWet)}">${show(cm, total)}</b><span>${cm.words[0]}</span></div>
      <div class="sum-track"><i style="left:0;width:${share}%;background:var(--blue)"></i></div>
      <div class="sum-ends"><span>${wet.length} rainy ${wet.length === 1 ? "day" : "days"}</span><span>${share}% of days</span></div>
      <div class="sum-foot"><div><b style="color:${colorFor(cm.scale, perWet)}">${wet.length ? show(cm, perWet) : "—"}</b><span>On a rainy day</span></div><div><b>${v.length - wet.length}</b><span>Dry days</span></div></div>
    </div>`;
  }
  const avg = mean(v);
  const q = (f) => v[Math.min(v.length - 1, Math.round(f * (v.length - 1)))];
  const p10 = q(0.1), p90 = q(0.9), med = q(0.5);
  const a = at(p10), w = Math.max(at(p90) - a, 1.5);
  const pos = w >= 100 ? 0 : (a / (100 - w)) * 100;
  return `<div class="card hsum">${head("Average")}
    <div class="sum-big"><b style="color:${colorFor(cm.scale, avg)}">${show(cm, avg)}</b><span>${cm.words[0]}</span></div>
    <div class="sum-track" style="background:${grad}"><i style="left:${a}%;width:${w}%;background:${grad};background-size:${(100 / w) * 100}% 100%;background-position:${pos}% 0"></i><em style="left:${at(avg)}%"></em></div>
    <div class="sum-ends"><span style="color:${colorFor(cm.scale, lo)}">${show(cm, lo)}</span><span style="color:${colorFor(cm.scale, hi)}">${show(cm, hi)}</span></div>
    <div class="sum-foot"><div><b style="color:${colorFor(cm.scale, med)}">${show(cm, med)}</b><span>Median day</span></div><div><b><i style="color:${colorFor(cm.scale, p10)}">${show(cm, p10)}</i> – <i style="color:${colorFor(cm.scale, p90)}">${show(cm, p90)}</i></b><span>Most days</span></div></div>
  </div>`;
}

/** Period Records for the chosen metric: its highest and lowest days (for rain, the wettest), each with its date. */
function periodRecords(rows, cm) {
  const have = rows.filter((r) => cm.value(r) != null);
  if (!have.length) return "";
  const hi = have.reduce((a, r) => (cm.value(r) > cm.value(a) ? r : a));
  const lo = have.reduce((a, r) => (cm.value(r) < cm.value(a) ? r : a));
  const cell = (label, r) => `<div class="rcell"><b style="color:${colorFor(cm.scale, cm.value(r))}">${show(cm, cm.value(r))}</b><span>${label}</span><small>${short(r.date)}</small></div>`;
  const cells = isRain(cm) ? (cm.value(hi) > 0 ? [cell(cm.words[1], hi)] : []) : [cell(cm.words[1], hi), cell(cm.words[2], lo)];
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
const shortName = (name) => name.replace(/\s+(International\s+)?Airport$/i, "").replace(/\s+Regional$/i, "").replace(/-/g, " ");

/**
 * The year as the app's share card (the same design as the city cards): the coldest and
 * hottest days at either end of the temperature scale, the last twelve months as a calendar
 * of daily highs, and the daily high-and-low chart. 1080×1350 points, drawn at 2× — the
 * 4:5 shape Instagram and Messages show uncropped.
 */
async function yearCard(st, rows) {
  const W = 1080, H = 1350, X = 2;
  const c = document.createElement("canvas");
  c.width = W * X; c.height = H * X;
  const g = c.getContext("2d");
  g.scale(X, X);
  const SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';
  const ROUND = `ui-rounded, "SF Pro Rounded", ${SANS}`;
  const font = (w, px, fam = SANS) => { g.font = `${w} ${px}px ${fam}`; };
  const spaced = (em) => { if ("letterSpacing" in g) g.letterSpacing = em; };
  const GRAY = "rgba(235,235,245,.6)", CARD = "#2c2c2e";
  const deg = (f) => `${Math.round(temp(f))}°`;
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const tempGrad = (x0, y0, x1, y1, lo, hi) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    for (let i = 0; i <= 16; i++) gr.addColorStop(i / 16, colorFor("temperature", lo + ((hi - lo) * i) / 16));
    return gr;
  };

  // The twelve months ending with this one; every figure on the card comes from them.
  const today = ymd(Date.now(), st.tz);
  const months = [];
  for (let k = 11; k >= 0; k--) {
    const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - k, 1));
    months.push([d.getUTCFullYear(), d.getUTCMonth()]);
  }
  const startDate = `${months[0][0]}-${String(months[0][1] + 1).padStart(2, "0")}-01`;
  rows = rows.filter((r) => r.date >= startDate);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const highs = rows.filter((r) => r.highF != null), lows = rows.filter((r) => r.lowF != null);
  const hot = highs.reduce((a, b) => (b.highF > a.highF ? b : a), highs[0]);
  const cold = lows.reduce((a, b) => (b.lowF < a.lowF ? b : a), lows[0]);
  const short = (d) => day(Date.parse(d + "T12:00:00Z"), "UTC", { month: "short", day: "numeric" });

  const y0 = months[0][0], y1 = months[11][0];

  g.fillStyle = "#1c1c1e"; g.fillRect(0, 0, W, H);

  // Title: the place, then the year in grey, shrunk to fit a long name.
  const name = shortName(st.name), yr = y0 === y1 ? String(y1) : `${y0}–${String(y1).slice(2)}`;
  let size = 76;
  for (; size > 40; size -= 2) {
    font(800, size); const a = g.measureText(name + " ").width;
    font(600, size); if (a + g.measureText(yr).width <= W - 80) break;
  }
  font(800, size); g.fillStyle = "#fff"; g.fillText(name, 40, 112);
  const nw = g.measureText(name + " ").width;
  font(600, size); g.fillStyle = "rgba(235,235,245,.55)"; g.fillText(yr, 40 + nw, 112);

  // Coldest ── scale ── hottest.
  if (hot && cold) {
    font(600, 18); spaced("3px"); g.fillStyle = GRAY;
    g.fillText("COLDEST", 40, 152);
    g.textAlign = "right"; g.fillText("HOTTEST", W - 40, 152); g.textAlign = "left";
    spaced("0px");
    font(800, 56, ROUND);
    g.fillStyle = colorFor("temperature", cold.lowF); g.fillText(deg(cold.lowF), 40, 210);
    const cw = g.measureText(deg(cold.lowF)).width;
    g.textAlign = "right"; g.fillStyle = colorFor("temperature", hot.highF); g.fillText(deg(hot.highF), W - 40, 210);
    const hw = g.measureText(deg(hot.highF)).width; g.textAlign = "left";
    font(500, 23); g.fillStyle = GRAY;
    g.fillText(short(cold.date), 40, 242);
    g.textAlign = "right"; g.fillText(short(hot.date), W - 40, 242); g.textAlign = "left";
    const bx0 = 40 + Math.max(cw, 110) + 28, bx1 = W - 40 - Math.max(hw, 110) - 28;
    g.fillStyle = tempGrad(bx0, 0, bx1, 0, cold.lowF, hot.highF);
    rr(bx0, 181, bx1 - bx0, 20, 10); g.fill();
  }

  // The calendar card. Each row of months is as tall as its longest month.
  const weeksIn = ([y, m]) => Math.ceil((new Date(Date.UTC(y, m, 1)).getUTCDay() + new Date(Date.UTC(y, m + 1, 0)).getUTCDate()) / 7);
  const PITCH = 27.5, CELL = 24;
  const rowH = [0, 1, 2].map((r) => 34 + Math.max(...months.slice(r * 4, r * 4 + 4).map(weeksIn)) * PITCH + 14);
  const calTop = 272, calH = 78 + rowH.reduce((a, b) => a + b, 0);
  g.fillStyle = CARD; rr(40, calTop, W - 80, calH, 30); g.fill();
  font(700, 28); g.fillStyle = "#fff"; g.fillText(name, 66, calTop + 50);
  font(500, 28); g.fillStyle = GRAY; g.textAlign = "right"; g.fillText("High Temp", W - 66, calTop + 50); g.textAlign = "left";
  let ry = calTop + 98;
  months.forEach(([y, m], i) => {
    const col = i % 4, row = Math.floor(i / 4);
    if (col === 0 && row > 0) ry += rowH[row - 1];
    const mx = 66 + col * 242;
    font(700, 20); spaced("2px"); g.fillStyle = GRAY;
    g.fillText(day(Date.UTC(y, m, 15), "UTC", { month: "short" }).toUpperCase(), mx, ry);
    spaced("0px");
    const lead = new Date(Date.UTC(y, m, 1)).getUTCDay(), n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= n; d++) {
      const date = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const k = lead + d - 1, x = mx + (k % 7) * PITCH, cy = ry + 16 + Math.floor(k / 7) * PITCH;
      const r = byDate.get(date);
      if (r?.highF == null) {
        if (date > today) { g.fillStyle = "#3a3a3c"; rr(x, cy, CELL, CELL, 7); g.fill(); }
        continue;
      }
      g.fillStyle = colorFor("temperature", r.highF); rr(x, cy, CELL, CELL, 7); g.fill();
      if (date === hot?.date || date === cold?.date) { g.strokeStyle = "#fff"; g.lineWidth = 2.5; rr(x - 1.5, cy - 1.5, CELL + 3, CELL + 3, 8); g.stroke(); }
      font(800, 15, ROUND); g.textAlign = "center";
      const v = String(Math.round(temp(r.highF)));
      g.lineWidth = 2.5; g.strokeStyle = "rgba(0,0,0,.28)"; g.lineJoin = "round";
      g.strokeText(v, x + CELL / 2, cy + 17.5);
      g.fillStyle = "#fff"; g.fillText(v, x + CELL / 2, cy + 17.5);
      g.textAlign = "left";
    }
  });

  // The daily high & low chart.
  const chTop = calTop + calH + 26, chH = 250;
  g.fillStyle = CARD; rr(40, chTop, W - 80, chH, 30); g.fill();
  font(700, 28); g.fillStyle = "#fff"; g.fillText(name, 66, chTop + 50);
  font(500, 28); g.fillStyle = GRAY; g.textAlign = "right"; g.fillText("Daily high & low", W - 66, chTop + 50); g.textAlign = "left";
  if (hot && cold) {
    const step = hot.highF - cold.lowF > 80 ? 50 : 25;
    // Gridlines on the round numbers inside the range; the extremes may sit just past them,
    // as the coldest day sits under 0° on the city cards.
    const gLo = Math.ceil((cold.lowF - step * 0.3) / step) * step, gHi = Math.floor((hot.highF + step * 0.3) / step) * step;
    const lo = Math.min(gLo, cold.lowF), hi = Math.max(gHi, hot.highF);
    const px0 = 132, px1 = W - 66, py0 = chTop + 82, py1 = chTop + 200;
    const yOf = (f) => py1 - ((f - lo) / (hi - lo)) * (py1 - py0);
    const t0 = Date.parse(rows[0].date + "T12:00:00Z"), t1 = Date.parse(rows[rows.length - 1].date + "T12:00:00Z");
    const xOf = (d) => px0 + ((Date.parse(d + "T12:00:00Z") - t0) / Math.max(1, t1 - t0)) * (px1 - px0);
    font(500, 22); g.textAlign = "right";
    for (let v = gLo; v <= gHi; v += step) {
      g.fillStyle = GRAY; g.fillText(deg(v), px0 - 14, yOf(v) + 8);
      g.strokeStyle = "rgba(255,255,255,.12)"; g.lineWidth = 1; g.beginPath(); g.moveTo(px0, yOf(v)); g.lineTo(px1, yOf(v)); g.stroke();
    }
    g.textAlign = "center"; g.fillStyle = GRAY;
    months.forEach(([y, m], i) => {
      if (i % 2) return;
      const d = `${y}-${String(m + 1).padStart(2, "0")}-01`;
      if (d < rows[0].date) return;
      const x = xOf(d);
      g.strokeStyle = "rgba(255,255,255,.12)"; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(x, py0 - 8); g.lineTo(x, py1 + 8); g.stroke(); g.setLineDash([]);
      g.fillText(day(Date.UTC(y, m, 15), "UTC", { month: "short" }), x, chTop + 236);
    });
    g.textAlign = "left";
    g.strokeStyle = tempGrad(0, yOf(hi), 0, yOf(lo), hi, lo);
    g.lineWidth = Math.max(1.2, ((px1 - px0) / rows.length) * 0.6); g.lineCap = "round";
    g.beginPath();
    for (const r of rows) {
      if (r.highF == null || r.lowF == null) continue;
      const x = xOf(r.date); g.moveTo(x, yOf(r.lowF)); g.lineTo(x, yOf(r.highF));
    }
    g.stroke();
    const dot = (d, f, labelAbove) => {
      const x = xOf(d), y = yOf(f), col = colorFor("temperature", f);
      g.fillStyle = col; g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill();
      font(800, 26, ROUND); g.fillStyle = col;
      if (labelAbove) { g.textAlign = "center"; g.fillText(deg(f), x, y - 16); g.textAlign = "left"; }
      else g.fillText(deg(f), x + 14, y + 9);
    };
    dot(hot.date, hot.highF, true);
    dot(cold.date, cold.lowF, false);
  }

  // Footer: the app's name and icon, and where the numbers come from.
  const icon = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `${SITE}assets/icon-180.png`; });
  const fy = H - 96;
  if (icon) { g.save(); rr(40, fy, 56, 56, 13); g.clip(); g.drawImage(icon, 40, fy, 56, 56); g.restore(); }
  font(600, 30); g.fillStyle = "#fff"; g.fillText("Backyard Weather", icon ? 114 : 40, fy + 39);
  font(500, 21); g.fillStyle = "rgba(235,235,245,.45)"; g.textAlign = "right";
  g.fillText(`Data: NOAA · ${st.type === "metar" && st.id.startsWith("K") ? st.id.slice(1) : st.id}`, W - 40, fy + 38);
  g.textAlign = "left";
  return c;
}

/** The preview sheet: the card as it will be sent, then share, save or copy. */
async function shareYear(st, rows) {
  const s = sheet("Share this year", `<div class="share-wrap">${loading("Drawing…")}</div>`, { wide: true });
  const wrap = s.el.querySelector(".share-wrap");
  let canvas;
  try { canvas = await yearCard(st, rows); } catch { wrap.innerHTML = `<p class="muted small pad">The picture couldn't be drawn in this browser.</p>`; return; }
  const url = shareLink(st), title = `A year of weather at ${shortName(st.name)}`;
  const blob = (type) => new Promise((res) => canvas.toBlob(res, type, type === "image/jpeg" ? 0.92 : undefined));
  const fileName = (ext) => `${shortName(st.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-year.${ext}`;
  const canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([""], "x.png", { type: "image/png" })] }));
  wrap.innerHTML = `
    <img class="share-preview" alt="${title}" src="${canvas.toDataURL("image/jpeg", 0.85)}">
    <div class="share-actions">
      ${navigator.share ? `<button class="sa primary" data-do="share">${SHARE_ICON}Share</button>` : ""}
      <button class="sa" data-do="jpeg">Save JPEG</button>
      <button class="sa" data-do="png">Save PNG</button>
      <button class="sa" data-do="link">Copy link</button>
    </div>`;
  const flash = (b, msg) => { const was = b.innerHTML; b.textContent = msg; setTimeout(() => (b.innerHTML = was), 1600); };
  const save = async (type, ext) => {
    const b = await blob(type);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = fileName(ext);
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  wrap.querySelector(".share-actions").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-do]");
    if (!b) return;
    const what = b.dataset.do;
    if (what === "jpeg") { await save("image/jpeg", "jpg"); flash(b, "Saved"); }
    else if (what === "png") { await save("image/png", "png"); flash(b, "Saved"); }
    else if (what === "link") {
      try { await navigator.clipboard.writeText(url); flash(b, "Copied"); } catch { flash(b, "Couldn't copy"); }
    } else if (what === "share") {
      try {
        if (canShareFiles) {
          const file = new File([await blob("image/jpeg")], fileName("jpg"), { type: "image/jpeg" });
          await navigator.share({ files: [file], title, text: `${title}: ${url}` });
        } else await navigator.share({ title, text: title, url });
      } catch { /* closed the share sheet */ }
    }
  });
}
