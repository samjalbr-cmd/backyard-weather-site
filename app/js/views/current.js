// Current tab, laid out as the app's: the station, the temperature card with its last three
// hours, the readings grid, today's records, then a chart card per metric under HISTORY with
// the 24H / 7D switch.

import { SOURCES, presentMetrics } from "../sources.js?v=202612242045";
import { METRICS, fmt, compass, ymd, deg, time, day, scaleValue } from "../units.js?v=202612242045";
import { colorFor } from "../colors.js?v=202612242045";
import { lineChart } from "../charts.js?v=202612242045";
import { SMALL, windArrow } from "../icons.js?v=202612242045";
import { esc, stationRow, updatedCaption, wireStationRow, errorCard, loading, sheet } from "../ui.js?v=202612242045";
import { settings, save } from "../store.js?v=202612242045";
import { shareChart, shareButton, onShare } from "../sharechart.js?v=202612242045";

const c = (metricId, v) => colorFor(METRICS[metricId].scale, scaleValue(metricId, v));
const TEMP_LIKE = ["temperature", "feelsLike", "dewPoint", "waterTemp"];

// The app's chart order (StationMetric.allCases). Gusts ride on the wind chart, as in the app.
const CHART_ORDER = ["temperature", "feelsLike", "humidity", "wind", "dewPoint", "pressure", "precipitation", "uv", "solar", "waterTemp", "waterLevel", "visibility"];

const span = () => (settings.chartSpan === 7 ? 7 : 1);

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
  const charts = CHART_ORDER.filter((m) => metrics.includes(m));

  root.innerHTML = `
    ${stationRow(st)}
    ${updatedCaption(now.t, st.tz)}
    <div class="cur-main">
      ${heroCard(now, hero)}
      <div class="metric-grid">${metricCards(now, metrics, st)}</div>
      <div id="records"></div>
    </div>
    <div class="section-row"><h2 class="section-h">History</h2>${spanSwitch()}</div>
    <div class="chart-grid">${charts.map((m) => miniCard(m, now)).join("")}</div>
    <p class="source muted small">${sourceNote(st)}</p>`;
  wireStationRow(root);

  // The temperature card's chart: the last three hours.
  const spark = root.querySelector(".hero-chart");
  if (spark) lineChart(spark, day1.filter((p) => p.t >= now.t - 3 * 3600e3), hero, { mode: "hero", height: 104, tz: st.tz });

  let miniPts = day1;
  const drawMinis = async () => {
    const s = span();
    let pts = day1;
    if (s === 7) {
      root.querySelectorAll(".mini-c").forEach((el) => { el.innerHTML = `<div class="chart-empty" style="height:80px"><span class="spinner"></span></div>`; });
      try { pts = await src.series(st, 7); } catch { pts = day1; }
      if (!isCurrent() || span() !== s) return;
    }
    miniPts = pts;
    root.querySelectorAll(".mini").forEach((b) => lineChart(b.querySelector(".mini-c"), pts, b.dataset.metric, { mode: "compact", height: 80, tz: st.tz }));
  };
  // The sheet has its own switch; when it changes the range, bring this page into line.
  const sync = () => {
    root.querySelectorAll("[data-span]").forEach((x) => { x.outerHTML = spanSwitch(); });
    wireSpan(root, drawMinis);
    drawMinis();
  };
  root.querySelectorAll(".mini").forEach((b) => {
    b.addEventListener("click", () => openMetric(st, b.dataset.metric, sync));
    onShare(b.querySelector("[data-share-chart]"), () => shareMetric(st, b.dataset.metric, miniPts, span()));
  });
  wireSpan(root, drawMinis);
  drawMinis();

  if (st.type === "metar") records(root.querySelector("#records"), st, now);
}

/** The app's capsule 24H / 7D switch. */
function spanSwitch() {
  return `<button class="span" data-span aria-label="Chart range: ${span() === 7 ? "7 days" : "24 hours"}"><span class="${span() === 1 ? "on" : ""}">24H</span><span class="${span() === 7 ? "on" : ""}">7D</span></button>`;
}
function wireSpan(root, redraw) {
  root.querySelectorAll("[data-span]").forEach((b) => b.addEventListener("click", () => {
    settings.chartSpan = span() === 7 ? 1 : 7;
    save({ quiet: true });
    root.querySelectorAll("[data-span]").forEach((x) => { x.outerHTML = spanSwitch(); });
    wireSpan(root, redraw);
    redraw();
  }));
}

