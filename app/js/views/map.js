// Map tab: your stations, nearby airports and NOAA's gauges, labelled with the chosen metric.
// Tapping one opens a card with its last 24 hours.

import { settings, setActive, addStation, stationKey } from "../store.js?v=202612241300";
import { SOURCES, gaugeList, coopsLatest, resolve, TYPE_LABEL, iemCurrents, iemSeries, networkName, STATE_BOUNDS } from "../sources.js?v=202612241300";
import { colorFor } from "../colors.js?v=202612241300";
import { deg, fmt, speed, scaleValue, METRICS } from "../units.js?v=202612241300";
import { esc, loading } from "../ui.js?v=202612241300";
import { lineChart } from "../charts.js?v=202612241300";
import { windArrow } from "../icons.js?v=202612241300";
import { shareChart, shareButton, onShare } from "../sharechart.js?v=202612241300";

const NEARBY = "https://xpgs1i3dg2.execute-api.us-east-1.amazonaws.com/prod/public/nearby";

// What each metric reads: an airport's field, a gauge's CO-OPS product and which gauges have it.
const MAP_METRICS = {
  temperature: { label: "Temp", air: "tempF", product: "air_temperature", gauges: "met" },
  wind: { label: "Wind", air: "windMph", product: "wind", gauges: "met" },
  humidity: { label: "Humidity", air: "humidity" },
  pressure: { label: "Pressure", air: "pressureInHg", product: "air_pressure", gauges: "met" },
  waterTemp: { label: "Water Temp", product: "water_temperature", gauges: "watertemp" },
  waterLevel: { label: "Water Level", product: "water_level", gauges: "waterlevels" },
};
// The app's point names for each metric, where a station's readings keep them.
const KEY = Object.fromEntries(Object.keys(MAP_METRICS).map((k) => [k, METRICS[k].key]));

let map, savedLayer, nearbyLayer, gaugeLayer, lastView, open = null;
let metric = "temperature";
// Saved stations' markers and latest readings, by station key (kept off the stations, which are saved to storage).
const marks = new Map();

/** A pin's text for one value of the chosen metric. */
function label(id, v, dir) {
  if (v == null) return "";
  if (id === "temperature" || id === "waterTemp") return deg(v);
  if (id === "wind") return `${windArrow(dir, "currentColor", 11)}${Math.round(speed(v))}`;
  if (id === "humidity") return `${Math.round(v)}%`;
  if (id === "pressure") return fmt("pressure", v, { unit: false });
  return `${v.toFixed(1)} ft`;
}
const colour = (id, v) => colorFor(METRICS[id].scale, scaleValue(id, v));

const pin = (html, c, cls = "") => L.divIcon({
  className: "", iconSize: [0, 0], iconAnchor: [0, 0],
  html: `<span class="pin ${cls}" style="--c:${c}">${html}</span>`,
});

