<template>
  <div class="settings-view">
    <h2 class="settings-title">Settings</h2>

    <!-- UI Preferences -->
    <div class="settings-section card mb-4">
      <h3 class="settings-section-title">Interface</h3>
      <p class="settings-desc">Customize your dashboard experience.</p>

      <div class="settings-item">
        <div>
          <div class="settings-item-label">Hide Loading Progress</div>
          <div class="settings-item-sub">Hide the card database download indicator in the bottom right.</div>
        </div>
        <div class="toggle-wrapper">
          <input 
            type="checkbox" 
            id="hide-loader-toggle"
            v-model="hideLoader" 
            @change="saveUiPrefs" 
            class="toggle-input"
          />
          <label for="hide-loader-toggle" class="toggle-label"></label>
        </div>
      </div>
    </div>

    <!-- Data & Privacy -->
    <div class="settings-section card mb-4">
      <h3 class="settings-section-title">Data & Privacy</h3>
      <p class="settings-desc">All data is stored locally in your browser. Nothing is sent to any server — no accounts, no cookies, no analytics. Once loaded, the app even works offline.</p>

      <div class="settings-item">
        <div>
          <div class="settings-item-label">Storage Used</div>
          <div class="settings-item-sub">Shelves, items, and price cache</div>
        </div>
        <div class="settings-item-value">{{ storageUsed }}</div>
      </div>

      <div class="settings-item">
        <div>
          <div class="settings-item-label">Price History Cache</div>
          <div class="settings-item-sub">{{ cacheCount }} cached price histories</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="clearPriceCache">Clear Cache</button>
      </div>

      <hr class="divider" />

      <div class="settings-item danger-zone">
        <div>
          <div class="settings-item-label" style="color:var(--danger)">Reset All Data</div>
          <div class="settings-item-sub">Delete all shelves, items, and cached data. This cannot be undone.</div>
        </div>
        <button class="btn btn-danger btn-sm" @click="confirmReset = true">Reset Everything</button>
      </div>
    </div>

    <!-- Card Database -->
    <div class="settings-section card mb-4">
      <h3 class="settings-section-title">Card Database</h3>
      <p class="settings-desc">All TCG card data is cached locally for instant search. Refresh to update prices.</p>

      <template v-for="(count, game) in cardCounts" :key="game">
        <div v-if="game !== 'total'" class="settings-item">
          <div>
            <div class="settings-item-label">{{ gameLabels[game] || game }}</div>
            <div class="settings-item-sub">{{ count.toLocaleString() }} cards cached</div>
          </div>
        </div>
      </template>

      <div class="settings-item" v-if="cardCounts.total">
        <div>
          <div class="settings-item-label" style="font-weight:600">Total</div>
          <div class="settings-item-sub">{{ cardCounts.total.toLocaleString() }} cards</div>
        </div>
        <button class="btn btn-primary btn-sm" @click="refreshCardDb" :disabled="refreshing">
          {{ refreshing ? 'Refreshing…' : 'Refresh Prices' }}
        </button>
      </div>

      <div v-if="refreshStatus" class="settings-item">
        <div class="settings-item-sub" :style="{ color: refreshError ? 'var(--danger)' : 'var(--success)' }">
          {{ refreshStatus }}
        </div>
      </div>
    </div>

    <!-- Price Data Sources -->
    <div class="settings-section card mb-4">
      <h3 class="settings-section-title">Price Data Sources</h3>
      <p class="settings-desc">All price data is fetched directly in your browser — from each game's public API, or from price files Rarebox pre-builds daily and ships as static assets. No API keys or accounts required; only the optional UK prices need a key.</p>

      <div class="settings-item">
        <div>
          <div class="settings-item-label">Card Prices</div>
          <div class="settings-item-sub">Market guides from Rarebox’s daily data builds and public game APIs</div>
        </div>
        <span class="badge badge-success">Active</span>
      </div>
      <div class="settings-item">
        <div>
          <div class="settings-item-label">Riftbound &amp; Japanese Pokémon</div>
          <div class="settings-item-sub">TCGplayer market prices, refreshed daily and served as static files</div>
        </div>
        <span class="badge badge-success">Active</span>
      </div>
      <div class="settings-item">
        <div>
          <div class="settings-item-label">Price History</div>
          <div class="settings-item-sub">TCGPlayer historical data via tcgdex (Nov 2022+)</div>
        </div>
        <span class="badge badge-success">Active</span>
      </div>
      <div class="settings-item">
        <div>
          <div class="settings-item-label">Sealed & Graded Prices</div>
          <div class="settings-item-sub">PriceCharting — fetched directly from your browser</div>
        </div>
        <span class="badge badge-success">Active</span>
      </div>
      <form id="uk-prices" class="settings-item settings-item-col" @submit.prevent="saveUkKey">
        <div class="settings-item-header">
          <div>
            <label for="uk-key" class="settings-item-label">UK Prices (optional)</label>
            <div class="settings-item-sub">
              Shows what raw Pokémon cards sell for in the UK, in pounds, when you open a card. Needs your own free
              <a :href="UK_KEY_HELP_URL" target="_blank" rel="noopener noreferrer">WhatTrack API key</a>.
              Opening a card then sends its set, number, name and language to WhatTrack, and nothing else from your
              collection. Shelf values stay in dollars. The key stays in this browser and is not part of backups.
            </div>
          </div>
          <span class="badge" :class="{ 'badge-success': ukKeySaved }">{{ ukKeySaved ? 'Active' : 'Off' }}</span>
        </div>
        <div class="uk-key-row">
          <input id="uk-key" v-model="ukKey" type="password" class="input" autocomplete="off" spellcheck="false"
            :placeholder="ukKeySaved ? 'A key is saved' : 'API key'" aria-describedby="uk-key-status" />
          <button type="submit" class="btn btn-secondary" :disabled="ukBusy || !ukKey.trim()">{{ ukBusy ? 'Checking…' : 'Check & save' }}</button>
          <button v-if="ukKeySaved" type="button" class="btn btn-ghost" :disabled="ukBusy" @click="removeUkKey">Remove key</button>
        </div>
        <div id="uk-key-status" role="status" class="settings-item-sub" :style="{ color: ukError ? 'var(--danger)' : undefined }">{{ ukStatus }}</div>
      </form>
    </div>

    <!-- Export -->
    <div class="settings-section card mb-4">
      <h3 class="settings-section-title">Export</h3>
      <p class="settings-desc">Export your shelf data to Excel for further analysis.</p>

      <div v-for="portfolio in store.portfolios" :key="portfolio.id" class="settings-item">
        <div class="flex items-center gap-2">
          <span class="portfolio-dot" :style="{ background: portfolio.color }"></span>
          <div>
            <div class="settings-item-label">{{ portfolio.name }}</div>
            <div class="settings-item-sub">{{ portfolio.items.length }} items</div>
          </div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="exportOne(portfolio)">↓ Export</button>
      </div>

      <hr class="divider" v-if="store.portfolios.length > 1" />

      <div v-if="store.portfolios.length > 1" class="settings-item">
        <div>
          <div class="settings-item-label">All Shelves</div>
          <div class="settings-item-sub">Export all shelves to a single Excel file</div>
        </div>
        <button class="btn btn-primary btn-sm" @click="exportAll">↓ Export All</button>
      </div>
    </div>

    <!-- Backup & Restore -->
    <div id="backup" class="settings-section card mb-4">
      <h3 class="settings-section-title">Backup & Restore</h3>
      <p class="settings-desc">Download your entire collection as a JSON file. Restore it anytime on any device.</p>

      <div class="settings-item">
        <div>
          <div class="settings-item-label">Transfer to Device</div>
          <div class="settings-item-sub">Send your collection to another device by QR or copied text</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="showLocalSync = true">↑↓ Transfer</button>
      </div>

      <div class="settings-item">
        <div>
          <div class="settings-item-label">Export Backup</div>
          <div class="settings-item-sub">Download all shelves, settings, and price snapshots</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="doExportBackup">↓ Download</button>
      </div>

      <div class="settings-item">
        <div>
          <div class="settings-item-label">Import Backup</div>
          <div class="settings-item-sub">Restore from a previously exported backup file</div>
        </div>
        <label class="btn btn-secondary btn-sm backup-import-btn">
          ↑ Import
          <input type="file" accept=".json" @change="handleImport" hidden />
        </label>
      </div>

      <div v-if="restoreWarning" class="settings-item" style="border-bottom:none">
        <div class="import-result warning" role="alert">{{ restoreWarning }}</div>
      </div>
      <div v-if="importResult" class="settings-item" style="border-bottom:none">
        <div class="import-result" :class="importResult.error ? 'error' : 'success'" :role="importResult.error ? 'alert' : 'status'">
          {{ importResult.error || `Restored ${importResult.portfolios} ${importResult.portfolios === 1 ? 'shelf' : 'shelves'}, ${importResult.snapshots} snapshot(s)` }}
        </div>
      </div>
    </div>

    <!-- Appearance -->
    <div class="settings-section card mb-4">
      <h3 class="settings-section-title">Appearance</h3>
      <p class="settings-desc">Rarebox follows your device by default. Choose Light or Dark to override it.</p>
      <div class="flex gap-2" style="flex-wrap:wrap" role="group" aria-label="Theme">
        <button v-for="opt in themeOptions" :key="opt.value" type="button"
          class="btn btn-sm" :class="themePref === opt.value ? 'btn-primary' : 'btn-secondary'"
          :aria-pressed="themePref === opt.value" @click="setThemePref(opt.value)">{{ opt.label }}</button>
      </div>
    </div>

    <!-- Spreadsheet imports are additive; JSON restore remains separate. -->
    <section id="import" class="settings-section card mb-4" aria-labelledby="spreadsheet-heading">
      <h3 id="spreadsheet-heading" class="settings-section-title">Import a collection</h3>
      <p class="settings-desc">Use an Excel workbook (.xlsx or .xls) or a CSV portfolio export. Your file stays on this device.</p>
      <p class="settings-desc">Making your own spreadsheet? Use at least <strong>Name</strong> and <strong>Game</strong>. Add <strong>Shelf</strong> for separate groups and <strong>Type</strong> for sealed or graded holdings.</p>
      <div class="spreadsheet-actions">
        <input ref="spreadsheetInput" type="file" accept=".xlsx,.xls,.csv" @change="previewSpreadsheet" hidden />
        <button type="button" class="btn btn-primary btn-sm" :disabled="!!spreadsheetBusy" @click="spreadsheetInput?.click()">Choose a file</button>
        <button type="button" class="btn btn-secondary btn-sm" @click="getSpreadsheetTemplate">Download template (.xlsx)</button>
      </div>
      <p v-if="spreadsheetBusy" role="status" class="settings-desc">{{ spreadsheetBusy }}</p>
      <p v-if="spreadsheetError" role="alert" class="import-result error">{{ spreadsheetError }}</p>
      <div v-if="spreadsheetReview" class="spreadsheet-preview">
        <h4 class="settings-section-title">Review import</h4>
        <p>{{ spreadsheetReview.kind === 'Rarebox workbook' ? 'Excel workbook' : spreadsheetReview.kind }}<template v-if="spreadsheetReview.source"> · {{ spreadsheetReview.source }} sheet</template> · {{ spreadsheetReview.count }} holdings</p>
        <ul class="spreadsheet-shelves">
          <li v-for="p in spreadsheetReview.portfolios" :key="p.id"><strong>{{ p.name }}</strong> · {{ p.items.length }} holdings</li>
        </ul>
        <p v-if="spreadsheetReview.skipped">{{ spreadsheetReview.skipped }} {{ spreadsheetReview.skipped === 1 ? 'row' : 'rows' }} will be skipped.</p>
        <ul v-if="spreadsheetReview.issues.length" class="spreadsheet-shelves">
          <li v-for="issue in spreadsheetReview.issues" :key="issue">{{ issue }}</li>
        </ul>
        <p>Creates new shelves. Your existing shelves won’t change.</p>
        <div class="spreadsheet-actions">
          <button type="button" class="btn btn-primary btn-sm" :disabled="!!spreadsheetBusy" @click="finishSpreadsheet">Import shelves</button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!!spreadsheetBusy" @click="spreadsheetReview = null">Cancel</button>
        </div>
      </div>
      <p v-if="spreadsheetResult" role="status" class="import-result success">{{ spreadsheetResult }}</p>
      <router-link v-if="importedShelf" class="btn btn-secondary btn-sm" :to="{ name: 'Portfolio', params: { id: importedShelf } }">Open imported shelf</router-link>
    </section>

    <!-- Price Alerts -->
    <div id="alerts" class="settings-section card mb-4">
      <h3 class="settings-section-title">Price Alerts</h3>
      <p class="settings-desc">Get notified when a card's price crosses your threshold. Alerts are checked when prices refresh.</p>

      <div v-if="allAlerts.length === 0" class="settings-item" style="border-bottom:none">
        <div class="text-muted" style="font-size:13px">No alerts set. View a card and click "Set Price Alert" to create one.</div>
      </div>

      <div v-for="alert in allAlerts" :key="alert.id" class="settings-item">
        <div>
          <div class="settings-item-label">{{ alert.cardName }}</div>
          <div class="settings-item-sub">
            {{ alert.condition === 'above' ? '↑ Above' : '↓ Below' }} ${{ alert.threshold.toFixed(2) }}
            <span v-if="alert.triggered" class="text-success"> · Triggered</span>
          </div>
        </div>
        <button class="btn btn-ghost btn-icon btn-sm" @click="removeAlertById(alert.id)" style="color:var(--danger)">✕</button>
      </div>

      <div v-if="allAlerts.length > 0" class="settings-item" style="border-bottom:none; gap:12px">
        <button v-if="triggeredCount > 0" class="btn btn-secondary btn-sm" @click="doClearTriggered">Clear {{ triggeredCount }} triggered</button>
        <button class="btn btn-ghost btn-sm" @click="doClearAllAlerts" style="color:var(--danger)">Clear All Alerts</button>
      </div>
    </div>

    <!-- About -->
    <div class="settings-section card">
      <h3 class="settings-section-title">About</h3>
      <div v-if="canShare" class="settings-item">
        <div>
          <div class="settings-item-label">Share Rarebox</div>
          <div class="settings-item-sub">Send a friend the free, no-account tracker</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="shareRarebox">Share</button>
      </div>
      <div class="about-grid">
        <div class="about-item">
          <div class="about-label">Version</div>
          <div class="about-val">v{{ appVersion }}</div>
        </div>
        <div class="about-item">
          <div class="about-label">Games</div>
          <div class="about-val">Pokémon · MTG · Yu-Gi-Oh! · Lorcana · One Piece · Riftbound</div>
        </div>
        <div class="about-item">
          <div class="about-label">Scanner</div>
          <div class="about-val">On-device image matching</div>
        </div>
        <div class="about-item">
          <div class="about-label">Sealed / Graded</div>
          <div class="about-val">PriceCharting</div>
        </div>
      </div>

      <div class="settings-notes mt-3">
        <div class="note">
          <span><RbIcon name="chart" :size="20" /></span>
          <p>Market guides also come from public databases — <strong>Scryfall</strong> (Magic), <strong>YGOPRODeck</strong> (Yu-Gi-Oh!), <strong>Lorcast</strong> (Lorcana), and <strong>optcgapi</strong> (One Piece). <strong>English and Japanese Pokémon</strong> and <strong>Riftbound</strong> prices are TCGplayer market data, pre-built daily by Rarebox's automated refresh and served as static files. <strong>PriceCharting</strong> covers sealed &amp; graded. Price history for every game comes from the <strong>rarebox-price-history</strong> dataset — TCGplayer market data archived daily (via tcgcsv) since Feb 2024, with EN Pokémon reaching back to Nov 2022 via tcgdex's frozen archive.</p>
        </div>
        <div class="note">
          <span><RbIcon name="antenna" :size="20" /></span>
          <p>Rarebox works <strong>fully offline</strong> once loaded — shelves, decks, search and browse all run from your device. Only price refreshes and new card lookups need a connection.</p>
        </div>
        <div class="note">
          <span><RbIcon name="lock" :size="20" /></span>
          <p><strong>No analytics, no accounts, no cookies.</strong> Your collection never leaves this device unless you export it yourself.</p>
        </div>
      </div>
    </div>

    <!-- Reset Confirm Modal -->
    <transition name="fade">
      <div v-if="confirmReset" class="modal-overlay" @click.self="confirmReset = false">
        <div class="modal" style="max-width:420px">
          <div class="modal-header">
            <h3>⚠️ Reset All Data</h3>
            <button class="btn btn-ghost btn-icon" @click="confirmReset = false">✕</button>
          </div>
          <div class="modal-body">
            <p class="text-secondary mb-3">This will permanently delete:</p>
            <ul class="reset-list">
              <li>All {{ store.portfolios.length }} {{ store.portfolios.length !== 1 ? 'shelves' : 'shelf' }}</li>
              <li>All {{ totalItems }} item{{ totalItems !== 1 ? 's' : '' }} across all shelves</li>
              <li>All cached price data</li>
            </ul>
            <p class="text-danger mt-3" style="font-size:13px;font-weight:600">This cannot be undone.</p>
            <div class="form-group mt-3">
              <label class="form-label">Type "RESET" to confirm</label>
              <input v-model="resetConfirmText" class="input" placeholder="RESET" />
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-secondary" @click="confirmReset = false">Cancel</button>
            <button class="btn btn-danger" :disabled="resetConfirmText !== 'RESET'" @click="doReset">Reset Everything</button>
          </div>
        </div>
      </div>
    </transition>
  </div>

  <LocalSyncModal v-if="showLocalSync" @close="showLocalSync = false" />

