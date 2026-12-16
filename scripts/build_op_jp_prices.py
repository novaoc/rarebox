#!/usr/bin/env python3
"""Build public/op-jp-prices.json — market prices for Japanese One Piece
cards, keyed exactly as opNormalizeJapaneseCard expects:
`"<CARD-NUMBER>|"` (base printing) and `"<CARD-NUMBER>|parallel"` (any _pN).

TCGplayer has NO Japanese One Piece category (verified 2026-08-08 against
tcgcsv's category list — only EN category 68 and Pokemon Japan 85), so this
was a stub writing an empty prices map since it landed. PriceCharting DOES
cover JP One Piece with per-set consoles ("One Piece Japanese Romance Dawn")
and bracketed variants ("Roronoa Zoro [Alternate Art] OP01-001"), searchable
by card number through the same public JSON endpoint the app already uses.

Etiquette: the full number list is ~2,600 searches, too many for a daily
walk — so a FULL pass runs only when the output is empty/missing (seeding),
and daily runs refresh a rotating 1/7 shard (~370 queries, merged over the
existing map). The top-level stamp is the last successful refresh, NOT a
freshness guarantee for all cards. Only updated[key] dates that quote.

Variant mapping: a product with no bracket (or a bracket that's just a set
qualifier like "[PRB-02]") is the base printing; bracketed printings
([Alternate Art], [Manga], [25th Anniversary], …) are parallels — the app
folds every _pN onto one "parallel" key, so parallels take the LOWEST
bracketed price (a p2 owner must not be valued at the p1 Shonen Jump price).

    python3 scripts/build_op_jp_prices.py           # shard (or full if empty)
    python3 scripts/build_op_jp_prices.py --full    # force full pass
"""

import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zlib import crc32

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "op-jp-prices.json"
INDEX = ROOT / "public" / "op-jp-index.json"

HEADERS = {
    "User-Agent": "Rarebox/1.4 (+https://rarebox.io)",
    "Accept": "application/json",
}
PC_SEARCH = "https://www.pricecharting.com/search-products"
THROTTLE = 0.25
SHARDS = 7

# Brackets that scope a product to a reprint set rather than a variant
SET_QUALIFIER = re.compile(r"^(OP|EB|ST|PRB)-?\d", re.I)


class Blocked(Exception):
    """Upstream is bot-gating us (Cloudflare challenge, 2026-10). Retrying is
    pointless and rude — every query burns ~5s without ever yielding data."""


def _looks_blocked(text: str) -> bool:
    # Cloudflare's "Just a moment..." challenge (and other HTML walls) come back
    # as an HTML page; the real API returns a JSON object.
    return (text or "").lstrip().startswith("<")


def fetch(url: str, retries: int = 2) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                body = resp.read().decode()
        except urllib.error.HTTPError as e:
            if e.code == 403:  # Cloudflare access denied — not transient
                raise Blocked() from e
            if attempt >= retries:
                raise
            time.sleep(1.5 * (attempt + 1))
            continue
        except Exception:  # noqa: BLE001
            if attempt >= retries:
                raise
            time.sleep(1.5 * (attempt + 1))
            continue
        if _looks_blocked(body):
            raise Blocked()
        return body
    raise Blocked()


def parse_price(v):
    try:
        n = float(str(v).replace("$", "").replace(",", ""))
        return n if math.isfinite(n) and n >= 0 else None
    except (TypeError, ValueError):
        return None


def classify(product_name: str, number: str):
    """→ ('base'|'parallel'|None). None = not this card."""
    name = product_name or ""
    if number.lower() not in name.lower():
        return None
    brackets = re.findall(r"\[([^\]]+)\]", name)
    variantish = [b for b in brackets if not SET_QUALIFIER.match(b.strip())]
    return "parallel" if variantish else "base"


def lookup(number: str):
    q = urllib.parse.quote(f"one piece japanese {number}")
    try:
        data = json.loads(fetch(f"{PC_SEARCH}?type=prices&q={q}"))
    except Blocked:
        raise
    except Exception:  # noqa: BLE001
        return {}
    products = data if isinstance(data, list) else data.get("products", [])
    out = {}
    for p in products:
        if "one piece japanese" not in (p.get("consoleName") or "").lower():
            continue
        kind = classify(p.get("productName", ""), number)
        price = parse_price(p.get("price1"))
        if kind is None or price is None:
            continue
        if kind == "base":
            # first base hit wins (PC ranks the native printing first)
            out.setdefault(f"{number.upper()}|", price)
        else:
            key = f"{number.upper()}|parallel"
            out[key] = min(out.get(key, price), price)
    return out


def shard_for(number: str) -> int:
    # Python's hash() is randomized per process; CI starts a new one daily.
    return crc32(number.upper().encode()) % SHARDS


def main() -> int:
    full = "--full" in sys.argv
    today = datetime.now(timezone.utc).date()
    stamp = today.isoformat()
    idx = json.loads(INDEX.read_text())
    numbers = sorted({c["number"] for cards in idx["cards"].values() for c in cards if c.get("number")})

    existing, updated = {}, {}
    if OUT.exists():
        try:
            old = json.loads(OUT.read_text())
            existing = old.get("prices", {}) or {}
            # Never infer dates for untouched legacy quotes from a shard stamp.
            updated = {k: date for k, date in (old.get("updated") or {}).items() if k in existing}
        except (ValueError, OSError):
            pass
    if not existing:
        full = True  # first real run seeds everything

    if full:
        todo = numbers
    else:
        shard = today.toordinal() % SHARDS
        todo = [n for n in numbers if shard_for(n) == shard]
    print(f"{len(numbers)} numbers, querying {len(todo)} ({'full' if full else 'shard'})")

    prices = dict(existing)
    hit = 0
    for i, number in enumerate(todo):
        try:
            found = lookup(number)
        except Blocked:
            print("PriceCharting is bot-gating (Cloudflare) — aborting shard, "
                  "keeping existing prices", file=sys.stderr)
            return 1
        if found:
            hit += 1
            # a refreshed number replaces BOTH its keys (a vanished parallel
            # listing must not leave a stale price behind)
            for key in (f"{number.upper()}|", f"{number.upper()}|parallel"):
                prices.pop(key, None)
                updated.pop(key, None)
            prices.update(found)
            updated.update(dict.fromkeys(found, stamp))
        if i and i % 200 == 0:
            print(f"  {i}/{len(todo)} ({hit} hits)")
        time.sleep(THROTTLE)

    if not hit:
        print("no Japanese One Piece quotes refreshed — keeping existing prices", file=sys.stderr)
        return 1
    if full and len(prices) < 500:  # PC covers far more than this — bad pass
        print(f"only {len(prices)} prices on a full pass — refusing to overwrite", file=sys.stderr)
        return 1

    pending = OUT.with_suffix(".json.tmp")
    pending.write_text(json.dumps({
        "stamp": stamp,
        "source": "pricecharting",
        "prices": prices,
        "updated": updated,
    }, separators=(",", ":")))
    pending.replace(OUT)
    print(f"wrote {OUT.name}: {len(prices)} price keys ({hit}/{len(todo)} queried numbers hit)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
