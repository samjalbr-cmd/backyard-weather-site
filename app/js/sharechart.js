// Sharing a chart: the chart redrawn as a branded 16:9 picture, previewed in a sheet with
// share, save and copy-link actions. The year card uses the same actions.

import { SITE } from "./store.js?v=202612241050";
import { sheet, loading, esc } from "./ui.js?v=202612241050";

export const SHARE_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>`;

/** The small share button a chart's header carries. In a card that is itself a button, it's a span. */
export const shareButton = (label = "Share this chart", tag = "button") =>
  `<${tag} class="chart-share" data-share-chart ${tag === "button" ? 'type="button"' : 'role="button" tabindex="0"'} aria-label="${esc(label)}" title="Share">${SHARE_ICON}</${tag}>`;

export const stationLink = (st, hash = "#/current") =>
  `${location.origin}${location.pathname}?station=${st.type === "metar" ? st.id : `${st.type}:${st.id}`}${hash}`;
export const shortName = (name = "") => name.replace(/\s+(International\s+)?Airport$/i, "").replace(/\s+Regional$/i, "").replace(/-/g, " ");

// The styles a chart takes from the page's stylesheet, copied onto each element so the
// picture of it draws the same away from the page.
const PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
  "stroke-opacity", "opacity", "font-size", "font-family", "font-weight", "paint-order", "text-anchor", "dominant-baseline"];

/** The chart `draw` puts into an element of the given size, as an image. */
async function chartImage(draw, w, h) {
  const box = document.createElement("div");
  box.style.cssText = `position:fixed;left:-20000px;top:0;width:${w}px;pointer-events:none`;
  document.body.append(box);
  try {
    draw(box, h);
    const svg = box.querySelector("svg");
    if (!svg) throw new Error("no chart");
    const copy = svg.cloneNode(true);
    const from = [svg, ...svg.querySelectorAll("*")], to = [copy, ...copy.querySelectorAll("*")];
    from.forEach((el, i) => {
      const cs = getComputedStyle(el);
      to[i].setAttribute("style", PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";"));
    });
    copy.querySelector(".cursor")?.remove();
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", svg.getAttribute("width") || w);
    copy.setAttribute("height", svg.getAttribute("height") || h);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
      return img;
    } finally { URL.revokeObjectURL(url); }
  } finally { box.remove(); }
}

const loadImage = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/**
 * The picture: title and place on the left, the latest figure on the right, the chart across
 * the middle and the app's name along the foot. 1200×675 points at 2×.
 */
async function chartCard({ title, place, period, value, valueColor, draw }) {
  const W = 1200, H = 675, X = 2;
  const c = document.createElement("canvas");
  c.width = W * X; c.height = H * X;
  const g = c.getContext("2d");
  g.scale(X, X);
  const SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';
  const ROUND = `ui-rounded, "SF Pro Rounded", ${SANS}`;
  const font = (w, px, fam = SANS) => { g.font = `${w} ${px}px ${fam}`; };
  const fit = (text, max) => { let t = text; while (g.measureText(t).width > max && t.length > 4) t = t.slice(0, -2).trimEnd() + "…"; return t; };

  g.fillStyle = "#1c1c1e"; g.fillRect(0, 0, W, H);
  const P = 56;

  // Head.
  let right = W - P;
  if (value) {
    font(700, 64, ROUND); g.fillStyle = valueColor || "#fff"; g.textAlign = "right"; g.textBaseline = "alphabetic";
    g.fillText(value, right, P + 60);
    right -= g.measureText(value).width + 32;
  }
  g.textAlign = "left";
  font(700, 46); g.fillStyle = "#fff"; g.fillText(fit(title, right - P), P, P + 44);
  font(400, 26); g.fillStyle = "rgba(235,235,245,.6)"; g.fillText(fit([place, period].filter(Boolean).join(" · "), right - P), P, P + 84);

  // The chart, drawn at half size and doubled, so its labels read at this size.
  const cw = (W - 2 * P + 24) / 2, ch = 205;
  const img = await chartImage(draw, cw, ch);
  g.fillStyle = "#2c2c2e";
  g.beginPath(); g.roundRect(P - 24, 150, W - 2 * P + 48, ch * 2 + 40, 28); g.fill();
  g.drawImage(img, P - 12, 170, cw * 2, ch * 2);

  // Foot.
  const icon = await loadImage(`${SITE}assets/icon-180.png`);
  const fy = H - 38;
  if (icon) { g.save(); g.beginPath(); g.roundRect(P, fy - 30, 40, 40, 9); g.clip(); g.drawImage(icon, P, fy - 30, 40, 40); g.restore(); }
  font(600, 24); g.fillStyle = "#fff"; g.fillText("Backyard Weather", P + (icon ? 54 : 0), fy - 2);
  font(400, 20); g.fillStyle = "rgba(235,235,245,.45)"; g.textAlign = "right";
  g.fillText(location.host || "backyard-weather.com", W - P, fy - 3);
  return c;
}

/** Share, save or copy a drawn picture, as buttons in `wrap` under its preview. */
export function shareActions(wrap, canvas, { title, url, fileName }) {
  const blob = (type) => new Promise((res) => canvas.toBlob(res, type, type === "image/jpeg" ? 0.92 : undefined));
  const canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([""], "x.png", { type: "image/png" })] }));
  wrap.innerHTML = `
    <img class="share-preview${canvas.width > canvas.height ? " wide" : ""}" alt="${esc(title)}" src="${canvas.toDataURL("image/jpeg", 0.85)}">
    <div class="share-actions">
      ${navigator.share ? `<button class="sa primary" data-do="share">${SHARE_ICON}Share</button>` : ""}
      <button class="sa" data-do="jpeg">Save JPEG</button>
      <button class="sa" data-do="png">Save PNG</button>
      <button class="sa" data-do="link">Copy link</button>
    </div>`;
  const flash = (b, msg) => { const was = b.innerHTML; b.textContent = msg; setTimeout(() => (b.innerHTML = was), 1600); };
  const save = async (type, ext) => {
    const b = await blob(type);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = fileName(ext);
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  wrap.querySelector(".share-actions").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-do]");
    if (!b) return;
    const what = b.dataset.do;
    if (what === "jpeg") { await save("image/jpeg", "jpg"); flash(b, "Saved"); }
    else if (what === "png") { await save("image/png", "png"); flash(b, "Saved"); }
    else if (what === "link") {
      try { await navigator.clipboard.writeText(url); flash(b, "Copied"); } catch { flash(b, "Couldn't copy"); }
    } else if (what === "share") {
      try {
        if (canShareFiles) {
          const file = new File([await blob("image/jpeg")], fileName("jpg"), { type: "image/jpeg" });
          await navigator.share({ files: [file], title, text: `${title}: ${url}` });
        } else await navigator.share({ title, text: title, url });
      } catch { /* closed the share sheet */ }
    }
  });
}

/**
 * Share one chart. `draw(el, height)` draws it, full size, into `el`; the rest labels it.
 * opts: st, title, period, value, valueColor, hash (where the link opens).
 */
export async function shareChart({ st, title, period, value, valueColor, draw, hash }) {
  const s = sheet("Share chart", `<div class="share-wrap">${loading("Drawing…")}</div>`, { wide: true });
  const wrap = s.el.querySelector(".share-wrap");
  const place = shortName(st.name);
  let canvas;
  try { canvas = await chartCard({ title, place, period, value, valueColor, draw }); }
  catch { wrap.innerHTML = `<p class="muted small pad">The picture couldn't be drawn in this browser.</p>`; return; }
  const stem = `${place}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  shareActions(wrap, canvas, { title: `${title} at ${place}`, url: stationLink(st, hash), fileName: (ext) => `${stem}.${ext}` });
}

/** Wire a share button so its click doesn't also open the card it sits on. */
export function onShare(btn, go) {
  const fire = (e) => { e.preventDefault(); e.stopPropagation(); go(); };
  btn.addEventListener("click", fire);
  btn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") fire(e); });
}

