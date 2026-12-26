<!--
  Rarebox — TCG Portfolio Tracker · Case Rail shell
  Built by Nova — GitHub: @novaoc
  https://rarebox.io
-->
<template>
  <!-- Design prototypes render without app chrome -->
  <router-view v-if="$route.meta.bare && !storageUnavailable" :key="$route.fullPath" />
  <main v-else-if="storageUnavailable" class="storage-error" role="alert">
    <h1>Rarebox couldn’t open your collection</h1>
    <p>Check your browser’s storage permissions and available space, then try again. Don’t clear site data: your shelves are stored on this device.</p>
    <button class="btn btn-primary" @click="retryStartup">Try again</button>
  </main>
  <div v-else class="app-layout">
    <!-- TCG selection modal (first visit only, app renders behind it) -->
    <transition name="fade">
      <CardDatabaseLoader v-if="showLoader && (setupRequested || (route.fullPath === '/' && chosen && role === 'collector'))" @ready="onLoaderReady" />
    </transition>

    <!-- ── Top bar ──────────────────────────────────────────────────── -->
    <header class="topbar" :class="{ 'landing-header': isWelcome }">
      <router-link to="/" class="brand" aria-label="Rarebox home">
        <span class="brand-mark" aria-hidden="true">
          <svg width="32" height="32" viewBox="0 0 34 34"><rect x="5" y="5" width="27" height="27" rx="8" fill="var(--on-accent)"/><rect x="2.5" y="2.5" width="27" height="27" rx="8" fill="var(--accent)" stroke="var(--on-accent)" stroke-width="2.5"/><text x="16" y="21.5" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="12" font-weight="900" fill="var(--on-accent)">RB</text></svg>
        </span>
        <span class="brand-word">rarebox</span>
      </router-link>
      <nav v-if="isWelcome" class="landing-nav" aria-label="Landing">
        <a href="#welcome-roles" @click.prevent="focusWelcomeSection('welcome-roles')">Collector &amp; Vendor</a>
        <a href="#welcome-features" @click.prevent="focusWelcomeSection('welcome-features')">Features</a>
        <a href="#welcome-privacy" @click.prevent="focusWelcomeSection('welcome-privacy')">Privacy</a>
      </nav>
      <nav class="rail-nav" aria-label="Primary" v-if="!isWelcome">
        <template v-for="entry in navigation" :key="entry.icon">
          <router-link v-if="entry.to" :to="entry.to" class="rail-item" :class="{ active: navCurrent(entry) }"
            :data-icon="entry.icon" :aria-current="navCurrent(entry)" :aria-label="entry.full">
            <span class="rail-glyph"><WorkspaceNavIcon :name="entry.icon" /></span>
            <span class="rail-name">{{ entry.label }}</span>
          </router-link>
          <button v-else type="button" class="rail-item" :class="{ active: navCurrent(entry), highlight: entry.action === 'add' }"
            :data-icon="entry.icon" :aria-current="navCurrent(entry)" :aria-label="entry.full"
            :aria-haspopup="entry.action === 'add' ? 'dialog' : undefined" @click="runAction(entry.action)">
            <span class="rail-glyph"><WorkspaceNavIcon :name="entry.icon" /></span>
            <span class="rail-name">{{ entry.label }}</span>
          </button>
        </template>
      </nav>
      <div class="topbar-actions">
        <button v-if="currentTour" class="btn btn-ghost btn-icon" @click="replayTour" title="Watch tour video" aria-label="Watch tour video">ⓘ</button>
        <button class="btn btn-ghost btn-icon theme-btn" @click="toggleTheme" :aria-label="theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'">
          <svg v-if="theme === 'dark'" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
          <svg v-else xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
        </button>
        <button class="btn btn-secondary workspace-trigger" aria-haspopup="dialog" @click="openMenu('tools')">
          {{ isWelcome ? 'Tools' : role === 'vendor' ? 'Booth' : showToday ? 'Show day' : 'Binder' }} <span aria-hidden="true">⌄</span>
        </button>
        <a v-if="isWelcome" class="btn btn-primary landing-entry" href="#welcome-roles"
          @click.prevent="focusWelcomeSection('welcome-roles')">Explore Rarebox</a>
      </div>
    </header>

    <dialog ref="tools" class="rail-dialog" aria-labelledby="rail-title" @click.self="tools.close()">
      <div class="dialog-body">
        <div class="rail-heading">
          <h2 id="rail-title">{{ panel === 'add' ? 'Add to a shelf' : 'Workspace' }}</h2>
          <button class="btn btn-ghost" autofocus @click="tools.close()">Close</button>
        </div>
        <div v-if="panel === 'add'" class="rail-links">
          <router-link to="/search" @click="tools.close()">Search cards</router-link>
          <button @click="tools.close(); scanOpen = true">Scan a card</button>
          <button @click="addSealed">Sealed product</button>
          <router-link to="/search?add=graded" @click="tools.close()">Graded slab</router-link>
          <router-link to="/settings#import" @click="tools.close()">Import collection</router-link>
          <button @click="tools.close(); showNewPortfolioModal = true">New shelf</button>
        </div>
        <template v-else>
          <div class="rail-links roles">
            <button :aria-pressed="chosen && role === 'collector'" @click="switchTo('collector')">Binder · Collector</button>
            <button :aria-pressed="chosen && role === 'vendor'" @click="switchTo('vendor')">Booth · Vendor</button>
          </div>
          <p class="text-secondary">Same collection. Switching only changes where you start.</p>
          <h3>Collection</h3>
          <div class="rail-links">
            <button @click="tools.close(); onShelfTab()">My shelves</button>
            <button @click="panel = 'add'">Add to shelf</button>
            <router-link to="/sets" @click="tools.close()">Explore Sets</router-link>
            <router-link to="/market-indexes" @click="tools.close()">Market Indexes</router-link>
            <router-link to="/sets?tab=master" @click="tools.close()">Master Sets</router-link>
            <router-link to="/decks" @click="tools.close()">Deck builder</router-link>
            <router-link to="/settings#alerts" @click="tools.close()">Price alerts</router-link>
          </div>
          <h3>Card shows</h3>
          <div class="rail-links">
            <router-link to="/show" @click="tools.close()">Show day &amp; wants</router-link>
            <router-link to="/booth?scan=1" @click="tools.close()">Scan a booth</router-link>
            <router-link to="/booth" @click="tools.close()">My booths &amp; shops</router-link>
            <router-link to="/trade" @click="tools.close()">Trade analyzer</router-link>
          </div>
          <button v-if="showLoader" class="btn btn-secondary" @click="tools.close(); setupRequested = true">Choose offline games</button>
          <router-link to="/settings" class="btn btn-secondary" @click="tools.close()">Settings, backup &amp; transfer</router-link>
        </template>
      </div>
    </dialog>

    <!-- ── Main content ─────────────────────────────────────────────── -->
    <main class="main-content">
      <p v-if="temporary" role="status">Your workspace preference couldn’t be saved. It will reset on reload.</p>
      <router-view v-slot="{ Component, route }">
        <transition name="fade" :duration="300">
          <component :is="Component" :key="route?.fullPath" @create-portfolio="showNewPortfolioModal = true" />
        </transition>
      </router-view>
      <!-- Keep progress visible without covering chart dates or sell actions. -->
      <div class="catalog-progress" v-show="!isBoothRoute">
        <CardLoadIndicator ref="cardLoadIndicator" />
      </div>
      <div class="app-footer">
        <router-link to="/terms" class="app-footer-link">Terms &amp; Conditions</router-link>
        <span class="app-footer-dot">·</span>
        <a href="https://docs.rarebox.io" target="_blank" rel="noopener" class="app-footer-link">Docs</a>
        <span class="app-footer-dot">·</span>
        <a href="https://github.com/novaoc/rarebox" target="_blank" rel="noopener" class="app-footer-link">GitHub</a>
        <p class="app-footer-ip">
          Card images © their respective owners (The Pokémon Company, Wizards of the
          Coast, Konami, Disney, Bandai, Riot Games) — used for identification and
          personal collection tracking only. Rarebox is unaffiliated fan software.
        </p>
      </div>
    </main>

    <!-- Scan-to-add: camera → identify → prefilled add modal -->
    <ScanAddModal v-if="scanOpen" @close="scanOpen = false" />

    <!-- Shelf switcher: tap the Shelf tab while on a shelf to jump shelves -->
    <transition name="fade">
      <div v-if="shelfSwitcherOpen" class="switcher-overlay" @click.self="shelfSwitcherOpen = false">
        <div class="switcher-sheet">
          <span class="switcher-grab" aria-hidden="true"></span>
          <div class="switcher-title">Your shelves</div>
          <button
            v-for="p in store.portfolios"
            :key="p.id"
            class="switcher-row"
            :class="{ current: p.id === route.params.id }"
            @click="goShelf(p.id)"
          >
            <span class="switcher-dot" :style="{ background: p.color }"></span>
            <span class="switcher-name">{{ p.name }}</span>
            <span class="switcher-count">{{ p.items.length }} items</span>
          </button>
          <button class="btn btn-secondary switcher-new" @click="shelfSwitcherOpen = false; showNewPortfolioModal = true">+ New Shelf</button>
        </div>
      </div>
    </transition>

    <!-- New Portfolio Modal -->
    <transition name="fade">
      <div v-if="showNewPortfolioModal" class="modal-overlay" @click.self="showNewPortfolioModal = false">
        <div class="modal slide-up-enter-active">
          <div class="modal-header">
            <h3>New Shelf</h3>
            <button class="btn btn-ghost btn-icon" @click="showNewPortfolioModal = false" aria-label="Close modal">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label class="form-label">Name</label>
              <input v-model="newPortfolioName" class="input" placeholder="e.g. Base Set Collection" @keyup.enter="createPortfolio" />
            </div>
            <div class="form-group">
              <label class="form-label">Color</label>
              <div class="color-picker-row">
                <button
                  v-for="c in portfolioColors"
                  :key="c"
                  class="color-swatch"
                  :class="{ active: newPortfolioColor === c }"
                  :style="{ background: c }"
                  @click="newPortfolioColor = c"
                  :aria-label="'Select color ' + c"
                ></button>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-secondary" @click="showNewPortfolioModal = false">Cancel</button>
            <button class="btn btn-primary" :disabled="!newPortfolioName.trim()" @click="createPortfolio">Create</button>
          </div>
        </div>
      </div>
    </transition>

    <InstallPrompt v-if="!isWelcome" />
    <XFollowPrompt v-if="!isBoothRoute && !isWelcome && !showToday && route.name !== 'Portfolio'" />

    <!-- Tour videos (replayable via info icon; theme-matched) -->
    <transition name="fade">
      <div v-if="!online" class="offline-chip" role="status">
        <span class="offline-dot" aria-hidden="true"></span>
        Offline — your shelf still works. Live prices &amp; new searches need a connection.
      </div>
    </transition>

    <TourModal v-if="showSetsTour" :key="tourKey + theme" :src="`/videos/sets-tour-${theme}.mp4`" storage-key="rarebox_sets_tour_seen" />
    <TourModal v-if="showDecksTour" :key="tourKey + theme" :src="`/videos/decks-tour-${theme}.mp4`" storage-key="rarebox_deck_tour_seen" />
    <TourModal v-if="showTradeTour" :key="tourKey + theme" :src="`/videos/trade-tour-${theme}.mp4`" storage-key="rarebox_trade_tour_seen" />
    <TourModal v-if="showBoothTour" :key="tourKey + theme" :src="`/videos/booth-tour-${theme}.mp4`" storage-key="rarebox_booth_tour_seen" />

  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, onErrorCaptured } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePortfolioStore } from './stores/portfolio'
