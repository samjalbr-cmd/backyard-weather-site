// Where the numbers come from, for each kind of station, turned into one shape:
//
//   point  { t, tempF, feelsF, humidity, dewF, windMph, windDir, gustMph, pressureInHg,
//            precipIn (running total for the station's day), visibilityMi, uv, solar,
//            waterTempF, waterLevelFt, condition }
//   daily  { date: "YYYY-MM-DD", highF, lowF, avgF, precipIn, gustMph, humidity, pressureInHg }
//
// Airports: api.weather.gov for readings, NOAA's ACIS archive for daily history and records.
// Tide gauges: NOAA CO-OPS. Personal stations: Weather Underground with the owner's own key.
// All three answer browsers directly, so the page talks to them with no server in between.

import { settings } from "./store.js?v=202612241215";
import { ymd } from "./units.js?v=202612241215";

const C2F = (c) => (c == null ? null : (c * 9) / 5 + 32);
const num = (v) => {
  if (v === "T") return 0; // trace
  const n = typeof v === "string" ? parseFloat(v) : v;
  return n == null || !Number.isFinite(n) ? null : n;
};

async function getJSON(url, opts = {}) {
  const res = await fetch(url, opts);
  if (res.status === 204) return null;
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const text = await res.text();
  return text.trim() ? JSON.parse(text) : null;
}

// Small in-memory cache, so switching tabs doesn't refetch what was loaded a minute ago.
const memo = new Map();
function cached(key, ttlMs, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.p;
  const p = fn().catch((e) => { memo.delete(key); throw e; });
  memo.set(key, { at: Date.now(), p });
  return p;
}
export function clearCache() { memo.clear(); }

// Past days never change, so finished days are kept between visits.
function diskGet(k) { try { return JSON.parse(localStorage.getItem("bw.cache." + k)); } catch { return null; } }
function diskSet(k, v) { try { localStorage.setItem("bw.cache." + k, JSON.stringify(v)); } catch { /* full */ } }

/** Running daily totals from per-interval amounts, resetting at local midnight. */
function runningTotal(points, tz, amountKey) {
  let dayKey = null, total = 0;
  for (const p of points) {
    const d = ymd(p.t, tz);
    if (d !== dayKey) { dayKey = d; total = 0; }
    total += p[amountKey] ?? 0;
    p.precipIn = Math.round(total * 100) / 100;
    delete p[amountKey];
  }
}

/** Daily rows from a dense series, for days the archive hasn't caught up to yet. */
export function dailyFromSeries(points, tz) {
  const by = new Map();
  for (const p of points) {
    const d = ymd(p.t, tz);
    if (!by.has(d)) by.set(d, []);
    by.get(d).push(p);
  }
  const pick = (rows, k, f) => { const v = rows.map((r) => r[k]).filter((x) => x != null); return v.length ? f(v) : null; };
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  return [...by.entries()].map(([date, rows]) => ({
    date,
    highF: pick(rows, "tempF", (v) => Math.max(...v)),
    lowF: pick(rows, "tempF", (v) => Math.min(...v)),
    avgF: pick(rows, "tempF", mean),
    precipIn: pick(rows, "precipIn", (v) => Math.max(...v)),
    gustMph: pick(rows, "gustMph", (v) => Math.max(...v)) ?? pick(rows, "windMph", (v) => Math.max(...v)),
    humidity: pick(rows, "humidity", mean),
    pressureInHg: pick(rows, "pressureInHg", mean),
    waterTempF: pick(rows, "waterTempF", mean),
    waterLevelFt: pick(rows, "waterLevelFt", mean),
  }));
}

// ───────────────────────── Airports (METAR) ─────────────────────────

const NWS = "https://api.weather.gov";

function nwsVal(q) {
  if (!q || q.value == null) return null;
  const u = q.unitCode || "";
  if (u.endsWith("degC")) return C2F(q.value);
  if (u.endsWith("km_h-1")) return q.value / 1.609344;
  if (u.endsWith("m_s-1")) return q.value * 2.236936;
  if (u.endsWith(":Pa")) return q.value / 3386.389;
  if (u.endsWith(":m") || u.endsWith(":mm")) return u.endsWith(":mm") ? q.value / 25.4 : q.value;
  return q.value;
}

/**
 * Feels-like from the NWS formulas: wind chill at 50°F and below with 3 mph or more of wind,
 * heat index at 80°F and above, otherwise the temperature. NWS fills these in on some reports
 * and not others, which made the line jump between the two; working it out every time doesn't.
 */
