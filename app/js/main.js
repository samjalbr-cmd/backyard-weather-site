// The shell: tab bar, routing by hash, redraw on settings change and every five minutes.

import { settings, onChange, activeStation, addStation, SITE } from "./store.js";
import { resolve } from "./sources.js";
import { TAB, SMALL } from "./icons.js";
import { esc, openAddStation, loading } from "./ui.js";
import * as current from "./views/current.js";
import * as forecast from "./views/forecast.js";
import * as historyView from "./views/history.js";
import * as mapView from "./views/map.js";
import * as settingsView from "./views/settings.js";

const TABS = [
  ["current", "Current", current],
  ["forecast", "Forecast", forecast],
  ["history", "History", historyView],
  ["map", "Map", mapView],
  ["settings", "Settings", settingsView],
];

const view = document.getElementById("view");
const bar = document.getElementById("tabbar");
bar.innerHTML = TABS.map(([id, name]) => `<a href="#/${id}" data-tab="${id}">${TAB[id]}<span>${name}</span></a>`).join("");

let renderId = 0;
let shown = null;

function route() { return (location.hash.match(/^#\/(\w+)/)?.[1]) || "current"; }

function draw() {
  const tab = TABS.find(([id]) => id === route()) ?? TABS[0];
  const [id, name, mod] = tab;
  if (shown === "map" && id !== "map") mapView.teardown();
  shown = id;
  document.title = `${name} · Backyard Weather`;
  bar.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.dataset.tab === id));
  view.className = `view v-${id}`;
  const mine = ++renderId;
  const isCurrent = () => mine === renderId;
  const st = activeStation();
  if (!st && id !== "settings" && id !== "map") return welcome();
  view.scrollTop = 0;
  mod.render(view, st, isCurrent);
}

const APP_STORE = "https://apps.apple.com/us/app/backyard-weather-pws/id6759879178";

const SAMPLES = [
  ["metar", "KORD", "Chicago O'Hare"],
  ["metar", "KATL", "Atlanta Hartsfield-Jackson"],
  ["noaa", "9414290", "San Francisco tide gauge"],
];

function welcome() {
  view.innerHTML = `<div class="welcome">
    <img src="${SITE}assets/icon-180.png" alt="" width="84" height="84" />
    <h1>Backyard Weather</h1>
    <p class="muted">Live conditions, charts and a month of history from any US airport, NOAA tide gauge, or
    your own weather station.</p>
    <button class="btn wide" data-add>${SMALL.plus} Add a Station</button>
    <p class="muted small">or try one</p>
    <div class="list card">${SAMPLES.map(([t, id, n]) => `<button class="list-row" data-sample="${t}:${id}"><span class="row-text"><b>${esc(n)}</b><small>${id}</small></span>${SMALL.chevron}</button>`).join("")}</div>
    <p class="muted small">Also on <a href="${APP_STORE}">iPhone and Apple Watch</a> · <a href="${SITE}support.html">Help &amp; Support</a></p>
  </div>`;
  view.querySelector("[data-add]").addEventListener("click", openAddStation);
  view.querySelectorAll("[data-sample]").forEach((b) => b.addEventListener("click", async () => {
    const [t, id] = b.dataset.sample.split(":");
    b.innerHTML = loading("Adding…");
    try { addStation(await resolve(t, id)); } catch { b.innerHTML = `<span class="error-text">Couldn't reach ${id}. Try again.</span>`; }
  }));
}

window.addEventListener("hashchange", draw);
// Settings changes redraw everything except the map, which keeps its place.
onChange(() => { if (route() !== "map") draw(); });
// Fresh readings every five minutes while the page is open and visible.
setInterval(() => { if (!document.hidden && ["current", "forecast"].includes(route()) && !document.querySelector(".sheet-wrap")) draw(); }, 5 * 60e3);

// ?station=KORD (or noaa:9414290, pws:ID) opens straight to a station, adding it if new.
const want = new URLSearchParams(location.search).get("station");
if (want) {
  const [t, id] = want.includes(":") ? want.split(":") : [/^\d{7}$/.test(want) ? "noaa" : "metar", want];
  const key = `${t}:${id.toUpperCase()}`;
  if (settings.stations.some((s) => s.key === key)) { settings.activeKey = key; draw(); }
  // Adding saves, and saving redraws every tab but the map; the map has to be asked.
  else resolve(t, id).then((st) => { addStation(st); if (route() === "map") draw(); }).catch(draw);
  window.history.replaceState(null, "", location.pathname + location.hash);
} else draw();