import { useWorkspace } from './composables/useWorkspace'
import { focusWelcomeSection } from './utils/welcomeSection.js'
import InstallPrompt from './components/InstallPrompt.vue'
import XFollowPrompt from './components/XFollowPrompt.vue'
import TourModal from './components/TourModal.vue'
import CardDatabaseLoader from './components/CardDatabaseLoader.vue'
import CardLoadIndicator from './components/CardLoadIndicator.vue'
import ScanAddModal from './components/ScanAddModal.vue'
import WorkspaceNavIcon from './components/icons/WorkspaceNavIcon.vue'
import { isCardDatabaseReady, buildSearchIndex, saveCardDatabaseReady, getTcgPrefs } from './services/tcg/cardCache.js'
import { preloadGames } from './services/tcg/cardPreloader.js'
import { applyTheme, setThemePref, getThemePref, resolvedTheme } from './utils/theme.js'

const store = usePortfolioStore()
const { choose, role, showToday, chosen, temporary, updateClock } = useWorkspace()
const route = useRoute()
const router = useRouter()

const isWelcome = computed(() => route.name === 'Dashboard' && !chosen.value &&
  store.portfolios.every(p => !p.items.length && !Object.keys(p.masterSets || {}).length))
const tools = ref(null)
const panel = ref('tools')
const scanOpen = ref(false)
const theme = ref(resolvedTheme())

