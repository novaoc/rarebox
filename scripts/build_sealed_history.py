#!/usr/bin/env python3
"""Build same-origin sealed guide history from already-published Rarebox Git blobs.

No network requests. Use a full checkout with the published history. For the
initial import, public/sealed-index/* at source ref 65104885 was verified to
match the current published source snapshot.
"""
import argparse
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
import re
import subprocess

EPOCH = date(1970, 1, 1)
PINNED_SOURCE = '65104885f248888305ee216abfe382626d6f1e3f'
SOURCE_REPO = 'https://github.com/novaoc/rarebox'
KINDS = ('pokemon', 'pokemon-jp', 'mtg', 'yugioh', 'lorcana', 'one-piece', 'riftbound')
OUTPUTS = (*KINDS, 'one-piece-jp')
JP_ONE_PIECE = re.compile(r'\bJapanese\b|\(JP\)', re.I)


def git(repo, *args):
    return subprocess.check_output(('git', '-C', str(repo), *args), text=True).strip()


def stamp_day(stamp):
    ts = datetime.fromisoformat(stamp)
    if ts.utcoffset() is None:
        raise ValueError(f'snapshot needs a dated UTC offset: {stamp}')
    day = ts.astimezone(timezone.utc).date()
    return (day - EPOCH).days


def day_text(day):
    return date.fromordinal(EPOCH.toordinal() + day).isoformat()


def build(repo, source_ref):
    if git(repo, 'rev-parse', '--is-shallow-repository') == 'true':
        raise ValueError('use a full-fidelity Git checkout; a shallow clone silently loses history')
    ref = git(repo, 'rev-parse', '--verify', '--end-of-options', source_ref + '^{commit}')
    snapshots = {kind: defaultdict(set) for kind in KINDS}
    points = {file: defaultdict(dict) for file in OUTPUTS}
    locations = defaultdict(set)

    for kind in KINDS:
        path = f'public/sealed-index/{kind}.json'
        history = git(repo, 'rev-list', '--full-history', ref, '--', path).splitlines()
        if not history:
            raise ValueError(f'no published snapshots for {kind}')
        for commit in history:
            doc = json.loads(git(repo, 'show', f'{commit}:{path}'), parse_float=Decimal)
            day = stamp_day(doc['stamp'])
            snapshots[kind][day].add(commit)
            for pid, title, _, _, value in doc['rows']:
                if type(pid) is not int or pid <= 0 or not isinstance(title, str):
                    raise ValueError(f'invalid sealed-index identity in {commit}:{path}')
                filename = 'one-piece-jp' if kind == 'one-piece' and JP_ONE_PIECE.search(title) else kind
                locations[pid].add(filename)
                # The source uses 0 to mean unknown, not a free copy.
                if type(value) not in (int, Decimal) or not Decimal(value).is_finite() or value <= 0:
                    continue
                cents = Decimal(value) * 100
                if cents != cents.to_integral_value() or cents > 9_007_199_254_740_991:
                    raise ValueError(f'invalid sealed-index cents in {commit}:{path}')
                # A conflicting quote on the same day invalidates that day. Never guess.
                existing = points[filename][pid].setdefault(day, int(cents))
                if existing != int(cents):
                    points[filename][pid][day] = None

    files = {}
    manifest = {
        'schema': 1,
        'source': {'repository': SOURCE_REPO, 'revision': ref, 'path': 'public/sealed-index/{game}.json',
                   'credit': 'TCGplayer Market Price or Listed Median via TCGCSV',
                   'notes': 'Original published guide observations. Dates can be sparse; no gap filling.'},
        'snapshots': {kind: {day_text(d): sorted(commits) for d, commits in sorted(rows.items())}
                      for kind, rows in snapshots.items()},
        'files': {},
    }
    for filename, products in points.items():
        game = {'pokemon-jp': 'pokemon', 'one-piece-jp': 'one-piece'}.get(filename, filename)
        lang = 'ja' if filename.endswith('-jp') else 'en'
        valid_series = {pid: [(d, cents) for d, cents in sorted(rows.items()) if cents is not None]
                        for pid, rows in sorted(products.items()) if len(locations[pid]) == 1}
        days = sorted({d for series in valid_series.values() for d, _ in series})
        slots = {d: i for i, d in enumerate(days)}
        packed = {str(pid): [token for d, p in series for token in (slots[d], p)]
                  for pid, series in valid_series.items() if series}
        doc = {'schema': 1, 'game': game, 'lang': lang, 'currency': 'USD', 'days': days, 'series': packed}
        files[filename] = doc
        manifest['files'][filename] = {
            'products': len(packed), 'observedDates': len(days),
            'productsWithHistory': sum(len(series) >= 4 for series in packed.values()),
            'first': day_text(days[0]) if days else None, 'last': day_text(days[-1]) if days else None,
        }
    return files, manifest


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument('--source-repo', type=Path, required=True,
                        help='local full Rarebox checkout, never fetches from the network')
    parser.add_argument('--source-ref', default=PINNED_SOURCE,
                        help='known published Git revision; defaults to the initial verified source')
    parser.add_argument('--out', type=Path, default=root / 'public/sealed-history')
    args = parser.parse_args()
    files, manifest = build(args.source_repo, args.source_ref)
    args.out.mkdir(parents=True, exist_ok=True)
    for name, doc in files.items():
        (args.out / f'{name}.json').write_text(json.dumps(doc, separators=(',', ':')) + '\n', encoding='utf-8')
    (args.out / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    for name, counts in manifest['files'].items():
        print(name, counts)


if __name__ == '__main__':
    main()
