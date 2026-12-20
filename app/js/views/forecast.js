// Forecast tab: the next two days hour by hour, sunrise and sunset, and the days ahead.
// The app's default source is Apple Weather, which a web page can't call without a server key;
// the web version uses the National Weather Service, the app's other source.

import { forecast, sunTimes } from "../sources.js";
import { colorFor } from "../colors.js";
import { deg, temp, hour, time, day } from "../units.js";
import { wxIcon, SMALL } from "../icons.js";
import { esc, stationRow, updatedCaption, wireStationRow, errorCard, loading } from "../ui.js";

export async function render(root, st, isCurrent) {
  root.innerHTML = stationRow(st) + loading("Loading forecast…");
  wireStationRow(root);
  let fc;
  try { fc = await forecast(st); } catch (e) {
    if (!isCurrent()) return;
    root.innerHTML = stationRow(st) + errorCard(e);
    wireStationRow(root);
    root.querySelector('[data-action="retry"]')?.addEventListener("click", () => render(root, st, isCurrent));
    return;
  }
  if (!isCurrent()) return;
  const tz = fc.tz || st.tz;
  const sun = sunTimes(st.lat, st.lon);
  const hours = fc.hours.filter((h) => h.t >= Date.now() - 3600e3).slice(0, 48);
  const days = fc.days.filter((d) => d.highF != null || d.lowF != null).slice(0, 7);
  const lo = Math.min(...days.map((d) => d.lowF ?? d.highF)), hi = Math.max(...days.map((d) => d.highF ?? d.lowF));

  root.innerHTML = `
    ${stationRow(st)}
    ${updatedCaption(fc.updated, tz)}
    <div class="card">
      <div class="card-title">NEXT 48 HOURS</div>
      <div class="readout"></div>
      <div class="meteo"></div>
      <div class="hour-strip">${hours.filter((_, i) => i % 3 === 0).slice(0, 16).map((h) => `
        <div><span>${hour(h.t, tz)}</span>${wxIcon(h.short, h.isDay, 26)}<b style="color:${colorFor("temperature", h.tempF)}">${deg(h.tempF)}</b>${h.pop >= 10 ? `<i>${h.pop}%</i>` : "<i></i>"}</div>`).join("")}</div>
    </div>
    <div class="fc-row">
    ${sun ? `<div class="card sun">
      <div>${SMALL.sunrise}<span>Sunrise</span><b>${time(sun.rise, tz)}</b></div>
      <div>${SMALL.sunset}<span>Sunset</span><b>${time(sun.set, tz)}</b></div>
      <div><span>Daylight</span><b>${Math.floor((sun.set - sun.rise) / 3600e3)}h ${Math.round(((sun.set - sun.rise) % 3600e3) / 60e3)}m</b></div>
    </div>` : ""}
    <div class="card days">
      <div class="card-title">NEXT DAYS</div>
      ${days.map((d, i) => {
        const l = d.lowF ?? d.highF, h = d.highF ?? d.lowF;
        const left = ((l - lo) / (hi - lo || 1)) * 100, width = Math.max(4, ((h - l) / (hi - lo || 1)) * 100);
        const grad = `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((k) => colorFor("temperature", l + (h - l) * k)).join(", ")})`;
        return `<div class="day-row">
          <span class="dname">${i === 0 ? "Today" : day(Date.parse(d.date + "T12:00:00Z"), "UTC", { weekday: "short" })}</span>
          ${wxIcon(d.short, true, 26)}
          <span class="dlo" style="color:${colorFor("temperature", d.lowF)}">${d.lowF == null ? "" : deg(d.lowF)}</span>
          <span class="dbar"><span style="left:${left}%;width:${width}%;background:${grad}"></span></span>
          <span class="dhi" style="color:${colorFor("temperature", d.highF)}">${d.highF == null ? "" : deg(d.highF)}</span>
          <span class="dpop">${d.pop >= 10 ? d.pop + "%" : ""}</span>
        </div>`;
      }).join("")}
    </div>
    </div>
    <p class="source muted small">Forecast from the National Weather Service (US only). The iOS app also offers Apple Weather.</p>`;
  wireStationRow(root);
  meteogram(root.querySelector(".meteo"), hours, tz, root.querySelector(".readout"));
}

