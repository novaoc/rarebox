#!/usr/bin/env python3
"""Build public/jp-index.json — a searchable ENGLISH-name index of Japanese
Pokémon cards.

Why it exists: the app's JP card source (tcgdex) carries Japanese names, so
typing "mega charizard ex" can never match a JP card. TCGplayer's "Pokemon
Japan" category (85 on tcgcsv) lists the same cards with ENGLISH product
names — this joins them: tcgcsv group abbreviations ARE tcgdex set ids, and
product Numbers match tcgdex localIds.

Output: {
  "stamp": ...,
  "cards": [[tcgdexSetId, localId, name, price, productId], ...],
  "sets": { tcgdexSetIdLower: { en, logo, scans } }
}
  - tcgdexSetId keeps tcgdex casing (SV8a, M2) so image URLs work
  - name is the cleaned ENGLISH product name ("Mega Charizard X ex")
  - productId → tcgplayer-cdn product image, the fallback for sets tcgdex
    has no scans for (the whole Mega era ships imageless on tcgdex)
  - sets.en = English set name (TCGplayer group), sets.logo = pokellector
    logo URL (matched by name slug), sets.scans = tcgdex has card scans

Same tcgcsv etiquette as the other build scripts: CI-only, custom UA,
100ms between requests, last-updated stamp check.

    python3 scripts/build_jp_index.py
"""

import json
import os
import tempfile
import re
import sys
import time
import urllib.request
from pathlib import Path

TCGCSV = "https://tcgcsv.com/tcgplayer"
TCGDEX_SETS = "https://api.tcgdex.net/v2/ja/sets"
JP_CATEGORY = 85
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "jp-index.json"
REVIEWED_PROMOS = ROOT / "src" / "data" / "jp-reviewed-promos.json"
# TCGplayer Pokemon Japan group 23826 has official Japanese sGG cards,
# but the deck is missing from TCGdex. Keep its publisher set code and
# exact TCGplayer product identifiers rather than aliasing it to English.
TCGCSV_ONLY = {"sgg": (23826, "sGG", "Gengar VMAX High-Class Deck")}
SGG_CORE = {("002", 593913), ("020", 593931)}
SGG_NUMBERS = {f"{i:03d}" for i in range(1, 21)}

HEADERS = {
    "User-Agent": "Rarebox/1.4 (+https://rarebox.io)",
    "Accept": "application/json",
}


