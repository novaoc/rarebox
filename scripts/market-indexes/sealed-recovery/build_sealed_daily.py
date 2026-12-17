#!/usr/bin/env python3
"""Replay public TCGCSV daily guides for exact products from a pinned Rarebox catalog."""
import argparse
import concurrent.futures
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

from archive_reader import read_archive

EPOCH = date(1970, 1, 1)
SOURCE = 'https://tcgcsv.com/archive/tcgplayer/prices-{}.ppmd.7z'
SOURCE_CATALOG = 'https://github.com/novaoc/rarebox'
CATALOG_REVISION = 'd497ff3c974e42cc5e4313b42e19f65b6fcc07bc'
CATEGORIES = {'mtg': 1, 'yugioh': 2, 'pokemon': 3, 'one-piece': 68, 'lorcana': 71, 'pokemon-jp': 85, 'riftbound': 89}
FILES = (*CATEGORIES, 'one-piece-jp')
# The existing public Rarebox Japanese sealed history has precisely these three
# category-68 TCGplayer product IDs. Never query the disabled JP quotes service.
LEGACY_ONE_PIECE_JP = frozenset(('536154', '617585', '680488'))
EXPLICIT_OTHER_LANGUAGE = re.compile(r'\b(korean|chinese|thai|german|french|portuguese|spanish|italian|indonesian)\b', re.I)
JAPANESE = re.compile(r'\bJapanese\b|\(JP\)|\[JP\]', re.I)
ENGLISH = re.compile(r'\bEnglish\b|\(EN\)|\[EN\]', re.I)
SOURCE_FILE = re.compile(r'^(\d{4}-\d\d-\d\d)/(\d+)/(\d+)/prices$')


def market_format(title, namespace):
    """Conservative display buckets. The product ID, not this tag, joins prices."""
    name = title.casefold()
    if 'code card' in name:
        return 'excluded'
    if re.search(r'\bcase\b', name):
        return 'case'
    if re.search(r'\b(?:half|mini) booster (?:box|display)\b', name):
        return 'half_booster_box'
    if re.search(r'\belite trainer box\b', name):
        return 'pokemon_center_etb' if 'pokemon center' in name or 'pokémon center' in name else 'etb'
    if re.search(r'\bbooster bundle\b', name):
        return 'booster_bundle'
    typed = re.search(r'(?<![a-z])(?P<format>collector|play|draft|set|jumpstart) booster (?:box|display)\b', name)
    if typed:
        return typed['format'] + '_booster_box'
    if name.endswith('booster display') or name.endswith('display booster box'):
        return 'booster_box'
    if name.endswith('booster box') and 'deck' not in name:
        return 'booster_box'
    if re.search(r'\bbooster pack\b', name):
        return 'pack_or_pack_bundle'
    if re.search(r'\bblister\b', name):
        return 'blister'
    if re.search(r'\btins?\b', name):
        return 'tin'
    if re.search(r'\bdeck\b', name):
        return 'deck'
    return 'other_sealed'


def load_catalog(repo, revision):
    if not re.fullmatch(r'[0-9a-f]{40}', revision):
        raise ValueError('A full immutable catalog commit SHA is required')
    manifest = {}
    entries = defaultdict(list)
    refused = Counter()
    for group, category in CATEGORIES.items():
        path = f'public/sealed-index/{group}.json'
        data = subprocess.check_output(['git', '-C', str(repo), 'show', f'{revision}:{path}'])
        doc = json.loads(data, parse_float=Decimal)
        stamp = datetime.fromisoformat(doc['stamp'])
        if stamp.utcoffset() is None:
            raise ValueError(f'No recorded timezone for {path}')
        manifest[group] = {'path': path, 'stamp': stamp.astimezone(timezone.utc).isoformat().replace('+00:00','Z'),
                           'sha256': sha256(data).hexdigest(), 'rows': len(doc['rows'])}
        for product_id, title, set_name, _, _ in doc['rows']:
            if type(product_id) is not int or product_id <= 0 or not isinstance(title, str) or not title.strip():
                raise ValueError(f'Bad catalog row in {path}')
            pid = str(product_id)
            namespace = group
            if group == 'one-piece' and JAPANESE.search(title):
                if pid not in LEGACY_ONE_PIECE_JP:
                    refused['unverified_one_piece_jp'] += 1
                    continue
                namespace = 'one-piece-jp'
            expected = 'ja' if namespace.endswith('-jp') else 'en'
            mismatch = bool(EXPLICIT_OTHER_LANGUAGE.search(title) or (
                expected == 'en' and JAPANESE.search(title)
            ) or (expected == 'ja' and ENGLISH.search(title)))
            if mismatch:
                refused['explicit_other_language'] += 1
                continue
            format_kind = market_format(title, namespace)
            if format_kind == 'excluded':
                refused['nonsealed_code'] += 1
                continue
            entry = {'category': category, 'namespace': namespace, 'game': namespace.removesuffix('-jp'), 'lang': expected,
                     'title': title, 'set': set_name, 'format': format_kind, 'type': 'sealed'}
            if entry not in entries[pid]:
                entries[pid].append(entry)
    overlapping = [pid for pid, matches in entries.items() if len(matches) != 1]
    refused['conflicting_identity'] = len(overlapping)
    for pid in overlapping:
        del entries[pid]
    out = {pid: rows[0] for pid, rows in entries.items()}
    if not LEGACY_ONE_PIECE_JP.issubset({pid for pid, row in out.items() if row['namespace']=='one-piece-jp'}):
        raise ValueError('Current catalog lacks the pinned legacy One Piece Japanese identities')
    return out, manifest, dict(refused)


