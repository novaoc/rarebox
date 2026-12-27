import { readFile } from 'node:fs/promises'
import { decodeDeck, decodeTemplate, deckPreview, SHARE_PATH } from '../src/utils/deckShare.js'

const escapeHtml = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

// Render the same built shell to browsers and unfurl bots. Keep Vite's hashed
// assets, theme bootstrap, CSP and fixed first-party image. Never fetch a URL.
export async function renderDeckPage(shell, tokens, code) {
  let title = 'Invalid deck link — Rarebox'
  let description = 'Ask the sender for a new Rarebox deck link.'
  let canonical = 'https://rarebox.io' + SHARE_PATH
  let status = 400
  try {
    if (code ? tokens.length === 0 : tokens.length === 1) {
      const preview = deckPreview(code ? await decodeTemplate(code) : await decodeDeck(tokens[0]))
      title = preview.title
      description = preview.description
      canonical = code ? 'https://rarebox.io/d/' + code : canonical + '?d=' + tokens[0]
      status = 200
    }
  } catch { /* Do not reflect malformed input, even in the error page. */ }

  // The site's default banner advertises other cards with prices. Use the
  // existing static Rarebox mark so cached previews never imply a deck quote.
  const image = 'https://rarebox.io/icon-512.png'
  const values = {
    'og:image': image, 'twitter:image': image, 'og:image:alt': 'Rarebox',
    'og:image:width': '512', 'og:image:height': '512', 'twitter:card': 'summary',
    'og:title': title, 'twitter:title': title, 'og:url': canonical,
    'og:description': description, 'twitter:description': description,
  }
  const html = shell
    .replace(/<link rel="dns-prefetch"[^>]*>/g, '')
    .replace('<head>', '<head>\n    <meta name="robots" content="noindex, nofollow" />\n    <meta name="referrer" content="no-referrer" />')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>\n    <meta name="description" content="${escapeHtml(description)}" />`)
    .replace(/<link rel="canonical" href="[^"]*"/, () => `<link rel="canonical" href="${canonical}"`)
    .replace(/(<meta (?:name|property)="([^"]+)" content=")[^"]*"/g,
      (tag, prefix, key) => Object.hasOwn(values, key) ? prefix + escapeHtml(values[key]) + '"' : tag)
  return { html, status }
}

export function renderShareRequest(shell, url) {
  const { pathname, searchParams } = new URL(url, 'https://rarebox.io')
  // Vercel may preserve the original path and append its captured parameter.
  const path = pathname === '/d' || pathname.startsWith('/d/')
  const rewritten = pathname === '/api/deck-share' && searchParams.has('code')
  if (path || rewritten) {
    const code = path ? pathname.slice(3) : searchParams.get('code')
    const matching = searchParams.size === 1 && searchParams.get('code') === code
    return renderDeckPage(shell, [], matching || !searchParams.size ? code : null)
  }
  return renderDeckPage(shell, searchParams.getAll('d'))
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' })
    return res.end()
  }
  const shell = await readFile('dist/index.html', 'utf8')
  const { html, status } = await renderShareRequest(shell, req.url)
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
  })
  res.end(req.method === 'HEAD' ? undefined : html)
}
