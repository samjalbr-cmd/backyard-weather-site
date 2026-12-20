// Current tab: the station now, today's records, and a chart card per metric.

import { SOURCES, presentMetrics } from "../sources.js";
import { METRICS, fmt, compass, ymd, deg, time, day, scaleValue } from "../units.js";
import { colorFor } from "../colors.js";
import { lineChart } from "../charts.js";
import { SMALL, windArrow, wxIcon } from "../icons.js";
import { esc, stationRow, updatedCaption, wireStationRow, errorCard, loading, sheet } from "../ui.js";
import { settings } from "../store.js";

const c = (metricId, v) => colorFor(METRICS[metricId].scale, scaleValue(metricId, v));

export async function render(root, st, isCurrent) {
  root.innerHTML = stationRow(st) + loading("Loading conditions…");
  wireStationRow(root);
  const src = SOURCES[st.type];
  let now, day1;
  try {
    [now, day1] = await Promise.all([src.current(st), src.series(st, 1)]);
  } catch (e) {
    if (!isCurrent()) return;
    root.innerHTML = stationRow(st) + errorCard(e);
    wireStationRow(root);
    root.querySelector('[data-action="retry"]')?.addEventListener("click", () => render(root, st, isCurrent));
    return;
  }
  if (!isCurrent()) return;
  if (!now) {
    root.innerHTML = stationRow(st) + `<div class="card note"><p>This station hasn't reported in the last day.</p></div>`;
    wireStationRow(root);
    return;
  }
  const metrics = presentMetrics(st, [now, ...day1], METRICS);
  const hero = metrics.includes("temperature") ? "temperature" : metrics.includes("waterTemp") ? "waterTemp" : metrics[0];

  root.innerHTML = `
    ${stationRow(st)}
    ${updatedCaption(now.t, st.tz)}
    <div class="cur-top">${heroCard(now, hero, st)}<div id="records"></div></div>
    <div class="metric-grid">${metricCards(now, metrics)}</div>
    <h2 class="section-h">Last 24 hours</h2>
    <div class="chart-grid">${metrics.map((m) => `
      <button class="card mini" data-metric="${m}">
        <div class="mini-h">${SMALL[METRICS[m].icon]}<span>${METRICS[m].name}</span><i>${SMALL.expand}</i></div>
        <div class="mini-v" style="color:${c(m, now[METRICS[m].key])}">${fmt(m, now[METRICS[m].key], { unit: !["temperature", "feelsLike", "dewPoint", "waterTemp"].includes(m) })}${["temperature", "feelsLike", "dewPoint", "waterTemp"].includes(m) && now[METRICS[m].key] != null ? "°" : ""}</div>
        <div class="mini-c"></div>
      </button>`).join("")}</div>
    <p class="source muted small">${sourceNote(st)}</p>`;
  wireStationRow(root);

  // Hero sparkline: last three hours, as the app's temperature card shows.
  const spark = root.querySelector(".hero-chart");
  if (spark) lineChart(spark, day1.filter((p) => p.t >= now.t - 3 * 3600e3), hero, { height: 104, tz: st.tz, axes: true });

  root.querySelectorAll(".mini").forEach((b) => {
    const m = b.dataset.metric;
    lineChart(b.querySelector(".mini-c"), day1, m, { height: 70, axes: false });
    b.addEventListener("click", () => openMetric(st, m));
  });

  if (st.type === "metar") records(root.querySelector("#records"), st, now);
}

function heroCard(now, hero, st) {
  const m = METRICS[hero];
  const v = now[m.key];
  const feels = hero === "temperature" && now.feelsF != null
    ? `<div class="feels">Feels like ${fmt("feelsLike", now.feelsF)}</div>` : "";
  const cond = now.condition ? `<div class="cond">${wxIcon(now.condition, isDaytime(st, now.t), 22)}<span>${esc(now.condition)}</span></div>` : "";
  return `<div class="card hero">
    <div class="hero-l">
      <div class="big" style="color:${c(hero, v)}">${fmt(hero, v)}</div>
      ${hero !== "temperature" ? `<div class="feels">${m.name}</div>` : ""}
      ${feels}${cond}
    </div>
    <div class="hero-r"><div class="hero-chart"></div><div class="cap">Last 3 hours</div></div>
  </div>`;
}

function isDaytime(st, t) {
  const h = +new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: st.tz }).format(t) % 24;
  return h >= 6 && h < 19;
}

const LABEL_COLOR = {
  wind: "#64D2FF", humidity: "#7D7AFF", dewPoint: "#0A84FF", precipitation: "#64D2FF", pressure: "#30D158",
  visibility: "#30D158", uv: "#FFD60A", solar: "#FF9F0A", waterTemp: "#64D2FF", waterLevel: "#0A84FF", windGust: "#64D2FF",
};

