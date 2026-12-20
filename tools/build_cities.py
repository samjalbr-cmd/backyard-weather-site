#!/usr/bin/env python3
"""
Builds the city pages: weather/<slug>.html for each city below, and weather/index.html.

Each page is the year so far at the city's main airport, from NOAA's daily records (via the
ACIS web service, public domain), drawn with the same calendar and range chart the app's
widgets use. The numbers are written into the HTML itself, so the page reads without
JavaScript and a search engine sees them; the script only draws the calendar and the chart.

    python3 -I tools/build_cities.py            # this year, through yesterday
    python3 -I tools/build_cities.py --year 2026  # a finished year, Jan 1 – Dec 31

Re-run it to refresh. The first run of a new year should pass --year for the year just ended.
"""

import argparse
import datetime as dt
import html
import json
import statistics
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "weather"

# slug, city, state, ACIS station id, station as written on the page
CITIES = [
    ("chicago",        "Chicago",        "IL", "ORD", "Chicago O'Hare"),
    ("minneapolis",    "Minneapolis",    "MN", "MSP", "Minneapolis–St. Paul Intl"),
    ("oklahoma-city",  "Oklahoma City",  "OK", "OKC", "Will Rogers World Airport"),
    ("dallas",         "Dallas",         "TX", "DFW", "Dallas/Fort Worth Intl"),
    ("denver",         "Denver",         "CO", "DEN", "Denver Intl"),
    ("kansas-city",    "Kansas City",    "MO", "MCI", "Kansas City Intl"),
    ("omaha",          "Omaha",          "NE", "OMA", "Omaha Eppley Airfield"),
    ("des-moines",     "Des Moines",     "IA", "DSM", "Des Moines Intl"),
    ("st-louis",       "St. Louis",      "MO", "STL", "St. Louis Lambert Intl"),
    ("philadelphia",   "Philadelphia",   "PA", "PHL", "Philadelphia Intl"),
    ("phoenix",        "Phoenix",        "AZ", "PHX", "Phoenix Sky Harbor"),
    ("salt-lake-city", "Salt Lake City", "UT", "SLC", "Salt Lake City Intl"),
]

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December"]


def fetch(sid: str, start: str, end: str) -> list[dict]:
    body = json.dumps({
        "sid": sid, "sdate": start, "edate": end,
        "elems": [{"name": "maxt"}, {"name": "mint"}, {"name": "pcpn"}, {"name": "snow"},
                  {"name": "avgt", "normal": "departure"}],
    }).encode()
    req = urllib.request.Request("https://data.rcc-acis.org/StnData", data=body,
                                 headers={"Content-Type": "application/json"})
    raw = json.load(urllib.request.urlopen(req, timeout=90))

    def num(v):
        if v == "T":  # trace
            return 0.0
        try:
            return float(v)
        except (TypeError, ValueError):
            return None

    rows = []
    for date, hi, lo, pcpn, snow, dep in raw.get("data", []):
        h, l = num(hi), num(lo)
        if h is None or l is None:
            continue
        rows.append({"date": date, "highF": h, "lowF": l,
                     "precipIn": num(pcpn), "snowIn": num(snow), "dep": num(dep)})
    return rows


def short(date: str) -> str:
    d = dt.date.fromisoformat(date)
    return f"{MONTHS[d.month - 1][:3]} {d.day}"


def fmt_in(v: float) -> str:
    return f"{v:.1f}" if v >= 10 else f"{v:.2f}"


def stats(rows: list[dict]) -> dict:
    hot = max(rows, key=lambda r: r["highF"])
    cold = min(rows, key=lambda r: r["lowF"])
    wet = max(rows, key=lambda r: r["precipIn"] or 0)
    deps = [r["dep"] for r in rows if r["dep"] is not None]
    return {
        "hot": hot, "cold": cold, "wet": wet,
        "d90": sum(r["highF"] >= 90 for r in rows),
        "d100": sum(r["highF"] >= 100 for r in rows),
        "frz": sum(r["highF"] <= 32 for r in rows),
        "sub0": sum(r["lowF"] < 0 for r in rows),
        "precip": sum(r["precipIn"] or 0 for r in rows),
        "snow": sum(r["snowIn"] or 0 for r in rows),
        "dep": statistics.mean(deps) if deps else None,
    }


