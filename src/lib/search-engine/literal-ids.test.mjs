import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSearchEngine } from './engine.mjs'

const card = (id, name, setId, number, extra) => ({
  id, name, setId, number, game: 'pokemon', lang: 'en', type: 'card', ...extra,
})
const rows = [
  card('me5-5', 'Poltchageist', 'me5', '5'),
  card('me55-1', 'Exeggcute', 'me55', '1'),
  card('sv3-5', 'Shuckle', 'sv3', '5'),
  card('sv3pt5-5', 'Charmeleon', 'sv3pt5', '5', { setCodes: ['SV3.5', '151'] }),
  card('cel25c-4_A', 'Charizard', 'cel25c', '4'),
  card('ex10-!', 'Unown', 'ex10', '!'),
  card('ex10-?', 'Unown', 'ex10', '?'),
  card('SM5+-001', 'ロゼリア', 'SM5+', '001', { lang: 'ja' }),
  card('SM5-001', '草エネルギー', 'SM5', '001', { lang: 'ja' }),
  card('SV-P-SV-P', 'モンスターボール', 'SV-P', 'SV-P', { lang: 'ja', sku: '587926' }),
  card('st-28', 'Foreign literal row', 'other', '28', { game: 'yugioh' }),
  card('st28-001', 'Yamato', 'ST-28', '001', { game: 'one-piece' }),
  card('op05-119', 'Monkey.D.Luffy', 'OP-05', 'OP05-119', { game: 'one-piece' }),
  card('luffy-reprint', 'Monkey.D.Luffy', 'OP-05', 'OP05-119', { game: 'one-piece' }),
  card('blmm-secret', 'Dark Paladin', 'BLMM', 'BLMM-EN008', { game: 'yugioh', finish: 'Secret Rare' }),
  card('blmm-starlight', 'Dark Paladin', 'BLMM', 'BLMM-EN008', { game: 'yugioh', finish: 'Starlight Rare' }),
]
const engine = createSearchEngine(rows)
const ids = (query, options) => engine.search(query, options).results.map(row => row.id).sort()

test('registered native card IDs are not truncated into unrelated set codes', () => {
  for (const [query, id] of [
    ['Pokémon EN me5-5', 'me5-5'], ['ME5–5', 'me5-5'], ['me55', 'me55-1'],
    ['Pokémon EN sv3-5', 'sv3-5'], ['SV3.5', 'sv3pt5-5'],
    ['Poltchageist me5-5', 'me5-5'],
  ]) assert.deepEqual(ids(query), [id], query)
  assert.deepEqual(ids('Exeggcute me5-5'), [])
  assert.deepEqual(ids('JP me5-5'), [])
  assert.deepEqual(ids('me5-5', { type: 'sealed' }), [])
  assert.deepEqual(engine.search('me5-5 PSA 10').destinations.map(row => row.cardId), ['me5-5'])
})

test('exact punctuation and native width survive without a fuzzy ID substitute', () => {
  for (const [query, id] of [
    ['Pokémon EN cel25c-4_A', 'cel25c-4_A'], ['Pokémon EN ex10-!', 'ex10-!'],
    ['Pokémon EN ex10-?', 'ex10-?'], ['sm5+-001 JP', 'SM5+-001'],
    ['SM5-001 JP', 'SM5-001'], ['Pokémon JP SV-P-SV-P', 'SV-P-SV-P'],
  ]) assert.deepEqual(ids(query), [id], query)
  for (const query of ['cel25c-4_B', 'ex10-!!', 'sm5+-002 JP', 'sm5+-001 EN']) assert.deepEqual(ids(query), [], query)
})

test('a scoped literal set code and ordinary variant codes retain existing behavior', () => {
  assert.deepEqual(ids('One Piece ST-28'), ['st28-001'])
  assert.deepEqual(ids('ST-28', { game: 'one-piece' }), ['st28-001'])
  assert.deepEqual(ids('Yu-Gi-Oh ST-28'), ['st-28'])
  assert.deepEqual(ids('One Piece OP05-119'), ['luffy-reprint', 'op05-119'])
  assert.deepEqual(ids('BLMM-EN008'), ['blmm-secret', 'blmm-starlight'])
  assert.deepEqual(ids('Yu-Gi-Oh BLMM EN008 Starlight'), ['blmm-starlight'])
})
