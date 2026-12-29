import { digest, expect } from './engine.js'

// Changing a model does not change the engine. Each boundary is checked independently.
export const contract = Object.freeze({
  packageVersion: 1,
  engine: 'blood-vegas/1',
  rulesSha256: '69607136c0b2fce81a10c01f697410400685a153ea19653ce8db2f0a55a69574',
  registry: 'vegas-20261203/1',
  features: 'board18-options68/1',
  adapter: 'greedy-guard/1',
  vocabularySha256: '8647ae1036c95aa3dde242ce0fd1284e7c2e83dbd1ec7db2d0321ee1b2e868ed',
})
const text = new TextEncoder()
const maxHeader = 65536,
  maxModel = 32 * 1024 * 1024
const magic = 0x31504252 // RBP1
const invalid = 'Choose a valid .rbpolicy file.'
export async function parsePackage(file) {
  expect(file.size > 8 && file.size <= maxModel + maxHeader + 8, invalid)
  const prefix = new DataView(await file.slice(0, 8).arrayBuffer())
  const size = prefix.getUint32(4, true)
  expect(
    prefix.getUint32(0, true) === magic && size > 0 && size <= maxHeader && 8 + size < file.size,
    invalid,
  )
  let data
  try {
    data = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(await file.slice(8, 8 + size).arrayBuffer()),
    )
  } catch {
    throw Error(invalid)
  }
  for (const [k, v] of Object.entries(contract)) expect(data?.[k] === v, 'Incompatible ' + k + '.')
  const { modelId, modelSha256, modelBytes, profile } = data
  expect(
    typeof modelId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(modelId),
    'Invalid model ID.',
  )
  expect(
    Number.isInteger(modelBytes) && modelBytes <= maxModel && modelBytes === file.size - size - 8,
    'Invalid model size.',
  )
  expect(Object.keys(data).length === Object.keys(contract).length + 4, invalid)
  expect(typeof modelSha256 === 'string' && /^[0-9a-f]{64}$/.test(modelSha256), 'Invalid model hash.')
  expect(
    profile && (await digest(text.encode(JSON.stringify(profile)))) === contract.vocabularySha256,
    'Incompatible card or attack vocabulary.',
  )
  const weights = new Uint8Array(await file.slice(size + 8).arrayBuffer())
  expect((await digest(weights)) === modelSha256, 'Model checksum mismatch.')
  return { manifest: { ...contract, modelId, modelSha256, modelBytes }, profile, weights }
}

export async function pack(modelId, profile, weights) {
  const header = text.encode(
    JSON.stringify({
      ...contract,
      modelId,
      modelSha256: await digest(weights),
      modelBytes: weights.byteLength,
      profile,
    }),
  )
  const prefix = new DataView(new ArrayBuffer(8))
  prefix.setUint32(0, magic, true)
  prefix.setUint32(4, header.length, true)
  const file = new Blob([prefix, header, weights])
  await parsePackage(file)
  return file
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
