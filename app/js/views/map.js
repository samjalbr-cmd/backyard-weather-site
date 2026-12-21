// Map tab: your stations with their current temperature, nearby airports, and tide gauges.

import { settings, setActive, addStation, stationKey } from "../store.js?v=202612211100";
import { SOURCES, tideStations, resolve, TYPE_LABEL } from "../sources.js?v=202612211100";
import { colorFor } from "../colors.js?v=202612211100";
import { deg, fmt } from "../units.js?v=202612211100";
import { esc, loading } from "../ui.js?v=202612211100";

const NEARBY = "https://xpgs1i3dg2.execute-api.us-east-1.amazonaws.com/prod/public/nearby";

let map, savedLayer, nearbyLayer, tideLayer, lastView;

const pin = (label, colour, cls = "") => L.divIcon({
  className: "", iconSize: [0, 0], iconAnchor: [0, 0],
  html: `<span class="pin ${cls}" style="--c:${colour}">${esc(label)}</span>`,
});

export async function render(root, st) {
  root.innerHTML = `<div class="map-wrap"><div id="map"></div>
    <div class="map-hint muted small"></div><div class="map-card" hidden></div></div>`;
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
  tideLayer = L.layerGroup().addTo(map);
  nearbyLayer = L.layerGroup().addTo(map);
  savedLayer = L.layerGroup().addTo(map);

  const saved = settings.stations.filter((s) => Number.isFinite(s.lat));
  if (lastView) map.setView(lastView.c, lastView.z);
  else if (st && Number.isFinite(st.lat)) map.setView([st.lat, st.lon], 9);
  else if (saved.length) map.fitBounds(saved.map((s) => [s.lat, s.lon]), { padding: [40, 40], maxZoom: 9 });
  else map.setView([39.5, -98.35], 4);

  map.on("moveend", () => { lastView = { c: map.getCenter(), z: map.getZoom() }; refreshAround(root); });
  map.on("click", () => (root.querySelector(".map-card").hidden = true));

  // Saved stations, each with its current reading.
  for (const s of saved) {
    const m = L.marker([s.lat, s.lon], { icon: pin(s.name, "#fff", "saved loading"), zIndexOffset: 1000 }).addTo(savedLayer);
    m.on("click", () => showCard(root, { ...s, saved: true }));
    SOURCES[s.type].current(s).then((now) => {
      if (!now) return;
      const v = now.tempF ?? now.waterTempF;
      // The station on view gets the app's heavier white outline; the others wear their colour.
      const cls = s.key === (settings.activeKey ?? saved[0]?.key) ? "saved active" : "saved";
      m.setIcon(pin(v == null ? s.name : deg(v), colorFor(now.tempF != null ? "temperature" : "waterTemperature", v), cls));
      s._now = now;
    }).catch(() => m.setIcon(pin(s.name, "#8e8e93", "saved")));
  }
  refreshAround(root);
}

