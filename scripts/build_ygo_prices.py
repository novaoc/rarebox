#!/usr/bin/env python3
"""Build public/ygo-prices.json — TCGplayer market prices for Yu-Gi-Oh!,
keyed `{setSlug}|{SET_CODE}|{raritySlug}` (+ a `{setSlug}|{SET_CODE}` key
when the code resolves to exactly one product and edition). "market" is
limited to exact rarity-qualified TCGplayer Market Price keys. Missing quotes
and ambiguous printings are never filled with a median asking price.

Why: the 2026-06-12 audit found YGOPRODeck's price fields structurally
unusable — median 68.8% drift vs TCGplayer market, 72.8% of cards >25% off.
`set_price` is a stale low-listing snapshot (Retro Pack BEWD $2,999.98 vs
$114.99 market) and `tcgplayer_price` is the card's CHEAPEST printing
(LOB-001 Blue-Eyes $0.15). TCGplayer market via tcgcsv is the cure.

Request economy (tcgcsv asks ≤10k/day):
- prices: per-group JSON (one /prices request per group, ~660/day — the
  daily ppmd.7z archive was withdrawn by tcgcsv in 2026-10, see below)
- product metadata (Number/Rarity per productId — changes only when new
  sets release): cached in scripts/data/ygo_products.json, fetched only
  for missing/empty groups (including sets first cached before release)

    python3 scripts/build_ygo_prices.py
"""

import json
import math
import re
import sys
import time
import urllib.request
from pathlib import Path

TCGCSV = "https://tcgcsv.com/tcgplayer"
YGO_CATEGORY = 2
MIN_MARKET_KEYS = 20_000  # verified mature catalog: approximately 30k
MARKET_REVISION = 1
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "ygo-prices.json"
PRODUCTS_CACHE = ROOT / "scripts" / "data" / "ygo_products.json"

HEADERS = {
    "User-Agent": "Rarebox/1.4 (+https://rarebox.io)",
    "Accept": "application/json",
}


