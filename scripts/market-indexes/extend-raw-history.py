#!/usr/bin/env python3
"""Back-chain the original fixed singles baskets using their pinned archive.

Obtain the unextended data with:
  git show 22699b6428e2a9336874a71dc9e8b2a3473c3ed6:src/features/marketIndexes/market-index-data.js > /tmp/raw-original.js
Pass --archive pointing to a checkout at the exact data revision.
"""
import argparse
import json
import math
from pathlib import Path
import runpy
import statistics
import subprocess

helpers = runpy.run_path(str(Path(__file__).with_name('build-pokemon-segments.py')))
nday, daystr, sampled = (helpers[name] for name in ('nday', 'daystr', 'sampled'))
BASKET_NOTE = ' Earlier comparable weeks are back-chained with the same basket without changing the base level.'


def extend(game, samples):
    base = nday(game['baseDate'])
    assert game['points'][0][:2] == [game['baseDate'], 100]
    assert all(base in sample for sample in samples)
    after, level = base, 100
    added, missing, links, spans = [], [], {}, {}

    def span(rows):
        observed = [row[0] for row in rows]
        return [daystr(min(observed)), daystr(max(observed))]

    for at in range(base - 7, min(min(s) for s in samples) - 1, -7):
        pairs = [(s[at], s[after]) for s in samples if at in s and after in s]
        if len(pairs) < game['minMatchedCount']:
            missing.append([daystr(at), len(pairs)])
            continue
        level /= math.exp(statistics.median(math.log(b[1] / a[1]) for a, b in pairs))
        links[after] = len(pairs), span(b for _, b in pairs)
        observed = [s[at] for s in samples if at in s]
        added.append([daystr(at), round(level, 4), len(observed)])
        spans[daystr(at)] = span(observed)
        after = at

    if not added:
        return
    for point in added:
        if nday(point[0]) in links:
            point[2], spans[point[0]] = links[nday(point[0])]
    added.reverse()
    game['points'][0][2], base_span = links[base]
    game['points'] = added + game['points']
    game['observationRanges'] = dict(sorted({**spans, **game['observationRanges'], game['baseDate']: base_span}.items()))
    game['missingWeeks'] = [m for m in reversed(missing) if m[0] >= added[0][0]] + game['missingWeeks']


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--archive', type=Path, required=True)
    p.add_argument('--input', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    source = args.input.read_text()
    original = json.loads(source.split('export default ', 1)[1].strip().rstrip(';'))
    revision = original['archiveRevision']
    cache = {}

    def load(relative):
        if relative not in cache:
            blob = subprocess.check_output(['git', '-C', str(args.archive), 'show', f'{revision}:{relative}'])
            cache[relative] = json.loads(blob)
        return cache[relative]

    for g in original['games']:
        rows = []
        for b in g['basket']:
            path = f"{g['id']}/{b['set']}.json"
            match = load(f'maps/products/{path}').get(b['productId'])
            if not match or str(match[0]) != b['cardKey']:
                raise ValueError(f'Archive printing does not match product {b["productId"]}')
            rows.append(sampled(load(f'data/{path}')['cards'][b['cardKey']][b['variant']]))
        extend(g, rows)
    original['methodology']['basket'] += BASKET_NOTE
    args.out.write_text('/* Generated from Rarebox Price History. See scripts/market-indexes/extend-raw-history.py. */\n'
                        'export default ' + json.dumps(original, ensure_ascii=False, separators=(',', ':')) + ';\n')


if __name__ == '__main__':
    main()