</template>

<script setup>
import RbIcon from '../components/icons/RbIcon.vue'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { usePortfolioStore } from '../stores/portfolio'
import { exportPortfolioToExcel, exportAllPortfolios } from '../utils/excel'
import { exportBackup, validateBackup, importBackup, restoreSkippedWarning, RESTORE_STORAGE_ERROR } from '../utils/backup'
import { getActiveAlerts, getTriggeredAlerts, removeAlert, clearTriggeredAlerts, clearAllAlerts } from '../utils/alerts'
import LocalSyncModal from '../components/LocalSyncModal.vue'
import { getCardCounts, clearCardCache, saveCardDatabaseReady, buildSearchIndex } from '../services/tcg/cardCache'
import { useTradeStore } from '../stores/trade'
import { getThemePref, setThemePref } from '../utils/theme'
import { saveTradeState } from '../db'
import { refreshAll } from '../services/tcg/cardPreloader'
import { getUkPriceKey, removeUkPriceKey, saveUkPriceKey, UK_KEY_HELP_URL } from '../services/ukPrices.js'
const store = usePortfolioStore()

const confirmReset = ref(false)
const resetConfirmText = ref('')
const showLocalSync = ref(false)
const appVersion = __APP_VERSION__ // injected by Vite from package.json

function loadHideLoader() {
  try { return localStorage.getItem('hide_load_indicator') === 'true' } catch { return false }
}