def monthly(rows: list[dict]) -> list[dict]:
    out = []
    for m in range(1, 13):
        mr = [r for r in rows if int(r["date"][5:7]) == m]
        if not mr:
            continue
        out.append({
            "month": MONTHS[m - 1],
            "avgHi": statistics.mean(r["highF"] for r in mr),
            "avgLo": statistics.mean(r["lowF"] for r in mr),
            "max": max(r["highF"] for r in mr),
            "min": min(r["lowF"] for r in mr),
            "precip": sum(r["precipIn"] or 0 for r in mr),
            "snow": sum(r["snowIn"] or 0 for r in mr),
            "days": len(mr),
        })
    return out


def stat_cards(s: dict) -> list[tuple[str, str, str]]:
    """(value, label, note) — only the ones that say something about this city."""
    cards = []
    if s["d100"] >= 5:
        cards.append((str(s["d100"]), "days at 100°+", f"{s['d90']} at 90° or more"))
    else:
        cards.append((str(s["d90"]), "days at 90°+", "highs of 90° or more"))
    if s["frz"] >= 1:
        cards.append((str(s["frz"]), "days below freezing", "highs of 32° or less"))
    elif s["sub0"] == 0:
        cards.append((f"{round(s['cold']['lowF'])}°", "coldest night", short(s["cold"]["date"])))
    cards.append((f"{fmt_in(s['precip'])}\"", "of precipitation", f"wettest day {short(s['wet']['date'])}, {fmt_in(s['wet']['precipIn'] or 0)}\""))
    if s["snow"] >= 1:
        cards.append((f"{s['snow']:.1f}\"", "of snow", "total snowfall"))
    if s["dep"] is not None:
        word = "warmer" if s["dep"] >= 0 else "colder"
        cards.append((f"{abs(s['dep']):.1f}°", f"{word} than normal", "average day vs 1991–2020"))
    return cards[:5]


PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{title}</title>
<meta name="description" content="{desc}" />
<link rel="apple-touch-icon" href="../assets/icon-180.png" />
<link rel="icon" href="../assets/icon-180.png" />
<meta property="og:type" content="article" />
<meta property="og:title" content="{title}" />
<meta property="og:description" content="{desc}" />
<link rel="stylesheet" href="../assets/app.css" />
<link rel="stylesheet" href="../assets/city.css" />
</head>
<body>

<nav>
  <div class="nav-inner">
    <a class="brand" href="../"><img src="../assets/icon-180.png" alt="" /> Backyard Weather</a>
    <span class="nav-cta"><a href="./">All cities</a></span>
  </div>
</nav>