def fetch(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode()


def clean_name(product_name: str) -> str:
    """'Mega Charizard ex - 215/186' → 'Mega Charizard ex'."""
    n = re.sub(r"\s*-\s*\d+/\d+\s*$", "", product_name or "").strip()
    return n


def local_id(number: str) -> str:
    """'001/187' → '001' (keep zero padding — tcgdex localIds are padded)."""
    return (number or "").split("/")[0].strip()


def catalog_set(group: dict, tcgdex_ids: dict):
    abbr = (group.get("abbreviation") or "").strip().lower()
    fallback = TCGCSV_ONLY.get(abbr)
    if fallback:
        gid, code, label = fallback
        return (code, label, False) if group.get("groupId") == gid else None
    code = tcgdex_ids.get(abbr)
    return (code, None, True) if code else None


def sgg_complete(cards):
    hits = [r for r in cards if str(r[0]).lower() == "sgg"]
    return len(hits) == len(SGG_NUMBERS) and {r[1] for r in hits} == SGG_NUMBERS and len({r[4] for r in hits}) == len(hits) and SGG_CORE <= {
        (r[1], r[4]) for r in hits if r[2] == "Gengar VMAX"
    }


def keep_verified_sgg(cards, sets, prior, stamp):
    if sgg_complete(cards):
        return cards
    # Do not erase verified printings if this one optional catalog source
    # times out, and don't carry an old price under a fresh snapshot date.
    if not sgg_complete(prior.get("cards", [])):
        raise ValueError("sGG catalog is missing an exact Gengar VMAX printing")
    rest = [r for r in cards if str(r[0]).lower() != "sgg"]
    old = [list(r) for r in prior["cards"] if str(r[0]).lower() == "sgg"]
    if prior.get("stamp") != stamp:
        for row in old:
            row[3] = 0
    sets["sgg"] = prior.get("sets", {}).get("sgg") or {
        "en": TCGCSV_ONLY["sgg"][2], "logo": "", "scans": False,
    }
    return rest + old


def promo_key(set_id, number):
    text = str(number).strip().split("/", 1)[0].lower()
    return str(set_id).lower(), re.sub(r"^0+(?=\d)", "", text)


def load_reviewed_promos():
    doc = json.loads(REVIEWED_PROMOS.read_text())
    groups = doc.get("groups")
    rows = doc.get("rows")
    if (doc.get("schema") != 1 or doc.get("locale") != "ja" or doc.get("categoryId") != 85
            or groups != {"M-P": 24423, "SV-P": 23779} or not isinstance(rows, list) or len(rows) != 63):
        raise ValueError("Invalid reviewed Japanese promo manifest")
    seen_codes, seen_products = set(), set()
    for sid, lid, name, pid in rows:
        code = promo_key(sid, lid)
        if (sid not in groups or not re.fullmatch(r"[0-9]{3}", lid)
                or not isinstance(pid, int) or not 10000 <= pid <= 999999999
                or not isinstance(name, str) or not 1 <= len(name) <= 180
                or code in seen_codes or pid in seen_products):
            raise ValueError("Conflicting reviewed Japanese promo manifest")
        seen_codes.add(code)
        seen_products.add(pid)
    if sum(row[0] == "M-P" for row in rows) != 60:
        raise ValueError("Unexpected reviewed Japanese promo distribution")
    return doc


def reviewed_promo_index_complete(rows, manifest):
    expected = {promo_key(sid, lid): [sid, lid, name, 0, pid] for sid, lid, name, pid in manifest["rows"]}
    seen = set()
    for row in rows:
        if len(row) != 5:
            continue
        code = promo_key(row[0], row[1])
        if code in expected:
            if code in seen or list(row) != expected[code]:
                return False
            seen.add(code)
    return len(seen) == len(expected)


def append_reviewed_promos(cards, products_by_group, manifest):
    """Accept exact pre-reviewed identities only. A failed validation aborts
    the refresh before touching the last valid snapshot."""
    groups, rows = manifest["groups"], manifest["rows"]
    by_group = {}
    for group in groups.values():
        products = products_by_group.get(group)
        if not isinstance(products, list):
            raise ValueError(f"Japanese promo group {group} unavailable; preserving prior index")
        indexed = {}
        for product in products:
            indexed.setdefault(product.get("productId"), []).append(product)
        by_group[group] = indexed
    expected = {promo_key(sid, lid): [sid, lid, name, 0, pid] for sid, lid, name, pid in rows}
    expected_ids = {row[4] for row in expected.values()}
    kept, seen = [], set()
    for existing in cards:
        code = promo_key(existing[0], existing[1])
        if code in expected or existing[4] in expected_ids:
            if (code not in expected or existing[4] != expected[code][4] or
                    code in seen or existing[2] != expected[code][2]):
                raise ValueError("Reviewed Japanese promo conflicts with another published printing")
            seen.add(code)
        else:
            kept.append(existing)
    for sid, lid, label, pid in rows:
        group = groups[sid]
        records = by_group[group].get(pid, [])
        if len(records) != 1:
            raise ValueError(f"Japanese promo SKU {pid} missing or ambiguous; preserving prior index")
        record = records[0]
        ext_numbers = [e.get("value") for e in record.get("extendedData", []) if e.get("name") == "Number"]
        product_base = f"https://www.tcgplayer.com/product/{pid}/pokemon-japan-"
        if (record.get("categoryId") != JP_CATEGORY or record.get("groupId") != group
                or str(record.get("name", "")).strip() != label
                or not str(record.get("url", "")).startswith(product_base)
                or ext_numbers != [f"{lid}/{sid}"]):
            raise ValueError(f"Japanese promo SKU {pid} source identity changed; preserving prior index")
    return kept + list(expected.values())


def write_index(snapshot):
    # Never leave a half-written public data file on failed refresh.
    temporary = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=OUT.parent, delete=False) as out:
            temporary = Path(out.name)
            json.dump(snapshot, out, separators=(",", ":"), ensure_ascii=False)
        temporary.chmod(0o644)
        os.replace(temporary, OUT)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def jp_en_names() -> dict:
    """The app's community-name table, parsed from the JS source so the
    builder can never drift from it (pokellector uses these exact names)."""
    src = (Path(__file__).resolve().parent.parent / "src" / "services" / "pokemonApi.js").read_text()
    m = re.search(r"export const JP_EN_NAMES = \{(.*?)\n\}", src, re.S)
    out = {}
    if m:
        for k, v in re.findall(r"([A-Za-z0-9]+):\s*'([^']+)'", m.group(1)):
            out[k] = v
    return out


JP_SERIES_PREFIX = [("SV", "SV"), ("SM", "SM"), ("XY", "XY"), ("BW", "BW"), ("DP", "DP"), ("M", "M"), ("S", "S")]


def jp_series(set_id: str) -> str:
    sid = set_id.upper()
    for pref, series in JP_SERIES_PREFIX:
        if sid.startswith(pref):
            return series
    return ""


def cdn_scan_exists(set_id: str) -> bool:
    """HEAD-probe one constructed scan URL — for sets whose tcgdex listing
    is empty but whose scans exist by ID pattern (sv1a and friends)."""
    series = jp_series(set_id)
    if not series:
        return False
    url = f"https://assets.tcgdex.net/ja/{series}/{set_id}/001/low.webp"
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": HEADERS["User-Agent"]})
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.status == 200
    except Exception:  # noqa: BLE001
        return False