const hideLoader = ref(loadHideLoader())
const themeOptions = [
  { value: 'system', label: 'Use device setting' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]
const themePref = ref(getThemePref())
function syncThemePref() { themePref.value = getThemePref() }
onMounted(() => window.addEventListener('rarebox-theme', syncThemePref))
onUnmounted(() => window.removeEventListener('rarebox-theme', syncThemePref))

// Alert state — alerts live in plain localStorage (no reactivity), so a
// version ref is bumped after every mutation to force the computeds to
// re-read; without it the ✕ / Clear buttons appear dead.
const alertsVersion = ref(0)
const allAlerts = computed(() => {
  alertsVersion.value
  const active = getActiveAlerts()
  const triggered = getTriggeredAlerts()
  return [...triggered, ...active]
})
const triggeredCount = computed(() => (alertsVersion.value, getTriggeredAlerts().length))

function removeAlertById(id) { removeAlert(id); alertsVersion.value++ }
function doClearTriggered() { clearTriggeredAlerts(); alertsVersion.value++ }
function doClearAllAlerts() {
  if (confirm('Are you sure you want to delete all price alerts?')) {
    clearAllAlerts()
    alertsVersion.value++
  }
}

// Relocated from the old More sheet (the sheet is gone)
const canShare = ref(!!navigator.share)
function shareRarebox() {
  navigator.share({
    title: 'Rarebox — TCG Collection Tracker',
    text: 'Track your TCG collection with Rarebox — offline-first, privacy-first, no account needed.',
    url: 'https://rarebox.io'
  }).catch(() => {})
}

function saveUiPrefs() {
  try { localStorage.setItem('hide_load_indicator', hideLoader.value.toString()) } catch { return }
  // Dispatch storage event manually for the current tab
  window.dispatchEvent(new Event('storage'))
}

// Optional UK prices: the collector's own WhatTrack key
const UK_KEY_ERRORS = {
  invalid_key: 'WhatTrack does not accept this key. Nothing was saved.',
  limit_reached: 'WhatTrack’s request limit is reached. Try again later.',
  unavailable: 'WhatTrack could not be reached. Nothing was saved.',
}
const ukKey = ref('')
const ukKeySaved = ref(!!getUkPriceKey())
const ukBusy = ref(false)
const ukStatus = ref('')
const ukError = ref(false)

async function saveUkKey() {
  ukBusy.value = true
  ukStatus.value = ''
  ukError.value = false
  try {
    await saveUkPriceKey(ukKey.value)
    ukKey.value = ''
    ukKeySaved.value = true
    ukStatus.value = 'Saved. Open a Pokémon card to see its UK prices.'
  } catch (e) {
    ukError.value = true
    ukStatus.value = UK_KEY_ERRORS[e.reason] || 'The key could not be saved. Check device storage and try again.'
  } finally {
    ukBusy.value = false
  }
}

async function removeUkKey() {
  await removeUkPriceKey()
  ukKeySaved.value = false
  ukError.value = false
  ukStatus.value = 'Key removed. UK prices are off.'
}

// Card database state
const cardCounts = ref({})
const refreshing = ref(false)
const refreshStatus = ref('')
const refreshError = ref(false)
const gameLabels = {
  pokemon: 'Pokémon',
  mtg: 'Magic: The Gathering',
  lorcana: 'Disney Lorcana',
  'one-piece': 'One Piece',
  riftbound: 'Riftbound',
  yugioh: 'Yu-Gi-Oh!',
}

async function loadCardCounts() {
  cardCounts.value = await getCardCounts()
}

async function refreshCardDb() {
  refreshing.value = true
  refreshStatus.value = 'Refreshing all TCGs…'
  refreshError.value = false
  try {
    const counts = await refreshAll()
    await buildSearchIndex()
    cardCounts.value = await getCardCounts()
    refreshStatus.value = `Updated! ${counts.total || 0} cards refreshed.`
  } catch (err) {
    refreshStatus.value = `Refresh failed: ${err.message}`
    refreshError.value = true
  } finally {
    refreshing.value = false
  }
}

onMounted(() => {
  loadCardCounts()
  calcStorage()
})

const totalItems = computed(() => store.portfolios.reduce((s, p) => s + p.items.length, 0))

const cacheCount = computed(() => {
  try { return Object.keys(localStorage).filter(k => k.startsWith('ph_cache_')).length } catch { return 0 }
})

const storageUsed = ref('Calculating…')

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

async function calcStorage() {
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate()
      if (est.usage) {
        storageUsed.value = formatBytes(est.usage)
        return
      }
    }
  } catch {}

  // Fallback: localStorage + estimated IndexedDB card size
  let bytes = 0
  try {
    for (const key of Object.keys(localStorage)) {
      bytes += (localStorage.getItem(key) || '').length * 2
    }
  } catch { /* blocked browser storage */ }
  const counts = cardCounts.value?.total
  if (counts) bytes += counts * 400
  storageUsed.value = formatBytes(bytes)
}

