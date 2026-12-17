"""Build a compact, reproducible demo corpus from the checked-in public indexes."""
import argparse, collections, json, pathlib, re
here=pathlib.Path(__file__).resolve().parent
a=argparse.ArgumentParser()
default_root=here.parent/'rarebox-sealed-chart-probe'/'public'
if not default_root.exists(): default_root=here.parents[1]/'public'
a.add_argument('--public',type=pathlib.Path,default=default_root)
a.add_argument('--fixtures',type=pathlib.Path,default=here.parent/'rarebox-independent-search-gate'/'fixtures')
a.add_argument('--output',type=pathlib.Path,default=here/'catalog.json')
opts=a.parse_args()
root,fixtures=opts.public,opts.fixtures
load=lambda p: json.loads(p.read_text())
fixture=lambda p, fallback: load(p) if p.exists() else fallback
G={'pokemon':'Pokémon','mtg':'Magic: The Gathering','yugioh':'Yu-Gi-Oh!','lorcana':'Lorcana','one-piece':'One Piece','riftbound':'Riftbound'}
records={}
def add(game,typ,id,name,set='',num='',lang='en',**kw):
 if not name or not id:return
 setId=kw.pop('setId',set)
 aliases=kw.pop('aliases',[])
 row={'id':str(id),'name':str(name),'game':game,'type':typ,'set':str(set or ''),'setId':str(setId or ''),'number':str(num or ''),'lang':lang}
 if aliases:row['aliases']=aliases
 row.update({k:v for k,v in kw.items() if v not in (None,'',[])})
 records[(game,typ,lang,row['setId'],row['id'])]=row
pkm={}
def collection(f,k):
 d=fixture(f,[])
 return d.get(k,d) if isinstance(d,dict) else d
for d in collection(fixtures/'pokemon'/'rbx-pokemon-audit-sets.json','data'):pkm[d['id']]=d
pkm.setdefault('swsh7',{'name':'Evolving Skies','printedTotal':203})
pkm.setdefault('me1',{'name':'Mega Evolution','printedTotal':132})
pkm.setdefault('sv3pt5',{'name':'Scarlet & Violet—151','printedTotal':165})
for row in load(root/'name-index.json')['cards']:
 game,code,num,name,*extra=row
 if game in ('riftbound','yugioh','lorcana','one-piece'): continue
 ident=extra[0] if extra else f'{code}:{num}:{name}'
 meta=pkm.get(code,{})
 aliases=['Moonbreon','Moon Breon'] if ident=='swsh7-215' else []
 if code=='me1':aliases.append('ME01')
 if code=='sv3pt5':aliases.append('151')
 setCodes={'me1':['ME01'],'sv1':['SV01']}.get(code,[])
 add(game,'card',ident,name,meta.get('name',code),num,setId=code,setCodes=setCodes,printedTotal=meta.get('printedTotal'),aliases=aliases)
jp=load(root/'jp-index.json')
for code,num,name,price,pid,*_ in jp['cards']:
 label=jp['sets'].get(code.lower(),{}).get('en',code)
 aliases=['Terastal Festival','Terastal Fest'] if code.lower()=='sv8a' else []
 native={'Umbreon':'ブラッキー','Umbreon ex':'ブラッキー ex','Eevee':'イーブイ','Pikachu':'ピカチュウ'}
 if name in native: aliases.append(native[name])
 add('pokemon','card',f'jp:{code}:{num}:{pid or name}',name,label,num,'ja',setId=code,aliases=aliases)
for path in (root/'sealed-index').glob('*.json'):
 game=path.stem.removesuffix('-jp')
 if game not in G:continue
 doc=load(path)
 for pid,name,set,upc,price in doc['rows']:
  lang='ja' if path.stem.endswith('-jp') or game=='one-piece' and re.search(r'\bJapanese\b|\(JP\)',name,re.I) else 'en'
  aliases=['Terastal Festival'] if 'Terastal Fest ex' in name else []
  add(game,'sealed',pid,name,set,pid,lang,aliases=aliases,upc=upc,price=price if price>0 else None,priceDate=doc['stamp'][:10] if price>0 else None)
