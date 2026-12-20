// History tab, free tier: the last month. Calendar coloured by a chosen metric, the daily
// high/low chart, a month summary, and the detail behind any day.
// Longer ranges, the year picker and yearly trends are Supporter features and aren't here.

import { SOURCES } from "../sources.js";
import { colorFor } from "../colors.js";
import { calendar, rangeBars, lineChart } from "../charts.js";
import { deg, fmt, temp, precip, speed, ymd, day, METRICS } from "../units.js";
import { esc, stationRow, wireStationRow, errorCard, loading, sheet } from "../ui.js";
import { settings } from "../store.js";

const DAYS = 30;

const CAL_METRICS = {
  high: { name: "High temp", scale: "temperature", value: (r) => r.highF, label: (v) => Math.round(temp(v)) },
  low: { name: "Low temp", scale: "temperature", value: (r) => r.lowF, label: (v) => Math.round(temp(v)) },
  avg: { name: "Avg temp", scale: "temperature", value: (r) => r.avgF ?? (r.highF != null && r.lowF != null ? (r.highF + r.lowF) / 2 : null), label: (v) => Math.round(temp(v)) },
  rain: { name: "Rain", scale: "precipitationChart", value: (r) => r.precipIn, label: (v) => (v > 0 ? precip(v).toFixed(settings.units.precip === "mm" ? 0 : 2).replace(/^0\./, ".") : "0") },
  gust: { name: "Wind gust", scale: "windGust", value: (r) => r.gustMph, label: (v) => Math.round(speed(v)) },
  humidity: { name: "Humidity", scale: "humidity", value: (r) => r.humidity, label: (v) => Math.round(v) },
  water: { name: "Water temp", scale: "waterTemperature", value: (r) => r.waterTempF, label: (v) => Math.round(temp(v)) },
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

  const withTemps = rows.filter((r) => r.highF != null);
  const hot = withTemps.reduce((a, r) => (!a || r.highF > a.highF ? r : a), null);
  const cold = rows.filter((r) => r.lowF != null).reduce((a, r) => (!a || r.lowF < a.lowF ? r : a), null);
  const rainTotal = rows.reduce((a, r) => a + (r.precipIn ?? 0), 0);
  const hasRain = rows.some((r) => r.precipIn != null);

  root.innerHTML = `
    ${stationRow(st)}
    <div class="seg ranges"><button class="on">1 Month</button></div>
    ${hot ? `<div class="summary">
      <div><span>Warmest</span><b style="color:${colorFor("temperature", hot.highF)}">${deg(hot.highF)}</b><i>${short(hot.date)}</i></div>
      <div><span>Coldest</span><b style="color:${colorFor("temperature", cold.lowF)}">${deg(cold.lowF)}</b><i>${short(cold.date)}</i></div>
      ${hasRain ? `<div><span>Rain</span><b style="color:${colorFor("precipitation", rainTotal)}">${fmt("precipitation", rainTotal)}</b><i>${DAYS} days</i></div>` : ""}
    </div>` : ""}
    <div class="hist-row">
    <div class="card">
      <div class="card-head"><span class="card-title">CALENDAR</span>
        <select class="pick" aria-label="Calendar colour">${available.map((k) => `<option value="${k}" ${k === calMetric ? "selected" : ""}>${CAL_METRICS[k].name}</option>`).join("")}</select></div>
      <div class="cal"></div>
      <p class="muted small">Tap any day for details</p>
    </div>
    ${withTemps.length ? `<div class="card">
      <div class="card-head"><span class="card-title">DAILY HIGH &amp; LOW</span><span class="readout inline"></span></div>
      <div class="range"></div>
    </div>` : ""}
    </div>
    <div class="card">
      <div class="card-title">MONTH BY MONTH</div>
      <table class="mtable"><thead><tr><th>Month</th><th>High</th><th>Low</th><th>Rain</th><th>Gust</th></tr></thead>
      <tbody>${months.map(([y, m]) => {
        const mr = rows.filter((r) => r.date.startsWith(`${y}-${String(m).padStart(2, "0")}`));
        const max = (k) => { const v = mr.map((r) => r[k]).filter((x) => x != null); return v.length ? Math.max(...v) : null; };
        const min = (k) => { const v = mr.map((r) => r[k]).filter((x) => x != null); return v.length ? Math.min(...v) : null; };
        const rain = mr.some((r) => r.precipIn != null) ? mr.reduce((a, r) => a + (r.precipIn ?? 0), 0) : null;
        const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString(undefined, { month: "short", timeZone: "UTC" });
        return `<tr><td>${name}</td><td style="color:${colorFor("temperature", max("highF"))}">${deg(max("highF"))}</td>
          <td style="color:${colorFor("temperature", min("lowF"))}">${deg(min("lowF"))}</td>
          <td>${rain == null ? "—" : fmt("precipitation", rain, { unit: false })}</td><td>${max("gustMph") == null ? "—" : fmt("windGust", max("gustMph"), { short: true, unit: false })}</td></tr>`;
      }).join("")}</tbody></table>
      <p class="muted small">Only the days in the last month. ${settings.units.precip}, ${METRICS.wind.unit()}.</p>
    </div>
    <p class="source muted small">${st.type === "metar" ? "Daily highs, lows and rain from NOAA's daily records; gusts from National Weather Service readings." : st.type === "noaa" ? "Daily figures worked out from NOAA Tides &amp; Currents readings." : "Daily summaries from Weather Underground."}</p>`;
  wireStationRow(root);

  const drawCal = () => calendar(root.querySelector(".cal"), months, byDate, { ...CAL_METRICS[calMetric], from: ymd(Date.now() - (DAYS - 1) * 86400e3, st.tz), onPick: (d) => openDay(st, byDate.get(d)) });
  drawCal();
  root.querySelector(".pick").addEventListener("change", (e) => { calMetric = e.target.value; drawCal(); });
  const range = root.querySelector(".range");
  if (range) {
    const ro = root.querySelector(".readout.inline");
    rangeBars(range, rows, { height: 210, onPick: (r) => openDay(st, r), readout: ro, readoutIdle: "" });
  }
}

