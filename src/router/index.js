import { createRouter, createWebHistory } from 'vue-router'

import { useWorkspace } from '../composables/useWorkspace'

const routes = [
  { path: '/show', name: 'Show', component: () => import('../views/ShowView.vue'), meta: { title: 'Card show' } },
  { path: '/', name: 'Dashboard', component: () => import('../views/DashboardView.vue'), meta: { title: 'Dashboard', description: 'Track your TCG collection — Pokémon, Magic, Yu-Gi-Oh!, Lorcana, One Piece, and Riftbound. Live prices, shelf charts, and gain/loss.' } },
  { path: '/search', name: 'Search', component: () => import('../views/SearchView.vue'), meta: { title: 'Search Cards', description: 'Search any card across Pokémon, Magic, Yu-Gi-Oh!, Lorcana, One Piece, and Riftbound. Live market prices and price history charts.' } },
  { path: '/market-indexes', name: 'MarketIndexes', component: () => import('../views/MarketIndexesView.vue'), meta: { title: 'Market Indexes', description: 'Compare experimental trading card game benchmarks based on Rarebox’s public price archive.' } },
  { path: '/sets', name: 'Browse', component: () => import('../views/BrowseView.vue'), meta: { title: 'Browse Sets', description: 'Browse trading card games — Pokémon, Magic, Yu-Gi-Oh!, One Piece, Lorcana and more. Explore sets, cards and live prices.' } },
  { path: '/sets/pokemon', name: 'Sets', component: () => import('../views/SetsView.vue'), meta: { title: 'Pokémon Sets', description: 'Browse every Pokémon TCG set. View cards, release dates, and card counts.' } },
  { path: '/sets/:game', name: 'TcgSets', component: () => import('../views/TcgSetsView.vue'), meta: { title: 'Browse Sets', description: 'Browse sets and cards with live prices.' } },  // ⚠ must be AFTER /sets/pokemon
  { path: '/portfolio/:id', name: 'Portfolio', component: () => import('../views/PortfolioView.vue'), meta: { title: 'Shelf', description: 'View shelf items, value charts, gain/loss, and manage your collection.' } },
  { path: '/decks', name: 'Decks', component: () => import('../views/DeckListView.vue'), meta: { title: 'Decks', description: 'Build and track Pokémon TCG decks. Compare against your collection and see what you still need.' } },
  { path: '/decks/meta', name: 'MetaDecks', component: () => import('../views/MetaDecksView.vue'), meta: { title: 'Meta Decks', description: 'Browse popular competitive Pokémon TCG decks. Import with one click.' } },
  { path: '/decks/share', name: 'SharedDeck', component: () => import('../views/SharedDeckView.vue'), meta: { bare: true, sharedDeck: true, title: 'Shared Deck' } },
  { path: '/d/:code(.*)?', name: 'ShortDeck', component: () => import('../views/SharedDeckView.vue'), meta: { bare: true, sharedDeck: true, title: 'Shared Deck' } },
  { path: '/decks/:id', name: 'DeckBuilder', component: () => import('../views/DeckBuilderView.vue'), meta: { title: 'Deck Builder', description: 'Build your deck, track card ownership, and calculate costs.' } },
  { path: '/booth', name: 'Booth', component: () => import('../views/BoothView.vue'), meta: { title: 'Card Booth', description: 'Set up your booth for a card show: list what you sell with your prices and share it as a QR or link — no servers, your data stays yours.' } },
  // static segment outranks :id in vue-router, but keep it first for clarity
  { path: '/booth/display', name: 'BoothDisplay', component: () => import('../views/BoothDisplayView.vue'), meta: { bare: true, title: 'Booth Display', description: 'Live booth QR on a second screen, driven from your phone.' } },
  { path: '/booth/:id', name: 'BoothEdit', component: () => import('../views/BoothEditView.vue'), meta: { title: 'Edit Booth', description: 'Edit your booth listings and prices.' } },
  // bare: between deals you want zero chrome to mis-tap — the view carries its own exit
  { path: '/booth/:id/table', name: 'BoothTable', component: () => import('../views/BoothTableView.vue'), meta: { bare: true, title: 'Table Mode', description: 'Run your booth live: mark cash sales and trades in two taps, keep a day log, show a live QR.' } },
  { path: '/settings', name: 'Settings', component: () => import('../views/SettingsView.vue'), meta: { title: 'Settings', description: 'Export data, manage backups, transfer to device, and configure alerts.' } },
  { path: '/trade', name: 'TradeLanding', component: () => import('../views/TradeLanding.vue'), meta: { title: 'Trade Analyzer', description: 'Compare card values and analyze trades side-by-side. Add cards by searching or scanning.' } },
  { path: '/trade/analyzer', name: 'TradeAnalyzer', component: () => import('../views/TradeAnalyzerView.vue'), meta: { title: 'Trade Analyzer', description: 'Compare cards side-by-side. Scan or add cards to each side and see the price difference instantly.' } },
  { path: '/terms', name: 'Terms', component: () => import('../views/TermsView.vue'), meta: { title: 'Terms & Conditions', description: 'Terms & Conditions and Privacy Policy for Rarebox.' } },
  { path: '/guide/shelves', name: 'ShelfGuide', component: () => import('../views/ShelfGuideView.vue'), meta: { title: 'How Shelves Work', description: 'Tutorial: dashboards, shelves, adding cards and sets, sealed, graded, master sets, prices and charts.' } },
  // ── Design prototypes (branch: Design) — standalone, no app chrome ──
  { path: '/designs', name: 'Designs', component: () => import('../views/designs/DesignsIndexView.vue'), meta: { bare: true, title: 'Design Lab' } },
  { path: '/designs/mono', name: 'DesignMono', component: () => import('../views/designs/DesignMonoView.vue'), meta: { bare: true, title: 'Design — Mono' } },
  { path: '/designs/aurora', name: 'DesignAurora', component: () => import('../views/designs/DesignAuroraView.vue'), meta: { bare: true, title: 'Design — Aurora' } },
  { path: '/designs/tactile', name: 'DesignTactile', component: () => import('../views/designs/DesignTactileView.vue'), meta: { bare: true, title: 'Design — Tactile' } },
  { path: '/designs/atelier', name: 'DesignAtelier', component: () => import('../views/designs/DesignAtelierView.vue'), meta: { bare: true, title: 'Design — Atelier' } },
  { path: '/designs/pulse', name: 'DesignPulse', component: () => import('../views/designs/DesignPulseView.vue'), meta: { bare: true, title: 'Design — Pulse' } },
  // Shelf alias — friendly URL for portfolio pages (named route keeps params encoding-safe)
  { path: '/shelf/:id', redirect: to => ({ name: 'Portfolio', params: { id: to.params.id } }) },
  // 404 catch-all — a typo'd URL should say so, not silently land on the dashboard
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: () => import('../views/NotFoundView.vue'), meta: { title: 'Page Not Found' } },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, saved) {
    if (saved) {
      // A routed shelf may still be waiting on IndexedDB or the gallery.
      // Stop restoring immediately if the user starts navigating the page.
      to.meta.restoring = true
      return new Promise(resolve => {
        const controller = new AbortController()
        const observer = new ResizeObserver(check)
        const content = new MutationObserver(check)
        const timer = setTimeout(() => finish(saved), 4000)
        function finish(position) {
          observer.disconnect()
          content.disconnect()
          clearTimeout(timer)
          controller.abort()
          resolve(router.currentRoute.value === to ? position : false)
        }
        function check() {
          if (router.currentRoute.value !== to) return finish(false)
          if (document.querySelector('.main-content > .fade-leave-active')) return
          const shelf = document.querySelector('.portfolio-view:not(.shelf-gate)')
          if (to.name === 'Portfolio' && (!shelf || shelf.querySelector('.msg-loading, .shelf-history-placeholder'))) return
          if (document.documentElement.scrollHeight >= saved.top + innerHeight) finish(saved)
        }
        for (const event of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
          window.addEventListener(event, () => finish(false), { signal: controller.signal, passive: true })
        }
        observer.observe(document.body)
        content.observe(document.body, { childList: true, subtree: true })
        requestAnimationFrame(check)
      })
    }
    return to.hash ? { el: to.hash, top: 76, behavior: 'smooth' } : { top: 0 }
  }
})

