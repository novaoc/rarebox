import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createSearchEngine, parseQuery } from './engine.mjs'

const sealed = (id, name, game, set, fields = {}) => ({ id, name, game, set, type: 'sealed', lang: 'en', ...fields })
const card = (id, name, game, setId, number, fields = {}) => ({ id, name, game, setId, number, type: 'card', lang: 'en', ...fields })
const moon = card('swsh7-215', 'Umbreon VMAX', 'Pokémon', 'SWSH7', '215', {
  set: 'Evolving Skies', printedTotal: 203, price: 125.01, aliases: ['Moon Breon'],
})
const rows = [
  sealed('635368', 'Origins - Booster Display', 'riftbound', 'Origins', { setId: 'OGN', setCodes: ['Origins'] }),
  sealed('635369', 'Origins - Booster Display Case', 'riftbound', 'Origins', { setId: 'OGN' }),
  sealed('635370', 'Origins - Champion Deck (Jinx) Display', 'riftbound', 'Origins', { setId: 'OGN' }),
  sealed('viktor-display', 'Origins - Champion Deck (Viktor) Display', 'riftbound', 'Origins', { setId: 'OGN' }),
  sealed('viktor-deck', 'Origins - Champion Deck (Viktor)', 'riftbound', 'Origins', { setId: 'OGN', price: 40 }),
  sealed('proving-grounds-case', 'Origins - Proving Grounds Box Set Case', 'riftbound', 'Origins: Proving Grounds', { setCodes: ['OGN', 'OGS'] }),
  sealed('proving-grounds-box', 'Origins - Proving Grounds Box Set', 'riftbound', 'Origins: Proving Grounds', { setCodes: ['OGN', 'OGS'] }),
  sealed('lor-set-5-trove', 'Lorcana Trove', 'lorcana', 'Shimmering Skies', { setId: '5' }),
  sealed('ygo-retail-mini', 'Rarity Collection 5 Mini Booster Box (Retail Exclusive)', 'yugioh', 'Rarity Collection 5'),
  sealed('ygo-box', 'Rarity Collection 5 Booster Box', 'yugioh', 'Rarity Collection 5'),
  sealed('ygo-mini-4', 'Rarity Collection 4 Mini Booster Box (Retail Exclusive)', 'yugioh', 'Rarity Collection 4'),
  sealed('op10-case', 'Royal Blood Booster Box Case', 'one-piece', 'OP10: Royal Blood', { setId: 'OP10' }),
  sealed('op10-box', 'Royal Blood Booster Box', 'one-piece', 'OP10: Royal Blood', { setId: 'OP10' }),
  sealed('op14-case', 'Royal Armor Booster Box Case', 'one-piece', 'OP14: Royal Armor', { setId: 'OP14' }),
  sealed('mtg-jp-display', 'FINAL FANTASY - Basic Booster Display (Japanese)', 'mtg', 'FINAL FANTASY', { lang: 'ja' }),
  sealed('mtg-jp-pack', 'FINAL FANTASY - Basic Booster Pack (Japanese)', 'mtg', 'FINAL FANTASY', { lang: 'ja' }),
  sealed('mtg-en-display', 'FINAL FANTASY - Play Booster Display', 'mtg', 'FINAL FANTASY'),
  sealed('pkm151-jp-box', 'Pokemon Card 151 Booster Box', 'pokemon', 'SV2a: Pokemon Card 151', { lang: 'ja' }),
  sealed('pkm151-en-bundle', 'Scarlet Violet 151 Booster Bundle', 'pokemon', 'Scarlet Violet 151', { setId: '151' }),
  sealed('black-bolt-bundle', 'Black Bolt Booster Bundle', 'pokemon', 'Black Bolt'),
  sealed('black-bolt-bundle-display', 'Black Bolt Booster Bundle Display', 'pokemon', 'Black Bolt'),
  sealed('black-bolt-bundle-display-case', 'Black Bolt Booster Bundle Display Case', 'pokemon', 'Black Bolt'),
  sealed('phf-etb', 'Phantasmal Flames Elite Trainer Box', 'pokemon', 'Phantasmal Flames', { upc: '0196214124813' }),
  sealed('phf-etb-case', 'Phantasmal Flames Elite Trainer Box Case', 'pokemon', 'Phantasmal Flames', { upc: '10196214124810' }),
  sealed('vstar-box', 'VSTAR Universe Booster Box', 'pokemon', 'VSTAR Universe', { lang: 'ja', setId: 'S12a' }),
  sealed('vstar-pack', 'VSTAR Universe Booster Pack', 'pokemon', 'VSTAR Universe', { lang: 'ja', setId: 'S12a' }),
  sealed('yamato-display', 'Starter Deck 28: GREEN/YELLOW Yamato Display', 'one-piece', 'Starter Deck 28', { setId: 'ST-28' }),
  sealed('yamato-single', 'Starter Deck 28: GREEN/YELLOW Yamato', 'one-piece', 'Starter Deck 28', { setId: 'ST-28' }),
  sealed('fiora-display', 'Spiritforged - Champion Deck (Fiora) Display', 'riftbound', 'Spiritforged', { setId: 'SFD' }),
  sealed('fiora-deck', 'Spiritforged - Champion Deck (Fiora)', 'riftbound', 'Spiritforged', { setId: 'SFD' }),
  sealed('716008', 'T1 Worlds Champion Signature Edition Bundle', 'riftbound', 'Riftbound Bundles'),
  sealed('716007', 'T1 Worlds Champion Player Bundle', 'riftbound', 'Riftbound Bundles'),
  sealed('565606', 'Surging Sparks Booster Box', 'pokemon', 'Surging Sparks'),
  sealed('580708', 'Surging Sparks Booster Box Case', 'pokemon', 'Surging Sparks'),
  sealed('580709', 'Surging Sparks Elite Trainer Box Case', 'pokemon', 'Surging Sparks'),
  sealed('580710', 'Surging Sparks Build & Battle Box Display', 'pokemon', 'Surging Sparks'),
  sealed('644298', 'Mega Evolution Booster Box', 'pokemon', 'ME01: Mega Evolution', { setId: 'ME01: Mega Evolution' }),
  sealed('644300', 'Mega Evolution Enhanced Booster Box', 'pokemon', 'ME01: Mega Evolution', { setId: 'ME01: Mega Evolution' }),
  sealed('644299', 'Mega Evolution Half Booster Box', 'pokemon', 'ME01: Mega Evolution'),
  sealed('644700', 'Mega Evolution Booster Bundle', 'pokemon', 'ME01: Mega Evolution'),
  sealed('649397', 'Mega Evolution Tin A', 'pokemon', 'Mega Evolution', { upc: '0196214132214' }),
  sealed('649395', 'Mega Evolution Tin B', 'pokemon', 'Mega Evolution', { upc: '0196214132214' }),
  sealed('603428', 'Terastal Fest ex Booster Box', 'pokemon', 'Terastal Festival ex', { setAliases: ['Terastal Fest'], lang: 'ja' }),
  moon,
  { ...moon, id: 'swsh7-215:PSA:10', aliases: ['Moon Breon', 'Moonbreon'], type: 'slab', grader: 'PSA', grade: '10', price: undefined },
  { ...moon, id: 'swsh7-215:PSA:9.5', aliases: ['Moon Breon', 'Moonbreon'], type: 'slab', grader: 'PSA', grade: '9.5', price: undefined },
  { ...moon, id: 'ungraded-slab-should-not-exist', type: 'slab', price: 30.04 },
  card('sv2a-025', 'Pikachu', 'pokemon', 'SV2a', '025', { lang: 'JPN', finish: 'Master Ball' }),
  card('sv2a-025:CGC:9.5', 'Pikachu', 'pokemon', 'SV2a', '025', { type: 'slab', lang: 'ja', finish: 'Master Ball', grader: 'CGC', grade: 9.5 }),
  card('sv2a-025:CGC:10', 'Pikachu', 'pokemon', 'SV2a', '025', { type: 'slab', lang: 'ja', finish: 'Master Ball', grader: 'CGC Pristine', grade: 10 }),
  card('sv01-25', 'Pikachu', 'pokemon', 'SV01', '25'),
  card('me1-3', 'Mega Venusaur ex', 'pokemon', 'me1', '3', { setCodes: ['ME01'] }),
  card('blmm-secret', 'Blue-Eyes White Dragon', 'yugioh', 'BLMM', 'BLMM-EN001', { price: 12.44, rarity: 'Secret Rare' }),
  card('blmm-star', 'Blue-Eyes White Dragon', 'yugioh', 'BLMM', 'BLMM-EN001', { price: 157.26, rarity: 'Starlight Rare' }),
  card('blmm-qc', 'Blue-Eyes White Dragon', 'yugioh', 'BLMM', 'BLMM-EN001', { rarity: 'Quarter Century Secret Rare' }),
  card('blmm-paladin-secret', 'Dark Paladin', 'yugioh', 'BLMM', 'BLMM-EN008', { rarity: 'Secret Rare' }),
  card('blmm-paladin-star', 'Dark Paladin', 'yugioh', 'BLMM', 'BLMM-EN008', { rarity: 'Starlight Rare' }),
  card('jinx-base', 'Jinx - Demolitionist', 'riftbound', 'OGN', '30', { printedCode: 'OGN-030-298', rarity: 'Rare' }),
  card('jinx-alt', 'Jinx - Demolitionist (Alternate Art)', 'riftbound', 'OGN', '30', { printedCode: 'OGN-030a-298', rarity: 'Showcase', finish: 'showcase' }),
  card('teemo-base', 'Teemo - Swift Scout (Overnumbered)', 'riftbound', 'OGN', '307', { set: 'Origins', finish: 'Overnumbered', printedCode: 'OGN-307-298' }),
  card('teemo-signature', 'Teemo - Swift Scout (Signature)', 'riftbound', 'OGN', '307', { set: 'Origins', finish: 'Signature', printedNumber: '307*', printedCode: 'OGN-307*-298' }),
  card('zard-151', 'Charizard ex', 'pokemon', 'sv3pt5', '199', { setCodes: ['SV3.5'], set: 'Scarlet & Violet—151' }),
  card('zard-other', 'Charizard ex', 'pokemon', 'sv5', '199', { set: 'Temporal Forces' }),
  card('ogna', 'Ahri - Nine-Tailed Fox (Overnumbered)', 'riftbound', 'OGN', '303', { finish: 'Overnumbered' }),
  card('ognb', 'Ahri - Nine-Tailed Fox (Signature)', 'riftbound', 'OGN', '303*', { finish: 'Signature' }),
  card('OP-05:OP05-119_p2', 'Monkey.D.Luffy (Manga)', 'one-piece', 'OP-05', 'OP05-119', { finish: 'Manga' }),
  card('PRB-01:OP05-119_r2', 'Monkey.D.Luffy (Manga)', 'one-piece', 'PRB-01', 'OP05-119', { finish: 'Manga' }),
  card('OP-13:jp:OP13-118', 'モンキー・D・ルフィ', 'one-piece', 'OP-13', 'OP13-118', { aliases: ['Luffy'], lang: 'ja' }),
  card('OP02-013', 'Portgas.D.Ace', 'one-piece', 'OP-02', 'OP02-013'),
  card('ltr-246', 'The One Ring', 'Magic: The Gathering', 'LTR', '246', { finish: 'nonfoil', price: 0 }),
  card('ltr-246-foil', 'The One Ring', 'mtg', 'LTR', '246', { finish: 'foil' }),
  card('pharaoh-1', 'Starlight Road', 'yugioh', 'DP', 'DP-001'),
  card('ygo-1', 'Magic Cylinder', 'yugioh', 'LON', 'LON-104'),
  card('ygo-2', 'Card Destruction', 'yugioh', 'SDY', 'SDY-042'),
]
const original = JSON.stringify(rows)
const e = createSearchEngine(rows)
const answers = (q, opts) => e.search(q, { limit: 50, ...opts }).results.map(r => r.id).sort()
const only = (q, list, opts) => assert.deepEqual(answers(q, opts), [...list].sort(), q)
only('Riftbound Origins booster displays', ['635368'])
only('Riftbound Origins case', ['635369', 'proving-grounds-case'])
only('rift bound OGN proving grounds case', ['proving-grounds-case'])
only('OGN Viktor champion deck display', ['viktor-display'], { type: 'sealed' })
only('OGN Viktor champion deck', ['viktor-deck'], { type: 'sealed' })
assert.equal(e.search('OGN Viktor champion deck display').results[0].price, undefined)
only('YGO rarity collection 5 retail mini box', ['ygo-retail-mini'])
only('YGO rarity collection 5 booster box', ['ygo-box'])
only('one piece OP10 royalty blood booster box case', ['op10-case'])
only('one piece OP10 royal blood booster box', ['op10-box'])
only('one piece OP11 royalty blood booster box case', [])
assert.deepEqual(e.search('one piece OP10 royalty blood booster box case').corrected, ['royalty'])
only('mtg final fantasy jp basic booster display', ['mtg-jp-display'])
only('mtg final fantasy jp basic booster pack', ['mtg-jp-pack'])
only('mtg final fantasy en basic booster display', [])
only('Pokemon Card 151 Booster Box JP', ['pkm151-jp-box'])
only('Pokemon Card 151 Booster Box EN', [])
only('Black Bolt booster bundle display Pokemon', ['black-bolt-bundle-display'])
only('Black Bolt booster bundle Pokemon', ['black-bolt-bundle'])
only('Black Bolt booster bundle display case Pokemon', ['black-bolt-bundle-display-case'])
only('0196 2141 2481 3', ['phf-etb'])
only('GTIN 1019 6214 1248 10', ['phf-etb-case'])
only('0196 2141 2481 8', [])
only('V Star Universe S12a Japanese booster box', ['vstar-box'])
only('V Star Universe S12b Japanese booster box', [])
only('One Piece ST28 Yamato starter display', ['yamato-display'])
only('One Piece ST28 Yamato starter deck', ['yamato-single'])
only('Fiora Spirit Forged deck display', ['fiora-display'])
only('Fiora Spirit Forged champion deck', ['fiora-deck'])
only('Teemo Origins #307*', ['teemo-signature'])
only('Teemo Origins #307*', ['teemo-signature'], { type: 'card' })
only('Teemo Origins 307*', ['teemo-signature'])
only('OGN-307*-298', ['teemo-signature'])
only('OGN–307*/298', ['teemo-signature'])
only('OGN-307-298', ['teemo-base'])
only('OGN-307*/299', [])
only('Teemo Origins #307', ['teemo-base','teemo-signature'])
only('Charizard ex SV3.5 #199 Pokemon', ['zard-151'])
only('Charizard ex SV3.6 #199 Pokemon', [])
const graded151 = e.search('Charizard ex SV3pt5 199 BGS 9.5')
assert.deepEqual(graded151.results, [])
assert.deepEqual(graded151.destinations.map(({ cardId, grader, grade }) => [cardId, grader, grade]),
  [['zard-151', 'BGS', 9.5]])
