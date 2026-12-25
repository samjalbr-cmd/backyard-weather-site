// The shell: tab bar, routing by hash, redraw on settings change and every five minutes.

import { settings, onChange, activeStation, addStation, SITE, TIP_JAR } from "./store.js?v=202612242045";
import { resolve } from "./sources.js?v=202612242045";
import { TAB, SMALL } from "./icons.js?v=202612242045";
import { esc, openAddStation, loading, openTipJar } from "./ui.js?v=202612242045";
import * as current from "./views/current.js?v=202612242045";
import * as historyView from "./views/history.js?v=202612242045";
import * as mapView from "./views/map.js?v=202612242045";
import * as settingsView from "./views/settings.js?v=202612242045";
import * as review from "./views/review.js?v=202612242045";

const APP_STORE = "https://apps.apple.com/us/app/backyard-weather-pws/id6759879178";

const TABS = [
  ["current", "Current", current],
  ["history", "History", historyView],
  ["map", "Map", mapView],
  ["review", `${review.reviewYear()} Review`, review],
  ["settings", "Settings", settingsView],
];

const view = document.getElementById("view");
const bar = document.getElementById("tabbar");
bar.innerHTML = TABS.map(([id, name]) => `<a href="#/${id}" data-tab="${id}">${TAB[id]}<span>${name}</span></a>`).join("");

// On wider screens the same tabs sit in a site header, with a footer underneath, instead of
// the phone's floating tab bar. CSS decides which one shows.
const top = document.getElementById("topbar");
top.innerHTML = `<div class="topbar-in">
  <a class="brand" href="#/current"><img src="${SITE}assets/icon-180.png" alt="" width="28" height="28" /><span>Backyard Weather</span></a>
  <nav aria-label="Sections">${TABS.map(([id, name]) => `<a href="#/${id}" data-tab="${id}">${name}</a>`).join("")}</nav>
  <a class="get" href="${APP_STORE}">Get the iPhone app</a>
</div>`;
document.getElementById("sitefoot").innerHTML = `<div class="foot-in">
  <span>© ${new Date().getFullYear()} Backyard Weather</span>
  <span class="foot-links"><a href="${SITE}support.html">Help &amp; Support</a>
  <a href="${SITE}privacy.html">Privacy</a><a href="${APP_STORE}">App Store</a>${TIP_JAR ? `<a class="tip-link" href="${TIP_JAR}" data-tip>${SMALL.coffee}Tip jar</a>` : ""}</span>
  <span class="muted">Data: National Weather Service, NOAA, Aviation Weather Center, Iowa State mesonet</span>
</div>`;

// Tip links open Ko-fi's panel here; a modified click (new tab, say) still goes to Ko-fi.
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-tip]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  openTipJar(a.href);
});

let renderId = 0;
let shown = null;

function route() { return (location.hash.match(/^#\/(\w+)/)?.[1]) || "current"; }

function draw() {
  const tab = TABS.find(([id]) => id === route()) ?? TABS[0];
  const [id, name, mod] = tab;
  if (shown === "map" && id !== "map") mapView.teardown();
  shown = id;
  document.title = `${name} · Backyard Weather`;
  document.querySelectorAll("#tabbar a, #topbar nav a").forEach((a) => a.classList.toggle("on", a.dataset.tab === id));
  document.body.dataset.tab = id;
  document.documentElement.dataset.tab = id; // the page behind the body takes the tab's colour too
  view.className = `view v-${id}`;
  const mine = ++renderId;
  const isCurrent = () => mine === renderId;
  const st = activeStation();
  if (!st && id !== "settings" && id !== "map") return welcome();
  view.scrollTop = 0;
  mod.render(view, st, isCurrent);
}

const SAMPLES = [
  ["metar", "KORD", "Chicago O'Hare"],
  ["metar", "KATL", "Atlanta Hartsfield-Jackson"],
  ["noaa", "9414290", "San Francisco tide gauge"],
];

function welcome() {
  view.innerHTML = `<div class="welcome">
    <img src="${SITE}assets/icon-180.png" alt="" width="84" height="84" />
    <h1>Backyard Weather</h1>
    <p class="muted">Live conditions, charts and a year of history from any US airport, NOAA tide gauge, or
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
setInterval(() => { if (!document.hidden && route() === "current" && !document.querySelector(".sheet-wrap")) draw(); }, 5 * 60e3);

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
