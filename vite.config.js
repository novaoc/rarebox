import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import deckShare from './api/deck-share.js'
import unavailable, { createHandler } from './api/deck-links.js'
import { memoryDeckStore } from './server/memoryDeckStore.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

/**
 * Generates dist/sw.js from scripts/sw-template.js after each build,
 * injecting the precache list (index.html + every hashed bundle asset +
 * the static shell files from public/). Videos and scan indexes are
 * deliberately NOT precached — they cache at runtime on first use.
 */
function rareboxServiceWorker() {
  return {
    name: 'rarebox-sw',
    apply: 'build',
    writeBundle(options, bundle) {
      const precache = ['/', '/index.html', '/favicon.svg', '/manifest.webmanifest', '/icons.svg']
      for (const file of Object.keys(bundle)) {
        if (file === 'index.html' || file.endsWith('.map')) continue
        if (/\.(js|css|svg|woff2?)$/.test(file)) precache.push('/' + file)
      }
      const template = readFileSync(resolve(import.meta.dirname, 'scripts/sw-template.js'), 'utf8')
      // VERSION must change when CONTENT changes, not just the path list:
      // unhashed files (favicon, manifest, icons) keep their names across
      // edits, and a byte-identical sw.js means the browser never updates —
      // stale copies would be precached forever. Hash their bytes too.
      const hash = createHash('sha256').update(template).update(precache.join('|'))
      for (const f of ['favicon.svg', 'manifest.webmanifest', 'icons.svg']) {
        try { hash.update(readFileSync(resolve(import.meta.dirname, 'public', f))) } catch { /* optional */ }
      }
      const version = hash.digest('hex').slice(0, 12)
      const sw = template
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(precache))
      writeFileSync(resolve(options.dir, 'sw.js'), sw)
    },
  }
}

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), rareboxServiceWorker(), {
    name: 'rarebox-deck-preview',
    configurePreviewServer(server) {
      const local = process.env.RAREBOX_LOCAL_DECK_LINKS === '1'
      let handler
      server.middlewares.use((req, res, next) => {
        const path = req.url.split('?')[0]
        if (path === '/api/deck-links' || path === '/d' || path.startsWith('/d/')) {
          const origin = 'http://127.0.0.1:' + req.socket.localPort
          if (local && req.socket.remoteAddress === '127.0.0.1' && 'http://' + req.headers.host === origin) {
            handler ??= createHandler(memoryDeckStore(), { origin })
            return handler(req, res).catch(next)
          }
          return unavailable(req, res).catch(next)
        }
        if (req.url.split('?')[0] !== '/decks/share') return next()
        deckShare(req, res).catch(next)
      })
    },
  }],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
})
