#!/usr/bin/env python3
"""Publish compact exact-SKU history from two already verified local archives."""

from argparse import ArgumentParser
from base64 import b64encode
from collections import Counter
from datetime import date, timedelta
from gzip import GzipFile
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re


NAMESPACES = {
    "pokemon": ("pokemon", "en"), "pokemon-jp": ("pokemon", "ja"),
    "mtg": ("mtg", "en"), "yugioh": ("yugioh", "en"), "lorcana": ("lorcana", "en"),
    "one-piece": ("one-piece", "en"), "one-piece-jp": ("one-piece", "ja"),
    "riftbound": ("riftbound", "en"),
}
SKU = re.compile(r"[1-9][0-9]{0,15}")
EPOCH = date(1970, 1, 1)
LAST_SAFE_INTEGER = 9007199254740991
MAX_SHARDS = 1024
MAX_DECODED = 800_000


def require(ok, message):
    if not ok:
        raise ValueError(message)


def encode(data):
    return (json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True) + "\n").encode()


def digest(content):
    return sha256(content).hexdigest()


def compressed_envelope(content):
    buffer = BytesIO()
    with GzipFile(fileobj=buffer, filename="", mode="wb", compresslevel=6, mtime=0) as stream:
        stream.write(content)
    return encode({"encoding": "gzip+base64", "bytes": len(content), "payload": b64encode(buffer.getvalue()).decode("ascii")})


def read(source, name):
    raw = (source / name).read_bytes()
    return json.loads(raw), digest(raw)


def read_checked(source, name, hashes):
    data, hash_ = read(source, name)
    require(hashes.get(name, hashes.get("sealed-history/" + name)) == hash_, f"Frozen input checksum mismatch: {name}")
    return data, hash_


def daystamp(epoch_day):
    return (EPOCH + timedelta(days=epoch_day)).isoformat()


def good_int(value, lower, upper):
    return type(value) is int and lower <= value <= upper


def checked_archive(doc, name):
    game, lang = NAMESPACES[name]
    require((doc["schema"], doc["game"], doc["lang"], doc["currency"]) == (1, game, lang, "USD"),
            f"Wrong archive namespace/currency: {name}")
    days, rows = doc["days"], doc["series"]
    require(isinstance(days, list) and all(good_int(d, 0, 100_000) for d in days)
            and sorted(set(days)) == days, f"Invalid UTC dates: {name}")
    require(isinstance(rows, dict), f"No SKU mapping: {name}")
    for sku, row in rows.items():
        require(SKU.fullmatch(sku) and isinstance(row, list) and len(row) % 2 == 0,
                f"Invalid exact SKU or price row: {name}:{sku}")
        slots, cents = row[::2], row[1::2]
        require(all(good_int(i, 0, len(days) - 1) for i in slots) and sorted(set(slots)) == slots
                and all(good_int(c, 1, LAST_SAFE_INTEGER) for c in cents), f"Invalid prices: {name}:{sku}")
    return days, rows