export function feelsLike(t, rh, mph) {
  if (t == null) return null;
  if (t <= 50 && mph != null && mph >= 3) {
    const v = mph ** 0.16;
    return 35.74 + 0.6215 * t - 35.75 * v + 0.4275 * t * v;
  }
  if (t >= 80 && rh != null) {
    return -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 0.00683783 * t * t
      - 0.05481717 * rh * rh + 0.00122874 * t * t * rh + 0.00085282 * t * rh * rh - 0.00000199 * t * t * rh * rh;
  }
  return t;
}

// The NWS sometimes withholds a report's wind (quality code Z) though the report itself has
// it: "23021G31KT". Read it from there instead.
function rawWind(raw = "") {
  const m = /\s(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/.exec(raw);
  if (!m) return null;
  return { dir: m[1] === "VRB" ? null : +m[1], mph: +m[2] * 1.15078, gust: m[3] ? +m[3] * 1.15078 : null };
}

function nwsPoint(p) {
  const tempF = nwsVal(p.temperature);
  const rw = p.windSpeed?.value == null || p.windDirection?.value == null ? rawWind(p.rawMessage) : null;
  const windMph = nwsVal(p.windSpeed) ?? rw?.mph ?? null;
  const visM = p.visibility?.value;
  const rainM = p.precipitationLastHour?.value;
  return {
    t: Date.parse(p.timestamp),
    tempF,
    feelsF: feelsLike(tempF, p.relativeHumidity?.value, windMph),
    humidity: p.relativeHumidity?.value ?? null,
    dewF: nwsVal(p.dewpoint),
    windMph,
    windDir: p.windDirection?.value ?? rw?.dir ?? null,
    gustMph: nwsVal(p.windGust) ?? rw?.gust ?? null,
    pressureInHg: nwsVal(p.barometricPressure) ?? nwsVal(p.seaLevelPressure),
    visibilityMi: visM == null ? null : visM / 1609.344,
    // The NWS has given this in metres and, since late 2026, in millimetres: go by the unit it names.
    _rain: rainM == null ? 0 : rainM / (/:mm$/.test(p.precipitationLastHour.unitCode ?? "") ? 25.4 : 0.0254),
    condition: p.textDescription || "",
  };
}

const metar = {
  /** A past day from Iowa State's ASOS archive, through the site's backend (the NWS keeps a week). */
  day(st, date) {
    return dayFrom(this, st, date, async () => {
      const d = await getJSON(`${HOURLY}?station=${encodeURIComponent(st.id)}&date=${date}`);
      const pts = (d?.points ?? []).filter((p) => ymd(p.t, st.tz) === date).sort((a, b) => a.t - b.t);
      for (const p of pts) p.feelsF ??= feelsLike(p.tempF, p.humidity, p.windMph);
      runningTotal(pts, st.tz, "rainHourIn");
      return pts;
    });
  },
  async meta(id) {
    const d = await getJSON(`${NWS}/stations/${id}`);
    const [lon, lat] = d.geometry.coordinates;
    return { name: tidyAirportName(d.properties.name), lat, lon, tz: d.properties.timeZone };
  },

  series(st, days) {
    return cached(`metar:${st.id}:${days}`, 4 * 60e3, async () => {
      const start = new Date(Date.now() - days * 86400e3 - 3 * 3600e3);
      let url = `${NWS}/stations/${st.id}/observations?start=${start.toISOString().slice(0, 19)}Z`;
      const feats = [];
      for (let page = 0; page < 5 && url; page++) {
        const d = await getJSON(url, { headers: { Accept: "application/geo+json" } });
        const f = d?.features ?? [];
        feats.push(...f);
        const oldest = f.length ? Date.parse(f[f.length - 1].properties.timestamp) : 0;
        url = f.length >= 400 && oldest > start.getTime() ? d.pagination?.next : null;
      }
      const pts = feats.map((f) => nwsPoint(f.properties))
        .filter((p) => Number.isFinite(p.t))
        .sort((a, b) => a.t - b.t);
      // The 5-minute reports often leave wind and humidity out. Carry the last ones forward
      // (for up to an hour) so feels-like doesn't drop back to the bare temperature on those.
      let wind = null, rh = null, at = 0;
      for (const p of pts) {
        if (p.windMph != null || p.humidity != null) { wind = p.windMph ?? wind; rh = p.humidity ?? rh; at = p.t; }
        const fresh = p.t - at <= 3600e3;
        p.feelsF = feelsLike(p.tempF, p.humidity ?? (fresh ? rh : null), p.windMph ?? (fresh ? wind : null));
      }
      // An hour's rain is reported on the routine report and repeated, partly, on specials;
      // the largest figure in each hour is the hour's rain.
      const hourly = new Map();
      for (const p of pts) {
        const h = Math.floor(p.t / 3600e3);
        hourly.set(h, Math.max(hourly.get(h) ?? 0, p._rain));
      }
      let lastHour = null;
      for (const p of pts) {
        const h = Math.floor(p.t / 3600e3);
        p._amt = h !== lastHour ? hourly.get(h) : 0;
        lastHour = h;
        delete p._rain;
      }
      runningTotal(pts, st.tz, "_amt");
      const cutoff = Date.now() - days * 86400e3;
      return pts.filter((p) => p.t >= cutoff - 3600e3);
    });
  },

  async current(st) {
    const pts = await this.series(st, 1);
    const withTemp = pts.filter((p) => p.tempF != null);
    return withTemp[withTemp.length - 1] || pts[pts.length - 1] || null;
  },

  daily(st, days) {
    return cached(`metar-daily:${st.id}:${days}`, 30 * 60e3, async () => {
      const end = new Date();
      const start = new Date(end.getTime() - (days - 1) * 86400e3);
      const d = await getJSON("https://data.rcc-acis.org/StnData", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sid: st.id, sdate: ymd(start, st.tz), edate: ymd(end, st.tz),
          elems: [{ name: "maxt" }, { name: "mint" }, { name: "avgt" }, { name: "pcpn" }] }),
      }).catch(() => null);
      const rows = (d?.data ?? []).map(([date, hi, lo, avg, p]) => ({
        date, highF: num(hi), lowF: num(lo), avgF: num(avg), precipIn: num(p),
      })).filter((r) => r.highF != null || r.lowF != null);
      // The archive runs a day or so behind, and has no gusts or humidity; the last week of
      // readings fills both in.
      const recent = dailyFromSeries(await this.series(st, 7).catch(() => []), st.tz);
      const byDate = new Map(rows.map((r) => [r.date, r]));
      for (const r of recent) {
        const have = byDate.get(r.date);
        if (have) Object.assign(have, { gustMph: r.gustMph, humidity: r.humidity, pressureInHg: r.pressureInHg });
        else if (r.date >= ymd(start, st.tz)) byDate.set(r.date, r);
      }
      return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    });
  },

  /** Record high and low for a calendar day over the station's whole archive. */
  records(st, date) {
    return cached(`metar-rec:${st.id}:${date}`, 6 * 3600e3, async () => {
      const md = date.slice(5);
      const elem = (name) => ({ name, interval: [1, 0, 0], duration: 1,
        smry: [{ reduce: "max", add: "date" }, { reduce: "min", add: "date" }, "mean"], smry_only: 1 });
      const [sum, recent] = await Promise.all([
        getJSON("https://data.rcc-acis.org/StnData", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sid: st.id, sdate: `1850-${md}`, edate: date, elems: [elem("maxt"), elem("mint")], meta: ["valid_daterange"] }),
        }),
        getJSON("https://data.rcc-acis.org/StnData", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sid: st.id, sdate: `${+date.slice(0, 4) - 3}-${md}`, edate: date,
            elems: [{ name: "maxt", interval: [1, 0, 0], duration: 1 }, { name: "mint", interval: [1, 0, 0], duration: 1 }] }),
        }),
      ]);
      if (!sum?.smry) return null;
      const [[hiMax, , hiMean], [, loMin, loMean]] = sum.smry;
      const first = sum.meta?.valid_daterange?.[0]?.[0];
      return {
        years: first ? new Date().getFullYear() - +first.slice(0, 4) : null,
        high: { v: num(hiMax[0]), year: hiMax[1]?.slice(0, 4) },
        low: { v: num(loMin[0]), year: loMin[1]?.slice(0, 4) },
        avgHigh: num(hiMean), avgLow: num(loMean),
        // Free shows the last three years for this day, as the app does.
        recent: (recent?.data ?? []).map(([d, h, l]) => ({ year: d.slice(0, 4), highF: num(h), lowF: num(l) }))
          .filter((r) => r.year < date.slice(0, 4) && (r.highF != null || r.lowF != null)).reverse().slice(0, 3),
      };
    });
  },

  metrics: ["temperature", "feelsLike", "humidity", "dewPoint", "wind", "windGust", "pressure", "precipitation", "visibility"],
};