export async function render(root, st) {
  root.innerHTML = `<div class="map-wrap"><div id="map"></div>
    <div class="map-top"><div class="map-metrics" role="tablist" aria-label="Map metric">${Object.entries(MAP_METRICS).map(([k, m]) =>
      `<button role="tab" data-m="${k}" class="${k === metric ? "on" : ""}" aria-selected="${k === metric}">${m.label}</button>`).join("")}</div>
    <div class="map-hint muted small"></div></div><div class="map-card" hidden></div></div>`;
  if (!window.L) {
    await new Promise((ok, fail) => {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css";
      document.head.append(css);
      const js = document.createElement("script");
      js.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js";
      js.onload = ok; js.onerror = fail;
      document.head.append(js);
    });
  }
  const el = root.querySelector("#map");
  map = L.map(el, { zoomControl: false, attributionControl: true });
  L.control.zoom({ position: "topright" }).addTo(map);
  const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
  L.tileLayer(`${esri}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16,
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  L.tileLayer(`${esri}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16 }).addTo(map);
  gaugeLayer = L.layerGroup().addTo(map);
  nearbyLayer = L.layerGroup().addTo(map);
  savedLayer = L.layerGroup().addTo(map);

  const saved = settings.stations.filter((s) => Number.isFinite(s.lat));
  if (lastView) map.setView(lastView.c, lastView.z);
  else if (st && Number.isFinite(st.lat)) map.setView([st.lat, st.lon], 9);
  else if (saved.length) map.fitBounds(saved.map((s) => [s.lat, s.lon]), { padding: [40, 40], maxZoom: 9 });
  else map.setView([39.5, -98.35], 4);

  map.on("moveend", () => { lastView = { c: map.getCenter(), z: map.getZoom() }; refreshAround(root); });
  map.on("click", () => { open = null; root.querySelector(".map-card").hidden = true; });

  root.querySelector(".map-metrics").addEventListener("click", (e) => {
    const b = e.target.closest("[data-m]");
    if (!b || b.dataset.m === metric) return;
    metric = b.dataset.m;
    root.querySelectorAll(".map-metrics button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });
    drawSaved();
    refreshAround(root);
    if (open) showCard(root, open);
  });

  // Saved stations, each with its current reading.
  for (const s of saved) {
    const mk = { marker: L.marker([s.lat, s.lon], { icon: pin(esc(s.name), "#fff", "saved loading"), zIndexOffset: 1000 }).addTo(savedLayer) };
    marks.set(s.key, mk);
    mk.marker.on("click", (e) => { L.DomEvent.stopPropagation(e); showCard(root, { ...s, saved: true }); });
    SOURCES[s.type].current(s).then((now) => { mk.now = now; drawSaved(); })
      .catch(() => mk.marker.setIcon(pin(esc(s.name), "#8e8e93", "saved")));
  }
  refreshAround(root);
}

/** Saved stations wear the chosen metric when they have it, and their name when they don't. */
function drawSaved() {
  const active = settings.activeKey ?? settings.stations[0]?.key;
  for (const s of settings.stations) {
    const mk = marks.get(s.key);
    if (!mk || mk.now === undefined) continue;
    const v = mk.now?.[KEY[metric]];
    const cls = `saved${s.key === active ? " active" : ""}`;
    mk.marker.setIcon(v == null ? pin(esc(s.name), "#8e8e93", cls) : pin(label(metric, v, mk.now.windDir), colour(metric, v), cls));
  }
}

/** Airports in view, through our proxy: aviationweather.gov doesn't answer browsers. */
async function airportsIn(b) {
  // The proxy takes at most 14° by 24°; on a wider view, ask for the middle of it.
  const c = b.getCenter();
  const s = Math.max(b.getSouth(), c.lat - 6.9), n = Math.min(b.getNorth(), c.lat + 6.9);
  const w = Math.max(b.getWest(), c.lng - 11.9), e = Math.min(b.getEast(), c.lng + 11.9);
  const bbox = [s, w, n, e].map((v) => v.toFixed(2)).join(",");
  // aviationweather.gov, behind the proxy, is sometimes slow enough to time out; once more usually lands.
  let res = await fetch(`${NEARBY}?bbox=${bbox}`, { signal: AbortSignal.timeout(12000) }).catch(() => null);
  if (!res?.ok) res = await fetch(`${NEARBY}?bbox=${bbox}`, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).stations ?? [];
}

/** Mesonet stations from the states the view touches (at most four, so a wide view stays light). */
async function mesonetIn(b) {
  const [S, W, N, E] = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
  const c = b.getCenter();
  const states = Object.entries(STATE_BOUNDS)
    .filter(([, [s, w, n, e]]) => s < N && n > S && w < E && e > W)
    .sort(([, p], [, q]) => Math.hypot((p[0] + p[2]) / 2 - c.lat, (p[1] + p[3]) / 2 - c.lng) - Math.hypot((q[0] + q[2]) / 2 - c.lat, (q[1] + q[3]) / 2 - c.lng))
    .slice(0, 4).map(([k]) => k);
  const lists = await Promise.all(states.map((st) => iemCurrents(st).catch(() => [])));
  return lists.flat();
}

