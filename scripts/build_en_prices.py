#!/usr/bin/env python3
"""Build public/en-prices.json — TCGplayer market prices for English Pokémon
cards, keyed by `{pokemontcg_set_id}-{normalized_number}` (lowercase, no
leading zeros: "001/217" → "1", "TG07" → "tg7", "SWSH001" → "swsh1" — the
same normalization as priceHistory.js's normNumber).

Why: since Ascended Heroes (me2pt5, 2026-01-30) api.pokemontcg.io lists new
sets' cards but omits `tcgplayer.prices` entirely (URL only) — verified
2026-07-18 against me2pt5-1 (URL only) vs me1-1 (full prices). Rarebox
single-sourced EN spot prices from that field, so every me2pt5+ card showed
no market price in browse/search/shelf refresh. This asset is a FALLBACK:
the app only uses it where the live payload carries no usable prices.

Group → pokemontcg-set mapping is exact and data-driven (no fuzzy/name
matching, no release-date cutoff), from three maintained sources:
  0. explicit: a small hand-verified tcgcsv groupId → pokemontcg set id map
     (EXPLICIT_GROUPS below) for sets whose tcgcsv abbreviation disagrees
     with pokemontcg's ptcgoCode AND that the history repo has not mapped yet
     — e.g. Pitch Black (me5): tcgcsv group 24688 abbreviates ME05
     while pokemontcg's ptcgoCode is PBL, so neither data-driven join fires.
  1. history: rarebox-price-history `maps/groups.json` — the daily-maintained
     tcgcsv groupId → pokemontcg set id map that repo's ingest already uses
     (covers groups whose abbreviation disagrees with ptcgoCode).
  2. static: the upstream compatibility set list — its `ptcgoCode` equals tcgcsv's
     group abbreviation for modern sets (ASC → me2pt5, POR → me3,
     CRI → me4, BLK → zsv10pt5, …), normalized uppercase-alphanumeric.
Precedence explicit > history (groupId-exact) > ptcgo; conflicts are logged.
Unmapped groups are skipped and logged — a brand-new set self-heals as soon
as any source maps it, and the explicit map is a stopgap until it does.

One safe market variant per card, picked with the app's getMarketPrice
priority (holofoil → 1st-edition-holo → unlimited-holo → reverse-holo →
normal → 1st-edition-normal, then first available), marketPrice else
midPrice. Variant printings ("Erika's Oddish (Poke Ball)") share the base
card's Number — skipped so keys stay unambiguous (same rule as
build_jp_prices.py). $0 stays 0; unknown stays absent (null).

Same tcgcsv etiquette as the other build scripts: CI-only, custom UA,
100ms between requests, last-updated stamp check.

    python3 scripts/build_en_prices.py
"""

import json
import math
import re
import sys
import time
import urllib.request
from pathlib import Path

TCGCSV = "https://tcgcsv.com/tcgplayer"
EN_CATEGORY = 3  # "Pokemon" (English) on tcgcsv
PKM_SETS = "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/sets/en.json"
HIST_GROUPS = "https://raw.githubusercontent.com/novaoc/rarebox-price-history/main/maps/groups.json"
OUT = Path(__file__).resolve().parent.parent / "public" / "en-prices.json"

HEADERS = {
    "User-Agent": "Rarebox/1.4 (+https://rarebox.io)",
    "Accept": "application/json",
}

# tcgcsv subTypeName (lowercased) in the app's getMarketPrice priority order
# Keys already used by saved shelves. Do not synthesize a normal price from a
# holo or silently assign a subtype the current card doesn't actually carry.
VARIANT_KEYS = {
    "normal": "normal",
    "holofoil": "holofoil",
    "reverse holofoil": "reverseHolofoil",
    # TCGCSV uses bare "1st Edition" and "Unlimited" for non-holo
    # printings of the early Jungle/Fossil, Rocket, Gym and Neo sets.
    "1st edition": "1stEditionNormal",
    "unlimited": "unlimitedNormal",
    "1st edition normal": "1stEditionNormal",
    "1st edition holofoil": "1stEditionHolofoil",
    "unlimited normal": "unlimitedNormal",
    "unlimited holofoil": "unlimitedHolofoil",
    "shadowless normal": "shadowlessNormal",
    "shadowless holofoil": "shadowlessHolofoil",
}
SCHEMA = 2
# Same wire format, more complete printing coverage. Rebuild existing v2
# assets even when the source stamp did not change after deploying this fix.
VARIANT_REVISION = 2

VARIANT_PRIORITY = [
    "holofoil",
    "1st edition holofoil",
    "unlimited holofoil",
    "reverse holofoil",
    "normal",
    "1st edition normal",
    "1st edition",
    "unlimited normal",
    "unlimited",
]