assert.equal(e.search('Charizard ex SV3pt5 200 BGS 9.5').destinations.length, 0)
only('sealed case of booster box from Riftbound Origins', ['635369'])
only('T1 Signature', ['716008'])
only('Riftbound T1 Signature Edition bundle', ['716008'])
only('Surging Sparks Booster Box', ['565606'])
only('Surging Sparks Booster Box Case', ['580708'])
only('Surging Sparks Elite Trainer Box Case', ['580709'])
only('Mega Evolution booster boxes', ['644298', '644300'])
only('Mega Evolution booster box enhanced', ['644300'])
only('Mega Evolution booster box standard', ['644298'])
only('Mega Evolution booster box in hands', ['644298', '644300'])
only('Mega Evolution Half Booster Box', ['644299'])
only('0196214132214', ['649397', '649395'], { type: 'sealed' })
only('Terastal Festival of Japanese Pokemon', ['603428'], { type: 'sealed' })
only('Moon Breon English', ['swsh7-215'], { type: 'card' })
only('Moonbreon JP', [], { type: 'card' })
only('Moonbreon PSA10', ['swsh7-215:PSA:10'])
only('Moonbreon PSA 9.5', ['swsh7-215:PSA:9.5'])
only('Moonbreon SGC10', [])
assert.equal(e.search('Moonbreon PSA10').results[0].price, undefined)
const gradeLookup = e.search('Moonbreon SGC10')
assert.equal(gradeLookup.destinations[0].cardId, 'swsh7-215')
assert.equal(gradeLookup.destinations[0].grader, 'SGC')
assert.equal(gradeLookup.destinations[0].grade, 10)
assert.ok(!('price' in gradeLookup.destinations[0]))
assert.equal(e.search('Moonbreon JP SGC10').destinations.length, 0)
assert.equal(e.search('Moonbreon PSA 11').destinations.length, 0)
assert.equal(e.search('Moonbreon PSA10').destinations.length, 0)
assert.equal(e.search('Moonbreon PSA 9.6').status, 'invalid')
assert.equal(e.search('Moonbreon PSA 11').status, 'invalid')
assert.equal(e.search('Moonbreon PSA10', { type: 'cards' }).status, 'invalid')
only('Pikachu SV2a #025 JP CGC 9.5 Master Ball', ['sv2a-025:CGC:9.5'])
only('Pikachu SV2a #025 EN CGC 9.5 Master Ball', [])
only('Pikachu SV2a #025 CGC Pristine 10', ['sv2a-025:CGC:10'])
only('Pikachu SV2a #025 CGC 10', [])
assert.equal(e.search('Pikachu SV2a #025 CGC 10').destinations[0]?.cardId, 'sv2a-025')
only('Umbreon #215/203', ['swsh7-215'], { type: 'card' })
only('Umbreon #215/204', [], { type: 'card' })
only('ME01 #003', ['me1-3'], { type: 'card' })
only('ME03 #003', [], { type: 'card' })
assert.equal(e.search('SB01', { type: 'card' }).intent.suggestion, 'SV01')
only('SB01', [], { type: 'card' })
only('Blue-Eyes White Dragon BLMM-EN001 Secret Rare', ['blmm-secret'])
only('Blue-Eyes White Dragon BLMM-EN001 Starlight', ['blmm-star'])
only('Blue-Eyes White Dragon BLMM-EN002', [])
only('dark paladin BLMM EN008 starlight', ['blmm-paladin-star'])
only('dark paladin BLMM EN008 secret rare', ['blmm-paladin-secret'])
only('dark paladin BLMM EN009 starlight', [])
only('Riftbound Jinx OGN 30 showcase', ['jinx-alt'])
only('OGN-030a-298', ['jinx-alt'])
only('Jinx OGN #030a', ['jinx-alt'])
only('Jinx OGN #30b', [])
only('Jinx OGN 30 signature', [])
only('Starlight Road', ['pharaoh-1'])
only('Magic Cylinder', ['ygo-1'])
only('Card Destruction', ['ygo-2'])
only('Ahri OGN-303 Signature', ['ognb'])
only('Ahri OGN #303 Overnumbered', ['ogna'])
only('Ahri OGN #303', ['ogna', 'ognb'])
only('Ahri OGN #303*', ['ognb'])
only('Luffy OP05-119 manga English', ['OP-05:OP05-119_p2', 'PRB-01:OP05-119_r2'])
only('Luffy OP05 119 manga English', ['OP-05:OP05-119_p2'])
only('PRB01 OP05-119 Luffy manga English', ['PRB-01:OP05-119_r2'])
only('モンキー・Ｄ・ルフィ OP13-118 JP', ['OP-13:jp:OP13-118'])
only('モンキイ・Ｄ・ルフィ OP13-118 JP', [])
only('Portgas D. Ace', ['OP02-013'])
only('The One Ring LTR #246 foil', ['ltr-246-foil'])
only('The One Ring LTR #246 normal', ['ltr-246'])
assert.equal(e.search('MTG The One Ring LTR-246 normal').results[0]?.price, 0)
assert.equal(e.search('Umberon', { type: 'card' }).results[0]?.id, 'swsh7-215')
assert.deepEqual(e.search('Umberon', { type: 'card' }).corrected, ['umberon'])
assert.equal(e.search('Pokemon', { game: 'Riftbound' }).status, 'invalid')
assert.equal(e.search('Pikachu JP English').status, 'invalid')
assert.equal(e.search('foo'.repeat(100)).status, 'invalid')
assert.equal(e.search('', {}).status, 'empty')
assert.equal(e.search('Riftbound', { limit: 1 }).results.length, 1)
assert.equal(JSON.stringify(rows), original)
assert.equal(parseQuery('Moonbreon PSA 10').grade, 10)
console.log('PASS deterministic retrieval, identity, and unpriced slab lookup assertions')