const short = (d) => day(Date.parse(d + "T12:00:00Z"), "UTC", { month: "short", day: "numeric" });

/** One day: its numbers, and its hour-by-hour temperature when the readings still reach back. */
async function openDay(st, r) {
  if (!r) return;
  const title = day(Date.parse(r.date + "T12:00:00Z"), "UTC", { weekday: "long", month: "long", day: "numeric" });
  const cell = (label, v, html) => (v == null ? "" : `<div><span>${label}</span><b>${html}</b></div>`);
  const s = sheet(title, `
    <div class="stats grid">
      ${cell("High", r.highF, `<span style="color:${colorFor("temperature", r.highF)}">${deg(r.highF, 1)}</span>`)}
      ${cell("Low", r.lowF, `<span style="color:${colorFor("temperature", r.lowF)}">${deg(r.lowF, 1)}</span>`)}
      ${cell("Average", r.avgF, `<span style="color:${colorFor("temperature", r.avgF)}">${deg(r.avgF, 1)}</span>`)}
      ${cell("Rain", r.precipIn, fmt("precipitation", r.precipIn))}
      ${cell("Peak gust", r.gustMph, fmt("windGust", r.gustMph))}
      ${cell("Humidity", r.humidity, fmt("humidity", r.humidity))}
      ${cell("Pressure", r.pressureInHg, fmt("pressure", r.pressureInHg))}
      ${cell("Water temp", r.waterTempF, fmt("waterTemp", r.waterTempF))}
    </div>
    <div class="readout"></div><div class="day-chart"></div>`, { wide: true });
  const age = (Date.now() - Date.parse(r.date + "T12:00:00Z")) / 86400e3;
  const chartEl = s.el.querySelector(".day-chart");
  if (age > 6.5) { chartEl.innerHTML = `<p class="muted small">Hour-by-hour readings on the web reach back seven days.</p>`; return; }
  chartEl.innerHTML = loading();
  try {
    const pts = (await SOURCES[st.type].series(st, 7)).filter((p) => ymd(p.t, st.tz) === r.date);
    const metric = pts.some((p) => p.tempF != null) ? "temperature" : "waterLevel";
    lineChart(chartEl, pts, metric, { height: 220, tz: st.tz, interactive: true, readout: s.el.querySelector(".readout"), readoutIdle: `<span>${esc(METRICS[metric].name)} through the day</span>` });
  } catch { chartEl.innerHTML = ""; }
}
