// Settings: stations, units, time, colour theme, the Weather Underground key, and about.

import { settings, save, SITE } from "../store.js";
import { PRESETS, scaleGradient } from "../colors.js";
import { TYPE_LABEL, clearCache } from "../sources.js";
import { esc, openStations, openAddStation } from "../ui.js";
import { SMALL } from "../icons.js";

const APP_STORE = "https://apps.apple.com/us/app/backyard-weather-pws/id6759879178";

function seg(name, value, options) {
  return `<div class="seg small" data-setting="${name}">${options.map(([v, l]) => `<button class="${value === v ? "on" : ""}" data-v="${v}">${l}</button>`).join("")}</div>`;
}

export function render(root) {
  const u = settings.units;
  root.innerHTML = `
    <h1 class="page-title">Settings</h1>

    <section class="group"><h3>Stations</h3>
      <div class="card list">${settings.stations.map((s) => `
        <div class="list-row static"><span class="badge ${s.type}">${TYPE_LABEL[s.type]}</span>
          <span class="row-text"><b>${esc(s.name)}</b><small>${esc(s.id)}</small></span></div>`).join("") || `<p class="muted pad">No stations yet.</p>`}
        <div class="row-actions"><button class="link-btn" data-manage>Manage</button><button class="link-btn" data-add>${SMALL.plus} Add Station</button></div>
      </div>
    </section>

    <section class="group"><h3>Units</h3>
      <div class="card form">
        <div class="frow"><span>Temperature</span>${seg("temp", u.temp, [["F", "°F"], ["C", "°C"]])}</div>
        <div class="frow"><span>Wind</span>${seg("speed", u.speed, [["mph", "mph"], ["kmh", "km/h"], ["kn", "kn"], ["ms", "m/s"]])}</div>
        <div class="frow"><span>Pressure</span>${seg("pressure", u.pressure, [["inHg", "inHg"], ["hPa", "hPa"]])}</div>
        <div class="frow"><span>Rain</span>${seg("precip", u.precip, [["in", "in"], ["mm", "mm"]])}</div>
        <div class="frow"><span>Distance</span>${seg("distance", u.distance, [["mi", "mi"], ["km", "km"]])}</div>
        <div class="frow"><span>Time</span>${seg("clock", settings.clock, [["12", "12-hour"], ["24", "24-hour"]])}</div>
      </div>
    </section>

    <section class="group"><h3>Colour Theme</h3>
      <div class="card list">${PRESETS.map((p) => `
        <button class="list-row" data-preset="${p.id}">
          <span class="row-text"><b>${p.name}</b><small>${p.note}</small></span>
          <span class="swatch" style="background:${scaleGradient("temperature", p.id)}"></span>
          ${settings.preset === p.id ? `<span class="tick">${SMALL.check}</span>` : `<span class="tick"></span>`}
        </button>`).join("")}</div>
    </section>

    <section class="group"><h3>Weather Underground</h3>
      <div class="card form">
        <label class="stack-label">API key<input id="wu-key" value="${esc(settings.wuKey)}" placeholder="Needed for PWS stations" autocomplete="off" spellcheck="false" /></label>
        <p class="muted small">Kept in this browser only and sent only to Weather Underground. Airport and tide stations don't need a key.</p>
      </div>
    </section>

    <section class="group"><h3>Forecast</h3>
      <div class="card form"><div class="frow"><span>Source</span><span class="muted">National Weather Service</span></div>
      <p class="muted small">The iOS app also offers Apple Weather.</p></div>
    </section>

    <section class="group"><h3>About</h3>
      <div class="card list">
        <a class="list-row" href="${APP_STORE}"><span class="row-text"><b>Backyard Weather for iPhone</b><small>Widgets, Apple Watch, alerts and your station's full history</small></span>${SMALL.chevron}</a>
        <a class="list-row" href="${SITE}support.html"><span class="row-text"><b>Help &amp; Support</b><small>Questions, and how to reach us</small></span>${SMALL.chevron}</a>
        <a class="list-row" href="${SITE}weather/"><span class="row-text"><b>2026, city by city</b><small>A year of NOAA records for 12 cities</small></span>${SMALL.chevron}</a>
        <a class="list-row" href="${SITE}privacy.html"><span class="row-text"><b>Privacy</b></span>${SMALL.chevron}</a>
      </div>
      <p class="muted small pad">Data: National Weather Service, NOAA (ACIS and Tides &amp; Currents) and Weather Underground.
      Your stations and settings stay in this browser.</p>
      <button class="link-btn danger" data-reset>Reset this browser's stations and settings</button>
    </section>`;

  root.querySelectorAll("[data-setting]").forEach((g) => g.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    const k = g.dataset.setting;
    if (k === "clock") settings.clock = b.dataset.v; else settings.units[k] = b.dataset.v;
    save();
  })));
  root.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => { settings.preset = b.dataset.preset; save(); }));
  root.querySelector("[data-manage]").addEventListener("click", openStations);
  root.querySelector("[data-add]").addEventListener("click", openAddStation);
  const key = root.querySelector("#wu-key");
  key.addEventListener("change", () => { settings.wuKey = key.value.trim(); clearCache(); save(); });
  root.querySelector("[data-reset]").addEventListener("click", (e) => {
    if (e.target.dataset.armed) {
      Object.keys(localStorage).filter((k) => k.startsWith("bw.")).forEach((k) => localStorage.removeItem(k));
      location.reload();
    } else { e.target.dataset.armed = "1"; e.target.textContent = "Tap again to reset"; }
  });
}