const search = { label: 'Search', full: 'Search cards', icon: 'search', tab: 'search', to: '/search' }
const sets = { label: 'Sets', full: 'Explore Sets', icon: 'sets', tab: 'browse', to: '/sets' }
const add = { label: 'Add', full: 'Add to a shelf', icon: 'add', action: 'add' }
function trade(from) {
  return { label: 'Trade', icon: 'trade', tab: 'trade', to: { name: 'TradeAnalyzer', query: { from } } }
}
const navigation = computed(() => {
  if (role.value === 'vendor') return [
    { label: 'Booth', icon: 'booth', tab: 'booth', to: '/booth' }, search,
    { label: 'Stock', icon: 'stock', tab: 'shelf', action: 'shelf' }, trade('booth'), add
  ]
  if (showToday.value) return [
    { label: 'Wants', icon: 'wants', tab: 'show', to: '/show' }, search,
    { label: 'Scan QR', icon: 'qr', tab: 'booth', to: '/booth?scan=1' }, sets, trade('show')
  ]
  return [
    { label: 'Binder', icon: 'binder', tab: 'home', to: '/' }, search,
    add, sets, trade('binder')
  ]
})

function openMenu(name) {
  panel.value = name
  tools.value.showModal()
}
function runAction(name) {
  if (name === 'shelf') return onShelfTab()
  openMenu(name)
}
function addSealed() {
  tools.value.close()
  const id = store.activePortfolio?.id
  router.push(id ? { name: 'Portfolio', params: { id }, query: { add: 'sealed' } } : '/search?add=sealed')
}
function switchTo(next) {
  tools.value.close()
  choose(next)
  router.push(next === 'vendor' ? '/booth' : showToday.value ? '/show' : '/')
}