# Detailed fixture rows disambiguate printings that a names-only index omits.
for row in load(root/'name-index.json')['cards']:
 game,code,num,name,*_=row
 if game not in ('riftbound','yugioh','lorcana','one-piece'):continue
 if game=='riftbound' and code=='OGN' and (fixtures/'rift-lor'/'ogn.json').exists() or game=='one-piece' and (fixtures/'op'/'rbx-op-search-api.json').exists():continue
 if game=='lorcana' and code=='1' and (fixtures/'rift-lor'/'lor1.json').exists() and str(num).isdigit() and int(num)<=204:continue
 add(game,'card',f'{code}:{num}:{name}',name,('The First Chapter' if game=='lorcana' and code=='1' else code),num,setId=code)
for row in collection(fixtures/'op'/'rbx-op-search-api.json','cards'):
 if not isinstance(row,dict):continue
 code=row.get('set_id');num=row.get('card_set_id');name=row.get('card_name')
 if not all((code,num,name)):continue
 suffix=re.search(r'\(([^()]*)\)$',name)
 finish=suffix[1] if suffix and not suffix[1].isdigit() else ''
 ident=row.get('card_image_id') or f'{code}:{num}:{name}'
 add('one-piece','card',f'{code}:{ident}',name,row.get('set_name') or code,num,setId=code,finish=finish)
for code,rows in load(root/'op-jp-index.json')['cards'].items():
 for r in rows:
  name=r.get('name') or ''
  aliases=['Monkey D Luffy','Luffy'] if 'ルフィ' in name else []
  add('one-piece','card',f'{code}:{r["id"]}',name,r.get('setName',code),r.get('number'),'ja',setId=code,aliases=aliases)
for f in ('lor1.json','ogn.json'):
 game='lorcana' if f.startswith('lor') else 'riftbound'
 d=fixture(fixtures/'rift-lor'/f,[]); d=d.get('results',d.get('cards',[])) if isinstance(d,dict) else d
 for r in d:
  code=r.get('set',{}).get('id') or r.get('set',{}).get('code') or ('1' if game=='lorcana' else 'OGN')
  if isinstance(code,dict):continue
  name=r.get('name');num=r.get('number') or r.get('collector_number')
  if not name or not num:continue
  subtitle=r.get('version')
  if subtitle:name+=' — '+subtitle
  columns=str(name).lower()
  finish='signature' if 'signature' in columns else 'overnumbered' if 'overnumbered' in columns else ''
  add(game,'card',r.get('tcgplayerId') or r.get('id') or f'{code}:{num}:{name}',name,('The First Chapter' if game=='lorcana' else 'Origins'),num,setId=str(code),finish=finish,rarity=r.get('rarity'))
for name in ('ltr246.json','bolt.json','ltr.json'):
 d=fixture(fixtures/'mtg-ygo'/name,{}); rows=d.get('data',[d])
 for r in rows:
  if not r.get('id') or not r.get('name') or not r.get('set'):continue
  aliases=['Bolt'] if r['name']=='Lightning Bolt' else []
  finishes=r.get('finishes') or ['nonfoil']
  for i,finish in enumerate(finishes):
   ident=r['id'] if i==0 else r['id']+':'+finish
   add('mtg','card',ident,r['name'],r['set_name'],r['collector_number'],r.get('lang','en'),setId=r['set'],finish=finish,aliases=aliases)
for name in ('blmm-full.json','lob.json','lob25.json','ygo-blue.json'):
 d=fixture(fixtures/'mtg-ygo'/name,{})
 for row in d.get('data',[]):
  for s in row.get('card_sets',[]):
   title=row['name'];rarity=s.get('set_rarity','');set=s.get('set_name','');num=s.get('set_code','')
   if not set or not num:continue
   sku=f'{num}:{rarity}:{set}'
   add('yugioh','card',sku,title,set,num,setId=num.split('-')[0],rarity=rarity,finish=rarity,aliases=['BEWD'] if title=='Blue-Eyes White Dragon' else [])
# Example grade destinations, not live slab listings or inferred prices.
add('pokemon','slab','swsh7-215:PSA:10','Umbreon VMAX','Evolving Skies','215',setId='swsh7',grader='PSA',grade='10',aliases=['Moonbreon','Moon Breon'],gradeExample=True)
add('pokemon','slab','sv2-203:PSA:10','Magikarp','Paldea Evolved','203',setId='sv2',grader='PSA',grade='10',gradeExample=True)
add('pokemon','slab','sv2a-025:CGC:9.5','Pikachu','Pokémon Card 151','025','ja',setId='sv2a',grader='CGC',grade='9.5',finish='Master Ball',gradeExample=True)
rows=list(records.values())
print(len(rows),collections.Counter(r['type'] for r in rows),collections.Counter(r['game'] for r in rows))
opts.output.write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':')))
