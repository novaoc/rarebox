"""Check the generated full corpus against representative source identities."""
import json
from pathlib import Path

rows = json.loads(Path(__file__).with_name('catalog.json').read_text())
assert len({(r['game'], r['type'], r['lang'], r['setId'], r['id']) for r in rows}) == len(rows)
sealed = {(r['game'], r['id']): r for r in rows if r['type'] == 'sealed'}
assert sealed['mtg', '673083']['lang'] == sealed['mtg', '673084']['lang'] == 'ja'
assert sealed['mtg', '618890']['lang'] == 'en'
assert sealed['mtg', '673083']['upc'] == '195166301167'
assert 'RA05' in sealed['yugioh', '694075']['setCodes']
assert 'OP10' in sealed['one-piece', '586673']['setCodes']
assert sealed['one-piece', '586673']['id'] != sealed['one-piece', '586671']['id']
assert sealed['riftbound', '663920']['setCodes'][:2] == ['OGS', 'OGN']
assert sealed['riftbound', '635373']['setCodes'] == ['OGN']
assert 'price' not in sealed['riftbound', '635373']
assert sealed['pokemon', '654136']['upc'] == '0196214124813'
assert sealed['pokemon', '654170']['upc'] == '10196214124810'
assert sealed['pokemon', '565252']['lang'] == 'ja'
assert all('ST-28' in sealed['one-piece', sku]['setCodes'] for sku in ('627680','627681'))
assert all('SFD' in sealed['riftbound', sku]['setCodes'] for sku in ('661949','661942'))
assert next(r for r in rows if r['id'] == 'sv3pt5-199')['setCodes'] == ['SV3.5']
assert not any('SV3.5' in r.get('setCodes', []) for r in rows if r['setId'] == 'sv3')
printed = {r['printedCode']: r for r in rows if r.get('printedCode') and r['game'] == 'riftbound'}
assert printed['ogn-030a-298']['finish'] == 'showcase'
assert printed['ogn-030a-298']['tcgplayerId'] == '652803'
assert printed['ogn-030-298'].get('finish') is None
assert printed['ogn-030-298']['tcgplayerId'] == '652802'
assert printed['ogn-303*-298']['finish'] == 'signature'
assert printed['ogn-307*-298']['printedNumber'] == '307*'
assert printed['ogn-307-298']['printedNumber'] == '307'
print('PASS exact catalog identity, source language, finish, and sealed provenance')
