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


def history_before_base(basket, base, minimum, interval, aggregate):
    """Back-chain earlier comparisons without changing the published base-100 path."""
    earliest = min(day for _, dates in basket for day in dates)
    previous, level = base, 100
    prefix, omitted, link_coverage = [], [], {}
    for at in range(base - interval, earliest - 1, -interval):
        pairs = [(v[at], v[previous]) for _, v in basket if at in v and previous in v]
        if len(pairs) < minimum:
            omitted.append([daystr(at), len(pairs)])
            continue
        level /= math.exp(aggregate(math.log(now[1] / older[1]) for older, now in pairs))
        link_coverage[previous] = len(pairs)
        prefix.append([daystr(at), round(level, 4), sum(at in v for _, v in basket)])
        previous = at
    for point in prefix:
        point[2] = link_coverage.get(nday(point[0]), point[2])
    return prefix[::-1], omitted[::-1], link_coverage.get(base)


def index(identifier, title, basket, base, source, scope, groups_label, interval=7,
          include_earlier=False, min_basket=30, min_periods=8, aggregate=statistics.median):
    count = len(basket)
    if count < min_basket:
        raise ValueError(f'{title}: insufficient fixed basket ({count})')
    end = max(day for _, dates in basket for day in dates)
    minimum = math.ceil(FLOOR * count)
    points, omitted = [], []
    observed_last = None
    observation_ranges = {}
    previous = base
    level = 100
    for at in range(base, end + 1, interval):
        matching = [(values[previous], values[at]) for _, values in basket if previous in values and at in values]
        if len(matching) < minimum:
            omitted.append([daystr(at), len(matching)])
            continue
        level *= math.exp(aggregate(math.log(now[1] / prior[1]) for prior, now in matching))
        points.append([daystr(at), round(level, 4), len(matching)])
        observed_last = daystr(max(now[0] for _, now in matching))
        observation_ranges[daystr(at)] = [daystr(min(now[0] for _, now in matching)), observed_last]
        previous = at
    if include_earlier:
        earlier, missing_earlier, base_coverage = history_before_base(basket, base, minimum, interval, aggregate)
        if earlier and points and points[0][0] == daystr(base):
            points[0][2] = base_coverage
            points = earlier + points
            omitted = missing_earlier + omitted
            for i, point in enumerate(earlier + [points[len(earlier)]]):
                at = nday(point[0])
                before = nday(earlier[i-1][0]) if i else at
                days = [v[at][0] for _, v in basket if before in v and at in v]
                observation_ranges[point[0]] = [daystr(min(days)), daystr(max(days))]
    if len(points) < min_periods:
        raise ValueError(f'{title}: insufficient observed periods ({len(points)})')
    return {
        'id': identifier, 'name': title, 'basketSize': count, 'baseDate': daystr(base),
        'latestObservedDate': observed_last, 'points': points, 'missingWeeks': omitted, 'intervalDays': interval,
        'observationRanges': observation_ranges,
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
    game = index('pokemon-japanese', 'Pokémon · Japanese singles', basket, base,
                 'Japanese Pokémon USD guides from the Rarebox price archive via TCGCSV. Not Japanese-market yen sales.',
                 'Fixed sample of exact Japanese, ungraded single-finish cards; up to 10 per eligible set, ranked across starting price bands. Earlier comparable two-week observations use the same exact basket. No later releases added.', 'sets', interval=14, include_earlier=True)
    game['sourceArchive'] = {'revision': JP_REV, 'url': f'https://github.com/novaoc/rarebox-price-history/tree/{JP_REV}/data/pokemon-ja'}
    game['methodNote'] = 'Chain-linked median of matched price ratios in each two-week period.'
    return game


SEALED = {
    'pokemon': ('pokemon-sealed', 'Pokémon · English sealed', 'en'),
    'pokemon-jp': ('pokemon-japanese-sealed', 'Pokémon · Japanese sealed', 'ja'),
    'mtg': ('mtg-sealed', 'Magic: The Gathering · Sealed', 'en'),
    'yugioh': ('yugioh-sealed', 'Yu-Gi-Oh! · Sealed', 'en'),
    'lorcana': ('lorcana-sealed', 'Disney Lorcana · Sealed', 'en'),
    'one-piece': ('one-piece-sealed', 'One Piece · English sealed', 'en'),
    'one-piece-jp': ('one-piece-japanese-sealed', 'One Piece · Japanese sealed', 'ja'),
    'riftbound': ('riftbound-sealed', 'Riftbound · Sealed', 'en'),
}

FORMAT_RULES = [
    ('Elite Trainer Boxes', r'\belite trainer box\b'),
    ('Booster bundles', r'\bbooster bundle\b'),
    ('Collector booster boxes', r'\bcollector booster (?:display|box)\b'),
    ('Booster boxes', r'\b(?:booster (?:display|box)|display (?:box|of .*boosters))\b'),
    ('Starter decks and decks', r'\b(?:starter|structure|theme|commander|preconstructed|intro) (?:precon |preconstructed )?deck\b'),
    ('Tins', r'\btin\b'),
    ('Gift bundles', r'\b(?:gift set|gift bundle|bundle)\b'),
]
SKIP_PRODUCT = re.compile(r'\b(?:case|empty|lot|display case|2.pack|3.pack|damaged|bundle display|jumbo|half|mini|opened|open box)\b', re.I)
OTHER_LANGUAGE = re.compile(r'\b(?:french|german|spanish|italian|korean|chinese|portuguese)\b', re.I)


def by_sku(doc):
    if doc.get('schema') != 1 or doc.get('currency') != 'USD':
        raise ValueError('Unexpected sealed quote schema or currency')
    days = doc['days']
    if days != sorted(set(days)):
        raise ValueError('Sealed archive dates must be strictly increasing')
    return {str(pid): {days[slot]: cents / 100 for slot, cents in zip(row[::2], row[1::2]) if cents > 0}
            for pid, row in doc['series'].items()}


def sealed(namespace, recovery=None):
    identifier, title, language = SEALED[namespace]
    original = read(ROOT / f'public/sealed-history/{namespace}.json')
    if original['lang'] != language:
        raise ValueError(f'Original language mismatch for {namespace}')
    seed_catalog_days = set(original['days'])
    hist = by_sku(original)
    recovered = recovery / f'{namespace}.json' if recovery else None
    if recovered and recovered.exists():
        extra = read(recovered)
        if extra.get('lang') != language or extra.get('game') != original.get('game'):
            raise ValueError(f'Recovery identity mismatch for {namespace}')
        for pid, dates in by_sku(extra).items():
            observations = hist.setdefault(pid, {})
            for day, price in dates.items():
                observations.setdefault(day, price)
    catalog_namespace = namespace if namespace != 'one-piece-jp' else 'one-piece'
    catalog = read(ROOT / f'public/sealed-index/{catalog_namespace}.json')
    candidates = {}
    for pid, name, set_name, *_ in catalog['rows']:
        pid = str(pid)
        if pid not in hist or SKIP_PRODUCT.search(name) or OTHER_LANGUAGE.search(name) or (language == 'en' and re.search(r'\bjapanese\b', name, re.I)):
            continue
        kind = next((label for label, pattern in FORMAT_RULES if re.search(pattern, name, re.I)), None)
        if not kind:
            continue
        values = {day: (day, price) for day, price in hist[pid].items()}
        if not values:
            continue
        candidates[pid] = (dict(set=kind, setName=kind, name=name, variant='', productId=pid, cardKey=pid), values)
    source = 'Rarebox published sealed quotes and documented dated TCGCSV archives. TCGplayer USD Market Price or listed median when unavailable. Not completed sales.'
    method = 'Each daily move is the equal-weight geometric mean of matched SKU price ratios. The same SKU must have an observed guide at both compared dates.'
    archive_link = dict(revision=SEALED_REV, url='https://tcgcsv.com/faq#are-there-any-past-prices-available')
    scope = 'Fixed sample of exact sealed products in eligible formats. Cases, loose packs, lots and other languages are excluded. Days without comparable coverage have no index value.'
    # Allow a smaller, disclosed benchmark only for newer or smaller product
    # markets; a handful of SKUs never masquerades as the whole segment.
    min_basket = 12 if namespace == 'riftbound' else 20
    base = None
    group = {}
    # Choose the earliest anchor with a defensible basket; do not require that
    # today's catalog had a quote on a hand-picked recent date.
    for at in sorted(seed_catalog_days):
        groups = collections.defaultdict(list)
        for item, history in candidates.values():
            if at in history and history[at][1] >= 10:
                groups[item['set']].append((item, history, at))
        selected = {label: balance(rows, 20) for label, rows in groups.items() if len(rows) >= 4}
        if sum(map(len, selected.values())) >= min_basket:
            base, group = at, selected
            break
    if base is None:
        recent = []
        for item, values in candidates.values():
            as_of = max(values)
            prior = values.get(as_of - 30)
            recent.append(dict(item, latestObservedDate=daystr(as_of), latestUsd=values[as_of][1],
                               monthChangePct=round((values[as_of][1] / prior[1] - 1) * 100, 2) if prior else None))
        return {'id': identifier, 'name': title, 'kind': 'sealed', 'language': language,
                'sourceNote': source, 'scopeNote': 'Individual sealed guide histories only; not a market benchmark.',
                'basketSize': len(candidates), 'points': [], 'intervalDays': 1,
                'missingWeeks': [], 'basket': recent,
                'sourceArchive': archive_link, 'sourceNamespace': namespace,
                'unavailableReason': f'Only {len(candidates)} exact priced products are available. Too narrow for a market benchmark.'}
    basket = [pair for label in sorted(group) for pair in group[label]]
    try:
        game = index(identifier, title, basket, base, source, scope, 'product formats', interval=1, include_earlier=True, min_basket=min_basket, min_periods=4, aggregate=statistics.fmean)
    except ValueError as err:
        game = {'id': identifier, 'name': title, 'kind': 'sealed', 'language': language, 'sourceNote': source,
                'scopeNote': scope, 'basketSize': len(basket), 'points': [], 'missingWeeks': [], 'basket': [a for a,_ in basket],
                'unavailableReason': str(err)}
    # A daily bucket's date is already its actual observed date. Avoid sending the same date three times.
    game.pop('observationRanges', None)
    game['missingPeriods'] = len(game.pop('missingWeeks', []))
    game.update(kind='sealed', language=language, sourceArchive=archive_link, sourceNamespace=namespace, methodNote=method)
    return game


def main():
    args = argparse.ArgumentParser(description=__doc__)
    source = args.add_mutually_exclusive_group(required=True)
    source.add_argument('--archive', type=Path)
    source.add_argument('--inputs', type=Path)
    args.add_argument('--sealed-recovery', type=Path)
    options = args.parse_args()
    if options.archive:
        head = subprocess.check_output(['git', '-C', str(options.archive), 'rev-parse', 'HEAD'], text=True).strip()
        if head != JP_REV:
            raise ValueError(f'Use pinned Japanese archive revision {JP_REV}')
        get = lambda ns, set_id: read(options.archive / ('data' if ns == 'data' else 'maps/products') / 'pokemon-ja' / f'{set_id}.json')
    else:
        get = lambda ns, set_id: read(options.inputs / f'{ns}-{set_id}.json')
    games = [japanese(get), *(sealed(namespace, options.sealed_recovery) for namespace in SEALED)]
    recovery_manifest = options.sealed_recovery / 'manifest.json' if options.sealed_recovery else None
    recovered = read(recovery_manifest) if recovery_manifest and recovery_manifest.exists() else {}
    # Keep the compact verified range in the browser and the full hashes in
    # the separately published build manifest. No prices or IDs in this note.
    verified_days = sorted(day for day, row in recovered.get('days', {}).items() if row.get('status') == 'verified')
    proof = {'start': verified_days[0], 'end': verified_days[-1], 'days': len(verified_days),
             'documentation': recovered['source'].get('documentation', 'https://tcgcsv.com/docs')} if verified_days else None
    payload = dict(japaneseArchive=JP_REV, sealedAppArchive=SEALED_REV, sealedRecovery=proof, games=games[:1])
    output = ROOT / 'src/features/marketIndexes'
    generated = '// Generated by scripts/market-indexes/build-pokemon-segments.py\n'
    encode = lambda obj: json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
    for name, batch in (('sealed-series-pokemon', games[1:3]), ('sealed-series-other', games[3:])):
        (output / (name + '.js')).write_text(generated + 'export default ' + encode(batch) + '\n')
    (output / 'pokemon-segments.js').write_text(generated +
        "import pokemonSealed from './sealed-series-pokemon.js'\n"
        "import otherSealed from './sealed-series-other.js'\n"
        'const data = ' + encode(payload) + '\n'
        'export default { ...data, games: [...data.games, ...pokemonSealed, ...otherSealed] }\n')
    for game in games:
        print(game['name'], game['basketSize'], len(game['points']), game.get('baseDate'),
              game.get('latestObservedDate'), game['points'][-1] if game['points'] else game.get('unavailableReason'), 'omitted', game.get('missingPeriods', len(game.get('missingWeeks', []))))


if __name__ == '__main__':
    main()