def positive_cents(value):
    if type(value) not in (Decimal, int):
        return None
    v = Decimal(value)
    if not v.is_finite() or v <= 0 or v > 10_000_000:
        return None
    return int((v * 100).quantize(Decimal('1'), rounding=ROUND_HALF_UP)) or None


def pick_point(rows):
    normal = [row[1:] for row in rows if row[0] == 'normal']
    picked = normal or [row[1:] for row in rows]
    prices = {cent for cent, _ in picked}
    if len(prices) != 1:
        return None
    return (next(iter(prices)), 'marketPrice' if any(k == 'marketPrice' for _, k in picked) else 'midPrice')


def extract_day(path, expected_date, catalog, allow_historical=False):
    selected = set(CATEGORIES.values())
    cats = Counter()
    candidates = defaultdict(set)
    matched_groups = defaultdict(set)
    members = set()
    def filter_path(path):
        match = SOURCE_FILE.fullmatch(path)
        return bool(match and int(match[2]) in selected)
    for member, data in read_archive(path, filter_path):
        actual_date, category, group = SOURCE_FILE.fullmatch(member).groups()
        if actual_date != expected_date.isoformat() or member in members:
            raise ValueError(f'duplicate or wrong-date archive member: {member}, expected {expected_date}')
        members.add(member)
        category = int(category)
        cats[category] += 1
        document = json.loads(data, parse_float=Decimal)
        if document.get('success') is not True or not isinstance(document.get('results'), list):
            raise ValueError(f'invalid TCGCSV envelope in {member}')
        for row in document['results']:
            if type(row.get('productId')) is not int:
                continue
            pid = str(row['productId'])
            ref = catalog.get(pid)
            if not ref or category != ref['category']:
                continue
            market = positive_cents(row.get('marketPrice'))
            cents = market or positive_cents(row.get('midPrice'))
            if cents is not None:
                subtype = str(row.get('subTypeName') or 'Normal').strip().lower()
                candidates[pid].add((subtype, cents, 'marketPrice' if market else 'midPrice'))
                matched_groups[pid].add(group)
    missing_categories = sorted(selected - set(cats))
    if not cats or (missing_categories and not allow_historical):
        raise ValueError(f'{expected_date}: missing expected categories {missing_categories}')
    obs = {}
    invalid = Counter()
    multigroup = Counter()
    quote_counts = {kind: Counter() for kind in FILES}
    for pid, rows in candidates.items():
        kind = catalog[pid]['namespace']
        if len(matched_groups[pid]) > 1:
            multigroup[kind] += 1
            continue
        value = pick_point(rows)
        if value:
            obs[pid] = value
            quote_counts[kind][value[1]] += 1
        else:
            invalid[kind] += 1
    missing = [kind for kind, data in quote_counts.items() if not data]
    if not obs or (missing and not allow_historical):
        raise ValueError(f'{expected_date}: supported namespace(s) have no eligible observations: {missing}')
    return obs, {
        'status': 'verified', 'url': SOURCE.format(expected_date), 'sha256': sha256(path.read_bytes()).hexdigest(),
        'archiveBytes': path.stat().st_size, 'archiveUTCDate': expected_date.isoformat(),
        'priceGroupFiles': dict(cats), 'quotes': {kind: dict(items) for kind, items in quote_counts.items()},
        'conflictingProducts': dict(invalid), 'multipleGroupProducts': dict(multigroup),
        'unavailableCategories': missing_categories, 'unavailableNamespaces': missing,
    }