let pending = 0;
async function refreshAround(root) {
  const ticket = ++pending;
  const b = map.getBounds(), z = map.getZoom(), m = MAP_METRICS[metric];
  const hint = root.querySelector(".map-hint");
  const savedKeys = new Set(settings.stations.map((s) => s.key));
  if (z < 5) {
    nearbyLayer.clearLayers(); gaugeLayer.clearLayers();
    hint.textContent = "Zoom in to see airports and NOAA gauges";
    return;
  }
  // Each source draws the moment it lands: gauges (a list kept in this browser), airports
  // (our cached feed), then the mesonet, a state at a time.
  let airports = [], gauges = [], meso = [], airFailed = false, gaugeFailed = false, settled = 0;
  const SOURCES_N = 3;
  const base = (s) => ({ type: "metar", id: s.id, name: s.name || s.id, lat: s.lat, lon: s.lon, v: s[m.air], dir: s.windDir });
  const place = () => {
    if (ticket !== pending || !map) return;
    const cands = [
      ...airports.filter((s) => s[m.air] != null && !savedKeys.has(stationKey("metar", s.id))).map(base),
      ...gauges.filter((g) => b.contains([g.lat, g.lon]) && !savedKeys.has(stationKey("noaa", g.id))),
      // Airports come with their ICAO names; the mesonet's copies stand in only when that feed failed.
      ...meso.filter((s) => b.contains([s.lat, s.lon]) && s[m.air] != null && (airFailed || !/_ASOS$/.test(s.network)))
        .map((s) => ({ ...s, v: s[m.air], dir: s.windDir })),
    ];
    const shown = declutter(cands, settings.stations.filter((s) => Number.isFinite(s.lat)));
    nearbyLayer.clearLayers(); gaugeLayer.clearLayers();
    for (const s of shown) {
      const isGauge = s.type === "noaa";
      const mk = L.marker([s.lat, s.lon], {
        icon: isGauge ? pin("", "#0A84FF", "gauge loading") : pin(label(metric, s.v, s.dir), colour(metric, s.v), s.type === "iem" ? "nearby meso" : "nearby"),
        title: s.name,
      }).on("click", (e) => { L.DomEvent.stopPropagation(e); showCard(root, s); }).addTo(isGauge ? gaugeLayer : nearbyLayer);
      if (isGauge) {
        coopsLatest(s.id, m.product).then((r) => {
          if (ticket !== pending) return;
          mk.setIcon(r ? pin(label(metric, r.v, r.dir), colour(metric, r.v), "nearby gauge") : pin("", "#0A84FF", "gauge"));
        });
      }
    }
    const done = settled === SOURCES_N;
    const problem = airFailed && !meso.length && done ? "Couldn't load nearby airports" : gaugeFailed ? "Couldn't load NOAA gauges" : "";
    hint.textContent = problem || (done && !shown.length ? `No ${m.label.toLowerCase()} readings here` : !done && !shown.length ? "Loading stations…" : "");
  };
  const land = (p, put) => p.then(put).finally(() => { settled++; place(); });
  land(m.gauges ? gaugeList(m.gauges).catch(() => { gaugeFailed = true; return []; }) : Promise.resolve([]), (v) => { gauges = v; });
  land(m.air ? airportsIn(b).catch(() => { airFailed = true; return []; }) : Promise.resolve([]), (v) => { airports = v; });
  land(m.air && z >= 6 ? mesonetIn(b) : Promise.resolve([]), (v) => { meso = v; });
}

/**
 * As many pins as fit without touching, as the app thins them: each takes a label-sized box
 * on screen, saved stations first, the rest in a fixed order so panning doesn't reshuffle them.
 */
