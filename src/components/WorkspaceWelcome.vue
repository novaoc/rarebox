<template>
  <div class="welcome">
    <section class="intro">
      <div>
        <p class="rail-kicker">Six games · One collection</p>
        <h1>Your cards.<br><span>In good order.</span></h1>
        <p class="lead">Track the cards you collect in Binder. Run your table in Booth. Switch anytime without starting over.</p>
        <div class="rail-actions">
          <button class="btn btn-primary" @click="start('collector')">Binder · Collector</button>
          <button class="btn btn-secondary" @click="start('vendor')">Booth · Vendor</button>
        </div>
        <p class="promise">Free and open source. No account or trackers.</p>
        <a class="product-hunt-badge" href="https://www.producthunt.com/products/rarebox" target="_blank" rel="noopener noreferrer" aria-label="Find Rarebox on Product Hunt (opens a new tab)">
          <span class="hunt-mark" aria-hidden="true">P</span>
          <span class="hunt-text">Find Rarebox on<strong>Product Hunt</strong></span>
          <span class="hunt-arrow" aria-hidden="true">↗</span>
        </a>
      </div>
      <section class="showcase" aria-label="Featured printings">
        <div class="rail-kicker">Featured printings</div>
        <div class="display">
          <img v-for="card in cards" :key="card.name" :alt="card.name" referrerpolicy="no-referrer"
            :src="!online || failed.has(card.name) ? sleeveDataUri(card.name) : card.src"
            @error="failed.add(card.name)" />
        </div>
        <div class="legend">
          <div v-for="card in cards" :key="card.name">
            <strong>{{ card.name }}</strong>
            <span>{{ card.print }}</span>
          </div>
        </div>
      </section>
    </section>
    <p class="games">Pokémon · Magic: The Gathering · Yu-Gi-Oh! · Disney Lorcana · One Piece · Riftbound</p>
    <section class="paths" aria-labelledby="welcome-paths-title">
      <header class="paths-heading">
        <div>
          <p class="rail-kicker">A closer look</p>
          <h2 id="welcome-paths-title">What you can do in Rarebox</h2>
        </div>
        <p>From the binder to the show floor. Explore each tool or watch a short walkthrough.</p>
      </header>
      <div class="path-grid">
        <article v-for="path in paths" :key="path.id" class="path-card" :class="'path-' + path.id">
          <div class="path-visual">
            <WelcomeFeatureDemo :kind="path.id" />
          </div>
          <div class="path-content">
            <p class="path-index"><span>{{ path.number }}</span> {{ path.name }}</p>
            <h3>{{ path.title }}</h3>
            <p class="path-description">{{ path.description }}</p>
            <div class="path-actions">
              <button v-if="path.id === 'booth'" type="button" class="path-go" @click="start('vendor')">{{ path.action }} <span aria-hidden="true">→</span></button>
              <router-link v-else :to="path.to" class="path-go">{{ path.action }} <span aria-hidden="true">→</span></router-link>
              <button type="button" class="path-tour" aria-haspopup="dialog" @click="openTour(path, $event)">
                <svg aria-hidden="true" viewBox="0 0 18 18" width="16" height="16" fill="none"><circle cx="9" cy="9" r="7.5" stroke="currentColor" stroke-width="1.5"/><path d="m7.5 5.8 4.5 3.2-4.5 3.2V5.8Z" fill="currentColor"/></svg>
                {{ path.tour.button }}
              </button>
            </div>
          </div>
        </article>
      </div>
      <dialog ref="tourDialog" class="path-dialog" aria-labelledby="welcome-tour-title" aria-describedby="welcome-tour-note" @close="releaseTour" @click.self="tourDialog?.close()">
        <div v-if="currentTour" class="path-dialog-body">
          <header class="path-dialog-head">
            <div>
              <p class="rail-kicker">Rarebox tool walkthrough</p>
              <h2 id="welcome-tour-title">{{ currentTour.title }}</h2>
            </div>
            <button type="button" class="btn btn-secondary" autofocus @click="tourDialog.close()">Close</button>
          </header>
          <p id="welcome-tour-note">{{ currentTour.description }} This original walkthrough uses an earlier layout; use the links here to open the current tools.</p>
          <video v-if="!tourFailed" :src="tourSrc" controls playsinline preload="none" :aria-label="currentTour.title" @error="tourFailed = true" />
          <p v-else class="path-video-status" role="status">This video couldn’t load. The illustrated preview and tool links are still available.</p>
        </div>
      </dialog>
    </section>
    <section class="transfer">
      <h2>Already have a collection?</h2>
      <p>Import from Collectr, paste a list or transfer a backup. Your shelves live on this device and work offline. New prices and uncached catalog results need a connection.</p>
      <div class="rail-actions">
        <router-link to="/settings#import" class="btn btn-primary">Import collection</router-link>
        <router-link to="/guide/shelves" class="btn btn-secondary">Shelf guide</router-link>
      </div>
    </section>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../composables/useWorkspace'
