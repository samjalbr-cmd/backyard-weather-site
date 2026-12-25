// Settings and saved stations, kept in this browser only (localStorage).
// Nothing here is sent anywhere.

const KEY = "bw.web.settings.v1";

/** The site's root, worked out from this file, so the app runs at / and at /app/ alike. */
export const SITE = new URL("../../", import.meta.url).href;
// The Ko-fi tip page. Empty keeps every tip link off the site.
export const TIP_JAR = "https://ko-fi.com/samuel67467";

const DEFAULTS = {
  stations: [],          // [{ key, type: "metar"|"noaa"|"pws", id, name, lat, lon, tz }]
  activeKey: null,
  units: { temp: "F", speed: "mph", pressure: "inHg", precip: "in", distance: "mi" },
  clock: "12",
  preset: "classic",
  chartSpan: 1,          // 1 or 7: the 24H / 7D switch over the Current tab's charts
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    // The website no longer takes a Weather Underground key: forget any this browser kept.
    if ("wuKey" in raw) { delete raw.wuKey; try { localStorage.setItem(KEY, JSON.stringify(raw)); } catch { /* full */ } }
    return { ...DEFAULTS, ...raw, units: { ...DEFAULTS.units, ...(raw.units || {}) } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export const settings = load();
const listeners = new Set();

/** Store the settings. `quiet` skips the redraw, for choices a view has already applied. */
export function save({ quiet = false } = {}) {
  localStorage.setItem(KEY, JSON.stringify(settings));
  if (!quiet) listeners.forEach((f) => f());
}
export function onChange(f) { listeners.add(f); return () => listeners.delete(f); }

export const stationKey = (type, id) => `${type}:${String(id).toUpperCase()}`;

export function activeStation() {
  return settings.stations.find((s) => s.key === settings.activeKey) || settings.stations[0] || null;
}

export function addStation(st) {
  st.key = stationKey(st.type, st.id);
  const i = settings.stations.findIndex((s) => s.key === st.key);
  if (i >= 0) settings.stations[i] = { ...settings.stations[i], ...st };
  else settings.stations.push(st);
  settings.activeKey = st.key;
  save();
}

export function removeStation(key) {
  settings.stations = settings.stations.filter((s) => s.key !== key);
  if (settings.activeKey === key) settings.activeKey = settings.stations[0]?.key ?? null;
  save();
}

export function setActive(key) { settings.activeKey = key; save(); }