// Re-evaluate on entry/resume, never redirect someone out of an in-flight deal.
let timer
onMounted(() => {
  timer = setInterval(updateClock, 30000)
  document.addEventListener('visibilitychange', updateClock)
  window.addEventListener('pageshow', updateClock)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', updateClock)
  window.removeEventListener('pageshow', updateClock)
})

// Shelf tab: the LAST-VISITED shelf (or the first one). With no shelves the
// tab offers to create one instead of leading nowhere. Tapping the tab while
// already on a shelf opens the switcher sheet.
const shelfSwitcherOpen = ref(false)

function onShelfTab() {
  const id = store.activePortfolioId || store.portfolios[0]?.id
  if (!store.initialized) return
  if (!id) { showNewPortfolioModal.value = true; return }
  if (route.name === 'Portfolio') { shelfSwitcherOpen.value = true; return }
  router.push(`/shelf/${id}`)
}

function goShelf(id) {
  shelfSwitcherOpen.value = false
  router.push(`/shelf/${id}`)
}

// Visiting a shelf makes it the tab's target — no more snapping back to the
// default shelf every time the tab is pressed.
watch(() => [route.name, route.params.id], ([name, id]) => {
  if (name === 'Portfolio' && id && store.portfolios.some(p => p.id === id)) {
    if (store.activePortfolioId !== id) store.setActivePortfolio(id)
  }
})

