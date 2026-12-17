#!/usr/bin/env python3
"""Check recovered day/SKU joins and report reproducible format-level coverage."""
import argparse
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
import subprocess

EPOCH = date(1970, 1, 1)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('directory', type=Path)
parser.add_argument('--source-repo', type=Path, required=True)
args = parser.parse_args()
root = args.directory
manifest = json.loads((root / 'manifest.json').read_text())
metadata = json.loads((root / 'catalog-identities.json').read_text())
mid = json.loads((root / 'mid-price-fallback.json').read_text())
known = {
    'pokemon': ('503313', '242436'),
    'pokemon-jp': ('565243', '565252'),
    'riftbound': ('635368', '661934'),
    'one-piece-jp': ('536154', '617585', '680488'),
}
revision = manifest['source']['catalogRevision']
verified_dates = [date.fromisoformat(d) for d, m in manifest['days'].items() if m['status'] == 'verified']
for kind, report in manifest['files'].items():
    doc = json.loads((root / f'{kind}.json').read_text())
    expected_language = 'ja' if kind.endswith('-jp') else 'en'
    assert (doc['schema'], doc['currency'], doc['game'], doc['lang']) == (1, 'USD', kind.removesuffix('-jp'), expected_language)
    days = doc['days']
    assert days == sorted({(d - EPOCH).days for d in verified_dates}), (kind, days, verified_dates)
    catalog_path = f'public/sealed-index/{kind if kind != "one-piece-jp" else "one-piece"}.json'
    published_src = subprocess.check_output(['git', '-C', str(args.source_repo), 'show', f'{revision}:{catalog_path}'])
    published = {str(row[0]): row for row in json.loads(published_src, parse_float=Decimal)['rows']}
    first_day = (EPOCH + timedelta(days=days[0])).isoformat()
    last_day = (EPOCH + timedelta(days=days[-1])).isoformat()
    assert (first_day, last_day) == (report['first'], report['last'])
    seen = defaultdict(list)
    snapshots = {}
    identical = latest = 0
    examples = []
    for pid, row in doc['series'].items():
        assert pid in published and metadata[pid]['namespace'] == kind and metadata[pid]['lang'] == expected_language
        assert len(row) % 2 == 0 and row
        slots = row[::2]
        assert slots == sorted(set(slots)) and all(0 <= i < len(days) for i in slots)
        assert all(type(c) is int and c > 0 for c in row[1::2])
        assert set(mid[kind].get(pid, ())).issubset(slots)
        daily = dict(zip(slots, row[1::2]))
        snapshots[pid] = daily
        if 0 in daily and len(days) - 1 in daily and daily[0] >= 1000:
            seen[metadata[pid]['format']].append(pid)
        if len(days) - 1 in daily and published[pid][4] > 0:
            latest += 1
            value = int((Decimal(published[pid][4]) * 100).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
            identical += value == daily[len(days) - 1]
        if pid in known.get(kind, ()):
            examples.append((pid, metadata[pid]['title'], daily.get(0), daily.get(len(days) - 1), len(daily)))
    examples.extend((pid, metadata[pid]['title'], snapshots[pid].get(0), snapshots[pid].get(len(days) - 1), len(snapshots[pid]))
                    for pid in seen['booster_box'][:1] if pid not in known.get(kind, ()))
    print(kind, len(doc['series']), 'days', len(days), 'points', report['quotes'], 'Reproduced last-date published price', f'{identical}/{latest}')
    print('  Endpoint-observed >=$10 by type', dict(sorted(((key,len(ids)) for key,ids in seen.items() if ids), key=lambda e: -e[1])))
    print('  Example [productID,title,first USDc,last USDc,observations]', examples)
