// Year in Review tab: the station's year as the shareable card, its highlights beside it,
// and share, save or copy underneath.

import { SOURCES } from "../sources.js?v=202612240200";
import { colorFor } from "../colors.js?v=202612240200";
import { temp, precip, day, label as unit } from "../units.js?v=202612240200";
import { stationRow, wireStationRow, errorCard, loading } from "../ui.js?v=202612240200";
import { TIP_JAR } from "../store.js?v=202612240200";
import { SMALL } from "../icons.js?v=202612240200";
import { shareCard } from "./history.js?v=202612240200";

/** The year under review: this one from November on, otherwise the one just finished. */
export function reviewYear() {
  const now = new Date();
  return now.getMonth() >= 10 ? now.getFullYear() : now.getFullYear() - 1;
}

let token = 0;

export async function render(root, st) {
  const mine = ++token, live = () => mine === token && root.isConnected;
  const year = reviewYear();
  const head = `${stationRow(st)}<h1 class="review-title">${year} in Review</h1>`;
  if (st.type === "pws") {
    root.innerHTML = `${head}<div class="card pad muted">A year in review needs a year of history. Personal weather stations keep one month here; pick an airport or a NOAA gauge to see its ${year}.</div>`;
    wireStationRow(root);
    return;
  }
  root.innerHTML = head + loading(`Loading ${year}…`);
  wireStationRow(root);
  const days = Math.min(400, Math.ceil((Date.now() - Date.UTC(year, 0, 1)) / 86400e3) + 1);
  let rows;
  try { rows = await SOURCES[st.type].daily(st, st.type === "metar" ? days : Math.min(days, 365)); }
  catch (e) {
    if (!live()) return;
    root.innerHTML = head + errorCard(e);
    wireStationRow(root);
    root.querySelector('[data-action="retry"]')?.addEventListener("click", () => render(root, st));
    return;
  }
  if (!live()) return;
  rows = rows.filter((r) => r.date.startsWith(String(year)));

  root.innerHTML = `${head}
    <div class="review">
      <div class="review-card share-wrap"></div>
      <div class="review-side">${highlights(rows)}${TIP_JAR ? `<a class="card tip-card" href="${TIP_JAR}" target="_blank" rel="noopener"><span class="tip-ic">${SMALL.coffee}</span><span><b>Enjoying your ${year}?</b><small>Backyard Weather is free with no ads. Tips on Ko-fi keep it that way.</small></span></a>` : ""}</div>
    </div>`;
  wireStationRow(root);
  shareCard(root.querySelector(".review-card"), st, rows, year);
}

/** The year's headline figures, in the scale colours. */
function highlights(rows) {
  const T = (f) => `${Math.round(temp(f))}${unit.temp()}`;
  const P = (v) => `${precip(v).toFixed(precip(v) < 10 ? 2 : 1)} ${unit.precip()}`;
  const when = (d) => day(Date.parse(d + "T12:00:00Z"), "UTC", { month: "short", day: "numeric" });
  const best = (k, f) => rows.filter((r) => r[k] != null).reduce((a, r) => (a == null || f(r[k], a[k]) ? r : a), null);
  const hot = best("highF", (x, y) => x > y), cold = best("lowF", (x, y) => x < y);
  const wet = best("precipIn", (x, y) => x > y);
  const highs = rows.map((r) => r.highF).filter((v) => v != null);
  const rain = rows.map((r) => r.precipIn).filter((v) => v != null);
  const cell = (label, value, color, sub = "") => `<div class="rcell"><b style="color:${color}">${value}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const cells = [
    hot && cell("Hottest", T(hot.highF), colorFor("temperature", hot.highF), when(hot.date)),
    cold && cell("Coldest", T(cold.lowF), colorFor("temperature", cold.lowF), when(cold.date)),
    highs.length && cell("Average high", T(highs.reduce((a, b) => a + b, 0) / highs.length), colorFor("temperature", highs.reduce((a, b) => a + b, 0) / highs.length)),
    rain.length && cell("Total rain", P(rain.reduce((a, b) => a + b, 0)), colorFor("precipitationChart", 0.3), `${rain.filter((v) => v >= 0.01).length} rainy days`),
    wet && wet.precipIn > 0 && cell("Wettest day", P(wet.precipIn), colorFor("precipitationChart", wet.precipIn), when(wet.date)),
  ].filter(Boolean);
  return cells.length ? `<div class="card"><div class="card-head"><span class="card-label">Highlights</span></div><div class="rgrid">${cells.join("")}</div></div>` : "";
}
