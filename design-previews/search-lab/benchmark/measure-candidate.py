#!/usr/bin/env python3
"""Black-box query timing for a frozen Search Lab HTML build. Does not read labels."""
import argparse
import functools
import hashlib
import http.server
import json
import os
import pathlib
import random
import threading
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('html', type=pathlib.Path)
parser.add_argument('out', type=pathlib.Path)
parser.add_argument('--queries', type=pathlib.Path, default=pathlib.Path(__file__).with_name('queries.jsonl'))
parser.add_argument('--passes', type=int, default=1)
parser.add_argument('--seed', default='rarebox-holdout-v1')
parser.add_argument('--warm', action='store_true')
parser.add_argument('--file', action='store_true')
args = parser.parse_args()
queries_file = args.queries
queries = [json.loads(line) for line in queries_file.read_text().splitlines()]
candidate = args.html.resolve()
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
candidate_digest = digest(candidate)

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0),
    functools.partial(Handler, directory=candidate.parent))
if not args.file:
    threading.Thread(target=server.serve_forever, daemon=True).start()
url = candidate.as_uri() if args.file else f'http://127.0.0.1:{server.server_port}/' + candidate.as_uri().split('/')[-1]

capture = """() => {
 const results = document.querySelector('#results'), status = document.querySelector('#status');
 const q = document.querySelector('#q');
 const snap = () => Array.from(results.querySelectorAll('article[data-result-id],article[data-lookup-id]')).map((a, i) => ({
    rank: i+1, id:a.dataset.resultId||a.dataset.lookupId, lookup:Boolean(a.dataset.lookupId), category: a.closest('[data-result-type]')?.dataset.resultType,
    categoryRank: Array.from(a.parentNode.querySelectorAll('article')).indexOf(a)+1,
    label:a.querySelector('h3')?.textContent, printing:a.querySelector('p')?.textContent,
    quote:a.querySelector('.quote')?.innerText, text:a.innerText,
 }));
 const run = {firstMs:null,settledMs:null,stages:[], t:null, startupMs:performance.now()};
 window.__searchAudit=run;
 document.addEventListener('keydown',e=>{
   if(e.target===q && e.key==='Enter'){
      run.t=performance.now();run.firstMs=null;run.settledMs=null;run.stages=[];run.expected=q.value.trim();
   }
 },true);
 const scan = () => {
    if(!run.expected || results.dataset.lastQuery!==run.expected) return;
    if(run.settledMs!==null) return;
    const dt=performance.now()-run.t, rows=snap();
    if(rows.length && run.firstMs===null) run.firstMs=dt;
    run.stages.push({ms:dt, rows});
    if(/matches .*shown|No .*match|Exact card found|Check the typed|could not/i.test(status.textContent)){
       run.settledMs=dt;
       run.status=status.textContent;
       run.top10=rows.slice(0,10);
       run.rows=rows;
       run.resources=performance.getEntriesByType('resource').map(r=>({entry:r.name,transferSize:r.transferSize}));
       run.nav=Object.fromEntries(['transferSize','encodedBodySize','decodedBodySize','responseEnd','domContentLoadedEventEnd'].map(k=>[k,performance.getEntriesByType('navigation')[0]?.[k]]));
       run.indexMs=+document.body.dataset.indexMs;
    }
 };
 new MutationObserver(scan).observe(results,{childList:true,attributes:true,subtree:true});
 new MutationObserver(scan).observe(status,{childList:true,characterData:true,subtree:true});
}"""
options = {'cards':'card', 'sealed':'sealed', 'slabs':'slab'}
isready = "document.body.dataset.indexReady==='true'"
results = []
startup = []
with sync_playwright() as p:
    binary = os.environ.get('PUPPETEER_EXECUTABLE_PATH',str(pathlib.Path('rarebox-native-qa/chrome/chrome-headless-shell-linux64/chrome-headless-shell').resolve()))
    browser = p.chromium.launch(executable_path=binary,args=['--no-sandbox'])
    version = browser.version
    for width,height in [(390,844),(1280,900)]:
        def create():
            ctx=browser.new_context(viewport={'width':width,'height':height},is_mobile=width<500,has_touch=width<500,service_workers='block')
            ctx.route('**/*',lambda route: route.continue_() if route.request.url.startswith(url.rsplit('/',1)[0]+'/') else route.abort())
            page=ctx.new_page()
            page.goto(url,wait_until='domcontentloaded')
            page.wait_for_function(isready, timeout=30000,polling=20)
            startup.append({'viewport':[width,height],'indexMs':page.evaluate('Number(document.body.dataset.indexMs)'),
              'navToReadyUpperMs':page.evaluate('performance.now()'), 'navTransferBytes':page.evaluate("performance.getEntriesByType('navigation')[0].transferSize")})
            page.evaluate(capture)
            return ctx,page
        for n in range(args.passes):
            order=list(queries)
            if args.passes>1: random.Random(f'{args.seed}:{n}').shuffle(order)
            if args.warm: ctx,page=create()
            for row in order:
                if not args.warm: ctx,page=create()
                try:
                    page.locator('#clear').click()
                    page.locator('#kind').select_option(options.get(row['mode'],''))
                    input=page.locator('#q')
                    input.press_sequentially(row['query'], delay=1)
                    input.press('Enter')
                    page.wait_for_function("window.__searchAudit.settledMs!==null",timeout=7500,polling=15)
                    observed=page.evaluate('window.__searchAudit')
                except Exception as exc:
                    observed=page.evaluate('window.__searchAudit')
                    observed['error']=str(exc).splitlines()[0]
                results.append({**row, 'viewport':[width,height], 'pass':n, 'direct':observed})
                if not args.warm: ctx.close()
            if args.warm: ctx.close()
    browser.close()
if not args.file: server.shutdown()
server.server_close()
if digest(candidate)!=candidate_digest: raise SystemExit('Candidate changed during measurement; discard results')
args.out.write_text(json.dumps({
   'schema':'rarebox-search-lab-browser-v1', 'utc':datetime.now(timezone.utc).isoformat(),
   'build':candidate_digest,'querySha256':digest(queries_file),'chromiumVersion':version,
   'assumptions':['Headless Chromium: mobile dimensions and touch; no phone CPU/network throttle.',
     'Sequential typing (1 ms cadence) then Enter; browser clock from Enter to DOM update, not paints.',
     'The self-contained candidate is local; wait for index readiness before each reset session.',
     'These times are implementation lab measurements, not evidence of live end-to-end speedup.',
     'All external HTTP blocked; rows are rendered user-visible results.'],
   'startup': startup, 'cache':'warm' if args.warm else 'fresh contexts',
   'transport':'file' if args.file else 'localhost HTTP','results':results
},indent=2)+'\n')