function tidyAirportName(n = "") {
  // "Chicago, Chicago-O'Hare International Airport" → "Chicago-O'Hare International Airport"
  const parts = n.split(", ");
  return parts.length > 1 && parts[1].toLowerCase().includes(parts[0].toLowerCase()) ? parts.slice(1).join(", ") : n;
}

// ───────────────────────── Tide gauges (NOAA CO-OPS) ─────────────────────────

const COOPS = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";
const HOURLY = "https://xpgs1i3dg2.execute-api.us-east-1.amazonaws.com/prod/public/hourly";

/** "YYYY-MM-DD" shifted by whole days. */
const shift = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 86400e3).toISOString().slice(0, 10);
const daysAgo = (date) => (Date.now() - Date.parse(date + "T12:00:00Z")) / 86400e3;

/**
 * One local day's readings. The last week comes from the recent series already loaded;
 * older days are fetched on their own and kept on this device, since a past day is final.
 */
async function dayFrom(src, st, date, older) {
  if (daysAgo(date) < 6) return (await src.series(st, 7)).filter((p) => ymd(p.t, st.tz) === date);
  const k = `day:${st.type}:${st.id}:${date}`;
  const hit = diskGet(k);
  if (hit) return hit;
  const pts = (await older()).filter((p) => ymd(p.t, st.tz) === date).sort((a, b) => a.t - b.t);
  if (pts.length && daysAgo(date) > 2) diskSet(k, pts);
  return pts;
}