def make(args):
    output = args.out
    output.mkdir(parents=True, exist_ok=True)
    catalog, catalog_meta, dropped = load_catalog(args.source_repo, args.catalog_revision)
    if args.specific:
        expected = sorted(set(args.specific))
    else:
        if not args.start or not args.end or args.end < args.start:
            raise ValueError('Pass a finite --start and --end range or exact --specific dates')
        expected = [args.start + timedelta(days=i) for i in range((args.end - args.start).days + 1)]
    observations = {kind: defaultdict(list) for kind in FILES}
    source_days = {}
    def run(day):
        file = args.cache / f'{day}.7z'
        if not file.is_file():
            if args.allow_missing:
                return None, {'status': 'not_verified', 'url': SOURCE.format(day)}
            raise FileNotFoundError(file)
        return extract_day(file, day, catalog)
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        for day, (obs, trace) in zip(expected, pool.map(run, expected)):
            source_days[day.isoformat()] = trace
            if obs is not None:
                epoch = (day - EPOCH).days
                for pid, (cents, method) in obs.items():
                    observations[catalog[pid]['namespace']][pid].append((epoch, cents, method))
            print(day, trace['status'], len(obs or []), flush=True)
    manifest = {
        'schema': 1, 'source': {
            'provider': 'TCGplayer via TCGCSV published daily archive', 'credit': 'TCGplayer guide via TCGCSV',
            'documentation': 'https://tcgcsv.com/docs', 'archive': SOURCE,
            'dateConvention': 'UTC date in archive URL and validated member path, not HTTP modification, Git commit or retrieval date.',
            'quoteConvention': 'Positive Normal-subtype marketPrice, or midPrice (listed median) when market is absent. When no positive Normal quote exists, accept just one unambiguous positive guide price across documented subtypes. Never blend prices or use low/high, ask, sale or raw-card quotes. Omit conflicting or missing rows.',
            'catalog': SOURCE_CATALOG, 'catalogRevision': args.catalog_revision,
            'catalogFiles': catalog_meta, 'currency': 'USD',
            'scope': 'Present-day immutable catalog identities joined to historical archive quotes. Can omit discontinued/unlisted IDs and is not a market census.',
        },
        'requestedDates': len(expected), 'days': source_days, 'excludedIdentities': dropped, 'files': {},
    }
    method_index = {}
    for kind in FILES:
        products = observations[kind]
        dates = sorted({d for sequence in products.values() for d, _, _ in sequence})
        slots = {d: i for i, d in enumerate(dates)}
        series = {pid: [n for d, quote, _ in row for n in (slots[d], quote)] for pid, row in sorted(products.items(), key=lambda item: int(item[0]))}
        indices = {pid: [slots[d] for d, _, method in row if method == 'midPrice'] for pid, row in sorted(products.items(), key=lambda item: int(item[0]))}
        method_index[kind] = {pid: tags for pid, tags in indices.items() if tags}
        doc = {'schema': 1, 'game': kind.removesuffix('-jp'), 'lang': 'ja' if kind.endswith('-jp') else 'en',
               'currency': 'USD', 'days': dates, 'series': series}
        (output / f'{kind}.json').write_text(json.dumps(doc, separators=(',', ':')) + '\n')
        count = len(series)
        manifest['files'][kind] = {'products': count, 'observedDates': len(dates), 'productsWithHistory': sum(len(v) >= 4 for v in series.values()),
                                  'quotes': sum(len(v)//2 for v in series.values()), 'midPriceFallback': sum(map(len, indices.values())),
                                  'first': (EPOCH + timedelta(days=dates[0])).isoformat() if dates else None,
                                  'last': (EPOCH + timedelta(days=dates[-1])).isoformat() if dates else None}
    manifest['source']['methodTags'] = 'mid-price-fallback.json gives date indexes for each product/league selected from the listed median fallback. Every recorded point not listed there selected marketPrice.'
    (output / 'mid-price-fallback.json').write_text(json.dumps(method_index, separators=(',', ':')) + '\n')
    (output / 'catalog-identities.json').write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':'), sort_keys=True) + '\n')
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    for key, stats in manifest['files'].items():
        print(key, stats, flush=True)

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-repo', type=Path, required=True)
    p.add_argument('--catalog-revision', default=CATALOG_REVISION)
    p.add_argument('--cache', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--start', type=date.fromisoformat)
    p.add_argument('--end', type=date.fromisoformat)
    p.add_argument('--specific', type=date.fromisoformat, nargs='+')
    p.add_argument('--allow-missing', action='store_true', help='Verify and catalog only available shards, label all missing dates.')
    p.add_argument('--workers', type=int, default=3)
    parsed = p.parse_args()
    if not 1 <= parsed.workers <= 6:
        p.error('--workers must be 1–6')
    make(parsed)