import { sleeveDataUri } from '../utils/offlineArt'
import WelcomeFeatureDemo from './WelcomeFeatureDemo.vue'
const { choose } = useWorkspace()
const router = useRouter()
function start(role) {
  choose(role)
  if (role === 'vendor') router.push('/booth')
}
const paths = [
  {
    id: 'binder', number: '01', name: 'Binder', title: 'Find the printing. Finish the set.',
    description: 'Organize singles, slabs, and sealed products. Track recorded prices and see which cards your Master Set still needs.',
    action: 'Explore Sets', to: '/sets',
    tour: { file: 'sets', title: 'Explore Sets', button: 'Watch Sets tour', description: 'See how to browse a release and open its cards.' },
  },
  {
    id: 'booth', number: '02', name: 'Booth', title: 'From your shelf to the table.',
    description: 'Choose the stock you’re bringing, share it with a QR code, and log sales, purchases, and trades while you work.',
    action: 'Set up a booth',
    tour: { file: 'booth', title: 'Card Booth', button: 'Watch Booth tour', description: 'See how booth listings and QR sharing work.' },
  },
  {
    id: 'show', number: '03', name: 'Show day', title: 'Find the cards you came for.',
    description: 'Pick a show date so your wantlist opens first. Scan a seller’s booth for matches or compare a trade. Binder comes back the next day.',
    action: 'Plan a show', to: '/show',
    tour: { file: 'trade', title: 'Trade Analyzer', button: 'Watch Trade tour', description: 'See how to compare both sides of a trade. To schedule Show day, use Plan a show on the welcome page.' },
  },
  {
    id: 'play', number: '04', name: 'Play', title: 'Build from what you own.',
    description: 'Start a deck or explore available tournament lists. Check which cards are already on your shelves and which you still need.',
    action: 'Open Deck Builder', to: '/decks',
    tour: { file: 'decks', title: 'Deck Builder', button: 'Watch Decks tour', description: 'See how to put a deck together and check which cards you own.' },
  },
]
const tourDialog = ref(null)
const currentTour = ref(null)
const tourSrc = ref('')
const tourFailed = ref(false)
let returnFocus = null
async function openTour(path, event) {
  if (!tourDialog.value || tourDialog.value.open || currentTour.value) return
  const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  returnFocus = event.currentTarget
  currentTour.value = path.tour
  tourSrc.value = `/videos/${path.tour.file}-tour-${theme}.mp4`
  tourFailed.value = false
  await nextTick()
  if (tourDialog.value?.isConnected) tourDialog.value.showModal()
}
function releaseTour() {
  currentTour.value = null
  tourSrc.value = ''
  if (returnFocus?.isConnected) returnFocus.focus()
  returnFocus = null
}

const cards = [
  { name: 'Team Rocket’s Mewtwo ex', print: 'Destined Rivals · #231', src: 'https://images.pokemontcg.io/sv10/231.png' },
  { name: 'Monkey.D.Luffy', print: 'OP05-119 · Manga', src: 'https://optcgapi.com/media/static/Card_Images/OP05-119_r2.jpg' },
  { name: 'Ahri, Nine-Tailed Fox', print: 'Origins · #303* Signature', src: 'https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/e5fe571a8f09c0a9e76345ec32b446480f54617c-1488x2078.png?w=384' }
]
const failed = ref(new Set())
const online = ref(navigator.onLine)
function connectivity() {
  online.value = navigator.onLine
  if (online.value) failed.value.clear()
}
onMounted(() => {
  window.addEventListener('online', connectivity)
  window.addEventListener('offline', connectivity)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', connectivity)
  window.removeEventListener('offline', connectivity)
})
</script>

