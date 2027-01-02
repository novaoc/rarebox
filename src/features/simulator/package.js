import { digest, expect } from './engine.js'

// Changing a model does not change the engine. Each boundary is checked independently.
export const contract = Object.freeze({
  packageVersion: 2,
  engine: 'blood-vegas/1',
  rulesSha256: '69607136c0b2fce81a10c01f697410400685a153ea19653ce8db2f0a55a69574',
  registry: 'vegas-20261203/1',
  features: 'board18-options68/2',
  adapter: 'greedy-guard/1',
  vocabularySha256: 'eb3ade5658727a332f16c16c1eb8d8ff7053384a58b72d198825ef285f99d707',
})
const sha256 = /^[a-f0-9]{64}$/
const id = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/
export function assetPath(modelId, hash, extension) {
  expect(
    typeof modelId === 'string' &&
      id.test(modelId) &&
      typeof hash === 'string' &&
      sha256.test(hash) &&
      ['json', 'onnx'].includes(extension),
    'Invalid policy asset.',
  )
  return '/simulation/policy-' + modelId + '-' + hash + '.' + extension
}

export function validateManifest(data, expectedId) {
  for (const [key, value] of Object.entries(contract))
    expect(data?.[key] === value, 'Incompatible ' + key + '.')
  expect(
    data.modelId === expectedId && Object.keys(data).length === Object.keys(contract).length + 3,
    'Invalid model manifest.',
  )
  expect(
    Number.isInteger(data.modelBytes) && data.modelBytes > 0 && data.modelBytes <= 32 * 1024 * 1024,
    'Invalid model size.',
  )
  return assetPath(data.modelId, data.modelSha256, 'onnx')
}

// Both the pointer and compatibility contract are pinned in the app build.
// A manifest cannot direct the worker to arbitrary URLs or introduce code.
export async function loadPolicy(pointer, vocabulary, read) {
  const { modelId, manifestSha256 } = pointer
  const path = assetPath(modelId, manifestSha256, 'json')
  const bytes = await read(path)
  expect(bytes.byteLength <= 4096 && (await digest(bytes)) === manifestSha256, 'Manifest checksum mismatch.')
  const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  const modelPath = validateManifest(manifest, modelId)
  expect(
    (await digest(new TextEncoder().encode(JSON.stringify(vocabulary)))) === contract.vocabularySha256,
    'Incompatible vocabulary.',
  )
  const graph = await read(modelPath)
  expect(
    graph.byteLength === manifest.modelBytes && (await digest(graph)) === manifest.modelSha256,
    'Model checksum mismatch.',
  )
  return { manifest, weights: new Uint8Array(graph) }
}

// Both dynamic axes must actually be dynamic. Only batch=1 is used at runtime.
const inputs = {
  gf: ['float32', 80],
  gids: ['int64', 2],
  bf: ['float32', 18, 34],
  bids: ['int64', 18, 2],
  hf: ['float32', 16, 10],
  hids: ['int64', 16],
  my_disc: ['int64', 24],
  opp_disc: ['int64', 24],
  of: ['float32', 'M', 68],
  oids: ['int64', 'M', 4],
  opt_mask: ['bool', 'M'],
}
const outputs = { logits: ['float32', 'M'], value: ['float32'] }
export function checkGraph(session) {
  for (const [metadata, spec] of [
    [session.inputMetadata, inputs],
    [session.outputMetadata, outputs],
  ]) {
    expect(metadata?.length === Object.keys(spec).length, 'Unexpected model input or output count.')
    for (const [name, [type, ...shape]] of Object.entries(spec)) {
      const info = metadata.find((m) => m.name === name)
      expect(
        info?.isTensor &&
          info.type === type &&
          JSON.stringify(info.shape) === JSON.stringify(['B', ...shape]),
        'Incompatible tensor ' + name + '.',
      )
    }
  }
}