def pokellector_logos() -> dict:
    """EN-set-name-slug → logo URL, scraped from the JP sets page."""
    try:
        req = urllib.request.Request("https://jp.pokellector.com/sets",
                                     headers={"User-Agent": "Mozilla/5.0 (Rarebox index builder)"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            html = resp.read().decode("utf-8", "ignore")
    except Exception as e:  # noqa: BLE001
        print(f"pokellector scrape failed ({e}) — logos skipped", file=sys.stderr)
        return {}
    out = {}
    for url in re.findall(r"https://den-media\.pokellector\.com/logos/[^\"]+\.logo\.\d+\.png", html):
        m = re.search(r"/logos/(.+)\.logo\.\d+\.png$", url)
        if m:
            out.setdefault(slugify(m.group(1)), url)
    print(f"pokellector: {len(out)} set logos")
    return out


def tcgdex_has_scans(set_id: str) -> bool:
    """True when tcgdex serves card scans for this set (Mega era doesn't)."""
    try:
        d = json.loads(fetch(f"https://api.tcgdex.net/v2/ja/sets/{set_id}"))
        cards = d.get("cards") or []
        if cards:
            return bool(cards[0].get("image"))
        # empty listing ≠ no scans: sv1a et al list empty but serve scans
        # by the ID pattern — probe one
        return cdn_scan_exists(set_id)
    except Exception:  # noqa: BLE001
        return True  # benign default: tcgdex URL with UI onerror fallback


def main() -> int:
    manifest = load_reviewed_promos()
    stamp = fetch("https://tcgcsv.com/last-updated.txt").strip()
    prior = {}
    if OUT.exists():
        try:
            prior = json.loads(OUT.read_text())
            if (prior.get("stamp") == stamp and sgg_complete(prior.get("cards", []))
                    and reviewed_promo_index_complete(prior.get("cards", []), manifest)):
                print(f"up to date ({stamp}), nothing to do")
                return 0
        except (ValueError, OSError):
            pass

    # tcgdex set ids with their exact casing, keyed lowercase for the join
    tcgdex_ids = {s["id"].lower(): s["id"] for s in json.loads(fetch(TCGDEX_SETS))}

    groups = json.loads(fetch(f"{TCGCSV}/{JP_CATEGORY}/groups"))["results"]
    print(f"{len(groups)} Pokemon Japan groups")

    logos = pokellector_logos()
    en_names = jp_en_names()
    cards = []
    sets_meta = {}
    promo_products = {}
    for g in groups:
        abbr = (g.get("abbreviation") or "").strip()
        target = catalog_set(g, tcgdex_ids)
        if not target:
            continue  # no verified stable set identity
        set_id, verified_label, may_have_scans = target
        en_name = re.sub(r"\s*\(.*\)$", "", g.get("name") or "").strip()
        # logo match: community name (the app's table) first, then the
        # tcgcsv group name, then containment fuzz
        community = verified_label or en_names.get(set_id, "")
        logo = logos.get(slugify(community)) or logos.get(slugify(en_name)) or ""
        if not logo:
            for lslug, lurl in logos.items():
                if lslug and (lslug in slugify(en_name) or slugify(en_name) in lslug):
                    logo = lurl
                    break
        sets_meta[set_id.lower()] = {
            "en": community or en_name,
            "logo": logo,
            "scans": may_have_scans and tcgdex_has_scans(set_id),
        }
        try:
            prods = json.loads(fetch(f"{TCGCSV}/{JP_CATEGORY}/{g['groupId']}/products"))["results"]
            rows = json.loads(fetch(f"{TCGCSV}/{JP_CATEGORY}/{g['groupId']}/prices"))["results"]
        except Exception as e:  # noqa: BLE001
            print(f"  {abbr}: fetch failed ({e}) — skipping", file=sys.stderr)
            continue

        if manifest["groups"].get(set_id) == g["groupId"]:
            promo_products[g["groupId"]] = prods

        by_pid: dict[int, float] = {}
        for r in rows:
            p = r.get("marketPrice") or r.get("midPrice")
            if p and (r["productId"] not in by_pid or (r.get("subTypeName") or "").lower() == "normal"):
                by_pid[r["productId"]] = round(p, 2)

        for p in prods:
            number = next((e["value"] for e in p.get("extendedData", []) if e.get("name") == "Number"), "")
            if not number:
                continue  # sealed
            # variant printings ("(Mirror Foil)") share the base Number — skip
            m = re.search(r"\(((?!.*/)[^)]+)\)\s*$", p.get("name", ""))
            if m and re.search(r"[a-zA-Z]", m.group(1)):
                continue
            name = clean_name(p.get("name", ""))
            lid = local_id(number)
            if not name or not lid:
                continue
            cards.append([set_id, lid, name, by_pid.get(p["productId"]) or 0, p["productId"]])
        time.sleep(0.1)

    cards = keep_verified_sgg(cards, sets_meta, prior, stamp)
    cards = append_reviewed_promos(cards, promo_products, manifest)
    write_index({"stamp": stamp, "cards": cards, "sets": sets_meta})
    nologo = [k for k, v in sets_meta.items() if not v["logo"]]
    noscan = [k for k, v in sets_meta.items() if not v["scans"]]
    print(f"sets: {len(sets_meta)} | missing logos: {len(nologo)} {nologo[:8]} | tcgdex scanless: {noscan[:10]}")
    print(f"wrote {len(cards)} JP cards → {OUT} ({OUT.stat().st_size // 1024}KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