function clearPriceCache() {
  const keys = Object.keys(localStorage).filter(k => k.startsWith('ph_cache_'))
  keys.forEach(k => localStorage.removeItem(k))
}

async function doReset() {
  await store.resetAll()
  await clearCardCache()
  // Reset Everything means everything — trade analyzer + decks included.
  // Write the empty trade state directly (the store's persist is debounced
  // and would lose the race against the reload below).
  try { useTradeStore().resetTrade() } catch {}
  try {
    await saveTradeState({ sideA: { items: [], totalValue: 0 }, sideB: { items: [], totalValue: 0 } })
  } catch {}
  try { localStorage.removeItem('rarebox_decks') } catch {}
  try { localStorage.removeItem('rarebox_booths') } catch {}
  try { localStorage.removeItem('rarebox_saved_shops') } catch {}
  confirmReset.value = false
  resetConfirmText.value = ''
  // Full reload so every in-memory store re-initializes from wiped storage
  window.location.href = '/'
}

function exportOne(portfolio) {
  exportPortfolioToExcel(portfolio)
}

function exportAll() {
  exportAllPortfolios(store.portfolios)
}

const importResult = ref(null)
const restoreWarning = ref(restoreSkippedWarning(window.location.search))
const spreadsheetInput = ref(null)
const spreadsheetBusy = ref('')
const spreadsheetReview = ref(null)
const spreadsheetError = ref('')
const spreadsheetResult = ref('')
const importedShelf = ref(null)

