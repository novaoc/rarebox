"""Measure archived Rarebox PR #94 through the UI, without sending queries off-device.
Run from the workspace parent using the pinned PR build and query-only holdout.
"""
from __future__ import annotations
import argparse, hashlib, http.server, functools, pathlib, subprocess, threading
import datetime, re, json, os, urllib.parse
from collections import Counter
from playwright.sync_api import sync_playwright

P = pathlib.Path
parser = argparse.ArgumentParser()
parser.add_argument('--dist', required=True, type=P)
parser.add_argument('--queries', required=True, type=P)
parser.add_argument('--fixtures', required=True, type=P)
parser.add_argument('--query-prefix', default='')
parser.add_argument('--grade-details', action='store_true')
parser.add_argument('--output', type=P, default=P('baseline-results.json'))
args = parser.parse_args()
dist, fixtures = args.dist.resolve(), args.fixtures.resolve()
def filehash(path): return hashlib.sha256(path.read_bytes()).hexdigest()
head = subprocess.check_output(['git', '-C', str(dist.parent), 'rev-parse', 'HEAD'], text=True).strip()
if head != '64944d09ded84e82481c6bae0b7e2d24d816a81d':
    raise SystemExit('Unexpected PR #94 checkout: ' + head)
static_hashes = {str(f.relative_to(dist)): filehash(f) for f in sorted(dist.glob('sealed-index/*.json'))}
for f in ['index.html','name-index.json','jp-index.json','op-jp-index.json','en-prices.json','ygo-prices.json','riftbound-prices.json']:
    static_hashes[f] = filehash(dist/f)
snapshot_before = {str(f.relative_to(dist)): filehash(f) for f in sorted((dist/'assets').glob('*.js'))}
catalogs = {}
for f in sorted(dist.glob('sealed-index/*.json')):
    for row in json.loads(f.read_text())['rows']:
        catalogs[(f.stem.removesuffix('-jp'), str(row[0]))] = {'file':f.stem,'name':row[1],'set':row[2]}

class SPA(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path in ('/', '/search'):
            self.path = '/index.html'
        super().do_GET()
    def handle(self):
        try: super().handle()
        except OSError: pass
    def log_message(self,*args): pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()

server = http.server.ThreadingHTTPServer(('127.0.0.1',0), functools.partial(SPA,directory=dist))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}'
cache = {}
def load(path):
    p=fixtures/path
    if p not in cache: cache[p]=json.loads(p.read_text())
    return cache[p]

