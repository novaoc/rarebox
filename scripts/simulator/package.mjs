// Stage an independently audited deployment export outside the repository.
// This tool does not convert checkpoints, import card databases or publish files.
import { readFile, writeFile, realpath, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { assetPath, contract, validateManifest } from '../../src/features/simulator/package.js'
import { digest } from '../../src/features/simulator/engine.js'

const [modelId, graph, output] = process.argv.slice(2)
if (!output) throw Error('Usage: node scripts/simulator/package.mjs ID DEPLOYMENT.onnx NEW_DIRECTORY')
const root = await realpath(resolve(import.meta.dirname, '../..'))
const dest = resolve(output)
if (dest.startsWith(root) || (await realpath(graph)).startsWith(root)) throw Error('Stage outside the app.')
const bytes = await readFile(graph)
const manifest = { ...contract, modelId, modelBytes: bytes.byteLength, modelSha256: await digest(bytes) }
const graphPath = validateManifest(manifest, modelId)
const header = JSON.stringify(manifest, null, 2) + '\n'
const manifestSha256 = await digest(new TextEncoder().encode(header))
await mkdir(dest)
await mkdir(dest + '/simulation')
await writeFile(dest + graphPath, bytes, { flag: 'wx' })
await writeFile(dest + assetPath(modelId, manifestSha256, 'json'), header, { flag: 'wx' })
await writeFile(dest + '/default-policy.json', JSON.stringify({ modelId, manifestSha256 }, null, 2) + '\n', {
  flag: 'wx',
})