function coops(id, product, extra) {
  const datum = product === "water_level" || product === "hourly_height" ? "&datum=MLLW" : "";
  return `${COOPS}?station=${id}&product=${product}&units=english&time_zone=gmt&format=json&application=backyard_weather${datum}&${extra}`;
}

async function coopsSeries(id, hours, window) {
  const hourly = hours > 72 ? "&interval=h" : "";
  // `window` ("begin_date=…&end_date=…") asks for set dates instead of the latest hours.
  const get = (p, h = hourly, range = hours) => getJSON(coops(id, p, window ?? `range=${range}${h}`)).then((d) => d?.data ?? []).catch(() => []);
  // Six-minute water levels come at most 31 days at a time; further back, NOAA's hourly
  // heights cover the rest, and the recent six-minute readings are laid over them.
  const long = hours > 744;
  const [wlOld, wlNew, wt, at, wind, pr] = await Promise.all([
    long ? get("hourly_height", "") : Promise.resolve([]), get("water_level", "", long ? 744 : hours),
    get("water_temperature"), get("air_temperature"), get("wind"), get("air_pressure"),
  ]);
  const wl = [...wlOld, ...wlNew];
  const by = new Map();
  const at6 = (t) => Math.round(Date.parse(t.replace(" ", "T") + ":00Z") / 360e3) * 360e3;
  const put = (rows, f) => rows.forEach((r) => {
    const t = at6(r.t);
    if (!by.has(t)) by.set(t, { t });
    f(by.get(t), r);
  });
  put(wl, (p, r) => (p.waterLevelFt = num(r.v)));
  put(wt, (p, r) => (p.waterTempF = num(r.v)));
  put(at, (p, r) => { p.tempF = num(r.v); p.feelsF = p.tempF; });
  put(wind, (p, r) => { p.windMph = num(r.s) == null ? null : num(r.s) * 1.15078; p.gustMph = num(r.g) == null ? null : num(r.g) * 1.15078; p.windDir = num(r.d); });
  put(pr, (p, r) => (p.pressureInHg = num(r.v) == null ? null : num(r.v) / 33.8639));
  return [...by.values()].sort((a, b) => a.t - b.t);
}