function metricCards(now, metrics) {
  const card = (id, label, value, sub = "", extra = "") => `<div class="card metric">
    <div class="metric-l" style="color:${LABEL_COLOR[id] ?? "#8e8e93"}">${label}</div>
    <div class="metric-v">${extra}<span>${value}</span></div>${sub ? `<div class="metric-s">${sub}</div>` : ""}</div>`;
  const out = [];
  if (metrics.includes("wind")) {
    const gust = now.gustMph != null && now.gustMph > (now.windMph ?? 0) + 0.5 ? ` · gust ${fmt("windGust", now.gustMph)}` : "";
    out.push(card("wind", "Wind", fmt("wind", now.windMph), `${compass(now.windDir)}${gust}`, windArrow(now.windDir)));
  }
  if (metrics.includes("humidity")) out.push(card("humidity", "Humidity", fmt("humidity", now.humidity)));
  if (metrics.includes("dewPoint")) out.push(card("dewPoint", "Dew Point", fmt("dewPoint", now.dewF)));
  if (metrics.includes("precipitation") || now.precipIn != null) out.push(card("precipitation", "Rain Today", fmt("precipitation", now.precipIn ?? 0)));
  if (metrics.includes("pressure")) out.push(card("pressure", "Pressure", fmt("pressure", now.pressureInHg)));
  if (metrics.includes("visibility")) out.push(card("visibility", "Visibility", fmt("visibility", now.visibilityMi)));
  if (metrics.includes("uv")) out.push(card("uv", "UV Index", fmt("uv", now.uv)));
  if (metrics.includes("solar")) out.push(card("solar", "Solar Radiation", fmt("solar", now.solar)));
  if (metrics.includes("waterTemp") && metrics.includes("temperature")) out.push(card("waterTemp", "Water Temp", fmt("waterTemp", now.waterTempF)));
  if (metrics.includes("waterLevel")) out.push(card("waterLevel", "Water Level", fmt("waterLevel", now.waterLevelFt), "above MLLW"));
  return out.join("");
}

async function records(el, st, now) {
  const date = ymd(now.t, st.tz);
  el.innerHTML = `<div class="card records">${loading("Loading records…")}</div>`;
  let r;
  try { r = await SOURCES.metar.records(st, date); } catch { r = null; }
  if (!r || r.high.v == null) { el.innerHTML = ""; return; }
  const title = day(Date.parse(date + "T12:00:00Z"), "UTC", { month: "long", day: "numeric" });
  el.innerHTML = `<button class="card records" data-records>
    <div class="rec-h">${SMALL.trophy}<b>Records for ${title}</b><span class="muted">${r.years ? `${r.years} years archive` : ""}</span></div>
    <div class="rec-row"><span>Record High</span><span><b style="color:${colorFor("temperature", r.high.v)}">${deg(r.high.v, 1)}${settings.units.temp}</b> <i>(${r.high.year})</i></span></div>
    <div class="rec-row"><span>Record Low</span><span><b style="color:${colorFor("temperature", r.low.v)}">${deg(r.low.v, 1)}${settings.units.temp}</b> <i>(${r.low.year})</i></span></div>
    <div class="rec-row muted"><span>Average for this date</span><span><b style="color:${colorFor("temperature", r.avgHigh)}">${deg(r.avgHigh, 1)}${settings.units.temp}</b></span></div>
    <div class="rec-foot muted">Tap to see recent years</div>
  </button>`;
  el.querySelector("[data-records]").addEventListener("click", () => {
    sheet(`${title}, recent years`, `<div class="list">${r.recent.map((y) => `
      <div class="list-row static"><span class="row-text"><b>${y.year}</b></span>
      <span><b style="color:${colorFor("temperature", y.highF)}">${deg(y.highF)}</b> / <b style="color:${colorFor("temperature", y.lowF)}">${deg(y.lowF)}</b></span></div>`).join("")}</div>
      <p class="muted small pad">High and low on ${esc(title)} in each of the last three years, from NOAA's daily records.</p>`);
  });
}

/** Full chart for one metric: 1-day or 7-day, drag to read. */
function openMetric(st, metricId) {
  const m = METRICS[metricId];
  const s = sheet(m.name, "", { wide: true });
  let span = 1;
  const draw = async () => {
    s.el.innerHTML = `<div class="seg"><button class="${span === 1 ? "on" : ""}" data-span="1">1 Day</button><button class="${span === 7 ? "on" : ""}" data-span="7">7 Days</button></div>
      <div class="readout"></div><div class="detail-chart">${loading()}</div><div class="stats"></div>`;
    s.el.querySelectorAll("[data-span]").forEach((b) => b.addEventListener("click", () => { span = +b.dataset.span; draw(); }));
    let pts;
    try { pts = await SOURCES[st.type].series(st, span); } catch (e) { s.el.querySelector(".detail-chart").innerHTML = errorCard(e); return; }
    const vals = pts.map((p) => p[m.key]).filter((v) => v != null);
    const idle = `<span>Drag on the chart to read values</span>`;
    lineChart(s.el.querySelector(".detail-chart"), pts, metricId, { height: 260, tz: st.tz, interactive: true, readout: s.el.querySelector(".readout"), readoutIdle: idle });
    if (vals.length) {
      const hi = Math.max(...vals), lo = Math.min(...vals), avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      const stat = (label, v) => `<div><span>${label}</span><b style="color:${c(metricId, v)}">${fmt(metricId, v)}</b></div>`;
      s.el.querySelector(".stats").innerHTML = metricId === "precipitation"
        ? stat("Total", hi)
        : stat("High", hi) + stat("Low", lo) + stat("Average", avg);
    }
  };
  draw();
}

function sourceNote(st) {
  if (st.type === "metar") return `Readings from the National Weather Service; records from NOAA's daily archive.`;
  if (st.type === "noaa") return `Readings from NOAA Tides &amp; Currents. Water level is feet above mean lower low water.`;
  return `Readings from Weather Underground.`;
}

export { time };
