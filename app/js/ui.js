// Pieces every tab shares: the station row, sheets, the station picker and add flow.

import { settings, save, activeStation, addStation, removeStation, setActive } from "./store.js?v=202612241130";
import { SOURCES, TYPE_LABEL, geocode, stationsNear, resolve, NeedsKeyError } from "./sources.js?v=202612241130";
import { SMALL } from "./icons.js?v=202612241130";
import { time } from "./units.js?v=202612241130";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function stationRow(st) {
  return `<button class="station-row" data-action="stations"><span>${esc(st?.name ?? "Add a station")}</span><em>Change station</em>${SMALL.chevron}</button>`;
}

export function updatedCaption(t, tz) {
  return t ? `<p class="updated">Updated ${time(t, tz)}</p>` : "";
}

export function wireStationRow(root) {
  root.querySelectorAll('[data-action="stations"]').forEach((b) => b.addEventListener("click", openStations));
}

export function errorCard(err) {
  const keyIssue = err instanceof NeedsKeyError;
  return `<div class="card note error"><p>${esc(err.message || "Couldn't load this station.")}</p>
    ${keyIssue ? `<a class="btn" href="#/settings">Open Settings</a>` : `<button class="btn" data-action="retry">Try again</button>`}</div>`;
}

export function loading(text = "Loading…") {
  return `<div class="loading"><span class="spinner"></span>${esc(text)}</div>`;
}

// ───────── Sheets ─────────