def replay(url):
    u = urllib.parse.urlsplit(url)
    h,p = u.hostname,u.path
    prm = dict(urllib.parse.parse_qsl(u.query))
    q = prm.get('q','').lower()
    if h=='raw.githubusercontent.com' and p.startswith('/novaoc/rarebox-data/main/catalog/'):
        parts=p.split('/')
        if parts[5]=='pokemon':
            return ('pokemon/rbx-pokemon-audit-'+parts[-1],None)
        if parts[5]=='lorcana':
            if parts[-1]=='sets.json': return ('rift-lor/lsets.json',None)
            if parts[-1]=='1.json': return ('rift-lor/lor1.json',None)
        if parts[5]=='riftbound':
            if parts[-1]=='sets.json': return ('rift-lor/rsets.json',None)
            if parts[-1]=='OGN.json': return ('rift-lor/rift1.json',None)
    elif h=='optcgapi.com':
        if p=='/api/allSets/': return ('op/rbx-op-search-sets.json',None)
        if p=='/api/allSetCards/': return ('op/rbx-op-search-api.json',None)
    elif h=='api.scryfall.com':
        if p=='/sets': return ('mtg-ygo/sets.json',None)
        if p=='/cards/ltr/246': return ('mtg-ygo/ltr246.json',None)
        if p=='/cards/search' and re.fullmatch(r'the one ring(?: set:ltr)?(?: cn:246)?',q):
            return ('mtg-ygo/ltr246.json',{'object':'list','total_cards':1,'has_more':False,'data':[load('mtg-ygo/ltr246.json')]})
        if p=='/cards/search' and q=='set:ltr game:paper' and prm.get('page','1') in ('1','2'):
            return ('mtg-ygo/ltr2.json' if prm.get('page')=='2' else 'mtg-ygo/ltr.json',None)
    elif h=='db.ygoprodeck.com':
        if p.endswith('/cardsets.php'): return ('mtg-ygo/ygo-sets.json',None)
        if p.endswith('/cardinfo.php') and prm.get('cardset')=='Battles of Legend: Monster Mayhem':
            return ('mtg-ygo/blmm-full.json',None)
    elif h=='api.riftcodex.com':
        if p=='/sets':
            key='rift-lor/rsets.json'
            return (key,{'items':[{'name':s['name'],'label':s['name'],'set_id':s['id'],'card_count':s['total']} for s in load(key)]})
        if p=='/cards' and prm.get('set_id')=='OGN':
            key='rift-lor/ogn.json'
            rows=load(key); limit=int(prm.get('limit','100')); start=(int(prm.get('page','1'))-1)*limit
            return (key,{'total':len(rows),'items':rows[start:start+limit]})
    elif h=='api.lorcast.com':
        if p=='/v0/sets':
            key='rift-lor/lsets.json'
            return (key,{'results':[{'name':s['name'],'code':s['id'],'card_count':s['total']} for s in load(key)]})
        if p=='/v0/sets/1/cards' or (p=='/v0/cards/search' and re.search(r'\bmaleficent\b',q)):
            key='rift-lor/lor1.json'
            names={str(num):name for g,sid,num,name,*_ in json.loads((dist/'name-index.json').read_text())['cards'] if g=='lorcana' and sid=='1'}
            rows=[{**z,'version':names.get(str(z['number']),'').partition(' — ')[2],
              'collector_number':z['number'],'set':{**z['set'],'code':'1'}}
              for z in load(key) if p=='/v0/sets/1/cards' or z['name'].lower()=='maleficent']
            return (key,{'results':rows})
    return (None,None)

measure = """(mode) => {
  const m = window.__rbxBaseline = { start:null, first:null, settle:null, frames:0 };
  const root = document.querySelector('.search-view');
  const category = root.querySelector('.type-button[aria-pressed=true]')?.textContent?.trim();
  delete root.dataset.benchSettled;
  if (window.__rbxBaselineObserver) window.__rbxBaselineObserver.disconnect();
  function done() {
    if (m.start==null || mode==='cross' &&
      root.querySelector('.type-button[aria-pressed=true]')?.textContent?.trim()===category) return;
    if (m.first==null && root.querySelector('.card-result')) m.first=performance.now()-m.start;
    if (m.settle==null && !root.querySelector('.search-loading') &&
      root.querySelector('.search-meta, .query-suggestion, .grade-search-error')) {
      m.settle=performance.now()-m.start;
      root.dataset.benchSettled='yes';
    }
    m.frames++;
  }
  const event = mode === 'enter' ? 'keydown' : 'click';
  function begin(e) {
    if (mode==='enter' && e.key!=='Enter') return;
    if (mode==='cross' && !e.target.closest('.cross-link')) return;
    document.removeEventListener(event, begin, true);
    m.start=performance.now();
    queueMicrotask(done);
  }
  document.addEventListener(event,begin,true);
  const o=new MutationObserver(done);
  o.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['class','aria-pressed']});
  window.__rbxBaselineObserver=o;
}"""
read = r"""() => {
  const root = document.querySelector('#app');
  const vnodeByEl = new WeakMap();
  const visited=new WeakSet();
  function walk(v) {
    if (!v || typeof v!=='object' || visited.has(v)) return;
    visited.add(v);
    if (v.el && v.key && typeof v.key === 'string' && v.el.classList?.contains('card-result')) vnodeByEl.set(v.el,v.key);
    if (v.component) walk(v.component.subTree);
    if (v.suspense) walk(v.suspense.activeBranch);
    if (Array.isArray(v.children)) v.children.forEach(walk);
    if (Array.isArray(v.dynamicChildren)) v.dynamicChildren.forEach(walk);
  }
  walk(root._vnode || root.__vue_app__?._instance?.subTree);
  const els=[...root.querySelectorAll('.card-result')];
  const txt=(x,s)=>x.querySelector(s)?.innerText.trim() || null;
  const q=(s)=>txt(root,s);
  let mode=q('.type-button[aria-pressed=true]');
  const results=els.slice(0,10).map((e,i)=>{
    let key=null;
    try {key=JSON.parse(vnodeByEl.get(e) || e.__vnode?.key || 'null')} catch {}
    const printing=txt(e,'.card-printing');
    const label=txt(e,'.card-name');
    const [game,id,setId,number,rarity,finish]=Array.isArray(key)?key:[];
    return {rank:i+1,id:id || printing?.match(/Sealed · #(\d+)/)?.[1] || null,game:game||null,
      setId:setId||null,number:number||null,rarity:rarity||null,finish:finish||null,label,
      displaySet:txt(e,'.card-set-info'),printing:printing||null,quote:txt(e,'.card-price-row')};
  });
  return {category:mode,displayed:els.length,top10:results,meta:q('.search-meta'),
    status:q('.empty-state h3')||q('.query-suggestion'),details:q('.empty-state p'),
    understood:q('.search-view [role=status] + .search-hint')||q('.search-view .search-hint:not(.panel-card-info .search-hint)'),
    crossLink:q('.cross-link'),timing:window.__rbxBaseline||null};
}"""