<style scoped>
.welcome { max-width: 1100px; margin: auto; }
.intro { display: grid; gap: clamp(18px, 4vw, 48px); padding-block: clamp(16px, 4vw, 56px); align-items: center; }
@media (min-width: 820px) { .intro { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
h1 { font-size: clamp(2.2rem, 7vw, 5rem); line-height: .98; letter-spacing: -.065em; font-weight: 840; margin: 12px 0; }
h1 span { color: var(--rail); }
.lead { font-size: clamp(1.05rem, 1.7vw, 1.28rem); max-width: 38ch; margin: 18px 0 24px; }
.promise { margin-top: 16px; font-size: .92rem; }
.product-hunt-badge { display: inline-grid; grid-template-columns: 28px minmax(0, 1fr) 14px; gap: 8px; align-items: center; min-height: 44px; max-width: 100%; margin-top: 13px; padding: 5px 9px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; color: var(--text-primary); text-decoration: none; }
.product-hunt-badge:hover { border-color: var(--rail); background: var(--bg-hover); }
.hunt-mark { width: 27px; aspect-ratio: 1; display: grid; place-items: center; border-radius: 6px; background: var(--rail); color: var(--rail-text); font-weight: 850; line-height: 1; }
.hunt-text { color: var(--text-secondary); font-size: .7rem; font-weight: 720; line-height: 1.32; }
.hunt-text strong { display: block; color: var(--text-primary); font-size: .86rem; line-height: 1.08; }
.hunt-arrow { color: var(--rail); font-size: .95rem; text-align: end; }
.showcase, .transfer { padding: clamp(14px, 2.6vw, 28px); background: var(--bg-card); border-radius: var(--radius-lg); border: 1px solid var(--border); }
.display { display: flex; align-items: center; justify-content: center; padding: 8% 0; }
.display img { width: 32%; max-width: 164px; aspect-ratio: 63/88; object-fit: contain; border-radius: 6%; transform: rotate(-9deg); }
.display img:nth-child(2) { z-index: 1; margin-inline: -5%; transform: translateY(-6%); }
.display img:last-child { transform: rotate(9deg); }
.legend { border-top: 1px solid var(--border); padding-top: 10px; font-size: .88rem; }
.legend > div { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 2px 10px; padding: 4px 0; }
.legend span, p { color: var(--text-secondary); }
.games { padding: 18px 0; border-block: 1px solid var(--border); font-weight: 650; line-height: 1.9; text-align: center; }
.paths { padding-block: clamp(23px, 5.5vw, 68px); }
.paths-heading { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 12px 30px; margin-bottom: clamp(14px, 3vw, 25px); }
.paths-heading h2 { font-size: clamp(1.65rem, 3.8vw, 2.5rem); letter-spacing: -.055em; line-height: 1.08; margin: 6px 0 0; }
.paths-heading > p { max-width: 38ch; margin: 0; }
.path-grid { display: grid; gap: clamp(12px, 2.2vw, 22px); grid-template-columns: minmax(0, 1fr); }
@media (min-width: 690px) { .path-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.path-card { --tour-ink: #407e75; display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--border); background: var(--bg-card); border-radius: var(--radius-lg); overflow: hidden; }
.path-booth { --tour-ink: #5c70a6; }
.path-show { --tour-ink: #aa624c; }
.path-play { --tour-ink: #8463a2; }
.path-visual { padding: clamp(9px, 1.6vw, 18px); border-bottom: 1px solid var(--border); background: color-mix(in srgb, var(--tour-ink) 12%, var(--bg-secondary)); }
.path-content { flex: 1; display: flex; flex-direction: column; gap: 5px; padding: clamp(13px, 2.1vw, 24px); }
.path-index { font-size: .75rem; text-transform: uppercase; font-weight: 780; letter-spacing: .11em; color: var(--text-primary); display: flex; gap: 9px; align-items: center; margin: 0 0 5px; }
.path-index > span { min-width: 26px; padding: 2px 3px; border: 1px solid color-mix(in srgb, var(--tour-ink) 58%, var(--border)); border-radius: 4px; color: var(--text-primary); text-align: center; font-variant-numeric: tabular-nums; line-height: 1.35; }
.path-content h3 { font-size: clamp(1.2rem, 2.5vw, 1.58rem); line-height: 1.13; letter-spacing: -.045em; margin: 0; }
.path-description { margin: 3px 0 8px; max-width: 58ch; line-height: 1.5; }
.path-actions { display: flex; gap: 2px 16px; flex-wrap: wrap; align-items: center; justify-content: space-between; margin-top: auto; }
.path-actions :is(a, button) { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; max-width: 100%; text-align: start; border-radius: 6px; }
.path-go { color: var(--rail); font: inherit; font-weight: 780; cursor: pointer; background: none; border: 0; padding: 0 2px; }
.path-go:is(:hover, :focus-visible) { text-decoration: underline; text-underline-offset: 4px; }
.path-tour { background: transparent; color: var(--text-primary); border: 1px solid var(--border); padding: 4px 9px; cursor: pointer; font: inherit; font-weight: 700; font-size: .87rem; }
.path-tour:hover { border-color: var(--rail); background: var(--bg-hover); }
.path-tour svg { flex: none; }
.path-dialog { border: 1px solid var(--border); border-radius: var(--radius-lg); width: min(680px, calc(100% - 24px)); max-height: calc(100% - 24px); padding: 0; margin: auto; background: var(--bg-card); color: var(--text-primary); overscroll-behavior: contain; }
.path-dialog::backdrop { background: #071517cc; }
.path-dialog-body { padding: clamp(12px, 3.5vw, 24px); }
.path-dialog-head { display: flex; flex-wrap: wrap; align-items: start; justify-content: space-between; gap: 7px 16px; }
.path-dialog-head h2 { margin: 3px 0; line-height: 1.15; letter-spacing: -.04em; }
.path-dialog-head button { flex: none; }
.path-dialog-body > p { margin: 10px 0; }
.path-dialog-body video { display: block; width: 100%; height: auto; aspect-ratio: 16/9; object-fit: contain; border-radius: 9px; background: #101a1b; }
.path-video-status { padding: 11px; background: var(--bg-secondary); border-radius: 9px; }
.transfer p { margin: 10px 0; max-width: 76ch; }
</style>
