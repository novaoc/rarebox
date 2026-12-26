import { readFile } from 'node:fs/promises'
import { deckLinks, LinkError, MAX_BYTES, validCode } from '../server/deckLinks.js'
import { renderDeckPage, sendDeckPage } from './deck-share.js'

function json(res, status, data, method) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(status === 429 ? { 'Retry-After': '60' } : {}),
  })
  res.end(method === 'HEAD' ? undefined : JSON.stringify(data))
}

async function body(req, origin) {
  const headers = req.headers
  if (headers.origin !== origin && !(headers.origin === 'null' && headers['sec-fetch-site'] === 'same-origin')) {
    throw new LinkError(403)
  }
  if (headers['content-type'] !== 'application/octet-stream' || headers['content-encoding']) throw new LinkError(415)
  if (Number(headers['content-length']) > MAX_BYTES) throw new LinkError(413)
  const chunks = []
  let total = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length
    if (total > MAX_BYTES) throw new LinkError(413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

// Process-wide budgets need no IP, cookies or account identifiers. These
// bound the local demo. A multi-instance binding also needs global limits.
export function createHandler(store, { origin = 'https://rarebox.io', clock = Date.now,
  reads = 240, writes = 30, shellPath = 'dist/index.html' } = {}) {
  const links = store && deckLinks(store, { clock })
  let reset = 0
  let remaining
  let inflight = 0
  return async (req, res) => {
    const method = req.method
    const { pathname, searchParams } = new URL(req.url, 'https://rarebox.io')
    const path = pathname === '/d' || pathname.startsWith('/d/')
    const page = path || searchParams.has('code')
    const lookup = searchParams.has('lookup')
    const code = path ? pathname.slice(3) : searchParams.get(page ? 'code' : 'lookup')
    const post = method === 'POST'
    const respond = (status, data) => json(res, status, data, method)
    async function render(status, data) {
      const shell = await readFile(shellPath, 'utf8')
      const result = await renderDeckPage(shell, data ? [data.token] : [],
        data ? { code, snapshot: data.snapshot } : { errorStatus: status })
      if (status === 429) res.setHeader('Retry-After', '60')
      sendDeckPage(res, result.html, result.status, method)
    }

    if (!post && !['GET', 'HEAD'].includes(method)) return respond(405, {})
    if (post && (page || searchParams.size)) return respond(405, {})
    if (!post && !page && !lookup) return searchParams.size ? respond(400, {}) : respond(200, { enabled: !!links })
    inflight++
    try {
      if (reset <= clock()) {
        reset = clock() + 60_000
        remaining = { reads, writes }
      }
      if (inflight > 4 || --remaining[post ? 'writes' : 'reads'] < 0) throw new LinkError(429)
      // Vercel can preserve the original pathname and append the rewrite
      // parameter. Only accept that parameter when it matches the path.
      const matchingRewrite = searchParams.size === 1 && searchParams.get('code') === code
      const validQuery = path ? searchParams.size === 0 || matchingRewrite : searchParams.size === 1
      if (!post && (!validCode(code) || !validQuery)) {
        throw new LinkError(400)
      }
      if (!links) throw new LinkError(503)
      if (post) return respond(200, { code: await links.create(await body(req, origin)) })
      const data = await links.lookup(code)
      if (page) return await render(200, data)
      return respond(200, { token: data.token })
    } catch (err) {
      const status = err instanceof LinkError ? err.status : 503
      if (page) return await render(status)
      return respond(status, {})
    } finally {
      inflight--
    }
  }
}

// Fail closed on every deployment until a durable store and its admission
// controls have been approved. Never issue a serverless instance-local link.
export default createHandler(null)