function heroCard(now, hero) {
  const v = now[METRICS[hero].key];
  const sub = hero === "temperature"
    ? (now.feelsF != null ? `Feels like ${fmt("feelsLike", now.feelsF)}` : "")
    : METRICS[hero].name;
  return `<div class="card hero">
    <div class="hero-l">
      <div class="big" style="color:${c(hero, v)}">${fmt(hero, v)}</div>
      ${sub ? `<div class="feels">${sub}</div>` : ""}
    </div>
    <div class="hero-r"><div class="hero-chart"></div><div class="cap">Last 3 hours</div></div>
  </div>`;
}

/** The readings grid: each label in its value's colour, as the app colours them. */
function metricCards(now, metrics, st) {
  const cell = (label, color, value, sub = "") => `<div class="metric">
    <div class="metric-l" style="color:${color}">${label}</div>
    <div class="metric-v">${value}</div>${sub ? `<div class="metric-s">${sub}</div>` : ""}</div>`;
  const out = [];
  if (metrics.includes("wind")) {
    const wc = c("wind", now.windMph ?? 0);
    const gust = now.gustMph > 0 ? `<em>Gust ${fmt("windGust", now.gustMph, { unit: false })}</em>` : "";
    out.push(cell("Wind", wc, `${windArrow(now.windDir, wc, 20)}<span>${fmt("wind", now.windMph)}</span>${gust}`, compass(now.windDir)));
  }
  if (metrics.includes("humidity")) out.push(cell("Humidity", c("humidity", now.humidity), fmt("humidity", now.humidity)));
  if (st.type !== "noaa" && metrics.includes("dewPoint")) out.push(cell("Dew Point", c("dewPoint", now.dewF), fmt("dewPoint", now.dewF)));
  if (st.type !== "noaa") out.push(cell("Rain Today", colorFor("precipitation", now.precipIn ?? 0), fmt("precipitation", now.precipIn ?? 0)));
  if (metrics.includes("pressure")) out.push(cell("Pressure", c("pressure", now.pressureInHg), fmt("pressure", now.pressureInHg)));
  if (metrics.includes("uv")) out.push(cell("UV Index", c("uv", now.uv), fmt("uv", now.uv), now.solar > 0 ? fmt("solar", now.solar) : ""));
  // A tile for a reading the station never reports would only ever say "—", so it's left out.
  if (st.type === "noaa") {
    if (metrics.includes("waterTemp")) out.push(cell("Water Temp", now.waterTempF > 0 ? c("waterTemp", now.waterTempF) : "var(--muted)", now.waterTempF > 0 ? fmt("waterTemp", now.waterTempF) : "—"));
    if (metrics.includes("waterLevel")) out.push(cell("Water Level", c("waterLevel", now.waterLevelFt), fmt("waterLevel", now.waterLevelFt)));
  }
  if (st.type !== "pws" && metrics.includes("visibility")) {
    const has = now.visibilityMi > 0;
    out.push(cell("Visibility", has ? c("visibility", now.visibilityMi) : "var(--muted)", has ? fmt("visibility", now.visibilityMi) : "—"));
  }
  return out.join("");
}

function miniCard(m, now) {
  const v = now[METRICS[m].key];
  const val = v == null ? "" : TEMP_LIKE.includes(m) ? `${fmt(m, v, { unit: false })}°` : fmt(m, v);
  return `<button class="card mini" data-metric="${m}">
    <div class="mini-h">${SMALL[METRICS[m].icon]}<span>${METRICS[m].name}</span>${shareButton(`Share the ${METRICS[m].name.toLowerCase()} chart`, "span")}<i>${SMALL.expand}</i></div>
    <div class="mini-v" style="color:${c(m, v)}">${val || "&nbsp;"}</div>
    <div class="mini-c"></div>
  </button>`;
}