def choose_buckets(name, revision, older, recovered, medians, limit):
    older_days, older_rows = older
    recent_days, recent_rows = recovered
    game, lang = NAMESPACES[name]
    sku_rows = {}
    overlaps = changed = 0
    for sku in older_rows.keys() | recent_rows.keys():
        old, recent = older_rows.get(sku, []), recent_rows.get(sku, [])
        if not old and not recent:
            continue
        median_slots = medians.get(sku, [])
        require(isinstance(median_slots, list) and all(type(i) is int for i in median_slots)
                and sorted(set(median_slots)) == median_slots and set(median_slots) <= set(recent[::2]),
                f"Listed-median dates must point to recovered observations: {name}:{sku}")
        a = {older_days[i]: c for i, c in zip(old[::2], old[1::2])}
        b = {recent_days[i]: c for i, c in zip(recent[::2], recent[1::2])}
        common = a.keys() & b.keys()
        overlaps += len(common)
        changed += sum(a[d] != b[d] for d in common)
        # Each pair is [date index, positive USD cents]; optional third
        # array tags which recovered observations used listed-median fallback.
        sku_rows[sku] = [old, recent] + ([median_slots] if median_slots else [])
    require(medians.keys() <= recent_rows.keys(), f"Median map contains an unknown recovered SKU: {name}")
    count = 1
    while count <= MAX_SHARDS:
        groups = [{} for _ in range(count)]
        for sku, row in sku_rows.items():
            groups[int(sku) % count][sku] = row
        contents = [encode({
            "schema": 1, "revision": revision, "namespace": name, "game": game, "lang": lang,
            "currency": "USD", "bucket": idx, "olderDays": older_days, "recoveredDays": recent_days, "series": group,
        }) for idx, group in enumerate(groups)]
        docs = [compressed_envelope(content) for content in contents]
        if max(map(len, docs)) <= limit and max(map(len, contents)) <= MAX_DECODED:
            return docs, {
                "olderQuotes": sum(len(row) // 2 for row in older_rows.values()),
                "recoveredQuotes": sum(len(row) // 2 for row in recent_rows.values()),
                "listedMedianQuotes": sum(map(len, medians.values())),
                "overlappingDates": overlaps, "conflictingOverlaps": changed,
                "products": len(sku_rows),
            }
        count *= 2
    raise ValueError(f"{name} exceeds the shard size budget; increase partitions or segment by archived era.")


def build(older, recovered, checksums, output, limit):
    sums = {}
    for line in checksums.read_text().splitlines():
        hash_, filename = line.split(maxsplit=1)
        require(re.fullmatch(r"[0-9a-f]{64}", hash_) and filename not in sums, "Invalid frozen checksum list")
        sums[filename] = hash_
    rec_manifest, rec_proof = read_checked(recovered, "manifest.json", sums)
    old_manifest, old_proof = read(older, "manifest.json")
    identities, identity_proof = read_checked(recovered, "catalog-identities.json", sums)
    if (recovered / "mid-price-fallback.json").is_file():
        medians, median_proof = read_checked(recovered, "mid-price-fallback.json", sums)
    else:
        medians, median_proof = {}, {}
        for name in NAMESPACES:
            medians[name], median_proof[name] = read_checked(recovered, name + "-mid-price-fallback.json", sums)
    require(rec_manifest["schema"] == 1 and old_manifest["schema"] == 1, "Unexpected archive manifest schema")
    verified = sorted(day for day, row in rec_manifest["days"].items()
                      if row["status"] == "verified" and row["archiveUTCDate"] == day
                      and re.fullmatch(r"[0-9a-f]{64}", row["sha256"]))
    require(verified, "No verified recovered dates")
    require(rec_manifest.get("verifiedDates", len(verified)) == len(verified), "Verified date count does not match the source")
    old_archives, latest_archives, old_proofs, recent_proofs = {}, {}, {}, {}
    for name, (game, lang) in NAMESPACES.items():
        old, old_proofs[name] = read(older, name + ".json")
        recent, recent_proofs[name] = read_checked(recovered, name + ".json", sums)
        old_days, old_rows = old_archives[name] = checked_archive(old, name)
        recent_days, recent_rows = latest_archives[name] = checked_archive(recent, name)
        old_namespace = "one-piece" if name == "one-piece-jp" else name
        require(all(old_manifest["snapshots"][old_namespace].get(daystamp(day)) for day in old_days),
                f"Missing previously published date provenance: {name}")
        require(all(daystamp(day) in verified for day in recent_days), f"Unverified recovered date: {name}")
        stats = rec_manifest["files"][name]
        daily_counts = {}
        require(stats["quotes"] == sum(len(row) // 2 for row in recent_rows.values())
                and stats.get("midPriceFallback", sum(map(len, medians[name].values()))) == sum(map(len, medians[name].values()))
                and stats["observedDates"] == len(recent_days), f"Recovered count mismatch: {name}")
        for sku, row in recent_rows.items():
            ident = identities.get(sku, {})
            require((ident.get("namespace"), ident.get("game"), ident.get("lang"), ident.get("type"))
                    == (name, game, lang, "sealed"), f"Unverified sealed identity: {name}:{sku}")
            median_slots = set(medians[name].get(sku, []))
            for slot in row[::2]:
                daily_counts.setdefault(slot, Counter())["midPrice" if slot in median_slots else "marketPrice"] += 1
        for idx, day in enumerate(recent_days):
            proof = rec_manifest["days"][daystamp(day)]["quotes"].get(name, {})
            require(dict(daily_counts.get(idx, {})) == proof, f"Published date/quote counts disagree: {name}:{daystamp(day)}")

    sources = {
        "olderManifestSha256": old_proof, "recoveredManifestSha256": rec_proof,
        "catalogIdentitiesSha256": identity_proof, "listedMedianProofSha256": median_proof,
        "olderFilesSha256": old_proofs, "recoveredFilesSha256": recent_proofs,
        "recoveryCatalogRevision": rec_manifest["source"]["catalogRevision"],
        "recoveredRequestedDateCount": rec_manifest["requestedDates"],
        "recoveredVerifiedDates": verified,
        "credit": "TCGplayer Market Price or listed median via TCGCSV; fixed UTC observations, never sales.",
    }
    revision = digest(encode([1, sources, limit, digest(Path(__file__).read_bytes())]))[:20]
    manifest = {"schema": 1, "revision": revision, "source": sources, "namespaces": {}}
    release = output / revision
    for name, (game, lang) in NAMESPACES.items():
        docs, stats = choose_buckets(name, revision, old_archives[name], latest_archives[name], medians[name], limit)
        manifest["namespaces"][name] = {"game": game, "lang": lang, "stats": stats, "shards": [digest(body) for body in docs]}
        dest = release / name
        dest.mkdir(parents=True, exist_ok=True)
        for idx, body in enumerate(docs):
            (dest / f"{idx}.json").write_bytes(body)
        print(f"{name}: {stats['recoveredQuotes']} recovered, {stats['conflictingOverlaps']} overlaps retain old; "
              f"{len(docs)} shards, largest {max(map(len, docs))} bytes")
    content = encode(manifest)
    require(len(content) <= limit, "Manifest exceeds the shard size budget")
    temp = output / ".manifest.json.tmp"
    temp.write_bytes(content)
    temp.replace(output / "manifest.json")
    return manifest


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--older", type=Path, default=Path("public/sealed-history"))
    parser.add_argument("--recovered", required=True, type=Path)
    parser.add_argument("--checksums", required=True, type=Path)
    parser.add_argument("--output", type=Path, default=Path("public/sealed-history-recovered"))
    parser.add_argument("--max-bytes", type=int, default=95_000)
    args = parser.parse_args()
    require(1000 <= args.max_bytes < 100_000, "Asset byte budget must be below 100,000 bytes")
    build(args.older, args.recovered, args.checksums, args.output, args.max_bytes)


if __name__ == "__main__":
    main()
