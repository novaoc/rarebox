#!/usr/bin/env python3
"""Normalize immutable cached daily prices; export verified weekly review snapshots."""
from datetime import date, timedelta
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import argparse
import gzip
import json
import os
from pathlib import Path
import time
from build_sealed_daily import CATALOG_REVISION, EPOCH, FILES, SOURCE, SOURCE_CATALOG, extract_day, load_catalog

START = date(2024, 2, 8)
END = date(2026, 12, 16)
RANGE = tuple(START + timedelta(days=i) for i in range((END - START).days + 1))

def is_weekly(day):
    return day.weekday() == 0 or day == START or day == END

def atomic_json(path, doc):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(doc, separators=(',', ':')) + '\n')
    temp.replace(path)

def run_normalizer(args, catalog):
    shard_dir = args.work / 'normalized'
    shard_dir.mkdir(parents=True, exist_ok=True)
    work_status = args.work / 'normalizer-progress.json'
    fail_ledger = args.work / 'normalization-failed.jsonl'
    rejected = set()
    if fail_ledger.is_file():
        rejected = {row['date'] for l in fail_ledger.read_text().splitlines() if (row:=json.loads(l))}
    def convert(d):
        source = args.cache / (d.isoformat() + '.7z')
        try:
            quotes, provenance = extract_day(source, d, catalog, allow_historical=True)
            record = {'day': d.isoformat(), 'catalogRevision': CATALOG_REVISION, 'source': provenance, 'quotes': quotes}
            output = shard_dir / (d.isoformat() + '.json.gz')
            partial = output.with_suffix('.tmp')
            with gzip.open(partial, 'wt', encoding='utf-8', compresslevel=4) as stream:
                json.dump(record, stream, separators=(',', ':'))
            partial.replace(output)
            return d, record['source'], None
        except Exception as fail:
            return d, None, str(fail)
    while True:
        verified = {p.name.split('.')[0] for p in shard_dir.glob('*.json.gz')}
        candidates = [d for d in RANGE if d.isoformat() not in verified and d.isoformat() not in rejected and
                      (args.cache / (d.isoformat() + '.7z')).is_file()]
        candidates.sort(key=lambda d: (not is_weekly(d), d))
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            for d, source, failure in pool.map(convert, candidates):
                iso = d.isoformat()
                if failure:
                    rejected.add(iso)
                    with fail_ledger.open('a') as ledger:
                        ledger.write(json.dumps({'date': iso, 'reason': failure})+'\n')
                    print(d, 'archive not verified', failure, flush=True)
                else:
                    verified.add(iso)
                    print(d, 'archive verified', sum(sum(x.values()) for x in source['quotes'].values()), flush=True)
                atomic_json(work_status, {'lastParsed': iso, 'verifiedDates': len(verified),
                    'verifiedWeeklyTargets': sum(d.isoformat() in verified for d in RANGE if is_weekly(d)),
                    'plannedDates': len(RANGE), 'plannedWeeklyTargets': sum(map(is_weekly, RANGE)),
                    'rejectedDates': sorted(rejected), 'updatedAt': time.time()})
        dl_progress = args.work / 'progress.json'
        finished = False
        if dl_progress.is_file():
            try:
                state = json.loads(dl_progress.read_text())
                finished = state['remaining'] == 0 or (state['paused'] and not candidates)
            except (KeyError, json.JSONDecodeError):
                pass
        if not args.watch or finished or (args.work / 'hold').exists():
            break
        time.sleep(3)

