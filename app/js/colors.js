// The app's colour scales, stop for stop (Shared/MetricColorScales.swift → defaultStops).
// Values are in the app's canonical units: °F, mph, hPa, inches, %, statute miles, W/m².
// Only the three free presets are here: Classic, Vivid and Monochrome.

import { settings } from "./store.js?v=202612201430";

const CLASSIC = {
  temperature: [[0, "A020F0"], [20, "ADD8E6"], [30, "E0FFFF"], [40, "00FFFF"], [50, "B0E57C"], [60, "008000"],
    [70, "FFFF00"], [80, "FFA500"], [90, "FF4500"], [100, "FF0000"], [110, "8B0000"]],
  dewPoint: [[-10, "E2E8F0"], [15, "94A3B8"], [35, "22D3EE"], [50, "0891B2"], [65, "0E7490"], [80, "164E63"]],
  wind: [[0, "A8E6A1"], [10, "7DD3FC"], [20, "60A5FA"], [30, "F59E0B"], [40, "EF4444"], [60, "C084FC"]],
  windGust: [[0, "22C55E"], [10, "EAB308"], [20, "F97316"], [30, "EF4444"], [40, "A855F7"]],
  humidity: [[0, "FFE4C4"], [20, "90EE90"], [45, "4682B4"], [65, "818CF8"], [100, "C084FC"]],
  pressure: [[980, "DC143C"], [1000, "FFA500"], [1013, "32CD32"], [1025, "4682B4"], [1040, "000080"]],
  uvIndex: [[0, "98FB98"], [3, "FFD700"], [6, "FFA500"], [8, "FF4500"], [11, "800080"]],
  precipitationChart: [[0, "ECFDF5"], [0.08, "6EE7B7"], [0.25, "14B8A6"], [0.6, "818CF8"], [1.5, "A78BFA"], [6, "7C3AED"]],
  precipitation: [[0, "87CEEB"], [0.1, "4682B4"], [0.5, "6A5ACD"]],
  waterTemperature: [[32, "0EA5E9"], [42, "06B6D4"], [52, "14B8A6"], [62, "2DD4BF"], [75, "5EEAD4"], [90, "ECFEFF"]],
  waterLevel: [[-12, "451A03"], [-4, "B45309"], [2, "CA8A04"], [8, "0E7490"], [15, "1D4ED8"], [28, "312E81"]],
  visibility: [[0, "DC143C"], [1, "FF8C00"], [3, "FFD700"], [6, "32CD32"]],
  solarRadiation: [[0, "2C3E50"], [200, "F39C12"], [600, "F1C40F"], [1000, "F5D76E"]],
};

const VIVID_MAP = {
  A020F0: "7C3AED", ADD8E6: "38BDF8", E0FFFF: "A5F3FC", "00FFFF": "22D3EE", B0E57C: "4ADE80", "008000": "16A34A",
  FFFF00: "FACC15", FFA500: "FB923C", FF4500: "F97316", FF0000: "EF4444", "8B0000": "991B1B", DC143C: "EF4444",
  "32CD32": "22C55E", "4682B4": "3B82F6", "000080": "1E3A8A",
};

export const PRESETS = [
  { id: "classic", name: "Classic", note: "Default" },
  { id: "vivid", name: "Vivid", note: "Brighter, cleaner hues" },
  { id: "monochrome", name: "Monochrome", note: "Greys from dark to light" },
];

function build(preset) {
  const out = {};
  for (const [id, stops] of Object.entries(CLASSIC)) {
    if (preset === "vivid") out[id] = stops.map(([v, h]) => [v, VIVID_MAP[h] ?? h]);
    else if (preset === "monochrome") {
      const n = Math.max(stops.length - 1, 1);
      out[id] = stops.map(([v], i) => {
        const g = Math.round(30 + (i / n) * 200).toString(16).padStart(2, "0");
        return [v, g + g + g];
      });
    } else out[id] = stops;
  }
  return out;
}

const cache = {};
export function scales(preset = settings.preset) {
  return (cache[preset] ??= build(preset));
}

function rgb(h) { return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function hex(c) { return "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join(""); }

/** Colour for a canonical value on a metric's scale, interpolated like gradientColorFromStops. */
export function colorFor(scale, value, preset) {
  const stops = scales(preset)[scale];
  if (!stops || value == null || !Number.isFinite(value)) return "#8e8e93";
  if (value <= stops[0][0]) return "#" + stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [b, cb] = stops[i];
    if (value <= b) {
      const [a, ca] = stops[i - 1];
      const t = (value - a) / (b - a);
      const pa = rgb(ca), pb = rgb(cb);
      return hex(pa.map((x, k) => x + (pb[k] - x) * t));
    }
  }
  return "#" + stops[stops.length - 1][1];
}

/** CSS linear-gradient across a scale's own stops, for previews. */
export function scaleGradient(scale, preset) {
  const stops = scales(preset)[scale];
  const lo = stops[0][0], hi = stops[stops.length - 1][0];
  return `linear-gradient(90deg, ${stops.map(([v, h]) => `#${h} ${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`).join(", ")})`;
}