// A live, publicly-sourced catalog can be checked without the internet.
// Skip only if installed elsewhere, not if the catalog is present but wrong.
const path = new URL('./catalog.json', import.meta.url)
if (existsSync(path)) {
  const start = performance.now()
  const catalog = JSON.parse(readFileSync(path, 'utf8'))
  const search = createSearchEngine(catalog)
  for (const [q, type, ids] of [
    ['Riftbound Origins Booster Display','sealed',['635368']],
    ['Riftbound Origins Booster Display Case','sealed',['635369']],
    ['T1 Signature','sealed',['716008']],
    ['Mega Evolution Booster Box','sealed',['644298','644300']],
    ['Mega Evolution Booster Box in hands','sealed',['644298','644300']],
    ['Surging Sparks Booster Box','sealed',['565606']],
    ['Surging Sparks Booster Box Case','sealed',['580708']],
    ['Pikachu SV2a #025 JP CGC 9.5 Master Ball','slab',['sv2a-025:CGC:9.5']],
    ['Moonbreon PSA10','slab',['swsh7-215:PSA:10']],
  ]) assert.deepEqual(search.search(q,{type}).results.map(x=>String(x.id)).sort(),ids.sort(),q)
  console.log('PASS public catalog fixtures ('+search.size.toLocaleString('en')+' rows; '+Math.round(performance.now()-start)+'ms incl. JSON load and build)')
}
