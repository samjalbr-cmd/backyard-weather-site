// Display units. Data stays canonical (°F, mph, inHg, inches, miles) until it's shown.

import { settings } from "./store.js?v=202612240900";

const ok = (v) => v != null && Number.isFinite(v);

export const temp = (f) => (settings.units.temp === "C" ? ((f - 32) * 5) / 9 : f);
export const speed = (mph) => ({ mph, kmh: mph * 1.609344, kn: mph / 1.15078, ms: mph * 0.44704 })[settings.units.speed];
export const pressure = (inHg) => (settings.units.pressure === "hPa" ? inHg * 33.8639 : inHg);
export const precip = (inch) => (settings.units.precip === "mm" ? inch * 25.4 : inch);
export const distance = (mi) => (settings.units.distance === "km" ? mi * 1.609344 : mi);

export const label = {
  temp: () => `°${settings.units.temp}`,
  speed: () => ({ mph: "mph", kmh: "km/h", kn: "kn", ms: "m/s" })[settings.units.speed],
  pressure: () => settings.units.pressure,
  precip: () => settings.units.precip,
  distance: () => settings.units.distance,
};

/** Every metric the app shows: how to read it from an observation, convert and label it. */
export const METRICS = {
  temperature: { name: "Temperature", key: "tempF", scale: "temperature", conv: temp, unit: label.temp, dp: 1, icon: "thermo" },
  feelsLike: { name: "Feels Like", key: "feelsF", scale: "temperature", conv: temp, unit: label.temp, dp: 1, icon: "thermo" },
  humidity: { name: "Humidity", key: "humidity", scale: "humidity", conv: (v) => v, unit: () => "%", dp: 0, icon: "drop" },
  dewPoint: { name: "Dew Point", key: "dewF", scale: "dewPoint", conv: temp, unit: label.temp, dp: 1, icon: "drop" },
  wind: { name: "Wind Speed", key: "windMph", scale: "wind", conv: speed, unit: label.speed, dp: 1, icon: "wind" },
  windGust: { name: "Wind Gust", key: "gustMph", scale: "windGust", conv: speed, unit: label.speed, dp: 1, icon: "wind" },
  pressure: { name: "Pressure", key: "pressureInHg", scale: "pressure", scaleVal: (v) => v * 33.8639,
    conv: pressure, unit: label.pressure, dp: () => (settings.units.pressure === "hPa" ? 1 : 2), icon: "gauge" },
  precipitation: { name: "Precipitation", key: "precipIn", scale: "precipitationChart", conv: precip, unit: label.precip,
    dp: () => (settings.units.precip === "mm" ? 1 : 2), icon: "rain" },
  uv: { name: "UV Index", key: "uv", scale: "uvIndex", conv: (v) => v, unit: () => "", dp: 0, icon: "sun" },
  solar: { name: "Solar Radiation", key: "solar", scale: "solarRadiation", conv: (v) => v, unit: () => "W/m²", dp: 0, icon: "sun" },
  visibility: { name: "Visibility", key: "visibilityMi", scale: "visibility", conv: distance, unit: label.distance, dp: 1, icon: "eye" },
  waterTemp: { name: "Water Temperature", key: "waterTempF", scale: "waterTemperature", conv: temp, unit: label.temp, dp: 1, icon: "thermo" },
  waterLevel: { name: "Water Level", key: "waterLevelFt", scale: "waterLevel", conv: (v) => v, unit: () => "ft", dp: 2, icon: "wave" },
};

export function dp(m) { return typeof m.dp === "function" ? m.dp() : m.dp; }

/** "86.0°F", "8.1 mph", "57%". `short` drops the decimal for compact places. */
export function fmt(metricId, v, { short = false, unit = true } = {}) {
  const m = METRICS[metricId];
  if (!ok(v)) return "—";
  const d = short ? Math.min(dp(m), metricId === "pressure" || metricId === "precipitation" || metricId === "waterLevel" ? dp(m) : 0) : dp(m);
  const n = m.conv(v).toFixed(d);
  if (!unit) return n;
  const u = m.unit();
  if (!u) return n;
  return u.startsWith("°") || u === "%" ? n + u : `${n} ${u}`;
}

/** Plain-degree temperature, as the calendar and charts write it: "86°". */
export function deg(f, d = 0) { return ok(f) ? `${temp(f).toFixed(d)}°` : "—"; }

export function scaleValue(metricId, v) {
  const m = METRICS[metricId];
  return m.scaleVal ? m.scaleVal(v) : v;
}

const DIRS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
export const compass = (deg) => (ok(deg) ? DIRS[Math.round(deg / 22.5) % 16] : "");

// Times are shown in the station's own time zone, like the app.
export function time(t, tz, opts = {}) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12: settings.clock === "12", timeZone: tz || undefined, ...opts }).format(t);
}
export function hour(t, tz) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", hour12: settings.clock === "12", timeZone: tz || undefined }).format(t);
}
export function day(t, tz, opts = { weekday: "short", month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat(undefined, { ...opts, timeZone: tz || undefined }).format(t);
}
/** YYYY-MM-DD of an instant in a time zone. */
export function ymd(t, tz) {
  const p = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: tz || undefined }).format(t);
  return p.slice(0, 10);
}
