#!/usr/bin/env python3
"""Build public/name-index.json — a names-only card index for typo rescue.

Why: live card APIs have no fuzzy matching (pokemontcg.io 400s on Lucene
fuzzy operators), so a typo'd query ("charzard", "blastoyse") returns
nothing unless the user downloaded the offline card DB. This small index
lets the app's own fuzzy matcher (collapsed-substring + DL-1) rescue those
queries for every game. Names + identity only — no prices, no images
(hydrated live after a hit).

Shape: { stamp, cards: [[game, setId, number, name], ...] }
Games: pokemon (EN), one-piece, lorcana, riftbound, yugioh.
(MTG is rescued live via Scryfall's named?fuzzy= endpoint; JP Pokémon
already has jp-index.json.)

    python3 scripts/build_name_index.py
"""

import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode

OUT = Path(__file__).resolve().parent.parent / "public" / "name-index.json"
POKEMON_CATALOG = "https://raw.githubusercontent.com/novaoc/rarebox-data/main/catalog/pokemon"
HEADERS = {"User-Agent": "Rarebox/1.4 (+https://rarebox.io)", "Accept": "application/json"}


def fetch(url: str, retries: int = 4):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read().decode())
        except Exception as e:  # noqa: BLE001 — retry transient upstream errors
            last = e
            time.sleep(2.5 * (attempt + 1))
    raise last


def pokemon_names():
    """Use Rarebox's published Pokémon catalog, not the retiring API."""
    sets = fetch(f"{POKEMON_CATALOG}/sets.json")
    if len(sets) < 100:
        raise ValueError("English Pokémon set index incomplete")
    def names_for_set(sid):
        rows = fetch(f"{POKEMON_CATALOG}/sets/{sid}.json")
        return [["pokemon", sid, c["number"], c["name"], c.get("id")]
                for c in rows if c.get("number") and c.get("name")]

    # Synthetic extras can duplicate a canonical card and the current
    # hydration path only accepts canonical IDs.
    ids = [s["id"] for s in sets if not s["id"].startswith("x-")]
    with ThreadPoolExecutor(max_workers=4) as pool:
        names = [row for batch in pool.map(names_for_set, ids) for row in batch]
    if len(names) < 15000:
        raise ValueError("English Pokémon card index incomplete")
    print(f"pokemon: +{len(names)} across {len(ids)} sets", flush=True)
    return names


def riftcodex_rows(resource, **params):
    """Follow RiftCodex's page count. Its default page size is 50, not 100."""
    seen = set()
    page = 1
    while True:
        query = urlencode({**params, "page": page})
        data = fetch(f"https://api.riftcodex.com/{resource}?{query}")
        if page == 1:
            total, pages = data["total"], data["pages"]
            if not 1 <= pages <= total:
                raise ValueError(f"empty or invalid RiftCodex {resource} index")
        if (data["page"], data["total"], data["pages"]) != (page, total, pages) or not data["items"]:
            raise ValueError(f"incomplete RiftCodex {resource} page {page}")
        for row in data["items"]:
            if not row["id"] or row["id"] in seen:
                raise ValueError(f"missing or duplicate RiftCodex {resource} id on page {page}")
            seen.add(row["id"])
            yield row
        if page == pages:
            if len(seen) != total:
                raise ValueError(f"incomplete RiftCodex {resource}: {len(seen)}/{total}")
            return
        page += 1
        time.sleep(0.15)


def riftbound_names():
    names = []
    for s in riftcodex_rows("sets"):
        sid = s["set_id"]
        for c in riftcodex_rows("cards", set_id=sid):
            if c["set"]["set_id"] != sid or not c["name"] or c["collector_number"] is None:
                raise ValueError(f"invalid RiftCodex card in {sid}")
            names.append(["riftbound", sid, str(c["collector_number"]), c["name"]])
    print(f"riftbound: +{len(names)}", flush=True)
    return names


def main() -> int:
    cards = pokemon_names()

    # ── One Piece: one dump ──
    op = fetch("https://optcgapi.com/api/allSetCards/")
    for c in op:
        cards.append(["one-piece", c.get("set_id", ""), c.get("card_set_id", ""), c.get("card_name", "")])
    print(f"one-piece: +{len(op)}", flush=True)

    # ── Lorcana: per set ──
    sets = fetch("https://api.lorcast.com/v0/sets")
    for s in sets.get("results", sets) or []:
        try:
            d = fetch(f"https://api.lorcast.com/v0/sets/{s['code']}/cards")
        except Exception as e:  # noqa: BLE001
            print(f"lorcana {s.get('code')}: {e}", file=sys.stderr)
            continue
        rows = d if isinstance(d, list) else d.get("results", [])
        for c in rows:
            name = f"{c.get('name', '')} — {c['version']}" if c.get("version") else c.get("name", "")
            cards.append(["lorcana", s["code"], str(c.get("collector_number", "")), name])
        time.sleep(0.2)
    print("lorcana done", flush=True)

    # ── Riftbound: per set ──
    cards.extend(riftbound_names())

    # ── Yu-Gi-Oh!: full dump, first printing per card ──
    d = fetch("https://db.ygoprodeck.com/api/v7/cardinfo.php")
    for c in d.get("data", []):
        si = (c.get("card_sets") or [{}])[0]
        cards.append(["yugioh", si.get("set_name", ""), si.get("set_code", ""), c.get("name", "")])
    print(f"yugioh: +{len(d.get('data', []))}", flush=True)

    cards = [c for c in cards if c[3]]
    OUT.write_text(json.dumps({"stamp": time.strftime("%Y-%m-%d"), "cards": cards}, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {len(cards)} names → {OUT} ({OUT.stat().st_size // 1024}KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