function toggleTheme() {
  // explicit user toggle overrides 'system'
  const next = theme.value === 'dark' ? 'light' : 'dark'
  theme.value = setThemePref(next)
}
window.addEventListener('rarebox-theme', e => { theme.value = e.detail })
applyTheme()

// Offline awareness — shelf/decks work offline; live prices and new
// card searches don't, so say so instead of failing silently.
const online = ref(navigator.onLine)
window.addEventListener('online', () => { online.value = true })
window.addEventListener('offline', () => { online.value = false })
const cardLoadIndicator = ref(null)
// A public link must not silently subscribe a visitor to every card
// database. Setup is only offered after choosing Binder or asking for it.
const setupRequested = ref(false)
const showLoader = ref(!isCardDatabaseReady() && !getTcgPrefs())
// Booth pages stay popup-free: someone opening a shared booth (or hopping
// between scanned booths) shouldn't be asked to download card databases
const isBoothRoute = computed(() => route.path.startsWith('/booth'))
const showNewPortfolioModal = ref(false)
const newPortfolioName = ref('')
const newPortfolioColor = ref('#ffd23f')
const showSetsTour = ref(false)
const showDecksTour = ref(false)
const showTradeTour = ref(false)
const showBoothTour = ref(false)
const tourKey = ref(0)

watch(() => route.fullPath, () => {
  setupRequested.value = false
  if (tools.value?.open) tools.value.close()
  shelfSwitcherOpen.value = false
})

// Which tab is lit for the current route
const TAB_FOR_ROUTE = {
  Dashboard: 'home', Show: 'show', Portfolio: 'shelf',
  Search: 'search',
  Browse: 'browse', Sets: 'browse', TcgSets: 'browse',
  Decks: 'decks', MetaDecks: 'decks', DeckBuilder: 'decks',
  TradeLanding: 'trade', TradeAnalyzer: 'trade',
  Booth: 'booth', BoothEdit: 'booth', BoothDisplay: 'booth', BoothTable: 'booth',
  Settings: 'settings', Terms: 'terms', ShelfGuide: 'home',
}
function isTab(tab) {
  return TAB_FOR_ROUTE[route.name] === tab
}
function navCurrent(entry) {
  if (entry.tab && isTab(entry.tab)) {
    // Scan QR leads to a tool within Booth, rather than the whole section.
    if (entry.icon === 'qr' && route.query.scan !== '1') return undefined
    return 'page'
  }
  // The current shelf belongs to Binder even though Binder opens its overview.
  if (entry.tab === 'home' && isTab('shelf')) return 'location'
  return undefined
}

// Pages that have tour videos
const tourPages = {
  Browse: { storageKey: 'rarebox_sets_tour_seen', showRef: showSetsTour },
  Decks: { storageKey: 'rarebox_deck_tour_seen',  showRef: showDecksTour },
  TradeLanding:  { storageKey: 'rarebox_trade_tour_seen', showRef: showTradeTour },
  TradeAnalyzer: { storageKey: 'rarebox_trade_tour_seen', showRef: showTradeTour },
  Booth: { storageKey: 'rarebox_booth_tour_seen', showRef: showBoothTour },
}

