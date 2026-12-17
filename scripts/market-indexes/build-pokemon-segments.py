#!/usr/bin/env python3
"""Generate experimental Pokémon segments from public, pinned Rarebox inputs.

Pass an archive checkout at JP_REV or a cache of that revision's JSON files
(named data-<set>.json and products-<set>.json) via --inputs. Sealed and
catalog files come from this app checkout. No returned price is synthesized.
"""
import argparse
import collections
from datetime import date, timedelta
import hashlib
import json
import math
from pathlib import Path
import re
import statistics
import subprocess

ROOT = Path(__file__).resolve().parents[2]
JP_REV = '2afa06df02a47023f76c379882f64c60b633cb7b'
SEALED_REV = 'd497ff3c974e42cc5e4313b42e19f65b6fcc07bc'
JP_SETS = 'sm12a s4a s6a s8a s8b s10a s11 s12a sv1a sv2a sv3 sv4a sv5a sv6a sv7 sv8a sv9 sv10 sv11b'.split()
EPOCH = date(1970, 1, 1)
FLOOR = .65


def read(path):
    return json.loads(path.read_text())


def nday(value):
    return (date.fromisoformat(value) - EPOCH).days


def daystr(value):
    return (EPOCH + timedelta(days=value)).isoformat()


def week(time):
    return time - (time + 3) % 7


def sampled(pairs, interval=7, anchor=0):
    daily = {}
    for day, price in pairs:
        if type(day) is not int or type(price) not in (float, int) or not math.isfinite(price) or price <= 0:
            continue
        if day in daily and daily[day] != price:
            daily[day] = None
        else:
            daily[day] = price
    result = {}
    for day, value in sorted(daily.items()):
        if value is not None:
            bucket = week(day) if interval == 7 else anchor + (day - anchor) // interval * interval
        result[bucket] = (day, value)
    return result


def balance(candidates, group_limit):
    """Round-robin price bands, with a deterministic hash ranking within each."""
    bands = collections.defaultdict(list)
    for item, values, base in candidates:
        price = values[base][1]
        band = 0 if price < 5 else 1 if price < 25 else 2 if price < 100 else 3
        ranked = hashlib.sha256(item['productId'].encode()).hexdigest()
        bands[band].append((ranked, item, values))
    for vals in bands.values():
        vals.sort(key=lambda x: x[0], reverse=True)
    selected = []
    while len(selected) < group_limit and any(bands.values()):
        for band in range(4):
            if len(selected) < group_limit and bands[band]:
                _, item, values = bands[band].pop()
                selected.append((item, values))
    return selected


def index(identifier, title, basket, base, source, scope, groups_label, interval=7):
    count = len(basket)
    if count < 30:
        raise ValueError(f'{title}: insufficient fixed basket ({count})')
    end = max(day for _, dates in basket for day in dates)
    minimum = math.ceil(FLOOR * count)
    points, omitted = [], []
    observed_last = None
    previous = base
    level = 100
    for at in range(base, end + 1, interval):
        matching = [(values[previous], values[at]) for _, values in basket if previous in values and at in values]
        if len(matching) < minimum:
            omitted.append([daystr(at), len(matching)])
            continue
        level *= math.exp(statistics.median(math.log(now[1] / prior[1]) for prior, now in matching))
        points.append([daystr(at), round(level, 4), len(matching)])
        observed_last = daystr(max(now[0] for _, now in matching))
        previous = at
    if len(points) < 8:
        raise ValueError(f'{title}: insufficient observed periods ({len(points)})')
    return {
        'id': identifier, 'name': title, 'basketSize': count, 'baseDate': daystr(base),
        'latestObservedDate': observed_last, 'points': points, 'missingWeeks': omitted, 'intervalDays': interval,
        'sourceNote': source, 'scopeNote': scope, 'groupLabel': groups_label,
        'basket': [item for item, _ in basket],
    }