const noaa = {
  async meta(id) {
    const d = await getJSON(`https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/${id}.json`);
    const s = d.stations[0];
    return { name: s.name + (s.state ? `, ${s.state}` : ""), lat: s.lat, lon: s.lng, tz: await tzFor(s.lat, s.lng) };
  },
  series(st, days) { return cached(`noaa:${st.id}:${days}`, 4 * 60e3, () => coopsSeries(st.id, days * 24)); },
  day(st, date) {
    const ymd8 = (d) => d.replaceAll("-", "");
    return dayFrom(this, st, date, () => coopsSeries(st.id, 48, `begin_date=${ymd8(shift(date, -1))}&end_date=${ymd8(shift(date, 1))}`));
  },
  async current(st) {
    const pts = await this.series(st, 1);
    // Each sensor reports on its own schedule; the latest value of each makes "now".
    const cur = { t: 0 };
    for (const p of pts) for (const [k, v] of Object.entries(p)) if (v != null) cur[k] = v;
    return pts.length ? cur : null;
  },
  daily(st, days) {
    return cached(`noaa-daily:${st.id}:${days}`, 30 * 60e3, async () => dailyFromSeries(await coopsSeries(st.id, days * 24), st.tz));
  },
  records: async () => null,
  metrics: ["waterLevel", "waterTemp", "temperature", "wind", "windGust", "pressure"],
};

// ───────────────────────── Personal stations (Weather Underground) ─────────────────────────

const WU = "https://api.weather.com/v2/pws";

export class NeedsKeyError extends Error {}

function wu(path, id, extra = "") {
  if (!settings.wuKey) throw new NeedsKeyError("Add your Weather Underground API key in Settings to load this station.");
  return `${WU}/${path}?stationId=${encodeURIComponent(id)}&format=json&units=e&numericPrecision=decimal&apiKey=${encodeURIComponent(settings.wuKey)}${extra}`;
}

async function wuGet(path, id, extra) {
  try {
    return await getJSON(wu(path, id, extra));
  } catch (e) {
    if (e.status === 401) throw new NeedsKeyError("Weather Underground didn't accept the API key. Check it in Settings.");
    throw e;
  }
}

function wuCurrentPoint(o) {
  const i = o.imperial || {};
  const tempF = num(i.temp);
  const feels = tempF == null ? null : tempF >= 80 ? num(i.heatIndex) : tempF <= 50 ? num(i.windChill) : tempF;
  return {
    t: Date.parse(o.obsTimeUtc), tempF, feelsF: feels ?? tempF, humidity: num(o.humidity), dewF: num(i.dewpt),
    windMph: num(i.windSpeed), windDir: num(o.winddir), gustMph: num(i.windGust), pressureInHg: num(i.pressure),
    precipIn: num(i.precipTotal), uv: num(o.uv), solar: num(o.solarRadiation), condition: "",
  };
}

function wuHistPoint(o) {
  const i = o.imperial || {};
  const tempF = num(i.tempAvg);
  const feels = tempF == null ? null : tempF >= 80 ? num(i.heatindexAvg) : tempF <= 50 ? num(i.windchillAvg) : tempF;
  return {
    t: Date.parse(o.obsTimeUtc), tempF, feelsF: feels ?? tempF, humidity: num(o.humidityAvg), dewF: num(i.dewptAvg),
    windMph: num(i.windspeedAvg), windDir: num(o.winddirAvg), gustMph: num(i.windgustHigh), pressureInHg: num(i.pressureMax),
    precipIn: num(i.precipTotal), uv: num(o.uvHigh), solar: num(o.solarRadiationHigh),
  };
}

function wuDaily(o) {
  const i = o.imperial || {};
  return {
    date: (o.obsTimeLocal || "").slice(0, 10), highF: num(i.tempHigh), lowF: num(i.tempLow), avgF: num(i.tempAvg),
    precipIn: num(i.precipTotal), gustMph: num(i.windgustHigh), humidity: num(o.humidityAvg), pressureInHg: num(i.pressureMax),
  };
}

