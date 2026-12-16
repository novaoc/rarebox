#!/usr/bin/env python3
"""Recompute all emitted levels from recorded prices and test the gap policy.

Run: python test-market-index.py --tree /tmp/tree.json --cache /tmp/index-inputs
"""
import argparse
import datetime as dt
import importlib.util
import json
import math
from pathlib import Path
import re
from statistics import median
import sys
import unittest

ROOT=Path(__file__).parent
spec=importlib.util.spec_from_file_location('builder',ROOT/'build-market-index.py')
builder=importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

class MethodTests(unittest.TestCase):
    def test_week_uses_latest_positive_actual_price_and_ignores_conflicts(self):
        monday=builder.week(builder.day('2025-02-03'))
        self.assertEqual(builder.weekly_history([
            [monday,2],[monday+1,2.5],[monday+2,10],[monday+2,99],
            [monday+3,0],[monday+4,None],[monday+6,-3],[monday+7,3],
        ]), {monday:(monday+1,2.5),monday+7:(monday+7,3)})
    def test_gap_retains_previous_published_week_never_zeros_or_interpolates(self):
        t=builder.day('2025-02-03')
        w=[t+i*7 for i in range(14)]
        chosen=[('set',str(n),'normal',str(n),{x:(x,n*(1.0 if j==0 else 1.2)) for j,x in enumerate(w)
                if j!=1 or n<=4}) for n in range(1,13)]
        chart=builder.summarize('lab','Lab',['set'],t,chosen,w[-1])
        self.assertEqual(chart['missingWeeks'],[[builder.iso(w[1]),4]])
        self.assertEqual(chart['points'][0],[builder.iso(w[0]),100,12])
        self.assertEqual(chart['points'][1],[builder.iso(w[2]),120,12])
        self.assertFalse(any(point[0]==builder.iso(w[1]) for point in chart['points']))

def smoke(tree,cache,data):
    encoded=Path(data).read_text().split('window.RAREBOX_MARKET_INDEXES = ',1)[-1]
    built=json.loads(encoded.strip().removesuffix(';'))
    universe=json.loads(Path(tree).read_text())
    assert built['archiveRevision']==universe['sha']==builder.REVISION
    hashes={row['path']:row['sha'] for row in universe['tree'] if row['type']=='blob'}
    assert built['currency']=='USD'
    assert {g['id'] for g in built['games']}==set(builder.PER_GAME)
    for g in built['games']:
        matched=built['methodology']['coverageFloor']
        assert g['baseDate']==g['points'][0][0] and g['points'][0][1]==100
        assert g['minCoverage']==matched and g['minMatchedCount']==math.ceil(matched*g['basketSize'])
        assert g['basketSize']==len(g['basket']) and g['setCount']==len({r['set'] for r in g['basket']})
        assert len({r['productId'] for r in g['basket']})==len(g['basket'])
        maps={}
        prices={}
        def load(rel):
            cursor=Path(cache)/hashes[rel]
            blob=cursor.read_bytes()
            assert builder.git_hash(blob)==hashes[rel]
            return json.loads(blob)
        weekly=[]
        for r in g['basket']:
            ss=r['set']
            if ss not in maps:
                maps[ss]=load(f"maps/products/{g['id']}/{ss}.json")
                prices[ss]=load(f"data/{g['id']}/{ss}.json")['cards']
            pid=r['productId']; card=r['cardKey']; finish=r['variant']
            assert maps[ss][pid][0]==card and sum(m[0]==card for m in maps[ss].values())==1
            if g['id']=='yugioh':assert re.fullmatch(r'[0-9A-Z]+-EN[0-9A-Z]+',card)
            source=prices[ss][card][finish]
            per_day={}
            for d,q in source:
                if math.isfinite(q) and q>0:per_day.setdefault(d,set()).add(q)
            quotes={}
            for d,qs in sorted(per_day.items()):
                if len(qs)!=1:continue
                actual=dt.date(1970,1,1)+dt.timedelta(days=d)
                monday=(actual-dt.timedelta(days=actual.weekday())).isoformat()
                quotes[monday]=(actual.isoformat(),qs.pop())
            assert quotes[g['baseDate']][1]==r['baseUsd']>=1
            weekly.append(quotes)
        published={r[0]:r[1:] for r in g['points']}
        gaps={r[0]:r[1] for r in g['missingWeeks']}
        assert not (published.keys() & gaps.keys())
        previous=g['baseDate']
        running=100
        t=dt.date.fromisoformat(previous)
        limit=dt.date.fromisoformat(built['archiveAsOf'])
        while t<=limit:
            label=t.isoformat()
            ratios=[(q[label][0], q[label][1]/q[previous][1]) for q in weekly if label in q and previous in q]
            if len(ratios)>=g['minMatchedCount']:
                running*=math.exp(median([math.log(r[1]) for r in ratios]))
                level,n=published[label]
                assert level==round(running,4) and n==len(ratios),(g['id'],label,level,running,n)
                assert g['observationRanges'][label]==[min(r[0] for r in ratios),max(r[0] for r in ratios)]
                previous=label
            else:assert gaps[label]==len(ratios)
            t+=dt.timedelta(days=7)
        assert previous==g['points'][-1][0]
        assert g['latestObservedDate']==g['observationRanges'][previous][1]
        print(f"PASS {g['id']}: {g['basketSize']} exact products, {len(g['points'])} real weeks, {len(g['missingWeeks'])} explicitly skipped")

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--tree',type=Path,required=True)
    p.add_argument('--cache',type=Path,required=True)
    p.add_argument('--data',default=ROOT/'market-index-data.js',type=Path)
    args=p.parse_args()
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(MethodTests)
    ok=unittest.TextTestRunner().run(suite).wasSuccessful()
    if not ok:sys.exit(1)
    smoke(args.tree,args.cache,args.data)
