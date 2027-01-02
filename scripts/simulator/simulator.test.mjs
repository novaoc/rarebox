import { readFile } from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import played from '../../src/data/pokemonPlayedDeck.json' with { type: 'json' }
import {
  inspect,
  registered,
  keys,
  lists,
  slots,
  snapshot,
  score,
} from '../../src/features/simulator/registry.js'
import { kernel, digest } from '../../src/features/simulator/engine.js'
import pointer from '../../src/features/simulator/default-policy.json' with { type: 'json' }
import { vocabulary } from '../../src/features/simulator/vocabulary.js'
import {
  loadPolicy,
  contract,
  checkGraph,
  assetPath,
  validateManifest,
} from '../../src/features/simulator/package.js'
import { Guard, greedy } from '../../src/features/simulator/policy.js'

test('pinned lists and both exact edits are complete and unique', async () => {
  assert.equal(inspect(played).id, '30015')
  assert.equal(keys.length, 30)
  const hashes = {
    30015: 'fa124a1bd544622a301e8347435e9b97e52df2368230e9a900216d539e351570',
    29678: '852b8c52f0d8d1b32c44820071f76069de9383dc7fb8225fb7c956bf8015950c',
    30163: 'bc62aa5263a90132c2c53ffb45b8980c173648d57cc71cadcef5fc25ae3c52ab',
    30006: '518637fc1330132b11a6850b429bef9c581aaaeca4542cc35fba3eccc320e4f7',
    30911: '57363183fed96e38c16de44f6c238e10c28441437653379d6b58b1926a27f307',
    29519: '9ed3f6895e036ae56a8a8f5091a6f1890cf5158990b8640e2afb6d644f1b2311',
    30795: 'b5ff6eec9a7a5c03474d206b6373d3764928da13f521b705557c90f804fa0637',
    31361: 'd7733d55c99236c7c8a033c98e21f9f069f65b5acc68e2698cbd08d5e387e84e',
    32050: 'fbc758b6369f52536af49591b207098ff8d6ff94a3c0a88e8429c05a069db948',
  }
  assert.equal(Object.keys(lists).length, 11)
  for (const id of Object.keys(lists)) {
    const deck = registered(id)
    assert.equal(inspect(deck).id, id)
    assert.equal(slots[id].length, 60)
    assert.ok(slots[id].every((n) => n > 0 && n < keys.length))
    if (hashes[id]) {
      const rows = Object.entries(lists[id]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      assert.equal(await digest(new TextEncoder().encode(JSON.stringify(rows))), hashes[id])
    }
  }
  const ray = registered('32032')
  const blocked = inspect(ray)
  assert.equal(blocked.total, 60)
  assert.equal(blocked.id, null)
  assert.equal(blocked.issues.length, 16)
  for (const key of ['DLR-94', 'DLR-95', 'CRI-82']) assert.ok(blocked.issues.some((x) => x.includes(key)))
})
test('original rows survive grouping, without exporting member data', () => {
  const deck = structuredClone(played)
  const c = deck.cards[0]
  c.quantity--
  deck.cards.push({ ...c, quantity: 1 })
  const copy = snapshot(deck)
  assert.equal(inspect(copy).id, '30015')
  assert.equal(copy.cards.length, deck.cards.length)
  assert.ok(!('price' in copy.cards[0]) && !('name' in copy))
  c.quantity = 0
  assert.equal(copy.cards[0].quantity, 3)
  assert.equal(inspect(deck).id, null)
})
test('unsupported quantities, prints, languages, formats, cores and compositions fail closed', () => {
  for (const change of [
    { name: 'Dreepy ' },
    { setCode: 'other' },
    { number: '129' },
    { cardId: 'sv6-129' },
    { _lang: 'ja' },
    { identityStatus: 'source-only' },
    { quantity: 5 },
    { quantity: NaN },
    { quantity: 1.2 },
    { game: 'magic' },
  ]) {
    const d = structuredClone(played)
    Object.assign(d.cards[0], change)
    assert.equal(inspect(d).id, null)
  }
  for (const change of [{ format: 'Expanded' }, { game: 'magic' }, { listKind: 'core' }])
    assert.equal(inspect({ ...played, ...change }).id, null)
  const d = structuredClone(played)
  d.cards[0].quantity--
  d.cards[2].quantity++
  assert.match(inspect(d).issues.join(' '), /Unverified combination.*TWM-128/)
})
test('the shipped kernel has no host imports and rejects illegal choices', async () => {
  const wasm = await readFile(new URL('../../src/features/simulator/rules.wasm', import.meta.url))
  assert.equal(await digest(wasm), contract.rulesSha256)
  const start = kernel(wasm, { lists: slots, keys })
  const m = start(['30015', '30163'], 91237, 1)
  try {
    m.validate()
    assert.throws(() => m.step([m.state()[1000]]))
    assert.throws(() => m.step([0, 0]))
    m.step([0])
    m.validate()
  } finally {
    m.close()
  }
  assert.throws(() => start(['30015', '32032'], 1, 1))
})
test('guard retries preserve original option indices and propagate errors', async () => {
  const policy = new Guard([])
  const obs = {
    current: { turn: 2, yourIndex: 0, turnActionCount: 60, players: [{ deckCount: 30 }] },
    select: { type: 0, option: [{ type: 10 }, { type: 13 }, { type: 14 }] },
  }
  const seen = []
  const result = await policy.run(obs, async (x) => {
    seen.push(x.select.option.map((o) => o.type))
    return [0]
  })
  assert.deepEqual(result, [1])
  assert.deepEqual(seen, [
    [10, 13, 14],
    [13, 14],
  ])
  await assert.rejects(
    policy.run(obs, async (x) => {
      if (x !== obs) throw Error('bad retry')
      return [0]
    }),
    /bad retry/,
  )
  assert.throws(() => greedy(obs.select, [0, NaN, 2]))
  assert.throws(() => greedy({ ...obs.select, maxCount: 2 }, [2, 1, 1]))
})
test('the pinned inference graph and ordered embedding vocabulary match', async () => {
  const get = (path) => readFile(new URL('../../public' + path, import.meta.url))
  const { manifest, weights } = await loadPolicy(pointer, vocabulary, get)
  assert.equal(manifest.modelId, pointer.modelId)
  assert.equal(weights.byteLength, manifest.modelBytes)
  assert.equal(vocabulary.db.length, 30)
  assert.deepEqual(
    vocabulary.db.flatMap((p) => p?.attacks ?? []),
    Array.from({ length: 18 }, (_, i) => i + 1),
  )
  const renamed = { ...manifest, modelId: 'next' }
  assert.equal(validateManifest(renamed, 'next'), assetPath('next', manifest.modelSha256, 'onnx'))
  for (const key of Object.keys(contract)) {
    assert.throws(() => validateManifest({ ...manifest, [key]: 'wrong' }, pointer.modelId), new RegExp(key))
  }
  assert.throws(() => validateManifest({ ...manifest, modelId: '../other' }, '../other'), /Invalid policy/)
  assert.throws(() => checkGraph({ inputMetadata: [], outputMetadata: [] }))
  await assert.rejects(loadPolicy(pointer, {}, get), /vocabulary/)
  for (const suffix of ['.json', '.onnx']) {
    await assert.rejects(
      loadPolicy(pointer, vocabulary, async (path) => {
        const bytes = await get(path)
        if (path.endsWith(suffix)) bytes[0] ^= 1
        return bytes
      }),
      /checksum mismatch/,
    )
  }
})
test('caps and errors never inflate true draws', () => {
  assert.deepEqual(
    score([
      { seat: 0, winner: 0 },
      { seat: 1, winner: 0 },
      { reason: 'draw', winner: null },
      { reason: 'cap' },
      { reason: 'error' },
    ]),
    { win: 1, loss: 1, draw: 1, cap: 1, error: 1 },
  )
})