// Tours remain available on request, not as a barrier to search, QR or setup.
const currentTour = computed(() => tourPages[route.name] || null)

function replayTour() {
  const tour = currentTour.value
  if (!tour) return
  try { localStorage.removeItem(tour.storageKey) } catch { /* session only */ }
  tourKey.value++
  tour.showRef.value = true
}

const portfolioColors = [
  '#ffd23f', '#ff6ba9', '#2fbf71', '#4f86f7',
  '#e4434f', '#9a6cf5', '#1ec8c8', '#f08a3c'
]

function createPortfolio() {
  if (!store.initialized || !newPortfolioName.value.trim()) return
  const p = store.createPortfolio(newPortfolioName.value.trim(), newPortfolioColor.value)
  newPortfolioName.value = ''
  showNewPortfolioModal.value = false
  router.push(`/portfolio/${p.id}`)
}

async function onLoaderReady() {
  setupRequested.value = false
  showLoader.value = false
  startBackgroundPreload()
}

function startBackgroundPreload() {
  if (route.name === 'SharedDeck') return
  const indicator = cardLoadIndicator.value
  const games = getTcgPrefs()
  if (!indicator || !games || games.length === 0) return
  indicator.start(games)
  preloadGames(games, ({ game, phase }) => {
    indicator.onProgress({ game, phase })
  }).then(async () => {
    await buildSearchIndex()
    saveCardDatabaseReady()
    indicator.finish()
  }).catch(() => indicator.finish())
}

const storageUnavailable = ref(false)
function retryStartup() {
  window.location.reload()
}

// A public deck may be the entire visit. Opening storage here would create
// a shelf and resume unrelated game downloads even for an invalid link.
let started = false
async function startWorkspace() {
  if (started || route.name === 'SharedDeck') return
  started = true
  try {
    await store.init()
  } catch (err) {
    console.error('Collection startup failed:', err)
    storageUnavailable.value = true
    return
  }
  store.autoSnapshot()

  if (!isCardDatabaseReady()) {
    if (getTcgPrefs()) {
      // TCGs already selected but preload didn't finish — resume silently
      startBackgroundPreload()
    }
    // First visit: loader shows (controlled by showLoader ref), preload starts on pick
    return
  }

  // Returning visitor: build search index from cached IDB data
  await buildSearchIndex()

  // Background preload slow TCGs if not yet cached
  startBackgroundPreload()
}
onMounted(startWorkspace)
watch(() => route.name, startWorkspace, { flush: 'post' })

// Catch any child component errors so the app doesn't silently break
onErrorCaptured((err, instance, info) => {
  console.error('[App] Error captured:', err, info)
  // Don't suppress — let the error propagate
  return false
})
</script>

<style scoped>
.storage-error {
  max-width: 36rem;
  margin: 10vh auto;
  padding: 1.5rem;
}
.storage-error p { margin: 1rem 0; }