# Explicit, hand-verified tcgcsv groupId → pokemontcg set id overrides for
# sets neither the history map nor the ptcgoCode join covers. Highest
# precedence. Keep this SMALL and delete entries once an upstream source
# maps the group (the join self-heals). Verified 2026-07-18:
#   24688 "Pitch Black" (tcgcsv abbrev ME05) → me5; pokemontcg
#   ptcgoCode is PBL, so the ptcgo join can't match ME05.
EXPLICIT_GROUPS = {
    "24688": "me5",
    "24722": "me55",   # 30th Celebration; shares abbreviation 30C with Classic
    "24837": "me55c",  # 30th Celebration: Classic Collection
}

# Known-broken sets the join must cover (CI tripwire, not mapping logic —
# mapping above is fully data-driven / explicit). me5 is covered by the
# explicit override above and is now required coverage.
REQUIRED_SETS = {"me2pt5": 100, "me3": 100, "me4": 100, "me5": 50, "me55": 100, "me55c": 20, "me6": 80}
MIN_PRICED_CARDS = 10000


def fetch(url: str, timeout: int = 30, retries: int = 2):
    """Retry transient upstream failures with bounded backoff."""
    req = urllib.request.Request(url, headers=HEADERS)
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode()
        except Exception:  # noqa: BLE001
            if attempt >= retries:
                raise
            time.sleep(1.5 * (attempt + 1))


def norm_code(s: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (s or "").upper())


def norm_number(num: str) -> str:
    """MUST mirror normEnNumber in src/services/tcg/enPrices.js (and
    priceHistory.js's normNumber): '001/217'→'1', 'TG07'→'tg7'."""
    n = str(num or "").split("/")[0].strip().lower()
    n = re.sub(r"^0+(?=[a-z0-9])", "", n)
    m = re.match(r"^([a-z]+)0*(\d.*)$", n)
    if m:
        n = m.group(1) + m.group(2)
    return n


def card_key(set_id: str, number: str) -> str:
    return f"{set_id.lower()}-{norm_number(number)}"


def ptcgo_join(sets: list) -> dict:
    """Keep the old API's newest-first ordering for compatibility."""
    out = {}
    for s in sorted(sets, key=lambda row: row.get("releaseDate") or "", reverse=True):
        code = norm_code(s.get("ptcgoCode"))
        if not code:
            continue
        if code in out and out[code] != s["id"]:
            print(f"  ptcgo collision {code}: {out[code]} vs {s['id']} — keeping {out[code]}",
                  file=sys.stderr)
            continue
        out[code] = s["id"]
    return out


def load_pokemontcg_sets() -> list:
    """Static compatibility data preserves the IDs already in shelves/history."""
    return json.loads(fetch(PKM_SETS))


def pick_variant_price(subtypes: dict):
    """One market price per card in getMarketPrice's priority order.
    `is not None` keeps $0 valid; all-None subtypes fall through."""
    for name in VARIANT_PRIORITY:
        v = subtypes.get(name)
        if v is not None:
            return v
    for v in subtypes.values():
        if v is not None:
            return v
    return None


def resolve_set_owners(groups, history, by_ptcgo):
    """One group per set: explicit beats history, which beats abbreviations.

    BST is shared by EX Battle Stadium and Battle Styles. Sorting by group
    ID and taking the first card number would attach a Blaziken to a
    Victreebel. Never break an equal-priority tie by choosing a group.
    """
    candidates = {}
    for g in groups:
        gid = str(g["groupId"])
        code = norm_code(g.get("abbreviation"))
        for rank, sid in enumerate((EXPLICIT_GROUPS.get(gid), history.get(gid), by_ptcgo.get(code))):
            if sid:
                candidates.setdefault(sid, {}).setdefault(rank, set()).add(gid)
                break
    owners = {}
    for sid, ranks in candidates.items():
        best = ranks[min(ranks)]
        if len(best) == 1:
            owners[next(iter(best))] = sid
    return owners


def unique_products(set_id, products):
    """Exclude ambiguous numbers; don't promote a variant if a base lacks a quote."""
    candidates = {}
    for product in products:
        number = next((e["value"] for e in product.get("extendedData", [])
                       if e.get("name") == "Number"), "")
        if not number or not norm_number(number):
            continue
        key = card_key(set_id, number)
        # Prefer an unqualified card to an identically numbered special
        # printing. Keep unique-number Full Art and Secret Rare products.
        name = product.get("name", "")
        tagged = bool(re.search(r"(?:\((?!.*/)[^)]+\)|\[[^]]+\])\s*$", name))
        candidates.setdefault(key, {}).setdefault(tagged, set()).add(product["productId"])
    for key, choices in candidates.items():
        best = choices.get(False) or choices[True]
        if len(best) == 1:
            yield key, next(iter(best))


