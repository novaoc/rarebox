import { digest, expect } from './engine.js'

// Separate from shell precaching. Only an explicit download may call fetch.
// Content-addressed URLs make changed assets missing until the user accepts.
const cacheName = 'rarebox-simulator-v1'
async function openCache() {
  try {
    return await globalThis.caches?.open(cacheName)
  } catch {
    return undefined
  }
}
async function valid(asset, bytes) {
  return bytes?.byteLength === asset.bytes && (await digest(bytes)) === asset.hash
}
export async function inspectInstallation(assets) {
  const cache = await openCache()
  const files = {},
    missing = []
  let changed = false
  for (const asset of assets) {
    try {
      const response = await cache?.match(asset.url)
      if (response) {
        const bytes = await response.arrayBuffer()
        if (await valid(asset, bytes)) {
          files[asset.key] = bytes
          continue
        }
        changed = true
      }
    } catch {
      changed = true
    }
    missing.push(asset)
  }
  const previous = (await cache?.keys().catch(() => [])) || []
  return { cache, files, missing, changed: changed || !!previous.length }
}

async function download(asset, signal, advance) {
  const url = new URL(asset.url, location.origin)
  expect(url.origin === location.origin && url.pathname.startsWith('/simulation/'), 'Invalid asset location.')
  const response = await fetch(url, {
    signal,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  expect(response.status === 200 && response.body, 'File unavailable.')
  const reader = response.body.getReader()
  const bytes = new Uint8Array(asset.bytes)
  let offset = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      signal.throwIfAborted()
      expect(offset + value.length <= asset.bytes, 'Invalid file size.')
      bytes.set(value, offset)
      offset += value.length
      advance(value.length)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  signal.throwIfAborted()
  expect(offset === asset.bytes && (await valid(asset, bytes)), 'File verification failed.')
  return bytes.buffer
}

export async function install(assets, plan, signal, advance) {
  const { cache, missing } = plan
  const files = { ...plan.files }
  // Do not commit a partial download. Retry starts with the original plan.
  for (const asset of missing) {
    signal.throwIfAborted()
    files[asset.key] = await download(asset, signal, advance)
  }
  signal.throwIfAborted()
  let persisted = !!cache
  if (cache) {
    try {
      for (const asset of missing) {
        signal.throwIfAborted()
        await cache.put(asset.url, new Response(files[asset.key]))
      }
      // Drop only superseded simulation resources, never the app shell or other caches.
      const keep = new Set(assets.map((a) => new URL(a.url, location.origin).href))
      for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request)
    } catch {
      persisted = false
    }
  }
  signal.throwIfAborted()
  return { files, persisted }
}
