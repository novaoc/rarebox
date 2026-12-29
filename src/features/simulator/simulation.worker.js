import * as ort from 'onnxruntime-web/wasm'
import loaderUrl from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import runtimeUrl from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import rulesUrl from './rules.wasm?url'
import { kernel, play, expect, digest } from './engine.js'
import { keys, slots } from './registry.js'
import { encode, batch } from './features.js'
import { greedy, selection, Guard } from './policy.js'
import { checkGraph, contract, parsePackage } from './package.js'

async function asset(path) {
  const url = new URL(path, self.location.href)
  expect(url.origin === self.location.origin, 'Invalid asset origin.')
  const res = await fetch(url, { redirect: 'error', referrerPolicy: 'no-referrer' })
  expect(res.ok, 'Open the simulator online once to load its runtime.')
  return res.arrayBuffer()
}

async function game(start, cfg, session, pair, index, initial) {
  // Cross both seats with both chooser positions. The policy chooses who starts.
  const seat = (index >> 1) & 1,
    chooser = index & 1,
    seed = initial + (index >> 2)
  const order = seat ? [...pair].reverse() : pair
  const guards = [new Guard(cfg.draw), new Guard(cfg.draw)]
  const scored = [0, 0],
    inferenceMs = []
  let forced = 0,
    redirects = 0
  async function decide(obs) {
    const player = obs.current.yourIndex
    let calls = 0
    const choice = await guards[player].run(obs, async (o) => {
      calls++
      const { forced: auto } = selection(o.select)
      if (auto) {
        forced++
        return auto
      }
      const inputs = batch(ort, [encode(o, cfg.db)])
      const t = performance.now()
      const { logits, value } = await session.run(inputs)
      inferenceMs.push(performance.now() - t)
      expect(
        logits.dims[0] === 1 &&
          logits.dims[1] === o.select.option.length &&
          value.data.length === 1 &&
          Number.isFinite(value.data[0]),
        'Invalid model output.',
      )
      scored[player]++
      return greedy(o.select, logits.data)
    })
    if (calls === 2) redirects++
    return choice
  }
  const t = performance.now()
  const result = await play(start, cfg, order, seed, chooser, decide)
  return { ...result, seat, seed, scored, forced, redirects, inferenceMs, elapsedMs: performance.now() - t }
}

self.onmessage = async ({ data: { file, pair, initial, games } }) => {
  let stage = 'Reading package'
  const t = performance.now()
  try {
    expect(
      Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((id) => Object.hasOwn(slots, id)) &&
        [4, 20, 100].includes(games) &&
        Number.isInteger(initial) &&
        initial > 0 &&
        initial <= 0xffffffff - 25,
      'Invalid matchup.',
    )
    const { profile, weights, manifest } = await parsePackage(file)
    expect(JSON.stringify(keys) === JSON.stringify(profile.keys), 'Incompatible slots.')
    stage = 'Loading local runtime'
    const [rules, runtime] = await Promise.all([asset(rulesUrl), asset(runtimeUrl)])
    expect((await digest(rules)) === contract.rulesSha256, 'Incompatible rules.')
    const loaded = performance.now()
    const cfg = { ...profile, lists: slots }
    const start = kernel(rules, cfg)
    // All assets are already in memory. Package data cannot direct subsequent fetches.
    self.fetch = async () => {
      throw Error('External data disabled.')
    }
    ort.env.wasm.numThreads = 1
    ort.env.wasm.proxy = false
    ort.env.wasm.wasmPaths = { mjs: new URL(loaderUrl, self.location.href).href }
    ort.env.wasm.wasmBinary = runtime
    stage = 'Checking model graph'
    const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] })
    checkGraph(session)
    self.postMessage({
      type: 'ready',
      manifest,
      loadMs: loaded - t,
      initMs: performance.now() - loaded,
      runtimeBytes: runtime.byteLength,
      rulesBytes: rules.byteLength,
    })
    for (let i = 0; i < games; i++) {
      stage = 'Running game ' + (i + 1)
      self.postMessage({ type: 'game', row: await game(start, cfg, session, pair, i, initial) })
    }
    await session.release()
    self.postMessage({ type: 'done' })
  } catch (e) {
    // Never include raw runtime errors, model contents or local paths in the replay.
    const reason =
      /^Incompatible tensor (\w+)\.$|^Unexpected model|^Model checksum|^Open the simulator|^top-k tie/.test(
        e.message,
      )
        ? e.message
        : 'Check the package and browser compatibility.'
    self.postMessage({ type: 'error', message: stage + ' failed. ' + reason })
  }
}