.app-layout {
  /* The Binder filters and header share the same status-area-aware edge. */
  --app-safe-area-top: env(safe-area-inset-top, 0px);
  --app-header-height: calc(var(--header-height) + var(--app-safe-area-top));
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

/* ── Top bar ────────────────────────────────────────────────────────── */
.topbar {
  position: sticky;
  top: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 16px;
  /* installed PWAs draw under the phone status bar (iOS black-translucent,
     Android edge-to-edge) — pad the top bar clear of clock/battery */
  height: var(--app-header-height);
  padding: var(--app-safe-area-top) clamp(12px, 3vw, 28px) 0;
  background: var(--bg-primary);
  border-bottom: var(--bw) solid var(--ink);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  text-decoration: none;
  flex-shrink: 0;
}
.brand:hover { text-decoration: none; }
.brand-mark { display: inline-flex; transform: rotate(-4deg); transition: transform 0.15s; }
.brand:hover .brand-mark { transform: rotate(3deg); }
.brand-word {
  font-size: 19px;
  font-weight: 900;
  letter-spacing: -0.03em;
  color: var(--ink);
}

.brand-mark { --accent: var(--rb-yellow); --on-accent: var(--rb-black); }
.topbar { background: var(--bg-card); border-color: var(--border); }
.topbar-actions { display: flex; margin-inline-start: auto; align-items: center; gap: 4px; }
.landing-nav { display: flex; align-items: center; gap: clamp(12px, 2vw, 26px); margin-inline: auto; }
.landing-nav a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 720; white-space: nowrap; }
.landing-header .topbar-actions { gap: 8px; }
.landing-entry { white-space: nowrap; }
@media (min-width: 850px) {
  .topbar.landing-header { padding-inline: max(28px, calc((100% - 1216px) / 2)); }
}
@media (max-width: 849px) {
  .landing-nav, .landing-entry { display: none; }
}

.workspace-trigger { min-height: 44px; padding-inline: 12px; }
.rail-nav { display: flex; align-items: center; gap: 3px; }
.rail-item {
  --nav-hue: var(--rail);
  display: flex; justify-content: center; align-items: center; gap: 6px;
  min-width: 0; min-height: 44px; padding: 5px clamp(5px, .9vw, 12px);
  color: var(--text-secondary); border: 1px solid transparent; background: none; cursor: pointer;
  border-radius: 11px; font-weight: 740; font-size: 14px; line-height: 1.12;
  white-space: nowrap; text-decoration: none;
}
.rail-glyph {
  display: grid; place-items: center; flex: none; width: 27px; height: 26px;
  color: var(--ink);
  color: color-mix(in srgb, var(--ink) 75%, var(--nav-hue));
}
.rail-item:is([data-icon="sets"], [data-icon="wants"]) { --nav-hue: #ab70b7; }
.rail-item:is([data-icon="search"], [data-icon="stock"], [data-icon="qr"]) { --nav-hue: #5f91cf; }
.rail-item[data-icon="trade"] { --nav-hue: #c68b58; }
.rail-item[data-icon="add"] { color: var(--ink); }
.rail-item[data-icon="add"] .rail-glyph { color: var(--rail); }
.rail-item:hover { background: var(--bg-hover); color: var(--ink); text-decoration: none; }
.rail-item.active { background: var(--accent-dim); border-color: var(--rail); color: var(--ink); font-weight: 830; }
.rail-item:focus-visible { outline-offset: -3px; border-radius: 11px; }
@media (forced-colors: active) {
  .rail-item.active { border-color: Highlight; }
}
.rail-dialog {
  position: fixed; width: min(490px, 100% - 24px); max-height: 88dvh; margin: auto;
  border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--bg-card);
  color: var(--ink); overscroll-behavior: contain;
}
.rail-dialog::backdrop { background: var(--scrim); }
.dialog-body { display: grid; gap: 12px; padding: clamp(13px, 4vw, 22px); }
.rail-links { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 6px; }
.rail-links > * {
  display: flex; align-items: center; min-height: 46px; padding: 10px 12px;
  border-radius: 10px; background: var(--bg-secondary); border: 1px solid transparent;
  font-weight: 690; color: var(--ink); cursor: pointer; text-align: start;
}
.rail-links > :hover { border-color: var(--rail); }
.rail-links.roles > [aria-pressed=true] { background: var(--rail); color: var(--rail-text); }

/* ── Offline chip ───────────────────────────────────────────────────── */
.offline-chip {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom) + 12px);
  z-index: 300;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100vw - 32px);
  padding: 9px 16px;
  background: var(--ink);
  color: var(--bg-primary);
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
}
.offline-dot {
  width: 9px; height: 9px;
  border-radius: 50%;
  background: var(--danger);
  flex-shrink: 0;
}
/* ── Main content ───────────────────────────────────────────────────── */
.main-content {
  flex: 1;
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
  padding: clamp(14px, 2.5vw, 28px);
  /* room for the bottom tab bar + iOS safe area */
  padding-bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom, 0px) + 24px);
}

