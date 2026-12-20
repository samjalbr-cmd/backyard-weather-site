// History tab, free tier: the last month, laid out as the app's Overview. Period summary,
// period records, the daily calendar coloured by a chosen metric, and that metric's chart.
// Longer ranges, the year picker and yearly trends are Supporter features and aren't here.

import { SOURCES } from "../sources.js?v=202612201430";
import { colorFor } from "../colors.js?v=202612201430";
import { calendar, rangeBars, lineChart } from "../charts.js?v=202612201430";
import { fmt, temp, precip, speed, ymd, day, METRICS, label as unit } from "../units.js?v=202612201430";
import { stationRow, wireStationRow, errorCard, loading, sheet } from "../ui.js?v=202612201430";
import { SMALL } from "../icons.js?v=202612201430";
import { settings } from "../store.js?v=202612201430";

const DAYS = 30;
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
  water: { name: "Water temp", title: "Water Temperature", scale: "waterTemperature", value: (r) => r.waterTempF, metric: "waterTemp", key: "waterTempF", label: T },
};

let calMetric = "high";

export async function render(root, st, isCurrent) {
  root.innerHTML = stationRow(st) + loading("Loading history…");
  wireStationRow(root);
  let rows;
  try { rows = await SOURCES[st.type].daily(st, DAYS); } catch (e) {
    if (!isCurrent()) return;
    root.innerHTML = stationRow(st) + errorCard(e);
    wireStationRow(root);
    root.querySelector('[data-action="retry"]')?.addEventListener("click", () => render(root, st, isCurrent));
    return;
  }
  if (!isCurrent()) return;
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const available = Object.entries(CAL_METRICS).filter(([, m]) => rows.some((r) => m.value(r) != null)).map(([k]) => k);
  if (!available.includes(calMetric)) calMetric = available[0] ?? "high";

  // Months the last 30 days touch, oldest first.
  const months = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = ymd(Date.now() - i * 86400e3, st.tz);
    const ym = [+d.slice(0, 4), +d.slice(5, 7)];
    if (!months.some(([y, m]) => y === ym[0] && m === ym[1])) months.push(ym);
  }

  root.innerHTML = `
    ${stationRow(st)}
    <div class="pills"><button class="pill on">1 Month</button></div>
    <div class="hist-top">${summary(rows)}${periodRecords(rows)}</div>
    <div class="card cal-card">
      <div class="card-head"><span class="card-label">${SMALL.calendar}Daily Calendar</span>
        <label class="menu">${CAL_METRICS[calMetric].name}<select aria-label="Calendar colours">${available.map((k) => `<option value="${k}" ${k === calMetric ? "selected" : ""}>${CAL_METRICS[k].name}</option>`).join("")}</select>${SMALL.updown}</label></div>
      <p class="hint">Tap any day for details</p>
      <div class="cal"></div>
    </div>
    <div class="card metric-card">
      <div class="card-head"><span class="card-label metric-title"></span><span class="read"></span></div>
      <div class="metric-chart"></div>
    </div>
    <p class="source muted small">${st.type === "metar" ? "Daily highs, lows and rain from NOAA's daily records; gusts from National Weather Service readings." : st.type === "noaa" ? "Daily figures worked out from NOAA Tides &amp; Currents readings." : "Daily summaries from Weather Underground."} The iPhone app keeps years of history.</p>`;
  wireStationRow(root);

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
  const age = (Date.now() - Date.parse(r.date + "T12:00:00Z")) / 86400e3;
  if (age > 6.5) { box.innerHTML = `<p class="muted small pad">Hour-by-hour readings on the web reach back seven days. The iPhone app keeps them for every day.</p>`; return; }
  box.innerHTML = loading("Loading hourly data…");
  try {
    const pts = (await SOURCES[st.type].series(st, 7)).filter((p) => ymd(p.t, st.tz) === r.date);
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
  } catch { box.innerHTML = ""; }
}
