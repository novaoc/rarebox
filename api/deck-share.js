import { readFile } from 'node:fs/promises'
import { decodeDeck, deckPreview, SHARE_PATH } from '../src/utils/deckShare.js'

const escapeHtml = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

// Render the same built shell to browsers and unfurl bots. Keep Vite's hashed
// assets, theme bootstrap, CSP and fixed first-party image. Never fetch a URL.
export async function renderDeckPage(shell, tokens) {
  let title = 'Invalid deck link — Rarebox'
  let description = 'Ask the sender for a new Rarebox deck link.'
  let canonical = 'https://rarebox.io' + SHARE_PATH
  let status = 400
  try {
    if (tokens.length === 1) {
      const preview = deckPreview(await decodeDeck(tokens[0]))
      title = preview.title
      description = preview.description
      canonical += '?d=' + tokens[0]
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

export default async function handler(req, res) {
  const tokens = new URL(req.url, 'https://rarebox.io').searchParams.getAll('d')
  const shell = await readFile('dist/index.html', 'utf8')
  const { html, status } = await renderDeckPage(shell, tokens)
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
  })
  res.end(html)
}