async function records(el, st, now) {
  const date = ymd(now.t, st.tz);
  let r;
  try { r = await SOURCES.metar.records(st, date); } catch { r = null; }
  if (!r || r.high.v == null) { el.innerHTML = ""; return; }
  const title = day(Date.parse(date + "T12:00:00Z"), "UTC", { month: "long", day: "numeric" });
  const T = (f) => `${deg(f, 1)}${settings.units.temp}`;
  el.innerHTML = `<button class="card records" data-records>
    <div class="rec-h">${SMALL.trophyFill}<b>Records for ${title}</b><span>${r.years ? `${r.years} year${r.years === 1 ? "" : "s"} archive` : ""}</span></div>
    <div class="rec-row"><span>Record High</span><span><b style="color:${colorFor("temperature", r.high.v)}">${T(r.high.v)}</b><i>(${r.high.year})</i></span></div>
    <div class="rec-row"><span>Record Low</span><span><b style="color:${colorFor("temperature", r.low.v)}">${T(r.low.v)}</b><i>(${r.low.year})</i></span></div>
    <div class="rec-avg"><span>Average for this date</span><b style="color:${colorFor("temperature", r.avgHigh)}">${T(r.avgHigh)}</b></div>
    <div class="rec-foot">${SMALL.calendar}<span>Tap to browse records</span></div>
  </button>`;
  el.querySelector("[data-records]").addEventListener("click", () => {
    sheet(title, `<div class="card-list">${r.recent.map((y) => `
      <div class="list-row static"><span class="row-text"><b>${y.year}</b></span>
      <span class="hl"><b style="color:${colorFor("temperature", y.highF)}">${deg(y.highF)}</b><i>/</i><b style="color:${colorFor("temperature", y.lowF)}">${deg(y.lowF)}</b></span></div>`).join("")}</div>
      <p class="muted small pad">High and low on ${esc(title)} in each of the last three years, from NOAA's daily records.</p>`);
  });
}

/** Full-size chart for one metric, as the app's expanded sheet: value, chart, drag readout. */
function openMetric(st, metricId, sync) {
  const m = METRICS[metricId];
  const startSpan = span();
  const s = sheet(m.name, "", { wide: true, onClose: () => { if (span() !== startSpan) sync(); } });
  const draw = async () => {
    s.el.innerHTML = `<div class="x-top"><div class="x-head"></div><div class="x-tools">${shareButton()}${spanSwitch()}</div></div><div class="detail-chart">${loading()}</div><div class="drag"></div>`;
    wireSpan(s.el, draw);
    let pts;
    try { pts = await SOURCES[st.type].series(st, span()); } catch (e) { s.el.querySelector(".detail-chart").innerHTML = errorCard(e); return; }
    const latest = [...pts].reverse().find((p) => p[m.key] != null);
    const shown = span();
    onShare(s.el.querySelector("[data-share-chart]"), () => shareMetric(st, metricId, pts, shown));
    const when = (t) => (span() === 7 ? `${day(t, st.tz, { weekday: "short", month: "short", day: "numeric" })}, ${time(t, st.tz)}` : time(t, st.tz));
    if (latest) {
      const col = c(metricId, latest[m.key]);
      s.el.querySelector(".x-head").innerHTML = `<span class="x-ico" style="color:${col}">${SMALL[m.icon]}</span><b style="color:${col}">${fmt(metricId, latest[m.key])}</b><span class="muted">${when(latest.t)}</span>`;
    }
    const drag = s.el.querySelector(".drag");
    const idle = () => { drag.className = "drag idle"; drag.innerHTML = "Drag on chart to see details"; };
    idle();
    lineChart(s.el.querySelector(".detail-chart"), pts, metricId, {
      mode: "full", height: 240, tz: st.tz,
      onRead: (p) => {
        if (!p) return idle();
        const col = c(metricId, p[m.key]);
        const dir = metricId === "wind" && p.windDir != null ? ` • ${windArrow(p.windDir, "currentColor", 11)} ${compass(p.windDir)}` : "";
        const gust = metricId === "wind" && p.gustMph > 0 ? ` • gust ${fmt("windGust", p.gustMph, { short: true })}` : "";
        drag.className = "drag";
        drag.innerHTML = `<span class="d-ico" style="color:${col}">${SMALL[m.icon]}</span>
          <span class="d-txt"><b>${m.name}</b><span>${when(p.t)}${dir}${gust}</span></span>
          <span class="d-val" style="color:${col}">${fmt(metricId, p[m.key])}</span>`;
      },
    });
  };
  draw();
}

/** One metric's chart over the last day or week, as a picture to share. */
function shareMetric(st, metricId, pts, days) {
  const m = METRICS[metricId];
  const latest = [...pts].reverse().find((p) => p[m.key] != null);
  shareChart({
    st, title: m.name, period: days === 7 ? "Last 7 days" : "Last 24 hours",
    value: latest ? fmt(metricId, latest[m.key]) : "", valueColor: latest ? c(metricId, latest[m.key]) : "",
    draw: (el, h) => lineChart(el, pts, metricId, { mode: "full", height: h, tz: st.tz }),
  });
}

function sourceNote(st) {
  if (st.type === "metar") return `Readings from the National Weather Service; records from NOAA's daily archive.`;
  if (st.type === "noaa") return `Readings from NOAA Tides &amp; Currents. Water level is feet above mean lower low water.`;
  return `Readings from Weather Underground.`;
}

export { time };