const pws = {
  async meta(id) {
    const d = await wuGet("observations/current", id);
    const o = d?.observations?.[0];
    if (!o) throw new Error("That station isn't reporting right now.");
    return { name: o.neighborhood || id, lat: o.lat, lon: o.lon, tz: await tzFor(o.lat, o.lon) };
  },
  async current(st) {
    return cached(`pws-cur:${st.id}`, 60e3, async () => {
      const d = await wuGet("observations/current", st.id);
      const o = d?.observations?.[0];
      return o ? wuCurrentPoint(o) : null;
    });
  },
  series(st, days) {
    return cached(`pws:${st.id}:${days}`, 4 * 60e3, async () => {
      const d = await wuGet(days <= 1 ? "observations/all/1day" : "observations/hourly/7day", st.id);
      return (d?.observations ?? []).map(wuHistPoint).filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
    });
  },
  day(st, date) {
    return dayFrom(this, st, date, async () => {
      const d = await wuGet("history/all", st.id, `&date=${date.replaceAll("-", "")}`);
      return (d?.observations ?? []).map(wuHistPoint).filter((p) => Number.isFinite(p.t));
    });
  },
  daily(st, days) {
    return cached(`pws-daily:${st.id}:${days}`, 30 * 60e3, async () => {
      const recent = (await wuGet("dailysummary/7day", st.id))?.summaries ?? [];
      const byDate = new Map(recent.map(wuDaily).map((r) => [r.date, r]));
      // Older days one request each, kept on this device once fetched: a finished day
      // doesn't change.
      const today = ymd(Date.now(), st.tz);
      const want = [];
      for (let i = 0; i < days; i++) {
        const date = ymd(Date.now() - i * 86400e3, st.tz);
        if (!byDate.has(date) && date !== today) want.push(date);
      }
      await Promise.all(want.map(async (date) => {
        const k = `wu:${st.id}:${date}`;
        let row = diskGet(k);
        if (!row) {
          const d = await wuGet("history/daily", st.id, `&date=${date.replaceAll("-", "")}`).catch(() => null);
          const o = d?.observations?.[0];
          row = o ? wuDaily(o) : { date, empty: true };
          if (row.date !== date) row.date = date;
          diskSet(k, row);
        }
        if (!row.empty) byDate.set(date, row);
      }));
      return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-days);
    });
  },
  records: async () => null,
  metrics: ["temperature", "feelsLike", "humidity", "dewPoint", "wind", "windGust", "pressure", "precipitation", "uv", "solar"],
};

// ───────────────────────── Shared ─────────────────────────

export const SOURCES = { metar, noaa, pws };
export const TYPE_LABEL = { metar: "METAR", noaa: "NOAA", pws: "PWS" };