def main() -> int:
    stamp = fetch("https://tcgcsv.com/last-updated.txt").strip()
    if OUT.exists():
        try:
            asset = json.loads(OUT.read_text())
            if (asset.get("stamp") == stamp and asset.get("schema") == SCHEMA
                    and asset.get("variantRevision") == VARIANT_REVISION):
                print(f"up to date ({stamp}), nothing to do")
                return 0
        except (ValueError, OSError):
            pass

    # ── mapping sources ──
    by_ptcgo = ptcgo_join(load_pokemontcg_sets())
    hist = json.loads(fetch(HIST_GROUPS))[str(EN_CATEGORY)]
    if len(by_ptcgo) < 50 or sum(bool(v) for v in hist.values()) < 50:
        print("mapping sources look incomplete — keeping last snapshot", file=sys.stderr)
        return 1
    print(f"mapping: {len(by_ptcgo)} ptcgo codes, {sum(1 for v in hist.values() if v)} history groups")

    groups = json.loads(fetch(f"{TCGCSV}/{EN_CATEGORY}/groups"))["results"]
    print(f"{len(groups)} English Pokemon groups")

    prices: dict[str, float] = {}
    variants: dict[str, dict] = {}
    covered: dict[str, int] = {}
    skipped = []
    failed = []
    owners = resolve_set_owners(groups, hist, by_ptcgo)
    for g in sorted(groups, key=lambda g: g["groupId"]):
        gid = str(g["groupId"])
        set_id = owners.get(gid)
        if not set_id:
            skipped.append(g.get("abbreviation") or g.get("name") or gid)
            continue
        try:
            prods = json.loads(fetch(f"{TCGCSV}/{EN_CATEGORY}/{gid}/products"))["results"]
            rows = json.loads(fetch(f"{TCGCSV}/{EN_CATEGORY}/{gid}/prices"))["results"]
        except Exception as e:  # noqa: BLE001
            print(f"  {set_id} ({g.get('abbreviation')}): fetch failed ({e})", file=sys.stderr)
            failed.append(gid)
            continue

        by_pid: dict[int, dict] = {}
        variants_by_pid: dict[int, dict] = {}
        for r in rows:
            p = r.get("marketPrice")
            if p is None:
                p = r.get("midPrice")
            cur = by_pid.setdefault(r["productId"], {})
            subtype = (r.get("subTypeName") or "Normal").strip().lower()
            key = VARIANT_KEYS.get(subtype)
            if key:
                cur[subtype] = p
                actual = {out: round(float(r[field]), 2) for out, field in
                          (("market", "marketPrice"), ("mid", "midPrice"))
                          if isinstance(r.get(field), (int, float))
                          and math.isfinite(r[field]) and r[field] >= 0}
                if actual:
                    variants_by_pid.setdefault(r["productId"], {})[key] = actual

        for key, pid in unique_products(set_id, prods):
            price = pick_variant_price(by_pid.get(pid, {}))
            exact = variants_by_pid.get(pid)
            if (type(price) in (int, float) and math.isfinite(price) and price >= 0 and exact):
                prices[key] = round(price, 2)
                variants[key] = exact
                covered[set_id] = covered.get(set_id, 0) + 1
        time.sleep(0.1)  # tcgcsv asks for ~10 req/s max

    print(f"{len(covered)} sets joined, {len(prices)} priced cards; "
      f"{len(skipped)} groups unmapped: {', '.join(skipped[:12])}")

    # ── guards: refuse to publish a bad pull ──
    if failed:
        print(f"{len(failed)} mapped group pulls failed — keeping last snapshot", file=sys.stderr)
        return 1
    if len(prices) < MIN_PRICED_CARDS:  # English category is far bigger — bad pull
        print(f"only {len(prices)} priced cards — refusing to overwrite", file=sys.stderr)
        return 1
    bad = False
    for sid, minimum in REQUIRED_SETS.items():
        n = covered.get(sid, 0)
        if n < minimum:
            print(f"REQUIRED set {sid}: only {n} priced cards (need {minimum}) — mapping broke?",
                  file=sys.stderr)
            bad = True
    if bad:
        return 1
    pending = OUT.with_suffix(".json.tmp")
    pending.write_text(json.dumps({"schema": SCHEMA, "variantRevision": VARIANT_REVISION,
                                   "stamp": stamp, "prices": prices, "variants": variants}, separators=(",", ":")))
    pending.replace(OUT)
    print(f"wrote {OUT.name}: {len(prices)} priced cards "
      f"({OUT.stat().st_size // 1024}KB, stamp {stamp})")
    print("sanity: " + "  ".join(
        f"{sid}={covered.get(sid, 0)}" for sid in ["me2pt5", "me3", "me4", "me5", "me1", "sv8"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