/** Temperature line over precipitation-chance bars, drag to read, like the app's meteogram. */
function meteogram(el, hours, tz, readout) {
  const draw = () => {
    const W = el.clientWidth || 320, H = 190, padL = 34, padR = 8, padT = 12, padB = 22, popH = 44;
    if (hours.length < 2) { el.innerHTML = ""; return; }
    const temps = hours.map((h) => temp(h.tempF));
    let lo = Math.min(...temps), hi = Math.max(...temps);
    const pad = Math.max(2, (hi - lo) * 0.15);
    lo -= pad; hi += pad;
    const t0 = hours[0].t, t1 = hours[hours.length - 1].t;
    const x = (t) => padL + ((t - t0) / (t1 - t0)) * (W - padL - padR);
    const plotB = H - padB - popH - 6;
    const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (plotB - padT);
    const toF = (v) => (temp(32) === 0 ? (v * 9) / 5 + 32 : v);
    const gid = "mg" + Math.random().toString(36).slice(2, 7);
    const stops = Array.from({ length: 11 }, (_, k) => `<stop offset="${k / 10}" stop-color="${colorFor("temperature", toF(hi - ((hi - lo) * k) / 10))}"/>`).join("");
    const d = hours.map((h, i) => `${i ? "L" : "M"}${x(h.t).toFixed(1)},${y(temps[i]).toFixed(1)}`).join("");
    const bw = Math.max(2, ((W - padL - padR) / hours.length) * 0.7);
    const bars = hours.map((h) => h.pop > 0
      ? `<rect x="${(x(h.t) - bw / 2).toFixed(1)}" y="${(H - padB - (h.pop / 100) * popH).toFixed(1)}" width="${bw.toFixed(1)}" height="${((h.pop / 100) * popH).toFixed(1)}" rx="1.5" fill="#0A84FF" opacity=".75"/>` : "").join("");
    let grid = "";
    const step = [2, 5, 10, 20].find((s) => (hi - lo) / s <= 4) ?? 20;
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      grid += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${padL - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}°</text>`;
    }
    grid += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${H - padB}" y2="${H - padB}"/><text class="ax" x="${padL - 6}" y="${H - padB - popH + 8}" text-anchor="end">100%</text>`;
    hours.forEach((h, i) => {
      const hr = +new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: tz }).format(h.t) % 24;
      if (hr === 0) grid += `<line class="gl dash" x1="${x(h.t)}" x2="${x(h.t)}" y1="${padT}" y2="${H - padB}"/><text class="ax strong" x="${x(h.t) + 3}" y="${padT + 8}">${day(h.t, tz, { weekday: "short" })}</text>`;
      if (hr % 6 === 0 && i > 0 && i < hours.length - 2) grid += `<text class="ax" x="${x(h.t)}" y="${H - 6}" text-anchor="middle">${hour(h.t, tz)}</text>`;
    });
    el.innerHTML = `<svg class="chart" width="${W}" height="${H}"><defs><linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="0" y1="${y(hi)}" x2="0" y2="${y(lo)}">${stops}</linearGradient></defs>
      ${grid}${bars}<path d="${d}" fill="none" stroke="url(#${gid})" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><g class="cursor"></g></svg>`;
    const svg = el.querySelector("svg"), cur = svg.querySelector(".cursor");
    const idle = `<span>Drag on chart to see details</span>`;
    readout.innerHTML = idle;
    const show = (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      const i = Math.max(0, Math.min(hours.length - 1, Math.round(((px - padL) / (W - padL - padR)) * (hours.length - 1))));
      const h = hours[i];
      cur.innerHTML = `<line x1="${x(h.t)}" x2="${x(h.t)}" y1="${padT}" y2="${H - padB}" stroke="rgba(255,255,255,.45)"/><circle cx="${x(h.t)}" cy="${y(temps[i])}" r="5" fill="${colorFor("temperature", h.tempF)}" stroke="#fff" stroke-width="2"/>`;
      readout.innerHTML = `<b style="color:${colorFor("temperature", h.tempF)}">${deg(h.tempF)}</b> ${esc(h.short)} · ${h.pop}% precip · ${Math.round(h.windMph)} mph ${esc(h.windDir)} <span>${day(h.t, tz, { weekday: "short" })} ${hour(h.t, tz)}</span>`;
    };
    svg.addEventListener("pointermove", show);
    svg.addEventListener("pointerdown", (e) => { svg.setPointerCapture(e.pointerId); show(e); });
    svg.addEventListener("pointerleave", () => { cur.innerHTML = ""; readout.innerHTML = idle; });
  };
  draw();
  new ResizeObserver(() => draw()).observe(el);
}