async function doExportBackup() {
  importResult.value = null
  try {
    if (await store.persistNow() === false) throw new Error('collection save unavailable')
    await exportBackup()
  } catch {
    importResult.value = { error: 'Couldn’t download your backup. Check device storage and try again.' }
  }
}

async function handleImport(e) {
  const file = e.target.files?.[0]
  if (!file) return
  importResult.value = null
  restoreWarning.value = ''
  const reader = new FileReader()
  reader.onload = async () => {
    let data
    try {
      data = JSON.parse(reader.result)
      const error = validateBackup(data)
      if (error) {
        importResult.value = { error }
        return
      }
    } catch {
      importResult.value = { error: 'Invalid JSON file' }
      return
    }
    if (!confirm("Replace this device’s collection and apply the other data included in this backup? Save a backup first if you want to keep the current data.")) return
    try {
      importResult.value = await importBackup(data)
    } catch {
      importResult.value = { error: RESTORE_STORAGE_ERROR }
    }
  }
  reader.readAsText(file)
  e.target.value = ''
}

async function previewSpreadsheet(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file || spreadsheetBusy.value) return
  spreadsheetReview.value = null
  spreadsheetError.value = ''
  spreadsheetResult.value = ''
  importedShelf.value = null
  spreadsheetBusy.value = 'Reading spreadsheet…'
  try {
    const { parseCollectionFile } = await import('../utils/collectionSpreadsheet.js')
    spreadsheetReview.value = await parseCollectionFile(file)
  } catch (err) {
    spreadsheetError.value = err.message || 'Could not read the spreadsheet.'
  } finally {
    spreadsheetBusy.value = ''
  }
}