<main class="wrap city">
  <header class="city-head">
    <h1>{city} <span class="yr">{year}</span></h1>
    <p class="sub">Every day at {station}, from NOAA's daily records{through}.</p>
  </header>

  <div id="extremes" class="extremes-wrap"></div>

  <dl class="stats">
{cards}
  </dl>

  <section class="chart-card">
    <div class="card-head"><h2>Every day's high</h2><span>{station}</span></div>
    <div id="cal"></div>
  </section>

  <section class="chart-card">
    <div class="card-head"><h2>Daily high &amp; low</h2><span>{year}</span></div>
    <svg id="range" viewBox="0 0 720 230" role="img" aria-label="Daily high and low temperatures in {city}, {year}"></svg>
  </section>

  <section class="chart-card">
    <div class="card-head"><h2>Month by month</h2><span>°F and inches</span></div>
    <div class="table-scroll">
    <table class="months">
      <thead><tr><th>Month</th><th>Avg high</th><th>Avg low</th><th>Warmest</th><th>Coldest</th><th>Precip</th><th>Snow</th></tr></thead>
      <tbody>
{table}
      </tbody>
    </table>
    </div>
  </section>

  <section class="cta">
    <p><strong>See this for your own backyard.</strong> Backyard Weather keeps the history of your
    weather station, or any airport or tide gauge, and draws it as calendars, charts and widgets
    on iPhone and Apple Watch.</p>
    <a class="button" href="https://apps.apple.com/us/app/backyard-weather-pws/id6759879178">Get Backyard Weather</a>
  </section>

  <p class="source">Data: NOAA daily summaries for {station} ({sid}), via the
  <a href="https://www.rcc-acis.org/">Applied Climate Information System</a>. Normals are 1991–2020.
  Updated {updated}.</p>
</main>

<footer class="wrap">Backyard Weather · <a href="./">More cities</a> · <a href="../privacy.html">Privacy</a></footer>

<script type="application/json" id="data">{data}</script>
<script type="module">
import {{ calendar, extremesBar, rangeChart }} from "../assets/app.js";
const rows = JSON.parse(document.getElementById("data").textContent);
const year = {year};
calendar(document.getElementById("cal"), rows, {{ months: Array.from({{ length: 12 }}, (_, i) => [year, i + 1]) }});
extremesBar(document.getElementById("extremes"), rows);
// Narrow screens get a narrower drawing, so the axis text isn't scaled down to nothing.
const svg = document.getElementById("range");
const width = window.innerWidth < 600 ? 400 : 720;
svg.setAttribute("viewBox", `0 0 ${{width}} 230`);
rangeChart(svg, rows, {{ width, height: 230, marks: true, monthTicks: true, padL: 36 }});
</script>
</body>
</html>
"""

INDEX = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{year} weather, city by city — Backyard Weather</title>
<meta name="description" content="Every day's high and low in {year} for {count} US cities, from NOAA records: hottest and coldest days, 90° days, rain and snow." />
<link rel="apple-touch-icon" href="../assets/icon-180.png" />
<link rel="icon" href="../assets/icon-180.png" />
<link rel="stylesheet" href="../assets/app.css" />
<link rel="stylesheet" href="../assets/city.css" />
</head>
<body>

<nav>
  <div class="nav-inner">
    <a class="brand" href="../"><img src="../assets/icon-180.png" alt="" /> Backyard Weather</a>
    <span class="nav-cta"><a href="../">The app</a></span>
  </div>
</nav>

<main class="wrap city">
  <header class="city-head">
    <h1>{year}, city by city</h1>
    <p class="sub">Every day's high and low at {count} US airports, from NOAA's daily records{through}.</p>
  </header>
  <ul class="city-list">
{items}
  </ul>
  <p class="source">Data: NOAA daily summaries via the <a href="https://www.rcc-acis.org/">Applied Climate Information System</a>. Updated {updated}.</p>
</main>

<footer class="wrap">Backyard Weather · <a href="../">backyard-weather.com</a> · <a href="../privacy.html">Privacy</a></footer>
</body>
</html>
"""