def fetch(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def slug(s: str) -> str:
    """Must match the app's yugioh set slug (utils + providers)."""
    import unicodedata
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "unknown"


def rarity_slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-")


def main() -> int:
    stamp = fetch("https://tcgcsv.com/last-updated.txt").decode().strip()
    previous = {}
    if OUT.exists():
        try:
            previous = json.loads(OUT.read_text())
            if (previous.get("stamp") == stamp and previous.get("market")
                    and previous.get("marketRevision") == MARKET_REVISION):
                print(f"up to date ({stamp}), nothing to do")
                return 0
        except (ValueError, OSError):
            pass

    groups = json.loads(fetch(f"{TCGCSV}/{YGO_CATEGORY}/groups"))["results"]
    print(f"{len(groups)} YGO groups")

    # ── product metadata: cached, incremental ──
    cache = {}
    if PRODUCTS_CACHE.exists():
        try:
            cache = json.loads(PRODUCTS_CACHE.read_text())
        except (ValueError, OSError):
            cache = {}
    failed = set()
    # Pre-announced groups may have no numbered products on the first visit.
    # Revisit them; an empty object is not a completed product map.
    todo = [g for g in groups if not cache.get(str(g["groupId"]))]
    print(f"product metadata: {len(cache)} cached groups, fetching {len(todo)}")
    for g in todo:
        gid = str(g["groupId"])
        try:
            prods = json.loads(fetch(f"{TCGCSV}/{YGO_CATEGORY}/{gid}/products"))["results"]
        except Exception as e:  # noqa: BLE001
            failed.add(gid)
            print(f"  group {gid}: {e} — product metadata unavailable", file=sys.stderr)
            continue
        m = {}
        for p in prods:
            num = rar = ""
            for e in p.get("extendedData", []):
                if e.get("name") == "Number":
                    num = (e.get("value") or "").strip().upper()
                elif e.get("name") == "Rarity":
                    rar = e.get("value") or ""
            if num:
                m[str(p["productId"])] = [num, rar]
        if m:
            cache[gid] = m
        time.sleep(0.1)
    # ── prices: per-group JSON ──
    # tcgcsv withdrew the daily ppmd.7z archive in 2026-10 (403: "temporarily
    # removed... no workarounds"). Their guidance is to pull prices via the
    # per-group /prices endpoint instead. ~660 requests/day at 100ms stagger
    # stays far under tcgcsv's ~10k/day ceiling.
    by_pid = {}
    for g in groups:
        gid = g["groupId"]
        try:
            rows = json.loads(fetch(f"{TCGCSV}/{YGO_CATEGORY}/{gid}/prices"))["results"]
        except Exception as e:  # noqa: BLE001
            failed.add(str(gid))
            print(f"  group {gid}: {e} — price pull failed", file=sys.stderr)
            continue
        # The consumer has no edition selector for YGO yet. Even when
        # just one row has market data, two rows are not interchangeable.
        for r in rows:
            pid = str(r["productId"])
            by_pid.setdefault(pid, []).append(r.get("marketPrice"))
        time.sleep(0.1)
    if failed:
        print(f"{len(failed)} incomplete YGO groups; keeping last snapshot", file=sys.stderr)
        return 1

    # ── keys ──
    # The APP looks up by YGOPRODeck set names; tcgcsv groups use TCGplayer
    # names ("The Legend of..." vs "Legend of..."). Alias each group slug to
    # the matching YGOPRODeck set slug so both naming worlds resolve.
    try:
        ygo_sets = json.loads(fetch("https://db.ygoprodeck.com/api/v7/cardsets.php"))
        ygo_slugs = {slug(s2.get("set_name") or ""): True for s2 in ygo_sets}
    except Exception:  # noqa: BLE001
        ygo_slugs = {}

    def norm_for_match(sl: str) -> str:
        sl = re.sub(r"^the-", "", sl)
        sl = re.sub(r"-(worldwide-english|1st-edition|unlimited)$", "", sl)
        return sl

    ygo_by_norm = {}
    for ys in ygo_slugs:
        ygo_by_norm.setdefault(norm_for_match(ys), ys)

    def alias_of(gslug: str):
        if gslug in ygo_slugs:
            return None  # identical — no alias needed
        hit = ygo_by_norm.get(norm_for_match(gslug))
        return hit if hit and hit != gslug else None

    gname = {str(g["groupId"]): slug(g["name"]) for g in groups}
    # Include even unpriced products in the ambiguity test. Otherwise a
    # missing high-rarity printing could be "priced" as the regular one.
    candidates = {}
    for gid, prods in cache.items():
        gslug = gname.get(gid)
        if not gslug:
            continue
        for pid, (num, rar) in prods.items():
            if not num or num in {"N/A", "N/A.", "-"}:
                continue
            rs = rarity_slug(rar)
            for name in (gslug, alias_of(gslug)):
                if not name:
                    continue
                code = f"{name}|{num}"
                candidates.setdefault(code, set()).add(pid)
                if rs:
                    candidates.setdefault(f"{code}|{rs}", set()).add(pid)

    prices, market = {}, {}
    for key, pids in candidates.items():
        if len(pids) != 1:
            continue
        quotes = by_pid.get(next(iter(pids)), [])
        if len(quotes) != 1:
            continue
        price = quotes[0]
        if type(price) not in (int, float) or not math.isfinite(price) or price < 0:
            continue
        prices[key] = round(price, 2)
        if key.count("|") == 2:
            market[key] = prices[key]

    old_market = previous.get("market") or {}
    if (len(market) < MIN_MARKET_KEYS
            or len(market.keys() & old_market.keys()) < 0.9 * len(old_market)):
        print(f"YGO coverage dropped to {len(market)} exact keys; keeping last snapshot", file=sys.stderr)
        return 1
    if todo:
        PRODUCTS_CACHE.parent.mkdir(parents=True, exist_ok=True)
        PRODUCTS_CACHE.write_text(json.dumps(cache, separators=(",", ":")))
    pending = OUT.with_suffix(".json.tmp")
    pending.write_text(json.dumps({"stamp": stamp, "marketRevision": MARKET_REVISION,
                                   "prices": prices, "market": market}, separators=(",", ":")))
    pending.replace(OUT)
    s1 = prices.get("legend-of-blue-eyes-white-dragon|LOB-001|ultra-rare")
    s2 = prices.get("metal-raiders|MRD-060|ultra-rare") or prices.get("metal-raiders|MRD-060")
    print(f"wrote {len(prices)} keys → {OUT} ({OUT.stat().st_size // 1024}KB)")
    print(f"sanity: LOB-001 Ultra={s1}  MRD-060={s2}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