let pending = 0;
async function refreshAround(root) {
  const ticket = ++pending;
  const b = map.getBounds(), z = map.getZoom();
  const hint = root.querySelector(".map-hint");
  const savedKeys = new Set(settings.stations.map((s) => s.key));

  // Airports, through our own small proxy: aviationweather.gov doesn't answer browsers.
  if (z >= 6) {
    const bbox = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map((v) => v.toFixed(2)).join(",");
    try {
      // aviationweather.gov, behind the proxy, is sometimes slow enough to time out; once
      // more usually lands.
      let res = await fetch(`${NEARBY}?bbox=${bbox}`).catch(() => null);
      if (!res?.ok) res = await fetch(`${NEARBY}?bbox=${bbox}`);
      const { stations = [] } = res.ok ? await res.json() : {};
      if (ticket !== pending) return;
      nearbyLayer.clearLayers();
      for (const s of thin(stations, b)) {
        if (savedKeys.has(stationKey("metar", s.id))) continue;
        L.marker([s.lat, s.lon], { icon: pin(`${deg(s.tempF)}`, colorFor("temperature", s.tempF), "nearby"), title: s.name || s.id })
          .on("click", (e) => { L.DomEvent.stopPropagation(e); showCard(root, { type: "metar", id: s.id, name: s.name || s.id, lat: s.lat, lon: s.lon, tempF: s.tempF }); })
          .addTo(nearbyLayer);
      }
      hint.textContent = "";
    } catch { hint.textContent = "Couldn't load nearby airports"; }
  } else {
    nearbyLayer.clearLayers();
    hint.textContent = "Zoom in to see airports and tide gauges";
  }

  // Tide gauges: positions only until one is tapped.
  tideLayer.clearLayers();
  if (z >= 7) {
    const tides = await tideStations().catch(() => []);
    if (ticket !== pending) return;
    for (const t of tides) {
      if (!b.contains([t.lat, t.lon]) || savedKeys.has(stationKey("noaa", t.id))) continue;
      L.marker([t.lat, t.lon], { icon: pin("", "#0A84FF", "tide"), title: t.name })
        .on("click", (e) => { L.DomEvent.stopPropagation(e); showCard(root, t); })
        .addTo(tideLayer);
    }
  }
}

/** One label per grid cell so pins don't stack, as the app thins them. */
function thin(stations, bounds) {
  const cell = (bounds.getEast() - bounds.getWest()) / 9;
  const seen = new Map();
  for (const s of stations) {
    const k = `${Math.floor(s.lat / cell)}:${Math.floor(s.lon / cell)}`;
    if (!seen.has(k)) seen.set(k, s);
  }
  return [...seen.values()];
}

async function showCard(root, s) {
  const card = root.querySelector(".map-card");
  card.hidden = false;
  const key = stationKey(s.type, s.id);
  const saved = settings.stations.find((x) => x.key === key);
  card.innerHTML = `<div class="mc-h"><span class="badge ${s.type}">${TYPE_LABEL[s.type]}</span><b>${esc(s.name)}</b><small>${esc(s.id)}</small></div>
    <div class="mc-v">${loading()}</div>
    <div class="mc-a">${saved ? `<button class="btn" data-go>Show</button>` : `<button class="btn" data-add>Add Station</button>`}</div>`;
  card.querySelector("[data-go]")?.addEventListener("click", () => { setActive(key); location.hash = "#/current"; });
  card.querySelector("[data-add]")?.addEventListener("click", async (e) => {
    e.target.disabled = true; e.target.textContent = "Adding…";
    try { addStation(await resolve(s.type, s.id)); location.hash = "#/current"; }
    catch { e.target.textContent = "Couldn't add"; }
  });
  const v = card.querySelector(".mc-v");
  try {
    const st = saved ?? { ...s, tz: s.tz };
    const now = s._now ?? (await SOURCES[s.type].current(st));
    if (!now) { v.innerHTML = `<span class="muted">No recent readings</span>`; return; }
    const parts = [];
    if (now.tempF != null) parts.push(`<b style="color:${colorFor("temperature", now.tempF)}">${fmt("temperature", now.tempF)}</b>`);
    if (now.windMph != null) parts.push(`Wind ${fmt("wind", now.windMph)}`);
    if (now.humidity != null) parts.push(`${fmt("humidity", now.humidity)} humidity`);
    if (now.waterTempF != null) parts.push(`Water <b style="color:${colorFor("waterTemperature", now.waterTempF)}">${fmt("waterTemp", now.waterTempF)}</b>`);
    if (now.waterLevelFt != null) parts.push(`Level ${fmt("waterLevel", now.waterLevelFt)}`);
    v.innerHTML = parts.join(" · ") || `<span class="muted">No recent readings</span>`;
  } catch { v.innerHTML = `<span class="muted">Couldn't load readings</span>`; }
}

export function teardown() { map?.remove(); map = null; }
