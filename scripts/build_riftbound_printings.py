#!/usr/bin/env python3
"""Generate the same-origin Riftbound search catalogue, without prices.

Reads the public Rarebox Data mirror at one immutable Git revision. It
must have a complete set manifest and each corresponding RiftCodex set
export. The result is safe to regenerate; any invalid source leaves the
old asset intact. Run from the repo root or pass --output explicitly.

Row fields: id, printed code, collector number, name, rarity,
TCGplayer product ID, artwork URL, variant bits (alt 1, over 2, sign 4).
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit

REPO = "novaoc/rarebox-data"
RAW = f"https://raw.githubusercontent.com/{REPO}"
MAIN = f"https://api.github.com/repos/{REPO}/commits/main"
OUTPUT = Path(__file__).resolve().parent.parent / "public" / "riftbound-printings.json"
UA = "Rarebox/1.6 (+https://rarebox.io)"
SOURCE_SHA = re.compile(r"[0-9a-f]{40}")
SET_CODE = re.compile(r"[A-Z0-9_-]{1,24}")
ID = re.compile(r"[a-f0-9]{24}")
PID = re.compile(r"[1-9][0-9]{0,9}")
MEDIA_HOSTS = {"cmsassets.rgpub.io", "cdn.rgpub.io"}
MIN_SETS = 8
MIN_CARDS = 1000
MAX_BYTES = 5_000_000


def read(url):
    last = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=12) as response:
                data = response.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise ValueError(f"oversized response: {url}")
            return json.loads(data), hashlib.sha256(data).hexdigest()
        except (OSError, ValueError) as error:
            last = error
            if attempt < 2:
                time.sleep(1 + attempt)
    raise last


def text(value, field, max_len, allow_empty=False):
    if not isinstance(value, str) or len(value) > max_len or (not value.strip() and not allow_empty):
        raise ValueError(f"invalid {field}: {value!r}")
    if any(ord(c) < 32 for c in value):
        raise ValueError(f"invalid control character in {field}")
    return value


def extract_card(card, set_id):
    if card.get("set", {}).get("set_id") != set_id:
        raise ValueError(f"wrong-set card in {set_id}")
    native = text(card.get("id"), "provider ID", 24)
    if not ID.fullmatch(native):
        raise ValueError(f"invalid native ID in {set_id}")
    printed = text(card.get("riftbound_id"), "printed code", 80, True).lower()
    if printed and not re.fullmatch(re.escape(set_id.lower()) + r"-[a-z0-9*]+(?:-[a-z0-9*]+){0,3}", printed):
        raise ValueError(f"invalid printing code {printed!r} in {set_id}")
    number = card.get("collector_number")
    if not isinstance(number, (int, str)) or isinstance(number, bool):
        raise ValueError(f"missing collector number for {native}")
    number = text(str(number), "collector number", 30)
    name = text(card.get("name"), "printing name", 200)
    rarity = text((card.get("classification") or {}).get("rarity") or "", "rarity", 60, True)
    product = str(card.get("tcgplayer_id") or "")
    if product and not PID.fullmatch(product):
        raise ValueError(f"invalid TCGplayer ID for {native}")
    media = text((card.get("media") or {}).get("image_url") or "", "artwork URL", 1024, True)
    parts = urlsplit(media)
    if media and (parts.scheme != "https" or parts.netloc not in MEDIA_HOSTS):
        raise ValueError(f"unrecognized artwork source for {native}")
    md = card.get("metadata") or {}
    bits = sum(bit for flag, bit in [("alternate_art", 1), ("overnumbered", 2), ("signature", 4)] if md.get(flag) is True)
    return [native, printed, number, name, rarity, product, media, bits]


def build(revision):
    root = f"{RAW}/{revision}"
    manifest, manifest_hash = read(f"{root}/catalog/riftbound/sets.json")
    if not isinstance(manifest, list) or len(manifest) < MIN_SETS:
        raise ValueError("Riftbound set manifest did not have the minimum viable coverage")
    sizes = {}
    for entry in manifest:
        set_id = entry.get("id")
        size = entry.get("total")
        if not isinstance(set_id, str) or not SET_CODE.fullmatch(set_id) or set_id in sizes or type(size) is not int or size < 1:
            raise ValueError(f"invalid manifest set {set_id!r}")
        sizes[set_id] = size
    if sum(sizes.values()) < MIN_CARDS:
        raise ValueError("Riftbound manifest sharply below expected card count")

    def get_set(entry):
        sid = entry["id"]
        source, source_hash = read(f"{root}/raw/riftcodex/cards-{sid}.json")
        if not isinstance(source, list) or len(source) != sizes[sid]:
            raise ValueError(f"source {sid} did not match its recorded set count {sizes[sid]}")
        rows = sorted((extract_card(row, sid) for row in source), key=lambda row: row[0])
        if len({row[0] for row in rows}) != len(rows):
            raise ValueError(f"non-unique RiftCodex ID in {sid}")
        return sid, {"name": text(entry["name"], "set name", 120), "sha256": source_hash, "rows": rows}

    with ThreadPoolExecutor(max_workers=4) as pool:
        sets = dict(pool.map(get_set, sorted(manifest, key=lambda entry: entry["id"])))
    all_ids = [row[0] for group in sets.values() for row in group["rows"]]
    if len(set(all_ids)) != len(all_ids):
        raise ValueError("different Riftbound sets reused a native ID")
    return {
        "schemaVersion": 1,
        "source": {"repository": REPO, "revision": revision, "setManifestSha256": manifest_hash},
        "sets": sets,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--revision", help="pin an existing Rarebox Data Git commit (default: currently published main)")
    parser.add_argument("--check", action="store_true", help="verify output matches without writing")
    options = parser.parse_args()
    revision = options.revision or read(MAIN)[0].get("sha", "")
    if not SOURCE_SHA.fullmatch(revision):
        raise ValueError("invalid Rarebox Data commit SHA")
    snapshot = build(revision)
    serialized = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n"
    if options.check:
        if options.output.read_text(encoding="utf-8") != serialized:
            raise ValueError("Riftbound printings differ from verified source")
    else:
        options.output.parent.mkdir(parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(prefix=".riftbound-", dir=options.output.parent)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as output:
                output.write(serialized)
            os.chmod(name, 0o644)
            os.replace(name, options.output)
        finally:
            if os.path.exists(name):
                os.unlink(name)
    count = sum(len(s["rows"]) for s in snapshot["sets"].values())
    print(f"Riftbound printings: {count} printings from {len(snapshot['sets'])} sets ({revision[:12]}, {len(serialized.encode()):,} bytes)")


if __name__ == "__main__":
    main()