def gradient(lo: float, hi: float) -> str:
    """The same Classic scale as app.js, as a CSS gradient, for the index's span bars."""
    ramp = [(0, "a020f0"), (20, "add8e6"), (30, "e0ffff"), (40, "00ffff"), (50, "b0e57c"),
            (60, "008000"), (70, "ffff00"), (80, "ffa500"), (90, "ff4500"), (100, "ff0000"),
            (110, "8b0000")]

    def color(v):
        if v <= ramp[0][0]:
            return "#" + ramp[0][1]
        for (a, ca), (b, cb) in zip(ramp, ramp[1:]):
            if v <= b:
                t = (v - a) / (b - a)
                pa = [int(ca[i:i + 2], 16) for i in (0, 2, 4)]
                pb = [int(cb[i:i + 2], 16) for i in (0, 2, 4)]
                return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(pa, pb))
        return "#" + ramp[-1][1]

    return ", ".join(f"{color(lo + (hi - lo) * i / 8)} {i * 12.5:.1f}%" for i in range(9))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int, help="a finished year; omit for this year so far")
    args = ap.parse_args()

    today = dt.date.today()
    year = args.year or today.year
    end = dt.date(year, 12, 31) if args.year else today - dt.timedelta(days=1)
    complete = end == dt.date(year, 12, 31)
    through = "" if complete else f", through {MONTHS[end.month - 1]} {end.day}"
    updated = f"{MONTHS[today.month - 1]} {today.day}, {today.year}"

    OUT.mkdir(exist_ok=True)
    items = []
    for slug, city, state, sid, station in CITIES:
        rows = fetch(sid, f"{year}-01-01", end.isoformat())
        if len(rows) < 30:
            print(f"skip {city}: {len(rows)} days")
            continue
        s = stats(rows)
        hot, cold = s["hot"], s["cold"]
        desc = (f"{city}'s {year}{'' if complete else ' so far'}, every day: hottest {round(hot['highF'])}° on "
                f"{short(hot['date'])}, coldest {round(cold['lowF'])}° on {short(cold['date'])}, "
                f"{s['d90']} days at 90° or more. From NOAA records at {station}.")
        cards = "\n".join(
            f'    <div class="stat"><dd>{html.escape(v)}</dd><dt>{html.escape(l)}</dt><span>{html.escape(n)}</span></div>'
            for v, l, n in stat_cards(s))
        table = "\n".join(
            f"        <tr><td>{m['month']}</td><td>{m['avgHi']:.0f}°</td><td>{m['avgLo']:.0f}°</td>"
            f"<td>{m['max']:.0f}°</td><td>{m['min']:.0f}°</td><td>{fmt_in(m['precip'])}</td>"
            f"<td>{m['snow']:.1f}</td></tr>"
            for m in monthly(rows))
        data = json.dumps([{"date": r["date"], "highF": r["highF"], "lowF": r["lowF"]} for r in rows],
                          separators=(",", ":"))
        (OUT / f"{slug}.html").write_text(PAGE.format(
            title=html.escape(f"{city} weather in {year}: every day's high and low — Backyard Weather"),
            desc=html.escape(desc), city=html.escape(city), year=year, station=html.escape(station),
            sid=sid, through=through, cards=cards, table=table, data=data, updated=updated))
        items.append((slug, city, state, cold["lowF"], hot["highF"]))
        print(f"{city}: {len(rows)} days, {round(cold['lowF'])}° to {round(hot['highF'])}°")

    # Every city's span on one shared scale, so the rows compare: Phoenix's bar starts well to
    # the right of Minneapolis's instead of every bar filling the row.
    gmin = min(i[3] for i in items)
    gmax = max(i[4] for i in items)
    pct = lambda v: (v - gmin) / (gmax - gmin) * 100
    lis = []
    for slug, city, state, lo, hi in items:
        lis.append(
            f'    <li><a href="{slug}.html"><span class="c-name">{html.escape(city)}, {state}</span>'
            f'<span class="c-span"><span class="c-lo">{round(lo)}°</span>'
            f'<span class="c-track"><span class="c-bar" style="left:{pct(lo):.1f}%;width:{pct(hi) - pct(lo):.1f}%;'
            f'background:linear-gradient(90deg, {gradient(lo, hi)})"></span></span>'
            f'<span class="c-hi">{round(hi)}°</span></span></a></li>')
    (OUT / "index.html").write_text(INDEX.format(
        year=year, count=len(lis), items="\n".join(lis), through=through, updated=updated))


if __name__ == "__main__":
    main()