async function finishSpreadsheet() {
  if (!spreadsheetReview.value || spreadsheetBusy.value) return
  const { portfolios, count } = spreadsheetReview.value
  spreadsheetBusy.value = 'Saving shelves on this device…'
  spreadsheetError.value = ''
  try {
    await store.importAll(portfolios)
    spreadsheetReview.value = null
    importedShelf.value = portfolios[0].id
    spreadsheetResult.value = `Imported ${count} holdings into ${portfolios.length} ${portfolios.length === 1 ? 'shelf' : 'shelves'}.`
  } catch {
    spreadsheetError.value = 'Couldn’t save the import. Your existing shelves have not changed. Try again when storage is available.'
  } finally {
    spreadsheetBusy.value = ''
  }
}

async function getSpreadsheetTemplate() {
  try {
    const { downloadSpreadsheetTemplate } = await import('../utils/collectionSpreadsheet.js')
    downloadSpreadsheetTemplate()
  } catch {
    spreadsheetError.value = 'Could not download the template.'
  }
}
</script>

<style scoped>
.settings-view { max-width: 720px; margin: 0 auto; }
.settings-title { font-size: 22px; font-weight: 700; margin-bottom: 24px; }
.settings-section { }
.settings-section-title { font-size: 15px; font-weight: 700; margin-bottom: 6px; }
.settings-desc { font-size: 13px; color: var(--text-secondary); margin-bottom: 16px; }