// Catch navigation errors so transitions don't silently hang
router.onError((err) => {
  console.error('Navigation error:', err)
})

// Log navigation for diagnostics — dev only, keep production consoles quiet
router.beforeEach((to, from) => {
  // Only a plain home entry follows a preference. QR, add, hash and all
  // other explicit links must keep their full destination.
  if (to.fullPath === '/') {
    const { role, showToday, updateClock } = useWorkspace()
    updateClock()
    if (role.value === 'vendor') return { name: 'Booth' }
    if (showToday.value) return { name: 'Show' }
  }
  if (import.meta.env.DEV && from.path !== to.path && !from.meta.sharedDeck && !to.meta.sharedDeck) {
    console.log(`[nav] ${from.path} → ${to.path}`)
  }
})

// Update document title and meta description on navigation
router.afterEach((to, from) => {
  if (to.meta.sharedDeck) {
    // Also cover internal navigation and the offline service-worker shell.
    if (!document.querySelector('meta[name="referrer"]')) {
      const meta = document.createElement('meta')
      meta.name = 'referrer'
      meta.content = 'no-referrer'
      document.head.appendChild(meta)
    }
    return
  }
  if (from.meta.sharedDeck) {
    document.querySelector('meta[name="robots"]')?.remove()
    document.querySelector('meta[name="referrer"]')?.remove()
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', 'https://rarebox.io/')
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', 'https://rarebox.io')
    for (const tag of ['title', 'description']) {
      document.querySelector(`meta[name="twitter:${tag}"]`)?.setAttribute('content', to.meta[tag] || 'Rarebox')
    }
  }
  const title = to.meta.title || 'Dashboard'
  document.title = `${title} — Rarebox`

  // Update meta description
  let desc = document.querySelector('meta[name="description"]')
  if (!desc) {
    desc = document.createElement('meta')
    desc.setAttribute('name', 'description')
    document.head.appendChild(desc)
  }
  desc.setAttribute('content', to.meta.description || 'Track your TCG collection — Pokémon, Magic, Yu-Gi-Oh!, Lorcana, One Piece, and Riftbound. Live prices and shelf charts.')

  // Update OG tags
  let ogTitle = document.querySelector('meta[property="og:title"]')
  if (ogTitle) ogTitle.setAttribute('content', `${title} — Rarebox`)
  let ogDesc = document.querySelector('meta[property="og:description"]')
  if (ogDesc) ogDesc.setAttribute('content', to.meta.description || 'Track your TCG collection — Pokémon, Magic, Yu-Gi-Oh!, Lorcana, One Piece, and Riftbound. Live prices and shelf charts.')
})

export default router