manifest = {
 'schema':'rarebox-pr94-browser-baseline-v1', 'gitHead':head, 'gitTree':subprocess.check_output(['git','-C',str(dist.parent),'rev-parse','HEAD^{tree}'],text=True).strip(),
 'utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'querySha256':filehash(args.queries),
 'build':{'assetsSha256':hashlib.sha256(json.dumps(snapshot_before,sort_keys=True).encode()).hexdigest(),'catalogHashes':static_hashes},
 'replaySha256':{str(f.relative_to(fixtures)):filehash(f) for f in sorted(fixtures.glob('*/*.json'))},
 'assumptions':['Headless Chromium, widths 390x844 mobile/touch and 1280x900 desktop, clean browser storage per primary query.',
   'Same-origin assets from the immutable PR #94 source build. Public third-party responses replayed only from the listed fixtures in the private independent-gate directory. No queries were sent to remote hosts.',
   'Missing endpoint fixtures are intentionally aborted and counted per query. Some source fixtures were translated to provider envelopes from exact public archived rows; this is fixture-replay browser evidence, not live reachability or price verification.',
   'Input is typed then Enter is pressed. firstMs=Enter (or recovery click) to first visible results DOM; settledMs=Enter/click to terminal results/empty/suggestion DOM. No result means firstMs=null. Browser-recognized PWA/service worker explicitly blocked.',
   'First page/top 10 only. Crosslink outcomes recorded separately. Exact IDs are the rendered Vue key; readouts do not infer missing IDs or assign prices to unobserved rows. The grading quote drawer is not opened.',
   'Candidate canonical identities and corpus differ: candidate is compact fixed catalog including benchmark game and SKU rows; PR uses first-party index and provider-specific lookup state. Compare stable printing identity, not raw keys; provider-unavailable cases are not proof the old live site could not find a row.',
   'Latency here describes localhost browser interaction after typing, not browser startup, live provider latency, indexing, mobile Safari or user hardware.'],
 'results':[],
}
def normalize(row):
    for item in row['top10']:
        if item['game'] is None and item['displaySet']:
            item['game']={'PKM':'pokemon','MTG':'mtg','YGO':'yugioh','LRC':'lorcana','OP':'one-piece','RIF':'riftbound'}.get(item['displaySet'].split(' · ')[0])
        g=item['game']; i=item['id']; rg=g
        if g=='pokemon' and ((row['category']=='Sealed' and catalogs.get((g,i),{}).get('file')=='pokemon-jp')
             or 'JP' in (item['printing'] or '').split(' · ')): rg='pokemon-jp'
        item['identity']=rg+':'+i if rg and i else None
    t=row.get('timing') or {}
    row['firstMs']=round(t['first'],1) if t.get('first') is not None else None
    row['settledMs']=round(t['settle'],1) if t.get('settle') is not None else None
    row.pop('timing',None)
    return row

