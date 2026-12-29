// Local packaging only. Never place the input or output inside the app.
import { readFile, writeFile, realpath } from 'node:fs/promises'
import { resolve, dirname, basename, sep } from 'node:path'
import { pack } from '../../src/features/simulator/package.js'
const [id, vocab, graph, out] = process.argv.slice(2)
if (!out?.endsWith('.rbpolicy'))
  throw Error('Usage: node scripts/simulator/package.mjs ID PROFILE.json MODEL.onnx OUTPUT.rbpolicy')
const root = await realpath(resolve(import.meta.dirname, '../..'))
const path = resolve(await realpath(dirname(out)), basename(out))
for (const p of [await realpath(vocab), await realpath(graph), path]) {
  if (p.startsWith(root + sep)) throw Error('Keep package files outside the app.')
}
const file = await pack(id, JSON.parse(await readFile(vocab, 'utf8')), await readFile(graph))
await writeFile(path, new Uint8Array(await file.arrayBuffer()), { flag: 'wx', mode: 0o600 })