/** IANA time zone for a place: NWS knows it for the US; elsewhere, this browser's own. */
export async function tzFor(lat, lon) {
  try {
    const d = await getJSON(`${NWS}/points/${(+lat).toFixed(4)},${(+lon).toFixed(4)}`);
    return d?.properties?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
}

/** Metrics this station has actually reported in the last day. */
export function presentMetrics(st, points, METRICS) {
  return SOURCES[st.type].metrics.filter((m) => points.some((p) => p[METRICS[m].key] != null));
}

// ───────────────────────── Finding stations ─────────────────────────

export async function geocode(q) {
  const d = await getJSON(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=en`);
  return (d?.features ?? []).map((f) => {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    return { name: [p.name, p.state, p.countrycode === "US" ? null : p.country].filter(Boolean).join(", "), lat, lon };
  });
}

const km = (a, b, c, d) => {
  const r = Math.PI / 180;
  const x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

const gaugeLists = new Map();
/** NOAA's gauges of one kind (waterlevels, met, watertemp), positions only. */
export function gaugeList(kind = "waterlevels") {
  if (!gaugeLists.has(kind)) {
    // NOAA's lists run ~800 KB and hardly change: keep the positions in this browser for a week.
    const kept = diskGet(`gauges:${kind}`);
    if (kept && Date.now() - kept.at < 7 * 86400e3 && Array.isArray(kept.list)) {
      gaugeLists.set(kind, Promise.resolve(kept.list.map(([id, name, lat, lon]) => ({ type: "noaa", id, name, lat, lon }))));
    } else {
      gaugeLists.set(kind, getJSON(`https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=${kind}`)
        .then((d) => {
          const list = d.stations.map((s) => ({ type: "noaa", id: s.id, name: s.name + (s.state ? `, ${s.state}` : ""), lat: s.lat, lon: s.lng }));
          diskSet(`gauges:${kind}`, { at: Date.now(), list: list.map((g) => [g.id, g.name, g.lat, g.lon]) });
          return list;
        })
        .catch((e) => { gaugeLists.delete(kind); throw e; }));
    }
  }
  return gaugeLists.get(kind);
}
export function tideStations() { return gaugeList("waterlevels"); }

const latest = new Map();
/** A gauge's newest reading of one product, for the map's labels: { v, dir } in the app's units, or null. */
export function coopsLatest(id, product) {
  const k = `${id}:${product}`, hit = latest.get(k);
  if (hit && Date.now() - hit.at < 6 * 60e3) return hit.p;
  const p = getJSON(coops(id, product, "date=latest")).then((d) => {
    const r = d?.data?.[0];
    if (!r || Date.now() - Date.parse(r.t.replace(" ", "T") + ":00Z") > 3 * 3600e3) return null;
    if (product === "wind") return num(r.s) == null ? null : { v: num(r.s) * 1.15078, dir: num(r.d) };
    const v = num(r.v);
    if (v == null) return null;
    return { v: product === "air_pressure" ? v / 33.8639 : v };
  }).catch(() => null);
  latest.set(k, { at: Date.now(), p });
  return p;
}

/** Airports and tide gauges near a place, nearest first, with type badges, like the app's picker. */
export async function stationsNear(lat, lon) {
  const [air, tides] = await Promise.all([
    getJSON(`${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}/stations`).then((d) => (d?.features ?? [])
      .filter((f) => /^[A-Z]{4}$/.test(f.properties.stationIdentifier))
      .map((f) => ({ type: "metar", id: f.properties.stationIdentifier, name: tidyAirportName(f.properties.name),
        lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], tz: f.properties.timeZone }))).catch(() => []),
    tideStations().catch(() => []),
  ]);
  const all = [...air.slice(0, 15), ...tides];
  return all.map((s) => ({ ...s, km: km(lat, lon, s.lat, s.lon) }))
    .filter((s) => s.km < 160).sort((a, b) => a.km - b.km).slice(0, 20);
}

/** Resolve name, position and time zone for a station the user is adding. */
export async function resolve(type, id) {
  const meta = await SOURCES[type].meta(id);
  return { type, id: String(id).toUpperCase(), ...meta };
}

// ───────── Iowa State's mesonet: road-weather, river, co-op and state-network stations ─────────
// Fills the map in between airports. Currents come a state at a time; the map asks only for
// the states in view.
const IEM = "https://mesonet.agron.iastate.edu/api/1";
const MESONET = "https://xpgs1i3dg2.execute-api.us-east-1.amazonaws.com/prod/public/mesonet";
const KT = 1.15078;
const titled = (s = "") => s.trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\s+@\s+/g, " @ ");
const NETWORK = [[/_RWIS$/, "Road weather"], [/_DCP$/, "River & lake gauge"], [/_COOP$/, "Co-op observer"], [/_ASOS$/, "Airport"],
  [/^USCRN$/, "Climate reference"], [/^SCAN$/, "Soil climate"], [/MESONET|_SM$|ISUSM/, "State mesonet"]];
export const networkName = (n = "") => NETWORK.find(([re]) => re.test(n))?.[1] ?? "Mesonet";

// River and lake gauges (DCP) name their history by SHEF code instead: TAIRZZ air temperature (°F),
// USIRZZ wind (mph), UDIRZZ direction, UGIRZZ gust, XRIRZZ humidity, TDIRZZ dew point, PAIRZZ pressure.
const shef = (o, re) => { for (const k in o) if (re.test(k) && num(o[k]) != null) return num(o[k]); return null; };

function iemPoint(o) {
  const n = (k) => num(o[k]);
  const tempF = n("tmpf") ?? shef(o, /^TA[A-Z]/), sknt = n("sknt"), gust = n("gust");
  const pres = n("pres") ?? shef(o, /^PA[A-Z]/);
  const alt = n("alti") ?? (n("mslp") != null ? n("mslp") / 33.8639 : pres > 25 && pres < 32 ? pres : null);
  return {
    tempF, dewF: n("dwpf") ?? shef(o, /^TD[A-Z]/), humidity: n("relh") ?? shef(o, /^XR[A-Z]/), feelsF: n("feel") ?? tempF,
    windMph: sknt != null ? sknt * KT : shef(o, /^US[A-Z]/), gustMph: gust != null ? gust * KT : shef(o, /^U[GP][A-Z]/),
    windDir: n("drct") ?? shef(o, /^UD[A-Z]/), pressureInHg: alt, visibilityMi: n("vsby"),
  };
}

/** One state's stations that have reported in the last two hours, with their latest readings. */
export function iemCurrents(state) {
  return cached(`iem:${state}`, 5 * 60e3, async () => {
    // Through our backend, which trims a state's ~700 KB to the fresh stations; straight from
    // Iowa State if that doesn't answer.
    const d = await getJSON(`${MESONET}?state=${state}`, { signal: AbortSignal.timeout(5000) })
      .catch(() => getJSON(`${IEM}/currents.json?state=${state}`));
    const cutoff = Date.now() - 2 * 3600e3;
    return (d?.data ?? [])
      .filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lon) && Date.parse(o.utc_valid) >= cutoff)
      .map((o) => ({ type: "iem", id: o.station, network: o.network, name: titled(o.name) || o.station, lat: o.lat, lon: o.lon, ...iemPoint(o) }));
  });
}

/** A mesonet station's last day of readings, for the map card's chart. */
export function iemSeries(st) {
  return cached(`iem-series:${st.network}:${st.id}`, 4 * 60e3, async () => {
    const now = Date.now();
    const dates = [...new Set([ymd(now - 86400e3, st.tz), ymd(now, st.tz), ymd(now + 86400e3, st.tz)])];
    const days = await Promise.all(dates.map((date) => getJSON(`${IEM}/obhistory.json?station=${encodeURIComponent(st.id)}&network=${encodeURIComponent(st.network)}&date=${date}`).catch(() => null)));
    return days.flatMap((d) => d?.data ?? [])
      .map((o) => ({ t: Date.parse(o.utc_valid), ...iemPoint(o) }))
      .filter((p) => Number.isFinite(p.t) && p.t >= now - 26 * 3600e3)
      .sort((a, b) => a.t - b.t);
  });
}

// Rough bounds of each state, [south, west, north, east], to pick the states in view.
export const STATE_BOUNDS = {
  AL: [30.1, -88.5, 35, -84.9], AK: [51.2, -180, 71.5, -129.9], AZ: [31.3, -114.9, 37, -109], AR: [33, -94.7, 36.5, -89.6],
  CA: [32.5, -124.5, 42, -114.1], CO: [36.9, -109.1, 41, -102], CT: [40.9, -73.8, 42.1, -71.8], DE: [38.4, -75.8, 39.9, -75],
  DC: [38.8, -77.2, 39, -76.9], FL: [24.4, -87.7, 31, -80], GA: [30.3, -85.7, 35, -80.8], HI: [18.9, -160.3, 22.3, -154.8],
  ID: [42, -117.3, 49, -111], IL: [36.9, -91.6, 42.6, -87], IN: [37.7, -88.1, 41.8, -84.8], IA: [40.3, -96.7, 43.6, -90.1],
  KS: [36.9, -102.1, 40, -94.6], KY: [36.4, -89.6, 39.2, -81.9], LA: [28.9, -94.1, 33, -88.8], ME: [43, -71.1, 47.5, -66.9],
  MD: [37.9, -79.5, 39.8, -75], MA: [41.2, -73.5, 42.9, -69.9], MI: [41.7, -90.5, 48.3, -82.1], MN: [43.5, -97.3, 49.4, -89.5],
  MS: [30.1, -91.7, 35, -88.1], MO: [35.9, -95.8, 40.6, -89.1], MT: [44.3, -116.1, 49, -104], NE: [40, -104.1, 43, -95.3],
  NV: [35, -120, 42, -114], NH: [42.7, -72.6, 45.3, -70.6], NJ: [38.9, -75.6, 41.4, -73.9], NM: [31.3, -109.1, 37, -103],
  NY: [40.5, -79.8, 45, -71.8], NC: [33.8, -84.3, 36.6, -75.4], ND: [45.9, -104.1, 49, -96.5], OH: [38.4, -84.8, 42.3, -80.5],
  OK: [33.6, -103, 37, -94.4], OR: [41.9, -124.6, 46.3, -116.5], PA: [39.7, -80.5, 42.3, -74.7], RI: [41.1, -71.9, 42, -71.1],
  SC: [32, -83.4, 35.2, -78.5], SD: [42.5, -104.1, 45.9, -96.4], TN: [35, -90.3, 36.7, -81.6], TX: [25.8, -106.7, 36.5, -93.5],
  UT: [37, -114.1, 42, -109], VT: [42.7, -73.4, 45, -71.5], VA: [36.5, -83.7, 39.5, -75.2], WA: [45.5, -124.8, 49, -116.9],
  WV: [37.2, -82.6, 40.6, -77.7], WI: [42.5, -92.9, 47.1, -86.8], WY: [41, -111.1, 45, -104.1], PR: [17.9, -67.3, 18.5, -65.2],
};
