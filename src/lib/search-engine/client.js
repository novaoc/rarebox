// Do not initialize a worker at import time. Search and the legacy providers
// must remain usable when Worker is unsupported, blocked, or too slow.
export class SearchWorkerUnavailable extends Error {
  constructor(message = 'Catalog search worker unavailable', options) {
    super(message, options)
    this.name = 'SearchWorkerUnavailable'
    this.code = 'SEARCH_WORKER_UNAVAILABLE'
  }
}

function browserWorker() {
  if (typeof Worker !== 'function') throw new SearchWorkerUnavailable()
  return new Worker(new URL('./catalog.worker.js', import.meta.url), { type: 'module', name: 'rarebox-catalog-search' })
}

function abortError() {
  return new DOMException('Catalog search canceled', 'AbortError')
}

function unavailable(message, cause) {
  return cause instanceof SearchWorkerUnavailable ? cause : new SearchWorkerUnavailable(message, { cause })
}

function withAbort(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const cancel = () => reject(abortError())
    signal.addEventListener('abort', cancel, { once: true })
    Promise.resolve(promise).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', cancel))
  })
}

export function createCatalogSearchClient({
  workerFactory = browserWorker,
  maxCatalogs = 4,
  initTimeoutMs = 15_000,
  searchTimeoutMs = 5_000,
} = {}) {
  const capacity = Math.floor(Math.min(8, Math.max(1, Number(maxCatalogs) || 4)))
  const indexes = new Map()
  const pending = new Map()
  let active = null, disposed = false, serial = 0

  function close(connection, error) {
    if (!connection || active !== connection) return
    active = null
    indexes.clear()
    connection.worker.removeEventListener('message', connection.message)
    connection.worker.removeEventListener('error', connection.failure)
    connection.worker.removeEventListener('messageerror', connection.failure)
    connection.worker.terminate()
    for (const task of pending.values()) task.reject(error)
  }

  function open() {
    if (disposed) throw abortError()
    if (active) return active
    let worker
    try { worker = workerFactory() } catch (error) { throw unavailable('Could not start catalog search worker', error) }
    const connection = { worker }
    connection.failure = event => {
      event.preventDefault?.()
      close(connection, unavailable('Catalog search worker interrupted', event.error))
    }
    connection.message = event => {
      if (active !== connection) return
      const { id, ok, result, error, evicted } = event.data ?? {}
      for (const item of Array.isArray(evicted) ? evicted : []) {
        if (indexes.get(item.key)?.version === item.version) indexes.delete(item.key)
      }
      const task = pending.get(id)
      if (!task) return
      if (ok === true) task.resolve(result)
      else task.reject(new SearchWorkerUnavailable(error || 'Catalog search worker rejected request'))
    }
    worker.addEventListener('message', connection.message)
    worker.addEventListener('error', connection.failure)
    worker.addEventListener('messageerror', connection.failure)
    active = connection
    return connection
  }

  function request(connection, payload, timeout, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted || disposed) { reject(abortError()); return }
      const id = ++serial
      const finish = (callback, value) => {
        if (!pending.delete(id)) return
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        callback(value)
      }
      const cancel = () => finish(reject, abortError())
      const timer = setTimeout(() => close(connection, new SearchWorkerUnavailable('Catalog search worker timed out')), timeout)
      pending.set(id, { resolve: result => finish(resolve, result), reject: error => finish(reject, error) })
      signal?.addEventListener('abort', cancel, { once: true })
      try { connection.worker.postMessage({ ...payload, id }) } catch (error) {
        finish(reject, unavailable('Could not send catalog search data', error))
      }
    })
  }

  async function initialize(records, { key = 'default', revision } = {}) {
    if (disposed) throw abortError()
    if (typeof key !== 'string' || !key) throw new TypeError('Expected a nonempty search catalog key')
    if (!Array.isArray(records)) throw new TypeError('Expected a catalog array')
    const previous = indexes.get(key)
    if (previous && (revision === undefined ? previous.records === records : previous.revision === revision)) return previous.ready

    const connection = open()
    const entry = { version: ++serial, revision, records: revision === undefined ? records : undefined }
    indexes.set(key, entry)
    entry.ready = request(connection, { action: 'initialize', key, version: entry.version, records, capacity }, initTimeoutMs)
      .catch(error => {
        if (indexes.get(key) === entry) indexes.delete(key)
        throw error
      })
    return entry.ready
  }

  async function search(query, options, { key = 'default', signal } = {}) {
    if (signal?.aborted || disposed) throw abortError()
    const entry = indexes.get(key)
    if (!entry) throw new SearchWorkerUnavailable('Search catalog not initialized')
    await withAbort(entry.ready, signal)
    if (signal?.aborted || disposed) throw abortError()
    if (indexes.get(key) !== entry || !active) throw new SearchWorkerUnavailable('Search catalog changed')
    const result = await request(active, { action: 'search', key, version: entry.version, query, options }, searchTimeoutMs, signal)
    if (signal?.aborted || disposed) throw abortError()
    if (indexes.get(key) !== entry) throw new SearchWorkerUnavailable('Search catalog changed')
    return result
  }

  function dispose() {
    if (disposed) return
    disposed = true
    close(active, abortError())
  }

  return { initialize, search, dispose }
}