.settings-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 0;
  border-bottom: 1px solid var(--border-subtle);
  gap: 12px;
}
.settings-item:last-child { border-bottom: none; }
.settings-item-label { font-size: 14px; font-weight: 500; }
.settings-item-sub { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
.settings-item-value { font-size: 13px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }

/* Toggle Switch Styles */
.toggle-wrapper {
  position: relative;
  width: 44px;
  height: 24px;
}
.toggle-input {
  opacity: 0;
  width: 0;
  height: 0;
}
.toggle-label {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--bg-primary);
  border: var(--bw) solid var(--ink);
  transition: .25s;
  border-radius: 24px;
}
.toggle-label:before {
  position: absolute;
  content: "";
  height: 14px;
  width: 14px;
  left: 2px;
  bottom: 2px;
  background-color: var(--bg-card);
  border: 1.5px solid var(--ink);
  transition: .25s;
  border-radius: 50%;
}
.toggle-input:checked + .toggle-label {
  background-color: var(--accent);
}
.toggle-input:checked + .toggle-label:before {
  transform: translateX(22px);
  border-color: var(--on-accent);
}

/* PC key row — column layout */
.settings-item-col {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}
.uk-key-row { display: flex; flex-wrap: wrap; gap: 8px; }
.uk-key-row .input { flex: 1 1 200px; min-width: 0; min-height: 44px; }
.uk-key-row .btn { min-height: 44px; }
.settings-item-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.pc-key-input-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.about-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.about-item { background: var(--bg-hover); padding: 12px; border-radius: var(--radius); }
.about-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-muted); margin-bottom: 4px; }
.about-val { font-size: 13px; font-weight: 600; }