.catalog-progress :deep(.load-pill) {
  position: relative; inset: auto; margin: 18px auto 0; width: min(100%, 360px); max-width: none;
  border-color: var(--border); background: var(--bg-card); padding-right: 48px; z-index: 0;
}
.catalog-progress :deep(.pill-dismiss-btn) { top: 0; right: 0; width: 44px; height: 44px; border: none; }
.app-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 28px 0 8px;
  font-size: 12px;
  color: var(--text-muted);
}
.app-footer-link { color: var(--text-muted); }
.app-footer-link:hover { color: var(--ink); }
.app-footer-dot { opacity: 0.5; }
.app-footer-ip {
  flex-basis: 100%;
  margin: 6px auto 0;
  max-width: 560px;
  padding: 0 16px;
  text-align: center;
  font-size: 10.5px;
  line-height: 1.5;
  opacity: 0.75;
}

/* ── Shelf switcher sheet ───────────────────────────────────────────── */
.switcher-overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(20, 20, 20, 0.45);
  display: flex;
  align-items: flex-end;
}
.switcher-sheet {
  width: 100%;
  max-height: 70vh;
  overflow-y: auto;
  background: var(--bg-primary);
  border-top: var(--bw) solid var(--ink);
  border-radius: 20px 20px 0 0;
  padding: 10px 16px calc(16px + var(--tabbar-height) + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.switcher-grab { width: 44px; height: 4px; border-radius: 999px; background: var(--ink); margin: 2px auto 6px; }
.switcher-title { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-secondary); }
.switcher-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 10px 14px;
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  box-shadow: var(--shadow-pressed);
  font-size: 14px;
  font-weight: 800;
  color: var(--ink);
  cursor: pointer;
  text-align: left;
}
.switcher-row:active { box-shadow: none; transform: translate(1px, 1px); }
.switcher-row.current { background: var(--accent); color: var(--on-accent); }
.switcher-dot { width: 12px; height: 12px; border-radius: 50%; border: 1.5px solid var(--ink); flex-shrink: 0; }
.switcher-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.switcher-count { font-size: 12px; font-weight: 700; opacity: 0.7; flex-shrink: 0; }
.switcher-new { margin-top: 4px; }

/* ── Color swatches (new portfolio modal) ───────────────────────────── */
.color-picker-row { display: flex; gap: 10px; flex-wrap: wrap; }
.color-swatch {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: var(--bw) solid var(--ink);
  cursor: pointer;
  transition: transform 0.12s;
}
.color-swatch:hover { transform: scale(1.1); }
.color-swatch.active {
  box-shadow: var(--shadow-xs);
  transform: scale(1.12);
}

@media (min-width: 850px) {
  .offline-chip { bottom: 20px; }
  .main-content { padding-bottom: 28px; }
}
@media (max-width: 849px) {
  .rail-nav {
    position: fixed; left: 0; right: 0; bottom: 0; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));
    height: calc(var(--tabbar-height) + env(safe-area-inset-bottom, 0px)); gap: 2px;
    align-items: stretch; padding-block: 5px calc(5px + env(safe-area-inset-bottom, 0px));
    padding-left: max(5px, env(safe-area-inset-left, 0px));
    padding-right: max(5px, env(safe-area-inset-right, 0px));
    background: var(--bg-card); border-top: 1px solid var(--border);
  }
  .rail-item { flex-direction: column; gap: 2px; padding: 2px 0; font-size: 11px; }
  .rail-glyph { width: 26px; height: 25px; }
}
@media (max-width: 355px) {
  .topbar { gap: 4px; }
  .brand-word { display: none; }
}
</style>
