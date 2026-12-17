#!/usr/bin/env python3
"""Score PR94 and the Search Lab against the frozen public-identity answer key."""
import argparse, hashlib, json, re, statistics
from pathlib import Path

p=argparse.ArgumentParser()
p.add_argument('baseline',type=Path)
p.add_argument('candidate',type=Path)
p.add_argument('--out',type=Path)
a=p.parse_args()
base,cand=(json.loads(x.read_text()) for x in (a.baseline,a.candidate))
root=Path(__file__).parent
assert base['querySha256']==cand['querySha256']==hashlib.sha256((root/'queries.jsonl').read_bytes()).hexdigest()
gold={r['id']:r for r in (json.loads(l) for l in (root/'holdout.jsonl').read_text().splitlines())}
bucks={q['id'] for q in base['results']}
assert bucks==set(gold)=={q['id'] for q in cand['results']}

def grade(r, rr, side):
    txt=rr.get('printing') or ''
    if side=='baseline' and r.get('gradeDetail',{}).get('firstResult')==rr.get('identity'):
        txt += ' '+r['gradeDetail']['visible']
    m=re.search(r'(?<![A-Za-z])(CGC Pristine|CGC|PSA|BGS)\s*(\d{1,2}(?:\.\d)?)\b',txt,re.I)
    return f':{m[1].upper().replace(" PRISTINE"," Pristine")}:{m[2]}' if m else ':grade-unverified'

def canonical(r,rr,side):
    ident=rr.get('id') or ''
    shown=rr.get('text') or ' '.join(str(rr.get(x) or '') for x in ('label','printing','finish','rarity','displaySet'))
    category=rr.get('category') or r['direct'].get('category') or ''
    category=category.lower()
    game=rr.get('game') or ''
    if category=='sealed':
        if side=='baseline' and rr.get('identity'): return rr['identity']
        if 'Japanese' in shown and 'Dark Phantasma' in shown: game='pokemon-jp'
        if not game:
            if any(s in shown for s in ('Pokémon','Phantasmal Flames','Dark Phantasma')): game='pokemon-jp' if 'Japanese' in shown else 'pokemon'
            else:
                game=next((code for text,code in [('Magic','mtg'),('Yu-Gi-Oh','yugioh'),('Lorcana','lorcana'),('One Piece','one-piece'),('Riftbound','riftbound')] if text in shown),'')
        return f'{game}:{ident}'
    if ident.startswith('jp:') or rr.get('game')=='pokemon-jp' or (rr.get('identity') or '').startswith('pokemon-jp:'):
        if ident.startswith('jp:'): card='pokemon-jp:'+ident.removeprefix('jp:')
        else:
            setid,no=ident.split('-',1)
            keys={('SV8a','212'):'602676',('SV8a','069'):'602437',('S10a','074'):'570737',('S10a','023'):'570686'}
            card=f'pokemon-jp:{setid}:{no}:{keys.get((setid,no),"?")}'
    elif re.fullmatch(r'(swsh\d+|me\d+|sv\w+)-\d+',ident,re.I):
        card=f'pokemon:{ident.lower()}:EN'
    elif re.search(r'BLMM[ -]+EN\d+',ident,re.I):
        m=re.search(r'BLMM[ -]+EN(\d+)',ident,re.I)
        rar=next((x for x in ('Starlight Rare','Secret Rare') if x.lower() in shown.lower()),'rarity-unverified')
        card=f'yugioh:BLMM-EN{m[1]}:{rar}'
    elif game=='riftbound' or 'Riftbound' in shown:
        # Provider uses its Mongo identifier; Rarebox uses set/variant notation.
        # Accept alternate only with Jinx + Origins + number 30 and explicit alternate/Showcase.
        if ident.lower() in ('69bc5bc8d308c64675ca86d6','69bc5bc8d308c64675ca86d5','ogn-030a-298','ogn-030-298'):
            if re.search(r'\b(?:Showcase|Alternate Art)\b',shown,re.I):card='riftbound:ogn-030a-298'
            elif re.search(r'Jinx.*Demolitionist',shown,re.I):card='riftbound:ogn-030-298'
            else:card='riftbound:'+ident
        else:card='riftbound:'+ident
    elif ident.startswith('crd_'):
        card='lorcana:'+ident
    elif re.match(r'^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}',ident,re.I):
        card='mtg:'+ident.split(':')[0] + (':nonfoil' if re.search(r'\bnon[\s-]?foil\b',shown,re.I) else ':foil' if re.search(r'\bfoil\b',shown,re.I) else ':finish-unverified')
    elif ident.startswith('OP-09:OP09-004_p3') or (ident.lower().startswith('op09-004#wanted-poster') and rr.get('setId')=='OP-09'):
        card='one-piece:OP-09:OP09-004_p3'
    elif re.search(r'OP09-004',ident,re.I) and (':jp:' in ident.lower() or 'Japanese' in shown):
        card='one-piece:'+ident
    elif re.search(r'OP09-004',ident,re.I) and 'One Piece' in shown:
        card='one-piece:'+ident
    elif ident.endswith(':PSA:10') and ident.startswith('swsh7-215'):
        card='pokemon:swsh7-215:EN'
    else: card=f'{game}:{ident}'
    return card+grade(r,rr,side) if category in ('slab','slabs') else card

