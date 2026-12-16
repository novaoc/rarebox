#!/usr/bin/env python3
"""Build the Rarebox review indexes from one pinned checkout/public Git tree.

Run: python build-market-index.py --archive /local/rarebox-price-history
Or: python build-market-index.py --tree /tmp/tree.json --cache /tmp/index-inputs
Requires Python only. Remote mode fetches only the project's own public archive.
"""
import argparse
import collections
import concurrent.futures
import datetime as dt
import hashlib
import json
import math
from pathlib import Path
import re
import statistics
import time
import urllib.request

REPO='novaoc/rarebox-price-history'
REVISION='2afa06df02a47023f76c379882f64c60b633cb7b'
ARCHIVE='https://github.com/'+REPO
EPOCH=dt.date(1970,1,1)
QUORUM=.65
BASE_SIZE=100.0
FLOOR=1.00
CAP=10
RIFT_CAP=24
PER_GAME = {
  'pokemon': ('Pokémon', '2024-05-20','base1 neo1 ex1 dp1 bw1 xy12 sm9 sm12 swsh7 swsh8 swsh12pt5 sv1 sv2 sv3pt5 sv4 sv4pt5 sv5'),
  'mtg': ('Magic: The Gathering','2024-05-20','tmp usg mrd rav tsp zen rtr ktk dom eld znr mh2 neo bro ltr woe lci mkm otj'),
  'yugioh': ('Yu-Gi-Oh!','2024-05-20','metal-raiders invasion-of-chaos legendary-collection-2 phantom-darkness the-duelist-genesis rise-of-the-duelist phantom-rage burst-of-destiny battle-of-chaos power-of-the-elements darkwing-blast photon-hypernova cyberstorm-access duelist-nexus age-of-overlord phantom-nightmare 25th-anniversary-rarity-collection'),
  'lorcana': ('Disney Lorcana','2024-05-20','1 2 3 4'),
  'one-piece': ('One Piece Card Game','2024-05-20','OP-01 OP-02 OP-03 OP-04 OP-05 OP-06 EB-01'),
  'riftbound': ('Riftbound','2026-02-23','OGN OGS SFD OPP'),
}
VARIANTS=('normal','holofoil','foil','cold foil','first edition','1st edition','unlimited','reverse holofoil')
def day(x):return (dt.date.fromisoformat(x)-EPOCH).days
def iso(x):return (EPOCH+dt.timedelta(days=x)).isoformat()
def week(x):return ((x+3)//7)*7-3
def git_hash(data):return hashlib.sha1(('blob '+str(len(data))+'\0').encode()+data).hexdigest()
def batch_loader(options,paths):
    if options.archive:
        paths_data={p:(options.archive/p).read_bytes() for p in paths}
        import subprocess
        head=subprocess.check_output(['git','-C',str(options.archive),'rev-parse','HEAD'],text=True).strip()
        assert head==REVISION, ('Checkout is not pinned',head,REVISION)
        statuses=subprocess.check_output(['git','-C',str(options.archive),'status','--porcelain','--',*paths],text=True)
        assert not statuses, 'Archive inputs include uncommitted changes'
        return paths_data
    tree=json.loads(options.tree.read_text())
    assert tree['sha']==REVISION and not tree['truncated']
    hashes={r['path']:r['sha'] for r in tree['tree'] if r['type']=='blob'}
    def fetch(path):
        sha=hashes[path]
        dest=options.cache/sha
        if dest.exists():
            data=dest.read_bytes()
            if git_hash(data)==sha:return data
        error=None
        for attempt in range(4):
            try:
                req=urllib.request.Request(f'https://raw.githubusercontent.com/{REPO}/{REVISION}/{path}',headers={'User-Agent':'Rarebox-index-review'})
                with urllib.request.urlopen(req,timeout=12) as rsp:data=rsp.read()
                assert git_hash(data)==sha, ('Wrong archive blob:',path)
                dest.write_bytes(data)
                return data
            except Exception as ex:
                error=ex
                time.sleep(attempt)
        raise RuntimeError(f'{path}: {error}')
    options.cache.mkdir(parents=True,exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as pool:
        return dict(zip(paths,pool.map(fetch,paths)))

def weekly_history(raw):
    # Inputs must be authentic, positive observations. Equal same-day repeats are fine,
    # but conflicting same-day prices invalidate that date rather than picking a winner.
    daily={}
    for row in raw:
        if not isinstance(row,list) or len(row)!=2:continue
        obs,usd=row
        if type(obs)!=int or not isinstance(usd,(int,float)) or isinstance(usd,bool) or not math.isfinite(usd) or usd<=0:continue
        if obs in daily and daily[obs]!=usd:daily[obs]=None
        else:daily[obs]=usd
    wins={}
    for obs in sorted(daily):
        if daily[obs] is not None:wins[week(obs)]=(obs,daily[obs])
    return wins

def choose_game(game,sets,base_week,asset_data,cap):
    selected=[]
    seen=set()
    for set_id in sets:
        data=json.loads(asset_data[f'data/{game}/{set_id}.json'])
        assert data['schema']==1
        mapping=json.loads(asset_data[f'maps/products/{game}/{set_id}.json'])
        products=collections.defaultdict(list)
        for pid, row in mapping.items():
            assert re.fullmatch('[0-9]+',pid)
            products[row[0]].append(pid)
        bands=collections.defaultdict(list)
        for key, variants in data['cards'].items():
            if len(products[key])!=1 or products[key][0] in seen:continue
            pid=products[key][0]
            if game=='yugioh' and not re.fullmatch(r'[0-9A-Z]+-EN[0-9A-Z]+',key):continue
            for v in VARIANTS:
                if v not in variants:continue
                samples=weekly_history(variants[v])
                if base_week not in samples or samples[base_week][1]<FLOOR:continue
                seed_price=samples[base_week][1]
                band=0 if seed_price<5 else 1 if seed_price<25 else 2 if seed_price<100 else 3
                rank=hashlib.sha256(f'{game}/{set_id}/{key}/{v}'.encode()).hexdigest()
                bands[band].append((rank,(set_id,key,v,pid,samples)))
                break
        for q in bands.values():q.sort(reverse=True)
        per_set=[]
        while len(per_set)<cap and any(bands.values()):
            for b in range(4):
                if bands[b] and len(per_set)<cap:per_set.append(bands[b].pop()[1])
        seen.update(row[3] for row in per_set)
        selected.extend(per_set)
    return selected

def summarize(game,name,used_sets,base,selected,as_of):
    if len(selected)<12:raise ValueError(f'{game}: insufficient index basket ({len(selected)})')
    quorum=math.ceil(len(selected)*QUORUM)
    points=[]
    missing=[]
    matched_dates={}
    previous=base
    level=BASE_SIZE
    for w in range(base,week(as_of)+1,7):
        matched=[(s[4][previous],s[4][w]) for s in selected if previous in s[4] and w in s[4]]
        if len(matched)<quorum:
            missing.append([iso(w),len(matched)])
            continue
        ratio=math.exp(statistics.median(math.log(b[1]/a[1]) for a,b in matched))
        level*=ratio
        points.append([iso(w),round(level,4),len(matched)])
        matched_dates[iso(w)]=[iso(min(b[0] for _,b in matched)),iso(max(b[0] for _,b in matched))]
        previous=w
    if len(points)<12:raise ValueError(f'{game}: insufficient weekly chart observations ({len(points)})')
    basket=[{'set':s,'cardKey':key,'variant':v,'productId':pid,'baseUsd':hist[base][1]} for s,key,v,pid,hist in selected]
    return {
      'id':game,'name':name,'basketSize':len(basket),'setCount':len({r['set'] for r in basket}),'candidateSetCount':len(used_sets),
      'baseDate':iso(base),'minCoverage':QUORUM,'minMatchedCount':quorum,'points':points,
      'missingWeeks':missing,'latestObservedDate':matched_dates[points[-1][0]][1],
      'observationRanges':matched_dates,'basket':basket,
    }
def build(read):
    # End at the last OBSERVATION in these archive inputs, not the file updated field.
    as_of=max(obs for p,content in read.items() if p.startswith('data/') for variants in json.loads(content)['cards'].values()
              for rows in variants.values() for obs,price in rows if type(obs)==int and price>0)
    games=[]
    for game,(name,start,keys) in PER_GAME.items():
        base=week(day(start));sets=keys.split()
        basket=choose_game(game,sets,base,read,RIFT_CAP if game=='riftbound' else CAP)
        games.append(summarize(game,name,sets,base,basket,as_of))
    return {'archiveRevision':REVISION,'generatedAt':dt.date.today().isoformat(),'archiveAsOf':iso(as_of),
        'archiveUrl':ARCHIVE,'currency':'USD','methodology':{
        'label':'Weekly tracked-card indexes','base':100,'interval':'UTC week (Monday)',
        'coverageFloor':QUORUM,'precision':4,'formula':'Chain-linked median price ratios in log space across matched card printings.',
        'basket':'Fixed per game at its base week. Up to 10 unambiguous exact printings per sampled set (24 per Riftbound set). Baseline guide of at least $1, with deterministic selection across four price bands. Newly released cards are not automatically added.',
        'coverage':'Latest actual recorded price per card within each week. A point needs at least 65% of the fixed basket with prices in both the current and previous published week. Missing weeks are not filled. After a gap, the change is measured against the last published week.',
        'source':'Rarebox Price History publishes TCGplayer Market Price or its median listing fallback, via TCGCSV. The archive does not tag which of these two measures each data point uses. These are price guides, not completed sales.',
        'scope':'Selected US-dollar card guide series, not a census or a market valuation. Ungraded guides only; Japanese Pokémon is excluded. The source files do not independently label every printing language.',
        'limitations':'Baskets are selected from the current archive and can be subject to coverage bias. Each index moves relative to its own base date; a gain is not a portfolio return. Early price discovery and listing fallback can move some point estimates.',
        'freshness':'The week in progress may contain fewer days. Coverage, observation dates and missing weeks are reported; archive date does not imply a real-time quote.',
        },'games':games}

def main():
    p=argparse.ArgumentParser()
    m=p.add_mutually_exclusive_group(required=True)
    m.add_argument('--archive',type=Path)
    m.add_argument('--tree',type=Path)
    p.add_argument('--cache',type=Path,default=Path('/tmp/rarebox-index-inputs'))
    p.add_argument('--out',type=Path,default=Path(__file__).with_name('market-index-data.js'))
    options=p.parse_args()
    paths=[f'{directory}/{g}/{s}.json' for g,(_,_,names) in PER_GAME.items() for s in names.split()
           for directory in ('data','maps/products')]
    built=build(batch_loader(options,paths))
    options.out.write_text('/* Generated from Rarebox Price History. See build-market-index.py. */\nwindow.RAREBOX_MARKET_INDEXES = '+json.dumps(built,ensure_ascii=False,separators=(',',':'))+';\n')
    for g in built['games']:
        print(g['id'],g['basketSize'],g['setCount'],len(g['points']),len(g['missingWeeks']),g['points'][0],g['points'][-1],g['latestObservedDate'])
if __name__=='__main__':main()