export function sheet(title, body, { onClose, wide } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<div class="sheet ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">${SMALL.close}</button></header>
    <div class="sheet-body"></div></div>`;
  const content = wrap.querySelector(".sheet-body");
  if (typeof body === "string") content.innerHTML = body; else content.append(body);
  const close = () => {
    wrap.classList.add("closing");
    setTimeout(() => wrap.remove(), 180);
    document.removeEventListener("keydown", onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", onKey);
  document.body.append(wrap);
  return { el: content, close };
}

// ───────── Tip jar ─────────

/** Ko-fi's own tip panel, in a sheet, so tipping happens on this page (the card checkout may still open its own window). */
export function openTipJar(url) {
  const page = url.replace(/\/+$/, "");
  const { el } = sheet("Leave a Tip", `
    <p class="tip-intro">Backyard Weather is free on the web, with no ads and no tracking. If it's useful to you, a coffee helps keep it running. Thank you!</p>
    <div class="tip-frame"><div class="tip-loading">${loading("Opening Ko-fi…")}</div>
      <iframe src="${page}/?hidefeed=true&widget=true&embed=true&preview=true" title="Tip Backyard Weather on Ko-fi" loading="eager"></iframe></div>
    <p class="muted small tip-alt">Payments are handled by Ko-fi. <a href="${page}" target="_blank" rel="noopener">Open Ko-fi in a new tab</a> instead.</p>`);
  el.querySelector("iframe").addEventListener("load", () => el.querySelector(".tip-loading")?.remove());
}

// ───────── Station list ─────────

export function openStations() {
  const s = sheet("Stations", "");
  const draw = () => {
    const active = activeStation();
    s.el.innerHTML = `<div class="list">${settings.stations.map((st) => `
      <div class="list-row">
        <button class="grow" data-key="${esc(st.key)}">
          <span class="badge ${st.type}">${TYPE_LABEL[st.type]}</span>
          <span class="row-text"><b>${esc(st.name)}</b><small>${esc(st.id)}</small></span>
          ${active?.key === st.key ? `<span class="tick">${SMALL.check}</span>` : ""}
        </button>
        <button class="icon-btn subtle" data-remove="${esc(st.key)}" aria-label="Remove ${esc(st.name)}">${SMALL.close}</button>
      </div>`).join("") || `<p class="muted pad">No stations yet.</p>`}</div>
      <button class="btn wide" data-add>${SMALL.plus} Add Station</button>`;
    s.el.querySelectorAll("[data-key]").forEach((b) => b.addEventListener("click", () => { setActive(b.dataset.key); s.close(); }));
    s.el.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => { removeStation(b.dataset.remove); draw(); }));
    s.el.querySelector("[data-add]").addEventListener("click", () => { s.close(); openAddStation(); });
  };
  draw();
}

// ───────── Add station: Map (airports + tide gauges near a place) or PWS ─────────

export function openAddStation() {
  const s = sheet("Add Station", "");
  let tab = "map";
  const draw = () => {
    s.el.innerHTML = `
      <div class="seg" role="tablist">
        <button class="${tab === "map" ? "on" : ""}" data-tab="map">Airport &amp; Tide</button>
        <button class="${tab === "pws" ? "on" : ""}" data-tab="pws">PWS</button>
      </div>
      <div class="add-body"></div>`;
    s.el.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab; draw(); }));
    const body = s.el.querySelector(".add-body");
    tab === "map" ? drawMap(body) : drawPws(body);
  };

  const finish = async (type, id, hint) => {
    const st = await resolve(type, id);
    if (hint?.tz && !st.tz) st.tz = hint.tz;
    addStation(st);
    s.close();
    location.hash = "#/current";
  };

  const drawMap = (body) => {
    body.innerHTML = `
      <form class="search"><input type="search" placeholder="City, address or airport code" aria-label="Search places" autocomplete="off" />
        <button class="btn" type="submit">Search</button></form>
      <button class="link-btn" data-locate>${SMALL.locate} Use My Location</button>
      <div class="results"></div>`;
    const results = body.querySelector(".results");
    const near = async (lat, lon, label) => {
      results.innerHTML = loading(`Finding stations near ${label}…`);
      try {
        const list = await stationsNear(lat, lon);
        if (!list.length) { results.innerHTML = `<p class="muted pad">No airports or tide gauges within 100 miles. The web version covers US stations.</p>`; return; }
        results.innerHTML = `<p class="muted small">Near ${esc(label)}</p><div class="list">${list.map((x, i) => `
          <button class="list-row" data-i="${i}"><span class="badge ${x.type}">${TYPE_LABEL[x.type]}</span>
          <span class="row-text"><b>${esc(x.name)}</b><small>${esc(x.id)} · ${(x.km * 0.621).toFixed(0)} mi</small></span></button>`).join("")}</div>`;
        results.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", async () => {
          const x = list[+b.dataset.i];
          b.classList.add("busy");
          try { await finish(x.type, x.id, x); } catch (e) { b.classList.remove("busy"); alertRow(results, e); }
        }));
      } catch (e) { alertRow(results, e); }
    };
    body.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = body.querySelector("input").value.trim();
      if (!q) return;
      // A bare airport code goes straight to that airport.
      if (/^[A-Za-z]{4}$/.test(q)) {
        results.innerHTML = loading(`Looking up ${q.toUpperCase()}…`);
        try { await finish("metar", q.toUpperCase()); return; } catch { /* fall through to a place search */ }
      }
      results.innerHTML = loading("Searching…");
      try {
        const places = await geocode(q);
        if (!places.length) { results.innerHTML = `<p class="muted pad">No places found.</p>`; return; }
        if (places.length === 1) return near(places[0].lat, places[0].lon, places[0].name);
        results.innerHTML = `<div class="list">${places.map((p, i) => `<button class="list-row" data-p="${i}"><span class="row-text"><b>${esc(p.name)}</b></span></button>`).join("")}</div>`;
        results.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => { const p = places[+b.dataset.p]; near(p.lat, p.lon, p.name); }));
      } catch (err) { alertRow(results, err); }
    });
    body.querySelector("[data-locate]").addEventListener("click", () => {
      results.innerHTML = loading("Finding you…");
      navigator.geolocation.getCurrentPosition(
        (pos) => near(pos.coords.latitude, pos.coords.longitude, "your location"),
        () => { results.innerHTML = `<p class="muted pad">Location isn't available. Search for a place instead.</p>`; },
        { timeout: 10000 });
    });
  };

  const drawPws = (body) => {
    body.innerHTML = `
      <p class="muted small">Personal weather stations come from Weather Underground. Enter the station ID
      (it looks like <code>KILCHICA123</code>). Station owners can get a free API key from their Weather Underground account.</p>
      <form class="stack">
        <label>Station ID<input name="id" required placeholder="KILCHICA123" autocapitalize="characters" autocomplete="off" /></label>
        <label>API key<input name="key" value="${esc(settings.wuKey)}" placeholder="Weather Underground API key" autocomplete="off" /></label>
        <button class="btn wide" type="submit">Add Station</button>
        <div class="results"></div>
      </form>`;
    const form = body.querySelector("form");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = form.id.value.trim(), key = form.key.value.trim();
      if (key !== settings.wuKey) { settings.wuKey = key; save(); }
      const out = form.querySelector(".results");
      out.innerHTML = loading("Checking the station…");
      try { await finish("pws", id); } catch (err) { alertRow(out, err); }
    });
  };

  draw();
}

function alertRow(el, e) {
  el.innerHTML = `<p class="error-text">${esc(e?.status === 404 ? "That station wasn't found." : e?.message || "Something went wrong.")}</p>`;
}

/** Where a station's own source page lives, for the "source" link. */
export function sourceLink(st) {
  if (st.type === "metar") return `https://www.weather.gov/wrh/timeseries?site=${st.id}`;
  if (st.type === "noaa") return `https://tidesandcurrents.noaa.gov/stationhome.html?id=${st.id}`;
  return `https://www.wunderground.com/dashboard/pws/${st.id}`;
}

export { SOURCES };