def judgement(r,side):
    target=gold[r['id']]
    exp=target['expected']; qtype=target['type']
    result=r['direct']
    top=result.get('top10') or []
    matched=[(canonical(r,x,side),x) for x in top]
    identities=[k for k,x in matched]
    found={k for k,x in matched if k in exp['required']}
    rank=next((i+1 for i,k in enumerate(identities) if k in found),None)
    wrong=sorted(set(identities)&set(exp.get('excluded',[])))
    # Explicit focal negative may list suggested nearby prints elsewhere but should
    # never return one as a direct match; the observed harness does not count suggestions.
    if target['id']=='S04':
        wrong+= [k for k,x in matched if k=='mtg:673083' and 'Japanese' not in ((x.get('text') or '')+' '+(x.get('label') or ''))]
    if target['id']=='X20':
        wrong += [k for k,x in matched if 'one-piece:' in k and ':jp:' not in k]
    quote_bad=[]
    for k,x in matched:
        if k not in found:continue
        if target['id']=='S08' and re.search(r'\$\d',x.get('quote') or ''):quote_bad.append(k)
        if qtype=='slab' and re.search(r'\$\d',x.get('quote') or ''):quote_bad.append(k)
    prefers=exp.get('prefer',[])
    order=not prefers or bool(rank and identities[rank-1]==prefers[0])
    if qtype in ('negative','coverage'):
        passed=(not matched or (qtype=='coverage' and all('one-piece:' in k and ':jp:' in k and re.search(r'Wanted Poster',x.get('text') or x.get('label') or '',re.I) for k,x in matched))) and not wrong and not result.get('error') and not r.get('error')
    else:
        passed=len(found)==len(exp['required']) and rank is not None and rank<=exp['rank'] and not wrong and not quote_bad and order
    return {'id':r['id'],'width':r['viewport'][0],'pass':r.get('pass',0),'found':sorted(found),'required':len(exp['required']),
        'rank':rank,'passStrict':passed,'order':order,'wrong':wrong,'wrongQuote':quote_bad,'ids':identities,
        'firstMs':result.get('firstMs'),'settledMs':result.get('settledMs'),'status':result.get('status'),
        'type':qtype,'error': result.get('error') or r.get('error')}

bs=[judgement(r,'baseline') for r in base['results']]
cs=[judgement(r,'candidate') for r in cand['results']]
def dist(vals):
    xs=sorted(x for x in vals if x is not None)
    if not xs:return None
    return {'n':len(xs),'p50':round(statistics.median(xs),1),'p95':round(xs[max(0,(95*len(xs)+99)//100-1)],1)}
def metrics(rs):
    pos=[v for v in rs if v['required']]
    c=[v for v in rs if not v['required']]
    return {'positiveN':len(pos),'hit1':sum(v['rank']==1 for v in pos),'hit3':sum(v['rank'] is not None and v['rank']<=3 for v in pos),
      'hit10':sum(v['rank'] is not None and v['rank']<=10 for v in pos),
      'strictPositive':sum(v['passStrict'] for v in pos),'strictControls':sum(v['passStrict'] for v in c),
      'mrr10':round(statistics.mean(1/v['rank'] if v['rank'] else 0 for v in pos),4),
      'recall10':round(statistics.mean(len(v['found'])/v['required'] for v in pos),4),
      'wrong':sum(bool(v['wrong'] or v['wrongQuote']) for v in rs),'errors':sum(bool(v['error']) for v in rs),
      'firstMs':dist(v['firstMs'] for v in rs),'settledMs':dist(v['settledMs'] for v in rs)}
widths=sorted({r['width'] for r in bs+cs})
summary={'baseline':{},'candidate':{},'pairedStrict':{},'pairedBothExactTimes':{}}
for w in widths:
    b,c=([r for r in ss if r['width']==w] for ss in (bs,cs))
    summary['baseline'][w]=metrics(b)
    summary['candidate'][w]=metrics(c)
    pairs=[(v,z) for z in c for v in b if z['id']==v['id']]
    summary['pairedStrict'][w]={
        'wins':[z['id'] for v,z in pairs if z['passStrict'] and not v['passStrict']],
        'losses':[z['id'] for v,z in pairs if v['passStrict'] and not z['passStrict']],
        'bothPassed':[z['id'] for v,z in pairs if z['passStrict'] and v['passStrict']],
        'bothMissed':[z['id'] for v,z in pairs if not z['passStrict'] and not v['passStrict']]}
    exact_pairs=[(v,z) for v,z in pairs if v['required'] and v['passStrict'] and z['passStrict']]
    summary['pairedBothExactTimes'][w]=[dist(g['settledMs'] for g in g) for g in zip(*exact_pairs)]
    summary.setdefault('replaySourceParity',{})[w]={
       'directHost': 'localhost',
       'baselineTargetSourceBlocked': ['X20'],
       'note': 'All 18 positive rows backed by a local Rarebox feed or the targeted replay fixture for PR #94. Roles and grade pricing are not guaranteed; target-source writeups and transcript establish individual availability; verify each upstream attempt before live claim.'}
summary['candidateStart']=dist(v['indexMs'] for v in cand['startup'])
summary['candidateNavToReady']=dist(v['navToReadyUpperMs'] for v in cand['startup'])
summary['build']=cand['build']
output={'schema':'rarebox-independent-search-simulator-score-v1','summary':summary,'baseline':bs,'candidate':cs}
if a.out:a.out.write_text(json.dumps(output,indent=2)+'\n')
print(json.dumps(summary,indent=2))