function declutter(cands, saved) {
  const W = 50, H = 26, boxes = [];
  const fits = (p) => boxes.every((q) => Math.abs(p.x - q.x) >= W || Math.abs(p.y - q.y) >= H);
  for (const s of saved) boxes.push(map.latLngToContainerPoint([s.lat, s.lon]));
  const hash = (id) => [...String(id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const out = [];
  // Airports and NOAA gauges first; the mesonet fills the gaps between them.
  const rank = (s) => (s.type === "iem" ? 1 : 0);
  for (const s of cands.sort((a, b) => rank(a) - rank(b) || hash(a.id) - hash(b.id))) {
    const p = map.latLngToContainerPoint([s.lat, s.lon]);
    if (!fits(p)) continue;
    boxes.push(p); out.push(s);
    if (out.length >= 220) break;
  }
  return out;
}

async function showCard(root, s) {
  open = s;
  const card = root.querySelector(".map-card");
  card.hidden = false;
  const key = stationKey(s.type, s.id);
  const saved = settings.stations.find((x) => x.key === key);
  const isMeso = s.type === "iem";
  card.innerHTML = `<div class="mc-h"><span class="badge ${s.type}">${isMeso ? "MESONET" : TYPE_LABEL[s.type]}</span><b>${esc(s.name)}</b><small>${esc(isMeso ? networkName(s.network) : s.id)}</small></div>
    <div class="mc-v">${loading()}</div>
    <div class="mc-chart-h"></div><div class="mc-chart"></div>
    <div class="mc-a">${isMeso ? `<span class="muted small">Iowa State mesonet · map only</span>` : saved ? `<button class="btn" data-go>Show</button>` : `<button class="btn" data-add>Add Station</button>`}</div>`;
  card.querySelector("[data-go]")?.addEventListener("click", () => { setActive(key); location.hash = "#/current"; });
  card.querySelector("[data-add]")?.addEventListener("click", async (e) => {
    e.target.disabled = true; e.target.textContent = "Adding…";
    try { addStation(await resolve(s.type, s.id)); location.hash = "#/current"; }
    catch { e.target.textContent = "Couldn't add"; }
  });
  const v = card.querySelector(".mc-v");
  const st = saved ?? s;
  let pts;
  try { pts = isMeso ? await iemSeries(st) : await SOURCES[s.type].series(st, 1); }
  catch { if (open === s) v.innerHTML = `<span class="muted">Couldn't load readings</span>`; return; }
  if (open !== s) return;
  const cutoff = Date.now() - 24 * 3600e3;
  pts = pts.filter((p) => p.t >= cutoff);
  const lastOf = (k) => { for (let i = pts.length - 1; i >= 0; i--) if (pts[i][k] != null) return pts[i]; return null; };

  const parts = [];
  const add = (id, text) => { const p = lastOf(METRICS[id].key); if (p) parts.push(text(p)); };
  add("temperature", (p) => `<b style="color:${colour("temperature", p.tempF)}">${fmt("temperature", p.tempF)}</b>`);
  add("wind", (p) => `Wind ${fmt("wind", p.windMph)}`);
  add("humidity", (p) => `${fmt("humidity", p.humidity)} humidity`);
  add("waterTemp", (p) => `Water <b style="color:${colour("waterTemp", p.waterTempF)}">${fmt("waterTemp", p.waterTempF)}</b>`);
  add("waterLevel", (p) => `Level ${fmt("waterLevel", p.waterLevelFt)}`);
  v.innerHTML = parts.join(" · ") || `<span class="muted">No readings in the last day</span>`;

  // The chosen metric's day, or the first one this station has.
  const has = (id) => pts.filter((p) => p[KEY[id]] != null).length >= 2;
  const id = [metric, "temperature", "waterLevel", "waterTemp", "wind", "pressure", "humidity"].find(has);
  if (!id) return;
  card.querySelector(".mc-chart-h").innerHTML = `<span><b>${METRICS[id].name}</b> <span class="muted">· last 24 hours${id !== metric ? ` · no ${MAP_METRICS[metric].label.toLowerCase()} here` : ""}</span></span>${shareButton()}`;
  const latest = lastOf(METRICS[id].key);
  onShare(card.querySelector("[data-share-chart]"), () => shareChart({
    st, title: METRICS[id].name, period: "Last 24 hours",
    value: latest ? fmt(id, latest[METRICS[id].key]) : "", valueColor: latest ? colour(id, latest[METRICS[id].key]) : "",
    hash: s.type === "iem" ? "#/map" : "#/current",
    draw: (el, h) => lineChart(el, pts, id, { mode: "full", height: h, tz: st.tz }),
  }));
  lineChart(card.querySelector(".mc-chart"), pts, id, { mode: "full", height: 140, tz: st.tz });
}

export function teardown() {
  map?.remove(); map = null; open = null;
  marks.clear();
}
