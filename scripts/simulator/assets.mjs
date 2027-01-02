// Emit a self-contained worker. The browser starts it from verified bytes,
// including the WASM loader. No worker-side module or network fetch is needed.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { assetPath, validateManifest, contract } from '../../src/features/simulator/package.js'

const root = resolve(import.meta.dirname, '../..')
const read = (file) => readFileSync(resolve(root, file))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function bundleWorker() {
  const result = await build({
    entryPoints: [resolve(root, 'src/features/simulator/simulation.worker.js')],
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    bundle: true,
    write: false,
    minify: true,
    // Emscripten resolves a relative path at startup even when wasmBinary
    // is provided. Unwrap the blob URL to give that calculation a valid base.
    banner: { js: "const workerBase = self.location.href.replace(/^blob:/, '');" },
    define: { 'import.meta.url': 'workerBase' },
    external: [
      'node:*',
      'module',
      'worker_threads',
      'fs',
      'path',
      'url',
      'vm',
      'ws',
      'child_process',
      'crypto',
      'fs/promises',
      'os',
      'util',
      'stream',
      'buffer',
      'assert',
      'perf_hooks',
    ],
    plugins: [
      {
        name: 'inline-ort-wasm-loader',
        setup(b) {
          // Pin the sole variable module import in ORT 1.22's WASM-only build.
          b.onLoad({ filter: /ort\.wasm\.min\.mjs$/ }, ({ path }) => {
            const original = readFileSync(path, 'utf8')
            const needle = 'import(/*webpackIgnore:true*/e)'
            if (original.split(needle).length !== 2)
              throw Error('Review the ONNX Runtime loader before upgrading.')
            return {
              contents: original.replace(needle, 'import("./ort-wasm-simd-threaded.mjs")'),
              resolveDir: dirname(path),
            }
          })
        },
      },
    ],
  })
  return result.outputFiles[0].contents
}

export function simulationAssets() {
  const generated = new Map()
  return {
    name: 'optional-simulation-assets',
    async config() {
      const pointer = JSON.parse(read('src/features/simulator/default-policy.json'))
      const path = assetPath(pointer.modelId, pointer.manifestSha256, 'json')
      const header = read('public' + path)
      if (sha(header) !== pointer.manifestSha256) throw Error('Incorrect policy manifest')
      const manifest = JSON.parse(header)
      const graphPath = validateManifest(manifest, pointer.modelId)
      const graph = read('public' + graphPath)
      if (sha(graph) !== manifest.modelSha256 || graph.length !== manifest.modelBytes)
        throw Error('Incorrect policy graph')
      const assets = []
      function add(key, bytes, extension, url) {
        const hash = sha(bytes)
        if (!url) {
          url = '/simulation/' + key + '-' + hash + '.' + extension
          generated.set(url, bytes)
        }
        assets.push({ key, url, hash, bytes: bytes.length })
      }
      add('manifest', header, 'json', path)
      add('model', graph, 'onnx', graphPath)
      const rules = read('src/features/simulator/rules.wasm')
      if (sha(rules) !== contract.rulesSha256) throw Error('Incorrect rules')
      add('rules', rules, 'wasm')
      add('runtime', read('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'), 'wasm')
      add('worker', await bundleWorker(), 'mjs')
      return { define: { __SIMULATION_ASSETS__: JSON.stringify(assets) } }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!generated.has(req.url)) return next()
        res.setHeader('Content-Type', req.url.endsWith('.mjs') ? 'text/javascript' : 'application/wasm')
        res.end(generated.get(req.url))
      })
    },
    generateBundle() {
      for (const [path, source] of generated)
        this.emitFile({ type: 'asset', fileName: path.slice(1), source })
    },
  }
}
