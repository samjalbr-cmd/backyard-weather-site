// Small inline icons, in the spirit of the app's multicolour SF Symbols.

const sunCore = (cx, cy, r) => {
  let rays = "";
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, r1 = r + 3, r2 = r + 6.5;
    rays += `<line x1="${cx + r1 * Math.cos(a)}" y1="${cy + r1 * Math.sin(a)}" x2="${cx + r2 * Math.cos(a)}" y2="${cy + r2 * Math.sin(a)}"/>`;
  }
  return `<g stroke="#FFD60A" stroke-width="2.2" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#FFD60A"/>`;
};
const moon = (cx, cy) => `<path d="M${cx + 4} ${cy - 9}a9 9 0 1 0 6 14a7 7 0 0 1-6-14z" fill="#E5E5EA"/>`;
const cloud = (dx = 0, dy = 0, fill = "#E5E5EA") =>
  `<path transform="translate(${dx} ${dy})" d="M9 26h17a6 6 0 0 0 .6-12A8.5 8.5 0 0 0 10.4 12.3 6.9 6.9 0 0 0 9 26z" fill="${fill}"/>`;
const drops = `<g stroke="#64D2FF" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="29" x2="10" y2="34"/><line x1="18" y1="29" x2="16" y2="34"/><line x1="24" y1="29" x2="22" y2="34"/></g>`;
const flakes = `<g fill="#fff"><circle cx="11" cy="31" r="1.8"/><circle cx="18" cy="33" r="1.8"/><circle cx="25" cy="31" r="1.8"/></g>`;
const bolt = `<path d="M19 25l-5 7h4l-2 6 7-9h-4l2-4z" fill="#FFD60A"/>`;

const WX = {
  sun: sunCore(18, 18, 7),
  moon: moon(16, 18),
  partly: sunCore(13, 12, 5) + cloud(2, 4),
  partlyNight: moon(12, 13) + cloud(2, 5),
  cloud: cloud(0, 2, "#C7C7CC"),
  rain: cloud(0, -3) + drops,
  snow: cloud(0, -3) + flakes,
  storm: cloud(0, -4, "#AEAEB2") + bolt,
  fog: `<g stroke="#C7C7CC" stroke-width="2.4" stroke-linecap="round"><line x1="6" y1="14" x2="30" y2="14"/><line x1="9" y1="20" x2="27" y2="20"/><line x1="6" y1="26" x2="30" y2="26"/></g>`,
  wind: `<g stroke="#C7C7CC" stroke-width="2.4" stroke-linecap="round" fill="none"><path d="M5 14h18a4 4 0 1 0-4-4"/><path d="M5 21h23a4 4 0 1 1-4 4"/></g>`,
};

/** Pick an icon from a METAR text description. */
export function wxKind(text = "", isDay = true) {
  const s = text.toLowerCase();
  if (/thunder|t-storm|tstm/.test(s)) return "storm";
  if (/snow|flurr|sleet|ice|blizzard/.test(s)) return "snow";
  if (/rain|shower|drizzle/.test(s)) return "rain";
  if (/fog|haze|smoke|mist|dust/.test(s)) return "fog";
  if (/partly|mostly sunny|mostly clear|few clouds|scattered/.test(s)) return isDay ? "partly" : "partlyNight";
  if (/cloud|overcast|broken/.test(s)) return "cloud";
  if (/wind|breezy|blustery/.test(s)) return "wind";
  if (/sunny|clear|fair/.test(s)) return isDay ? "sun" : "moon";
  return isDay ? "partly" : "partlyNight";
}

export function wxIcon(text, isDay = true, size = 28) {
  return `<svg class="wx" width="${size}" height="${size}" viewBox="0 0 36 38" aria-hidden="true">${WX[wxKind(text, isDay)]}</svg>`;
}

const s = (d, extra = "") => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;