.settings-notes { display: flex; flex-direction: column; gap: 12px; }
.note {
  display: flex;
  gap: 10px;
  background: var(--bg-hover);
  padding: 12px;
  border-radius: var(--radius);
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.5;
}
.note span { font-size: 18px; flex-shrink: 0; }
.note strong { color: var(--text-primary); }

.reset-list {
  list-style: disc;
  padding-left: 20px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.8;
}

.portfolio-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }

.import-result {
  font-size: 13px;
  padding: 8px 12px;
  border-radius: var(--radius);
  width: 100%;
}
.import-result.success { background: var(--success-dim); color: var(--success-text); border: 1.5px solid var(--ink); font-weight: 600; }
.import-result.error { background: var(--danger-dim); color: var(--danger); border: 1.5px solid var(--ink); font-weight: 600; }
.import-result.warning { background: var(--accent-dim); color: var(--text-primary); border: 1.5px solid var(--ink); font-weight: 600; }
.backup-import-btn { cursor: pointer; }

@media (max-width: 640px) {
  .about-grid { grid-template-columns: 1fr; }
  .pc-key-input-row { flex-wrap: wrap; }
  .pc-key-input-row .input { min-width: 0; }
}

#import, #backup { scroll-margin-top: calc(var(--header-height) + env(safe-area-inset-top, 0px) + 12px); }
.spreadsheet-actions { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.spreadsheet-preview { display: grid; gap: 6px; border-top: 1px solid var(--border-subtle); padding-top: 12px; }
.spreadsheet-preview p, .spreadsheet-shelves { color: var(--text-secondary); overflow-wrap: anywhere; }
.spreadsheet-shelves { padding-left: 1.2em; list-style: disc; }
</style>
