#!/usr/bin/env python3
"""Build public/riftbound-prices.json — TCGplayer market prices for every
Riftbound card, keyed by TCGplayer product id.

Pulls tcgcsv.com's daily TCGplayer dump (Riftbound = category 89). tcgcsv is
backend-only by policy (no CORS, custom User-Agent required, re-sync only when
last-updated.txt changes) — so this runs as a build/CI script and the app
ships the result as a static asset, same as the scan indexes. riftcodex.com
card objects carry the same `tcgplayer_id`, so the client joins prices
exactly — no fuzzy name/number matching.

Run daily via .github/workflows/refresh-data.yml, or manually:

    python3 scripts/build_riftbound_prices.py
"""

import json
import math
import sys
import time
import urllib.request
from pathlib import Path

TCGCSV = "https://tcgcsv.com/tcgplayer"
RIFTBOUND_CATEGORY = 89  # "Riftbound League of Legends Trading Card Game"
OUT = Path(__file__).resolve().parent.parent / "public" / "riftbound-prices.json"

HEADERS = {
    "User-Agent": "Rarebox/1.4 (+https://rarebox.io)",
    "Accept": "application/json",
}


def fetch(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode()


def valid(v):
    return type(v) in (float, int) and math.isfinite(v) and v >= 0


def tcg_rows(url):
    data = json.loads(fetch(url))
    rows = data["results"]
    if (not data.get("success", True) or data.get("errors")
            or not isinstance(rows, list) or data.get("totalItems", len(rows)) != len(rows)):
        raise ValueError(f"incomplete TCGCSV response: {url}")
    return rows


def main() -> int:
    stamp = fetch("https://tcgcsv.com/last-updated.txt").strip()

    # Skip the sync entirely if the dump hasn't changed since the last build.
    if OUT.exists():
        try:
            old = json.loads(OUT.read_text())
            if old.get("stamp") == stamp and old.get("market"):
                print(f"up to date ({stamp}), nothing to do")
                return 0
        except (ValueError, OSError):
            pass  # unreadable previous file — rebuild

    groups = tcg_rows(f"{TCGCSV}/{RIFTBOUND_CATEGORY}/groups")
    print(f"{len(groups)} groups: {', '.join(g['name'] for g in groups)}")

    prices: dict[str, dict] = {}
    market = {}  # separate market-only quotes from midPrice display fallbacks
    for g in groups:
        rows = tcg_rows(f"{TCGCSV}/{RIFTBOUND_CATEGORY}/{g['groupId']}/prices")
        for row in rows:
            pid = str(row.get("productId", ""))
            if not pid.isdigit():
                continue
            sub = (row.get("subTypeName") or "").strip().lower()
            if sub not in ("normal", "foil"):
                continue
            quote = row.get("marketPrice")
            value = quote if valid(quote) else row.get("midPrice")
            if valid(value):
                prices.setdefault(pid, {"normal": None, "foil": None})[sub] = value
            # Include a null for published finishes with no Market Price,
            # so a foil-only market cannot be mistaken for a missing normal.
            record = market.setdefault(pid, {})
            record[sub] = quote if sub not in record and valid(quote) else None
        time.sleep(0.1)  # tcgcsv asks for ~10 req/s max

    if not any(valid(v) for row in market.values() for v in row.values()):
        print("no Riftbound markets — refusing to overwrite", file=sys.stderr)
        return 1

    if len(prices) < 500:  # all sets combined are well past this — bad pull
        print(f"only {len(prices)} priced products — refusing to overwrite", file=sys.stderr)
        return 1

    pending = OUT.with_suffix(".json.tmp")
    pending.write_text(json.dumps({"stamp": stamp, "prices": prices, "market": market}, separators=(",", ":")))
    pending.replace(OUT)
    print(f"wrote {OUT.name}: {len(prices)} priced products (stamp {stamp})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
