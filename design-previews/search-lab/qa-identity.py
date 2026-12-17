#!/usr/bin/env python3
"""Independent Rarebox Search Lab regression. No remote traffic or installation.

python qa-identity.py --catalog-only
python qa-identity.py --html 'Rarebox Search Lab.html' --chrome /path/to/chrome
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from collections import Counter

HERE = Path(__file__).resolve().parent
MOON_CARD = 'swsh7-215'
MOON_SLAB = 'swsh7-215:PSA:10'
JP_CARD = 'jp:SV2a:025:566370'
JP_SLAB = 'sv2a-025:CGC:9.5'
EN_151_PIKA = 'sv3pt5-25'
AHRI_SIG = '69bc5bd7d308c64675ca8801'
AHRI_OVER = '69bc5bd7d308c64675ca8800'
SPARKS_BOX = '565606'
SPARKS_CASE = '580708'
JP_151_BOX = '565243'
UNPRICED = '712809'
BOX_DISTRACTORS = {'646039','565629','565604','593687','594269','565600','711388','565631','565633'}
GRADE_QUERY_9 = 'Moonbreon PSA 9'
GROUPS = {'card': 'Cards', 'sealed': 'Sealed', 'slab': 'Slabs'}
EMPTY = re.compile(r'0 (?:exact )?(?:result|match)|no (?:(?:exact|matching|catalog) )?(?:result|match|card|product|slab|printing)|try another|not supported|nothing found|typed grade|conflicting filters', re.I)
MONEY = re.compile(r'\$\s*\d')
# Guides represent a dated sample, not a live sale or derived slurry.
PRICE_TAG = re.compile(r'guide|estimate|snapshot|reference|as of|sample', re.I)
grade_label = re.compile(r'grade|graded|example|price', re.I)

def audit_catalog(path):
    rows = json.loads(path.read_text())
    assert isinstance(rows, list) and len(rows) > 100, 'Catalog array unavailable'
    targeted = {r['id']: r for r in rows if r['id'] in {
        MOON_SLAB, MOON_CARD, JP_CARD, JP_SLAB, EN_151_PIKA, AHRI_SIG, AHRI_OVER,
        SPARKS_BOX, SPARKS_CASE, JP_151_BOX, UNPRICED,
    }}
    assert len(targeted) == 11, 'Missing exact public fixture(s)'
    key = lambda r:(r['type'], r['game'], r['lang'], r['setId'].lower(), r['number'])
    assert key(targeted[MOON_CARD]) == ('card','pokemon','en','swsh7','215')
    assert key(targeted[MOON_SLAB]) == ('slab','pokemon','en','swsh7','215')
    assert [targeted[MOON_SLAB][k] for k in ('grader','grade','gradeExample')] == ['PSA','10',True]
    assert key(targeted[JP_CARD]) == ('card','pokemon','ja','sv2a','025')
    assert key(targeted[JP_SLAB]) == ('slab','pokemon','ja','sv2a','025')
    assert key(targeted[EN_151_PIKA]) == ('card','pokemon','en','sv3pt5','25')
    assert [targeted[JP_SLAB][k] for k in ('grader','grade','finish','gradeExample')] == ['CGC','9.5','Master Ball',True]
    assert key(targeted[AHRI_SIG]) == key(targeted[AHRI_OVER]) == ('card','riftbound','en','ogn','303')
    assert targeted[AHRI_SIG]['finish'] == 'signature' and targeted[AHRI_OVER]['finish'] == 'overnumbered'
    assert targeted[SPARKS_BOX]['name'].lower().endswith('booster box')
    assert targeted[SPARKS_CASE]['name'].lower().endswith('booster box case')
    assert targeted[SPARKS_BOX]['price'] != targeted[SPARKS_CASE]['price']
    assert targeted[JP_151_BOX]['lang'] == 'ja' and targeted[JP_151_BOX]['type'] == 'sealed'
    for ident in (MOON_SLAB, JP_SLAB, AHRI_SIG, UNPRICED):
        assert targeted[ident].get('price') is None, f'{ident} unexpectedly has a sample price'
    # A physical "unknown" is not $0; price, where present, needs an actual date.
    bad = [r['id'] for r in rows if r.get('price') is not None
           and (not isinstance(r['price'],(int,float)) or r['price'] < 0 or not re.match(r'^\d{4}-\d{2}-\d{2}$',r.get('priceDate','')))]
    assert not bad, f'Bad price provenance examples: {bad[:10]}'
    assert all(not r.get('gradeExample') or r.get('price') is None for r in rows)
    print(f'PASS independent fixture validation ({len(rows):,} rows, {dict(Counter(r["type"] for r in rows))})')
    return targeted,len(rows)

# query, expected visible group, exact row when known, forbidden near matches,
# additional catalog sample expectation (sample vs no price).
CASES = [
 ('Moonbreon PSA 10','slab',MOON_SLAB,{MOON_CARD},'absent'),
 ('Moonbreon','card',MOON_CARD,set(),'any'),
 ('Pikachu SV2a #025 JP CGC 9.5 Master Ball','slab',JP_SLAB,{JP_CARD,EN_151_PIKA},'absent'),
 ('Pikachu SV2a #025 JP','card',JP_CARD,{EN_151_PIKA},'absent'),
 ('Pikachu sv3pt5 #25 EN','card',EN_151_PIKA,{JP_CARD,JP_SLAB},'absent'),
 ('Ahri OGN #303 Signature','card',AHRI_SIG,{AHRI_OVER},'absent'),
 ('Ahri OGN #303 Overnumbered','card',AHRI_OVER,{AHRI_SIG},'absent'),
 ('Surging Sparks Booster Box','sealed',SPARKS_BOX,{SPARKS_CASE}|BOX_DISTRACTORS,'dated'),
 ('Surging Sparks Booster Box Case','sealed',SPARKS_CASE,{SPARKS_BOX}|BOX_DISTRACTORS,'dated'),
 ('Surging Sparks case of booster boxes','sealed',SPARKS_CASE,{SPARKS_BOX}|BOX_DISTRACTORS,'dated'),
 ('0820650433122','sealed',SPARKS_CASE,{SPARKS_BOX}|BOX_DISTRACTORS,'dated'),
 ('Pokemon Card 151 Booster Box JP','sealed',JP_151_BOX,{SPARKS_BOX,SPARKS_CASE},'dated'),
 ('Legacy Pre-Rift Event Kit','sealed',UNPRICED,set(),'absent'),
]
NEGATIVES = [
 ('Moonbreon PSA 11', 'malformed grade'),
 ('Pikachu SV2a #025 JP CGC 9.5 Poke Ball', 'wrong ball variant at same grade and collector number'),
 ('Pikachu SV2a #025 EN CGC 9.5 Master Ball', 'contradictory EN/JP exact printing'),
 ('Ahri OGN #999 Signature', 'nonexistent collector number'),
 ('0820650433121', 'typo in barcode must not resolve to a neighboring UPC'),
 ('Surging Sparks Booster Box PSA 10', 'slab grade applied to sealed box'),
 ('zzzzz 123421 no catalog match', 'no-match state'),
]

def check_case(page, query, group, ident, forbidden, price, source, selector):
    if page.locator(selector).count() == 0:
        raise AssertionError('No exact matching result row.')
    result = page.locator(selector)
    assert result.count() == 1, f'Expected exactly one row for {ident}; found {result.count()}'
    container = result.locator('xpath=ancestor::section[@data-result-type][1]')
    assert container.get_attribute('data-result-type') == group
    heading = container.get_by_role('heading', level=2, name=re.compile(r'^'+GROUPS[group]+r'\s*\d*$',re.I))
    assert heading.count() > 0, f'Missing meaningful {GROUPS[group]} group heading'
    ids = page.locator('#results [data-result-id]').evaluate_all('(r)=>r.map(x=>x.dataset.resultId)')
    assert not (forbidden & set(ids)), f'Unexpected neighboring entries: {forbidden & set(ids)}'
    if ident in (SPARKS_BOX,SPARKS_CASE):
        group_ids = container.locator('[data-result-id]').evaluate_all('(r)=>r.map(x=>x.dataset.resultId)')
        assert group_ids[0] == ident, 'Wrong package is first match'
    text = result.inner_text()
    assert all(t in text.casefold() for t in source['name'].casefold().split()[:2]), f'Exact ID text mismatch: {text!r}'
    if group == 'slab':
        for fragment in (source['grader'],source['grade'],source['number'],source.get('finish','')):
            assert fragment.lower() in text.lower(), f'Slab row hides {fragment}'
        assert grade_label.search(text) and re.search(r'example|no quote',text,re.I), 'Slab row fails to distinguish grade sample from live quote'
        assert page.locator('#results section[data-result-type="card"] [data-result-id]').count() == 0, 'Raw cards shown in exact grade search'
        assert page.locator('#results section[data-result-type="sealed"] [data-result-id]').count() == 0
    if ident in (JP_CARD,JP_SLAB,JP_151_BOX):
        assert re.search(r'\b(?:JP|Japanese)\b',text,re.I), 'Japanese printing must be visibly labeled'
    if price == 'absent':
        assert not MONEY.search(text), f'Unknown raw/slab/sample price incorrectly shown: {text}'
    if price == 'dated':
        expected = f'{source["price"]:.2f}'
        assert expected in text.replace(',','') and MONEY.search(text), f'Incorrect exact guide amount: {text}'
        assert source['priceDate'] in text or re.search(r'\bDec(?:ember)?\.?\s+16,?\s+2026\b',text,re.I), f'Missing sample date: {text}'
        assert PRICE_TAG.search(text), f'Missing estimate label: {text}'
    if ident in (SPARKS_BOX, SPARKS_CASE):
        titles = page.locator('#results section[data-result-type="sealed"] [data-result-id]').all_inner_texts()
        assert not any(re.search(r'Half Booster Box|Booster Bundle|Booster Pack',t,re.I) for t in titles), f'Box/case flooded with different units: {titles}'
        if ident == SPARKS_BOX:
            assert not any(re.search(r'Box Case',t,re.I) for t in titles), f'Box replaced by case: {titles}'
        else:
            assert all('case' in t.lower() for t in titles), f'Case list contains a single box: {titles}'

def engine(args, catalog):
    import_script = '''
      import { createSearchEngine } from './engine.mjs';
      import { readFileSync } from 'node:fs';
      const [catalog, terms]=JSON.parse(readFileSync(0,'utf8'));
      const engine=createSearchEngine(JSON.parse(readFileSync(catalog,'utf8')));
      console.log(JSON.stringify(terms.map(query=>engine.search(query,{limit:15}))));
    '''
    terms = [q for q,*_ in CASES+NEGATIVES]+[GRADE_QUERY_9]
    raw = subprocess.run(['node','--input-type=module','-e',import_script],cwd=HERE,
      input=json.dumps([str(args.catalog.resolve()),terms]),text=True,check=True,capture_output=True)
    outputs = json.loads(raw.stdout)
    results = dict(zip(terms,outputs))
    problems=[]
    for q,group,ident,forbidden,price in CASES:
        res=results[q]
        rows=res['results']
        ids=[r['id'] for r in rows]
        relevant=[r for r in rows if r['id']==ident]
        if not relevant:
            problems.append(f'{q}: missing exact {ident} (results {ids}, parsed {res["intent"]})')
            continue
        if (forbidden & set(ids)):
            problems.append(f'{q}: returns wrong neighboring IDs {forbidden & set(ids)}')
            continue
        row=relevant[0]
        if group != row['type'] or row['lang'] != catalog[ident]['lang'] or (
            price=='absent' and row.get('price') is not None) or (
            price=='dated' and (row.get('price') != catalog[ident]['price'] or row.get('priceDate') != catalog[ident]['priceDate'])):
            problems.append(f'{q}: type, language, price/price date differed from the exact sample')
            continue
        if group=='slab' and (row.get('grade') != catalog[ident]['grade'] or row.get('grader') != catalog[ident]['grader']
              or any(r['type']!='slab' for r in rows)):
            problems.append(f'{q}: raw item or different grader/grade returned')
            continue
        if ident in (SPARKS_BOX,SPARKS_CASE) and ids[0] != ident:
            problems.append(f'{q}: same-name wrong package first: {ids[0]}')
            continue
        print(f'PASS engine: {q} → {ident}')
    for q,label in NEGATIVES:
        if results[q]['results'] or results[q].get('destinations'):
            problems.append(f'{q} [{label}]: returned {[r["id"] for r in results[q]["results"]]}')
        else:
            print(f'PASS engine: {label}')
    lookup=results[GRADE_QUERY_9]
    hints=lookup.get('destinations',[])
    if lookup['results'] or len(hints)!=1 or (hints[0]['cardId'],hints[0]['number'],hints[0]['grader'],hints[0]['grade']) != (MOON_CARD,'215','PSA',9) or hints[0].get('price') is not None:
        problems.append(f'{GRADE_QUERY_9}: grade lookup may carry wrong identity, rank or quoted amount ({lookup})')
    else: print('PASS engine: exact missing-grade lookup suggests #215 PSA 9 without priced/raw/PSA 10 results')
    if problems:
        for p in problems:
            print('FAIL engine '+p,file=sys.stderr)
        raise SystemExit(f'{len(problems)} independent engine check(s) failed')

def browser(args, catalog, catalog_count):
    from playwright.sync_api import sync_playwright
    url = args.html.resolve().as_uri()
    problems=[]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chrome, args=['--no-sandbox','--disable-dev-shm-usage'])
        for width,height,mobile in [(390,844,True),(1440,900,False)]:
            context = browser.new_context(viewport={'width':width,'height':height},is_mobile=mobile,has_touch=mobile,service_workers='block')
            external=[]; errors=[]
            def intercept(route):
                url=route.request.url
                if url.startswith(('file:','data:','blob:','about:')):
                    return route.continue_()
                external.append(url)
                return route.abort()
            context.route('**/*',intercept)
            page=context.new_page()
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(url,wait_until='domcontentloaded')
            q=page.locator('#q')
            q.wait_for(state='visible',timeout=15000)
            page.wait_for_function("() => document.body.dataset.indexReady === 'true'",timeout=15000)
            status=page.locator('#status')
            assert f'{catalog_count:,}' in status.inner_text(), f'HTML and audited catalog differ: {status.inner_text()}'
            def search(text, typing=False):
                if typing:
                    q.fill('')
                    q.press_sequentially(text,delay=18)
                else: q.fill(text)
                q.press('Enter')
            def await_query(text):
                page.wait_for_function("(text)=>document.querySelector('#results').dataset.lastQuery===text",
                    arg=text, timeout=4500)
            def await_result(ident,text):
                await_query(text)
                return f'#results article[data-result-id="{ident}"]'
            for idx,(text,group,ident,forbidden,price) in enumerate(CASES):
                try:
                    search(text,typing=idx in (0,2,7,8))
                    selector=await_result(ident,text)
                    check_case(page,text,group,ident,forbidden,price,catalog[ident],selector)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'Horizontal overflow at {width}px'
                    print(f'PASS {width}px: {text} → {ident}')
                except Exception as err:
                    snapshot=page.locator('#results article[data-result-id]').evaluate_all('(rows)=>rows.slice(0,5).map(x=>x.dataset.resultId)')
                    problems.append(f'{width}px [{text}]: {err} | status={status.inner_text()!r}, first IDs={snapshot}')
            for text, reason in NEGATIVES:
                try:
                    search(text)
                    await_query(text)
                    assert page.locator('#results article[data-result-id], #results article[data-lookup-id]').count()==0
                    assert EMPTY.search(status.inner_text()), f'Missing no-match explanation: {status.inner_text()!r}'
                    assert not MONEY.search(page.locator('#results').inner_text())
                    print(f'PASS {width}px: {reason}')
                except Exception as err:
                    sample=page.locator('#results article[data-result-id]').evaluate_all('(rows)=>rows.slice(0,4).map(x=>x.dataset.resultId)')
                    problems.append(f'{width}px [{text}]: {reason}: {err} | status={status.inner_text()!r}, first IDs={sample}')
            try:
                search(GRADE_QUERY_9)
                await_query(GRADE_QUERY_9)
                lookups=page.locator('#results section[data-result-type="slab"] article[data-lookup-id]')
                assert lookups.count()==1 and lookups.first.get_attribute('data-lookup-id')==MOON_CARD
                text=lookups.first.inner_text()
                assert 'Umbreon VMAX' in text and 'Evolving Skies' in text and '#215' in text and 'PSA 9' in text
                assert 'PSA 10' not in text and not MONEY.search(text)
                assert 'no grade quote' in text.lower() and 'No verified quote' in status.inner_text()
                assert page.locator('#results article[data-result-id]').count()==0
                print(f'PASS {width}px: exact PSA 9 lookup with no slab/live quote substituted')
            except Exception as err:
                problems.append(f'{width}px [exact missing-grade destination]: {err} / {status.inner_text()}')
            try:
                search('Moonbreon PSA 10')
                await_result(MOON_SLAB,'Moonbreon PSA 10')
                page.locator('#clear').click()
                assert q.input_value() == '', 'Clear does not empty input'
                assert page.locator('#results [data-result-id]').count() == 0, 'Clear leaves prior rows displayed'
                assert page.evaluate('document.activeElement?.id === "q"'), 'Clear fails to return keyboard focus'
                if errors or external:
                    raise AssertionError(f'JS errors: {errors}, external requests: {external}')
                print(f'PASS {width}px: file preview, clear/focus, zero remote requests / JS errors')
            except Exception as err:
                problems.append(f'{width}px [offline/clear]: {err}')
            context.close()
        browser.close()
    if problems:
        for p in problems:
            print('FAIL '+p,file=sys.stderr)
        raise SystemExit(f'{len(problems)} identity/browser check(s) failed')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalog',type=Path,default=HERE/'catalog.json')
    parser.add_argument('--html',type=Path,default=HERE/'Rarebox Search Lab.html')
    parser.add_argument('--chrome',default=str(HERE.parent/'rarebox-native-qa/chrome/chrome-headless-shell-linux64/chrome-headless-shell'))
    parser.add_argument('--catalog-only',action='store_true')
    parser.add_argument('--engine-only',action='store_true')
    args=parser.parse_args()
    data,catalog_count=audit_catalog(args.catalog)
    if args.catalog_only: return
    if args.engine_only: return engine(args,data)
    assert args.html.is_file(), f'Build the simulator first: {args.html}'
    browser(args,data,catalog_count)
if __name__=='__main__':
    main()