def export_history(args, catalog, catalog_meta, excluded):
    shard_dir = args.work / 'normalized'
    shard_paths = [p for p in shard_dir.glob('*.json.gz')]
    rows = {kind: defaultdict(list) for kind in FILES}
    day_source = {}
    wanted = [d for d in RANGE if args.cadence == 'all' or is_weekly(d)]
    if args.cadence == 'all' and not args.allow_partial:
        unavailable = [d for d in wanted if not (shard_dir / (d.isoformat()+'.json.gz')).is_file()]
        if unavailable:
            raise ValueError(f'Full daily replay not complete: {len(unavailable)} dates missing; pass --allow-partial only for a labeled intermediate.')
    for d in wanted:
        path = shard_dir / (d.isoformat()+'.json.gz')
        if not path.is_file():
            day_source[d.isoformat()] = {'status':'not_yet_verified','url':SOURCE.format(d)}
            continue
        with gzip.open(path,'rt',encoding='utf-8') as f:
            item=json.load(f)
        if item['day'] != d.isoformat() or item['catalogRevision'] != CATALOG_REVISION:
            raise ValueError(f'Wrong date or catalog revision in {path}')
        day_source[d.isoformat()] = item['source']
        epoch=(d-EPOCH).days
        for pid, (cents, method) in item['quotes'].items():
            rows[catalog[pid]['namespace']][pid].append((epoch,cents,method))
    if not any(rows.values()):
        raise ValueError('No normalized source observations yet')
    output = args.out
    output.mkdir(parents=True,exist_ok=True)
    manifest={'schema':1,'sampling':args.cadence,'requestedDates':len(wanted),
              'verifiedDates':sum(m['status']=='verified' for m in day_source.values()),
              'source':{'credit':'TCGplayer guide via TCGCSV (marketPrice or listed median fallback)',
                        'archive':SOURCE,'catalog':SOURCE_CATALOG,'catalogRevision':CATALOG_REVISION,
                        'catalogFiles':catalog_meta,'dateConvention':'UTC date as labeled by the original immutable archive member tree.',
                        'scope':'Historical quotes matched to the latest pinned exact catalog. Selection misses historical names or IDs not in that catalog.',
                        'cadenceNote':'Weekly intermediate selects actual Monday snapshots plus endpoint dates; it is not full daily history.' if args.cadence=='weekly' else 'Daily replay; no gap fill.'},
              'excludedIdentities':excluded,'days':day_source,'files':{}}
    for kind, products in rows.items():
        days=sorted({d for row in products.values() for d,_,_ in row})
        slots={d:i for i,d in enumerate(days)}
        packed={pid:[n for d,quote,_ in points for n in (slots[d],quote)] for pid,points in products.items()}
        tags={pid:flags for pid,pts in products.items() if (flags:=[slots[d] for d,_,m in pts if m=='midPrice'])}
        doc={'schema':1,'game':kind.removesuffix('-jp'),'lang':'ja' if kind.endswith('-jp') else 'en','currency':'USD','days':days,'series':packed}
        atomic_json(output/(kind+'.json'),doc)
        atomic_json(output/(kind+'-mid-price-fallback.json'),tags)
        stat={'products':len(products),'observedDates':len(days),'quotes':sum(len(x) for x in products.values()),
              'first':(EPOCH+timedelta(days=days[0])).isoformat() if days else None,
              'last':(EPOCH+timedelta(days=days[-1])).isoformat() if days else None}
        manifest['files'][kind]=stat
        print(kind, stat, flush=True)
    atomic_json(output/'catalog-identities.json',catalog)
    atomic_json(output/'manifest.json',manifest)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('action',choices=('normalize','export'))
    p.add_argument('--source-repo',type=Path,required=True)
    p.add_argument('--cache',type=Path,required=True)
    p.add_argument('--work',type=Path,required=True)
    p.add_argument('--watch',action='store_true')
    p.add_argument('--out',type=Path)
    p.add_argument('--cadence',choices=('weekly','all'),default='weekly')
    p.add_argument('--allow-partial',action='store_true')
    p.add_argument('--workers',type=int,choices=(1,2,3,4),default=3)
    args=p.parse_args()
    catalog, meta, excluded=load_catalog(args.source_repo,CATALOG_REVISION)
    if args.action=='normalize':
        run_normalizer(args,catalog)
    elif args.out:
        export_history(args,catalog,meta,excluded)
    else:
        p.error('export requires --out')
