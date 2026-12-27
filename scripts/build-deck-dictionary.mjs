// One-time reproducibility tool. Not part of the data refresh or app build.
// node scripts/build-deck-dictionary.mjs <path to a rarebox-data Git clone>
// Read blobs directly so even sets named CON can be processed on Windows.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const source = '50c7d4424454a5af962be57c8ddf3576d6724499'
const app = '71a0db22e2f48a506082c57c79044c9863b3c3c5'
const root = process.argv[2]
if (!root) throw new Error('Pass the path to a Git clone of novaoc/rarebox-data')
const read = (cwd, args, input) => execFileSync('git', args, { cwd, input, maxBuffer: 160 * 1024 * 1024 })
const asset = file => JSON.parse(read('.', ['show', app + ':public/' + file + '.json']))
const lorcana = new Map()
for (const [game, code, number, name] of asset('name-index').cards) {
  if (game !== 'lorcana') continue
  const key = code + '/' + number
  lorcana.set(key, lorcana.has(key) ? null : name)
}

function catalog(game) {
  const files = read(root, ['ls-tree', '-r', source, 'catalog/' + game + '/sets/']).toString().trim().split('\n')
  const blobIds = files.map(line => line.split(/\s+/)[2]).join('\n') + '\n'
  const data = read(root, ['cat-file', '--batch'], blobIds)
  let at = 0
  const rows = []
  for (const file of files) {
    const end = data.indexOf(10, at)
    const size = Number(data.toString('ascii', at, end).split(' ')[2])
    if (!size) throw new Error('Missing catalog blob ' + file)
    rows.push(...JSON.parse(data.toString('utf8', end + 1, end + 1 + size)))
    at = end + 2 + size
  }
  return rows
}

// Only public printing facts, never prices, player lists, image URLs or local IDs.
// Every field used as a default below is checked against the actual row at encode time.
function printing(c) {
  let { id, name, number, set: { id: code, name: label } } = c
  let art = ''
  if (c.game === 'pokemon') {
    if (code.startsWith('x-')) return null
    const path = code + '/' + id.slice(code.length + 1)
    if (c.image === 'https://images.pokemontcg.io/' + path + '.png') art = 'p'
    else if (c.image === 'https://images.scrydex.com/pokemon/' + id + '/small') art = 's'
    else if (/^https:\/\/images\.pokemontcg\.io\/[\w/-]+\.png$/.test(c.image)) art = c.image.split('/').slice(-2).join('/')
    else throw new Error('Unexpected Pokémon art for ' + id)
  } else if (c.game === 'yugioh') {
    const match = /^https:\/\/images\.ygoprodeck\.com\/images\/cards_small\/(\d+)\.jpg$/.exec(c.image)
    if (!match) return null
    number = id
    id = 'ygo-' + match[1]
    code = label
  } else if (c.game === 'one-piece') {
    number = id
    const suffix = /\(([^()/]*[a-zA-Z][^()/]*)\)\s*$/.exec(name)?.[1].trim().toLowerCase().replace(/\s+/g, '-')
    if (suffix) id += '#' + (suffix === 'spr' ? 'sp' : suffix)
  } else if (c.game === 'lorcana') {
    const full = lorcana.get(code + '/' + number)
    if (full?.startsWith(name + ' — ')) name = full
  }
  return [id, name, code, String(number ?? ''), label || '', c.rarity || '', '', art]
}

function riftbound() {
  return Object.entries(asset('riftbound-printings').sets).flatMap(([code, set]) =>
    set.rows.map(([id, , number, name, rarity, product]) =>
      [id, name, code, number, set.name, rarity || '', product || '', '']))
}

const directory = 'public/deck-v2'
mkdirSync(directory, { recursive: true })
for (const game of ['pokemon', 'mtg', 'lorcana', 'one-piece', 'riftbound', 'yugioh']) {
  const rows = game === 'riftbound' ? riftbound() : catalog(game).map(printing).filter(Boolean)
  const unique = new Set(rows.map(row => JSON.stringify(row)))
  const data = Buffer.from('[' + [...unique].join(',') + ']')
  const file = gzipSync(data, { level: 9 })
  const digest = createHash('sha256').update(data).digest('hex')
  console.log(game, unique.size, data.length, file.length, digest)
  writeFileSync(directory + '/' + game + '.gz', file)
}
