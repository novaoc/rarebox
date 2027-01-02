// Rebuild all played games without ORT or a model. Treat the export as untrusted.
import { readFile, stat } from 'node:fs/promises'
import { digest, expect, kernel } from '../../src/features/simulator/engine.js'
import { inspect, keys, slots, score } from '../../src/features/simulator/registry.js'
import { contract } from '../../src/features/simulator/package.js'

const path = process.argv[2]
expect(path && (await stat(path)).size <= 16 * 1024 * 1024, 'Provide a replay JSON file up to 16 MiB.')
const replay = JSON.parse(await readFile(path, 'utf8'))
const { pair, decks, manifest, rows, games, initial } = replay
expect(
  replay.version === 1 && [4, 20, 100].includes(games) && Array.isArray(rows) && rows.length <= games,
  'Invalid replay',
)
expect(Number.isInteger(initial) && initial > 0 && initial <= 4294967270, 'Invalid seed')
expect(
  Array.isArray(pair) &&
    pair.length === 2 &&
    pair.every((id, i) => Object.hasOwn(slots, id) && inspect(decks[i]).id === id),
  'Invalid decks',
)
// Version 1 used the same rules and decision indices with the original embedding layout.
const replayContract =
  manifest.packageVersion === 1
    ? {
        ...contract,
        packageVersion: 1,
        features: 'board18-options68/1',
        vocabularySha256: '8647ae1036c95aa3dde242ce0fd1284e7c2e83dbd1ec7db2d0321ee1b2e868ed',
      }
    : contract
for (const [k, v] of Object.entries(replayContract)) expect(manifest[k] === v, 'Incompatible ' + k)
const wasm = await readFile(new URL('../../src/features/simulator/rules.wasm', import.meta.url))
expect((await digest(wasm)) === contract.rulesSha256, 'Incorrect kernel')
const start = kernel(wasm, { lists: slots, keys })
let verified = 0
for (const [i, g] of rows.entries()) {
  if (g.reason === 'error') {
    expect(i === rows.length - 1 && !g.decisions, 'Invalid error')
    continue
  }
  expect(
    g.seed === initial + (i >> 2) && g.seat === ((i >> 1) & 1) && g.chooser === (i & 1),
    'Invalid pairing',
  )
  expect(Array.isArray(g.decisions) && g.decisions.length <= 1200, 'Invalid length')
  const m = start(g.seat ? [...pair].reverse() : pair, g.seed, g.chooser)
  try {
    m.validate()
    for (const ix of g.decisions) {
      m.step(ix)
      m.validate()
    }
    const s = m.state()
    expect((await digest(s)) === g.fingerprint && s[2] === g.first && s[3] === g.turn, 'Replay mismatch')
    const ended = s[4] === 15
    expect(ended || g.decisions.length === 1200, 'Incomplete game')
    const reason = ended
      ? ['', 'deckout', 'last_prize', 'opponent_no_pokemon', 'last_prize|opponent_no_pokemon', 'draw'][s[9]]
      : 'cap'
    expect(reason === g.reason && (s[8] ? s[8] - 1 : null) === g.winner, 'Outcome mismatch')
    verified++
  } finally {
    m.close()
  }
}
console.log({ verified, requested: games, ...score(rows) })