def japanese(get):
    base = nday('2026-01-19')
    local = read(ROOT / 'public/jp-index.json')
    by_pid = {str(row[4]): row for row in local['cards'] if len(row) >= 5 and row[4]}
    sets = local['sets']
    basket = []
    accounted_for = set()
    for set_id in JP_SETS:
        cards = get('data', set_id)['cards']
        product_map = get('products', set_id)
        identities = collections.defaultdict(list)
        for pid, item in product_map.items():
            identities[str(item[0])].append(pid)
        candidates = []
        for key, variants in cards.items():
            # Require one archived product and one archived finish;
            # never guess when a card number is shared by printings.
            pids = identities[key]
            if len(pids) != 1 or pids[0] in accounted_for or len(variants) != 1:
                continue
            pid = pids[0]
            label = by_pid.get(pid)
            if not label or label[0].lower() != set_id or (str(label[1]).lstrip('0') or '0') != (key.lstrip('0') or '0'):
                continue
            finish, quotes = next(iter(variants.items()))
            if finish not in ('normal', 'holofoil'):
                continue
            values = sampled(quotes, interval=14, anchor=base)
            if base not in values or values[base][1] < 1:
                continue
            entry = dict(set=set_id, cardKey=key, variant=finish, productId=pid,
                         name=label[2], number=label[1], setName=sets.get(set_id, {}).get('en') or set_id.upper())
            candidates.append((entry, values, base))
        selected = balance(candidates, 10)
        accounted_for.update(row[0]['productId'] for row in selected)
        basket.extend(selected)
    return index('pokemon-japanese', 'Pokémon · Japanese singles', basket, base,
                 'Japanese Pokémon USD guides from the Rarebox price archive via TCGCSV. Not Japanese-market yen sales.',
                 'Fixed sample of exact Japanese, ungraded single-finish cards; up to 10 per eligible set, ranked across starting price bands. No later releases added. Published in two-week buckets to reduce missing observations.', 'sets', interval=14)


def sealed():
    base = week(nday('2026-06-10'))
    history = read(ROOT / 'public/sealed-history/pokemon.json')
    catalog = read(ROOT / 'public/sealed-index/pokemon.json')
    formats = {
        'Booster boxes': re.compile(r'\bbooster (?:display|box)\b', re.I),
        'Elite Trainer Boxes': re.compile(r'\belite trainer box\b', re.I),
        'Booster bundles': re.compile(r'\bbooster bundle\b', re.I),
    }
    skip = re.compile(r'\b(?:case|empty|lot|display case|2.pack|3.pack|damaged|bundle display|jumbo|half|mini|opened|open box|french|german|spanish|italian|japanese|korean|chinese|portuguese)\b', re.I)
    groups = collections.defaultdict(list)
    for pid, name, set_name, *_ in catalog['rows']:
        pid = str(pid)
        kinds = [label for label, pattern in formats.items() if pattern.search(name)]
        row = history['series'].get(pid)
        if not row or len(kinds) != 1 or skip.search(name):
            continue
        values = sampled((history['days'][slot], cents / 100) for slot, cents in zip(row[::2], row[1::2]))
        if base not in values or values[base][1] < 10:
            continue
        kind = kinds[0]
        item = dict(set=kind, setName=kind, name=name, variant='', productId=pid, cardKey=pid)
        groups[kind].append((item, values, base))
    if min(len(groups[kind]) for kind in formats) < 8:
        raise ValueError('At least eight dated products are needed in each sealed format')
    basket = [row for kind in formats for row in balance(groups[kind], 20)]
    return index('pokemon-sealed', 'Pokémon · English sealed', basket, base,
                 'Rarebox’s published sealed quote snapshots, TCGplayer Market Price or Listed Median via TCGCSV. Sparse snapshot dates; not sealed sales.',
                 'Fixed sample of English booster boxes, Elite Trainer Boxes, and booster bundles. Excludes packs, cases, lots, promos and slabs. No prices filled between observations.', 'product formats')


def main():
    args = argparse.ArgumentParser(description=__doc__)
    source = args.add_mutually_exclusive_group(required=True)
    source.add_argument('--archive', type=Path)
    source.add_argument('--inputs', type=Path)
    options = args.parse_args()
    if options.archive:
        head = subprocess.check_output(['git', '-C', str(options.archive), 'rev-parse', 'HEAD'], text=True).strip()
        if head != JP_REV:
            raise ValueError(f'Use pinned Japanese archive revision {JP_REV}')
        get = lambda ns, set_id: read(options.archive / ('data' if ns == 'data' else 'maps/products') / 'pokemon-ja' / f'{set_id}.json')
    else:
        get = lambda ns, set_id: read(options.inputs / f'{ns}-{set_id}.json')
    games = [japanese(get), sealed()]
    payload = dict(japaneseArchive=JP_REV, sealedAppArchive=SEALED_REV, games=games)
    out = ROOT / 'src/features/marketIndexes/pokemon-segments.js'
    out.write_text('// Generated by scripts/market-indexes/build-pokemon-segments.py\nexport default ' +
                   json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '\n')
    for game in games:
        print(game['name'], game['basketSize'], len(game['points']), game['baseDate'],
              game['latestObservedDate'], game['points'][-1], 'omitted', len(game['missingWeeks']))


if __name__ == '__main__':
    main()