export const TAB = {
  current: s(`<circle cx="9" cy="8" r="3.2"/><path d="M9 1.8v1.4M3.6 8H2.2M4.8 3.8l1 1M13.2 3.8l-1 1"/><path d="M7 20h10a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7 13.2 3.4 3.4 0 0 0 7 20z" fill="currentColor" stroke="none"/>`),
  history: s(`<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v4h4"/><path d="M12 7.5V12l3 2"/>`),
  map: s(`<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4z"/><path d="M9 4v14M15 6v14"/>`),
  review: s(`<path d="M12 3.2l2.5 5.5 6 .7-4.5 4.1 1.2 5.9L12 16.4l-5.2 3 1.2-5.9-4.5-4.1 6-.7z"/>`),
  settings: s(`<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/>`),
};

export const SMALL = {
  thermo: s(`<path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z"/>`, 'width="15" height="15"'),
  drop: s(`<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>`, 'width="15" height="15"'),
  wind: s(`<path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3"/>`, 'width="15" height="15"'),
  gauge: s(`<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/>`, 'width="15" height="15"'),
  rain: s(`<path d="M7 15h10a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7 8.2 3.4 3.4 0 0 0 7 15z"/><path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5"/>`, 'width="15" height="15"'),
  sun: s(`<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>`, 'width="15" height="15"'),
  eye: s(`<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`, 'width="15" height="15"'),
  wave: s(`<path d="M2 9c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 15c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/>`, 'width="15" height="15"'),
  chevron: s(`<path d="M9 5l7 7-7 7"/>`, 'width="15" height="15"'),
  expand: s(`<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>`, 'width="13" height="13"'),
  trophy: s(`<path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H4.5a3 3 0 0 0 3.5 4M16 6h3.5a3 3 0 0 1-3.5 4M12 13v4M8 20h8"/>`, 'width="16" height="16"'),
  trophyFill: `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M7 3h10v1.5h3.2a.8.8 0 0 1 .8.9c-.3 2.9-2 4.6-4.4 5A5 5 0 0 1 13 13.8V17h3a1 1 0 0 1 1 1v2.2H7V18a1 1 0 0 1 1-1h3v-3.2a5 5 0 0 1-3.6-3.4C5 10 3.3 8.3 3 5.4a.8.8 0 0 1 .8-.9H7V3zm10 3v2.8c1.2-.4 2-1.3 2.3-2.8H17zM7 6H4.7C5 7.5 5.8 8.4 7 8.8V6z"/></svg>`,
  updown: s(`<path d="M8 9.5 12 5.5l4 4M8 14.5l4 4 4-4"/>`, 'width="13" height="13"'),
  calendar: s(`<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>`, 'width="13" height="13"'),
  coffee: s(`<path d="M4 8.5h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5c0 1-1 1.3-1 2.3M11.5 3.5c0 1-1 1.3-1 2.3"/>`, 'width="18" height="18"'),
  plus: s(`<path d="M12 5v14M5 12h14"/>`, 'width="18" height="18"'),
  close: s(`<path d="M6 6l12 12M18 6 6 18"/>`, 'width="18" height="18"'),
  check: s(`<path d="M5 12.5l4.5 4.5L19 7.5"/>`, 'width="18" height="18"'),
  locate: s(`<path d="M3 11l18-8-8 18-2-8-8-2z"/>`, 'width="16" height="16"'),
  sunrise: s(`<path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 4v4M9.5 6.5 12 4l2.5 2.5"/>`, 'width="16" height="16"'),
  sunset: s(`<path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 4v4M9.5 5.5 12 8l2.5-2.5"/>`, 'width="16" height="16"'),
};

/** Wind arrow pointing where the wind blows to, as the app draws it. */
export function windArrow(dirDeg, color = "#64D2FF", size = 18) {
  if (dirDeg == null) return "";
  return `<svg class="warrow" width="${size}" height="${size}" viewBox="0 0 24 24" style="transform:rotate(${(dirDeg + 180) % 360}deg)" aria-hidden="true"><path d="M12 3.5v17M12 3.5l-6 6.5M12 3.5l6 6.5" stroke="${color}" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