with sync_playwright() as playwright:
    chrome = os.getenv('PUPPETEER_EXECUTABLE_PATH') or str(dist.parents[1]/'rarebox-native-qa/chrome/chrome-headless-shell-linux64/chrome-headless-shell')
    browser = playwright.chromium.launch(executable_path=chrome,args=['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking'])
    manifest['chromiumVersion']=browser.version
    for w,h in [(390,844),(1280,900)]:
        for line in args.queries.read_text().splitlines():
            doc=json.loads(line); q=doc['query']; mode=doc['mode']
            if not doc['id'].startswith(args.query_prefix): continue
            net=Counter(); files=set(); errors=[]
            context=browser.new_context(viewport={'width':w,'height':h},is_mobile=w<500,has_touch=w<500,service_workers='block')
            page=context.new_page()
            def request(route):
                req=route.request
                if req.url.startswith(base+'/'): return route.continue_()
                if req.resource_type not in ('fetch','xhr'): return route.abort()
                u=urllib.parse.urlsplit(req.url)
                f,body=replay(req.url)
                if f is not None and (fixtures/f).is_file():
                    net[('replayed',u.netloc+u.path)]+=1; files.add(f)
                    hdr={'Access-Control-Allow-Origin':'*'}
                    if body is not None: return route.fulfill(json=body, headers=hdr)
                    return route.fulfill(path=fixtures/f,content_type='application/json',headers=hdr)
                net[('unavailable',u.netloc+u.path)]+=1
                return route.abort()
            context.route('**/*',request)
            page.add_init_script("localStorage.setItem('rarebox_card_db_ready','1')")
            page.on('pageerror',lambda e:errors.append(str(e)))
            row={'id':doc['id'],'mode':mode,'query':q,'viewport':[w,h]}
            try:
                page.goto(base+'/search',wait_until='domcontentloaded')
                if mode!='auto':
                    page.get_by_role('button',name={'cards':'Cards','sealed':'Sealed','slabs':'Slabs'}[mode],exact=True).click(timeout=5000)
                input=page.locator('.search-input')
                input.press_sequentially(q,delay=1)
                page.evaluate(measure,'enter')
                input.press('Enter')
                def outcome():
                    page.locator(".search-view[data-bench-settled=yes]").wait_for(timeout=13000)
                    return normalize(page.evaluate(read))
                row['direct']=outcome()
                if args.grade_details and row['direct']['category']=='Slabs' and row['direct']['displayed']:
                    first=page.locator('.card-result').first
                    first.click(timeout=5000)
                    panel=page.locator('.card-detail-panel')
                    panel.wait_for(timeout=5000)
                    row['gradeDetail']={'firstResult':row['direct']['top10'][0]['identity'],
                        'title':panel.locator('#result-title').inner_text(),
                        'visible':panel.locator('.panel-card-info').inner_text()}
                    page.get_by_role('button',name='Close card',exact=True).click(timeout=5000)
                if row['direct']['crossLink']:
                    page.evaluate(measure,'cross')
                    page.locator('.cross-link').click(timeout=5000)
                    row['oneTapRecovery']=outcome()
            except Exception as e:
                row['driverError']=str(e).splitlines()[0]
                try: row['partial']=normalize(page.evaluate(read))
                except Exception: pass
            finally:
                row['network']={**{kind:{url:count for (k,url),count in sorted(net.items()) if k==kind} for kind in ['replayed','unavailable']},'fixtures':sorted(files)}
                if errors: row['pageErrors']=errors
                manifest['results'].append(row)
                args.output.write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':'))+'\n')
                print(doc['id'],w,row.get('direct',{}).get('category'),row.get('direct',{}).get('settledMs'),
                    [v['identity'] for v in row.get('direct',{}).get('top10',[])[:2]],row.get('driverError',''),flush=True)
                context.close()
    browser.close()
    server.shutdown()
if snapshot_before != {str(f.relative_to(dist)): filehash(f) for f in sorted((dist/'assets').glob('*.js'))}:
    raise SystemExit('Build changed while measurement ran')
