<template>
  <div class="welcome">
    <section class="hero" aria-labelledby="hero-title">
    <div><p class="meta">TCG collection and card shows</p><h1 id="hero-title">Your cards. <span>In good order.</span></h1>
    <p class="lead">Keep the cards you collect in <strong>Binder</strong>. Run the table you sell from in <strong>Booth</strong>. Two ways to use Rarebox, one collection.</p>
    <div class="actions"><a class="btn primary" href="#welcome-roles" @click.prevent="focusWelcomeSection('welcome-roles')">Find your workspace <span aria-hidden="true">↓</span></a><a class="btn text" href="#welcome-features" @click.prevent="focusWelcomeSection('welcome-features')">See all features <span aria-hidden="true">↗</span></a></div>
    <p class="promise">Free and open source. No account or trackers.</p>
    <a class="product-hunt-badge" href="https://www.producthunt.com/products/rarebox" target="_blank" rel="noopener noreferrer" aria-label="Find Rarebox on Product Hunt (opens a new tab)">
              <span class="hunt-mark" aria-hidden="true">P</span>
              <span class="hunt-text">Find Rarebox on<strong>Product Hunt</strong></span>
              <span class="hunt-arrow" aria-hidden="true">↗</span>
            </a>
    </div>
    <div class="hero-visual showcase" role="group" aria-label="Three real Rarebox catalog printings">
    <div class="figure-meta"><span>Card catalog / 01</span><span class="tag">Featured printings</span></div>
    <div class="art-stack display" aria-hidden="true">
      <span v-for="card in cards" :key="card.name" class="sample-card">
        <img alt="" referrerpolicy="no-referrer" decoding="async"
          :src="!online || failed.has(card.name) ? sleeveDataUri(card.name) : card.src"
          @error="failed.add(card.name)">
      </span>
    </div>
    <div class="shelf-strip legend">
    <h2>Three games, three exact printings</h2>
    <ul class="showcase-list">
      <li v-for="card in cards" :key="card.name">{{ card.name }}<small>{{ card.print }}</small></li>
    </ul>
    <p class="art-status" role="status">
      {{ !online ? 'Offline · Printing labels are still available.' : failed.size ? 'Some artwork is unavailable. Printing labels are still available.' : 'Card artwork from the Rarebox catalog.' }}
    </p>
    </div>
    </div>
    </section>
    <div class="games" role="group" aria-label="Six supported trading card games"><strong>Six games</strong><span>Pokémon</span><span>Magic: The Gathering</span><span>Yu-Gi-Oh!</span><span>Disney Lorcana</span><span>One Piece</span><span>Riftbound</span></div>
    <section id="welcome-roles" aria-labelledby="roles-title">
    <div class="section-head"><div><p class="meta">Two ways to use Rarebox</p><h2 id="roles-title" tabindex="-1">The binder or the table.</h2></div><p>Start with what you do most. If you sell at your first show, you don’t have to start your collection over.</p></div>
    <div class="roles">
    <article class="role" id="binder" aria-labelledby="binder-title">
    <div class="rail-label"><span>Collector workspace</span><span class="index">01</span></div>
    <div class="role-label"><h3 id="binder-title">Binder</h3><small>For collectors</small></div>
    <p>See what’s on your shelves, what it’s worth, and what you’re still hunting. Scan or search for the right printing and add it to your collection.</p>
    <div class="mini-screen" role="group" aria-label="Example collector shelf, with three exact printing labels"><div class="mini-heading"><span>Recent additions</span><span class="tag">Example</span></div><div class="minigrid">
    <div class="minisleeve sorrel"><span></span><b>#231 · EN</b></div><div class="minisleeve kelp"><span></span><b>OP05-119 · Manga</b></div><div class="minisleeve ember"><span></span><b>#303* · Signature</b></div>
    </div></div>
    <button type="button" class="btn primary" data-role="collector" @click="start('collector')">Explore Binder <span aria-hidden="true">↗</span></button>
    </article>
    <article class="role vendor" id="booth" aria-labelledby="booth-title">
    <div class="rail-label"><span>Vendor workspace</span><span class="index">02</span></div>
    <div class="role-label"><h3 id="booth-title">Booth</h3><small>For vendors</small></div>
    <p>Set up for a show, find what’s at your table, share your stock by QR, and record sales and trades as they happen.</p>
    <div class="mini-screen seller" role="group" aria-label="Example vendor stock with quantities and availability"><div class="mini-heading"><span>Table 07 · Stock</span><span>Example stock</span></div>
    <div class="seller-row"><span>Ahri · #303*</span><span>×1</span><strong>Listed</strong></div>
    <div class="seller-row"><span>Luffy · OP05-119</span><span>×2</span><strong>Reserved</strong></div></div>
    <button type="button" class="btn" data-role="vendor" @click="start('vendor')">Explore Booth <span aria-hidden="true">↗</span></button>
    </article>
    </div>
    <aside class="show-callout" id="show-mode" aria-labelledby="show-mode-title">
    <div><span class="tag">Show day</span><h3 id="show-mode-title">Going to a show to buy?</h3><p>Plan a show so your wantlist opens first. Scan a booth for matches or compare a trade, then get back to Binder when show day ends.</p></div>
    <router-link class="btn quiet" to="/show">Explore buyer tools <span aria-hidden="true">↗</span></router-link></aside>
    </section>

    <section class="feature-zone" id="welcome-features" aria-labelledby="features-title">
    <div class="section-head"><div><p class="meta">In the full Rarebox app</p><h2 id="features-title" tabindex="-1">Everything Rarebox does.</h2></div><p>For the cards you keep, the decks you play, and the deals you make in person.
      <br v-if="router.hasRoute('MarketIndexes')">
      <router-link v-if="router.hasRoute('MarketIndexes')" class="details-link" :to="{ name: 'MarketIndexes' }">Market Indexes ↗</router-link>
    </p></div>
    <div class="feature-grid">
    <section class="feature-panel" id="collect-features">
    <h3>Collect &amp; track</h3><p>Build shelves for singles, sealed products, and graded cards. Know what you own and see how prices have changed.</p>
    <details><summary>Browse collector features</summary><ul><li>Set browsing, collection search, and camera scanning.</li><li>Named shelves, quantities, condition, grades, and cost basis.</li><li>Market estimates, historical price charts, and price alerts.</li><li>Set progress, missing cards, and wantlists.</li></ul></details>
    <a class="details-link" href="https://docs.rarebox.io/guide/overview">Collector guide ↗</a></section>
    <section class="feature-panel" id="play-features">
    <h3>Trade &amp; play</h3><p>Check both sides of a trade. Put a deck together with a clear view of which cards you still need.</p>
    <details><summary>Browse trading and deck tools</summary><ul><li>Compare both sides of a trade and their estimated values.</li><li>Build decks, see cards you already own, and estimate the cost to finish.</li><li>Browse and import supported competitive deck lists.</li></ul></details>
    <a class="details-link" href="https://docs.rarebox.io/guide/deck-builder">Deck guide ↗</a></section>
    <section class="feature-panel" id="show-features">
    <h3>At a card show</h3><p>Vendors can share what’s on the table. Buyers can check for wants before they dig through a binder.</p>
    <details><summary>Browse show features</summary><ul><li>Vendor stock, asking prices, shareable links, and QR codes.</li><li>Table Mode for recording buys, sales, trades, and cash movements, with a log and Excel export.</li><li>Buyer booth browsing, saved shops, and wantlist matches.</li><li>Schedule Collector Show day to bring your wants, booth scanning, and trade tools to the front for the day.</li></ul></details>
    <a class="details-link" href="https://docs.rarebox.io/guide/booth">Card Booth guide ↗</a></section>
    </div>
        <section class="paths" aria-labelledby="welcome-paths-title">
          <header class="paths-heading">
            <div>
              <p class="meta">Optional walkthroughs</p>
              <h2 id="welcome-paths-title">See the tools in action</h2>
            </div>
            <p>Illustrated examples and short tours for when you want a closer look.</p>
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
    <div class="trust-grid">
    <section id="transfer"><h3>Bring your binder with you.</h3><p>Import a collection or paste a card list. Export a backup or transfer your shelves to another device.</p><div class="actions transfer-actions">
        <router-link class="btn primary" to="/settings#import">Import collection</router-link>
        <router-link class="btn quiet" to="/guide/shelves">Shelf guide</router-link>
      </div>
      <a class="details-link" href="https://docs.rarebox.io/guide/backup-and-transfer">Backup and transfer ↗</a></section>
    <section id="welcome-privacy"><h3 tabindex="-1">Your collection stays yours.</h3><p>Rarebox stores your shelves in your browser, without an account. Cached tools can work offline; fresh prices need a connection. Booth links share the data they carry.</p><a class="details-link" href="https://docs.rarebox.io/guide/overview">How Rarebox works ↗</a></section>
    </div>
    </section>
    <section class="endcap" aria-labelledby="end-title"><div><p class="meta">Free and open source</p><h2 id="end-title">Make room for your next pull.</h2><p>Start with one card, or bring your whole collection.</p></div><div class="actions"><a href="#welcome-roles" @click.prevent="focusWelcomeSection('welcome-roles')" class="btn primary">Choose a workspace</a><a class="btn quiet" href="https://github.com/novaoc/rarebox">View source ↗</a></div></section>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../composables/useWorkspace'
import { sleeveDataUri } from '../utils/offlineArt'
import { focusWelcomeSection } from '../utils/welcomeSection.js'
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
.welcome {
  --paper: var(--bg-card);
  --muted: var(--text-secondary);
  --line: var(--border);
  --well: var(--bg-secondary);
  --field: color-mix(in srgb, var(--bg-secondary), var(--rail) 7%);
  --stroke: color-mix(in srgb, var(--border), var(--rail) 45%);
  --feature: color-mix(in srgb, var(--rail) 47%, var(--rb-black));
  --on-feature: color-mix(in srgb, white 93%, var(--rail));
  --feature-muted: color-mix(in srgb, var(--on-feature), var(--feature) 23%);
  --feature-border: color-mix(in srgb, var(--on-feature), var(--feature) 72%);
  --seller-screen: color-mix(in srgb, var(--feature), var(--rb-black) 31%);
  max-width: 1216px;
  margin: auto;
  font-size: 16px;
  line-height: 1.55;
}
:global([data-theme="dark"]) .welcome {
  --feature: color-mix(in srgb, var(--rail) 15%, var(--bg-primary));
}
.welcome :is(#welcome-roles, #welcome-features, #welcome-privacy) { scroll-margin-top: calc(var(--app-header-height, 60px) + 18px); }
.welcome h2[tabindex="-1"]:focus { outline-offset: 4px; }
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7.2px;padding:11.2px 16.8px;min-height:46px;border:1px solid transparent;border-radius:6px;font-weight:770;text-decoration:none;line-height:1.2;text-align:center;white-space:normal}
.btn.primary{background:var(--rail);color:var(--rail-text);border-color:var(--rail)}
.btn.primary:hover{filter:brightness(.93)}
.btn.quiet{background:var(--paper);border-color:var(--line);color:var(--ink)}
.btn.quiet:hover{background:var(--well)}
.btn.text{padding-inline:1.6px;color:var(--rail);justify-content:flex-start}
.hero{position:relative;padding:clamp(44px,7vw,96px) 0 54.4px;display:grid;grid-template-columns:1fr 1.02fr;gap:clamp(32px,5vw,80px);align-items:center}
.meta{display:flex;align-items:center;gap:8px;font:700 11.68px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.075em;text-transform:uppercase;color:var(--muted)}
.meta::before{content:"";width:8px;height:8px;background:var(--rail);border-radius:2px;flex:none}
.hero h1{font-size:clamp(49.6px,6.7vw,100.8px);line-height:.97;letter-spacing:-.078em;margin:12.8px 0 21.6px;font-weight:830}
.hero h1 span{color:var(--rail);display:block}
.lead{font-size:clamp(16.8px,1.5vw,20.48px);line-height:1.55;color:var(--muted);max-width:37ch}
.actions{display:flex;flex-wrap:wrap;gap:10.4px 16px;margin-top:23.2px}
.promise{margin-top:20px;color:var(--muted);font-size:13.92px}
.hero-visual{min-width:0;background:var(--field);border:1px solid var(--line);position:relative;isolation:isolate;overflow:hidden;border-radius:16px;padding:16px;min-height:430px;display:grid;align-content:space-between}
.hero-visual::before{content:"";position:absolute;inset:0;z-index:-1;background:repeating-linear-gradient(90deg,transparent 0 39px,var(--line) 40px,transparent 41px),repeating-linear-gradient(0deg,transparent 0 39px,var(--line) 40px,transparent 41px);opacity:.56;mask-image:linear-gradient(135deg,black 55%,transparent)}
.figure-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--muted);font:700 10.24px/1.25 ui-monospace,Consolas,monospace;letter-spacing:.075em;text-transform:uppercase}
.tag{border:1px solid var(--line);padding:5.44px 8px;background:var(--paper);border-radius:4px;color:var(--muted);font:750 10.24px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.015em}
.art-stack{height:clamp(176px,23vw,288px);position:relative;margin:16.8px 3.2px 0;isolation:isolate}
.sample-card{display:block;position:relative;isolation:isolate;aspect-ratio:2.5/3.5;border:1px solid var(--stroke);border-radius:8.8px;overflow:hidden;background:var(--paper);color:var(--ink);box-shadow:0 14px 28px -10px color-mix(in srgb,var(--rb-black),transparent 48%);flex:none}
.art-stack .sample-card{position:absolute;width:31%;max-width:164px;top:8%;left:17%;transform:rotate(-17deg)}
.art-stack .sample-card:nth-child(2){left:37%;top:0;z-index:2;transform:rotate(2deg)}
.art-stack .sample-card:nth-child(3){left:57%;top:10%;z-index:1;transform:rotate(18deg)}
.sample-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.shelf-strip{position:relative;z-index:3;border:1px solid var(--line);background:var(--paper);border-radius:11.2px;padding:12px 12.8px;display:grid;gap:8px;margin:4px 3.2px 3.2px}
.shelf-strip h2{font-size:12.8px;letter-spacing:.01em;color:var(--muted)}
.showcase-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5.12px 9.28px;list-style:none;margin:0;padding:0}
.showcase-list li{border-left:2px solid var(--stroke);padding-left:5.44px;font-size:clamp(10.4px,1vw,12.16px);font-weight:760;line-height:1.25;overflow-wrap:anywhere}
.showcase-list small{display:block;margin-top:2.24px;line-height:1.25;color:var(--muted);font-size:10.56px;font-weight:540}
.art-status{min-height:2.7em;font-size:11.52px;color:var(--muted);line-height:1.35}
.sorrel{--cardBg:#ceacdb;--cardMark:#634b88}
.kelp{--cardBg:#8bc0a6;--cardMark:#2a725f}
.ember{--cardBg:#edbe75;--cardMark:#92533c}
.games{display:flex;flex-wrap:wrap;align-items:center;gap:9.6px 25.6px;padding:16px 0;border-block:1px solid var(--line);margin-bottom:clamp(54.4px,7vw,96px)}
.games strong{font:750 11.36px/1.25 ui-monospace,Consolas,monospace;text-transform:uppercase;letter-spacing:.07em;color:var(--muted)}
.games span{font-weight:725;font-size:15.04px}
.section-head{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,.83fr);gap:32px;align-items:end;margin-bottom:21.6px}
.section-head h2,.endcap h2{font-size:clamp(32.48px,4vw,58.4px);letter-spacing:-.06em;line-height:1.06;margin-top:6.4px}
.section-head>p{color:var(--muted);max-width:40ch}
.roles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.role{min-width:0;padding:clamp(16px,3vw,32px);border:1px solid var(--line);border-radius:13.6px;background:var(--paper);display:flex;flex-direction:column;gap:12.8px}
.role.vendor{color:var(--on-feature);background:var(--feature);border-color:var(--feature-border)}
.role.vendor .rail-label,.role.vendor p{color:var(--feature-muted)}
.role.vendor .btn{color:var(--rb-black);background:var(--accent);border-color:var(--accent)}
.role.vendor .btn:focus-visible{outline-color:var(--accent)}
.role h3{font-size:clamp(26.56px,3.6vw,48px);letter-spacing:-.06em;line-height:1.06}
.role p{color:var(--muted);max-width:42ch}
.role .btn{align-self:flex-start;margin-top:auto}
.rail-label{display:flex;gap:11.2px;align-items:center;justify-content:space-between;font:750 10.88px/1.1 ui-monospace,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.rail-label .index{border:1px solid currentColor;border-radius:3px;padding:5.6px 5.92px}
.role-label{display:flex;flex-wrap:wrap;gap:4.8px 9.6px;align-items:baseline}
.role-label small{font-size:14.4px;font-weight:680}
.mini-screen{min-width:0;border:1px solid var(--line);border-radius:8.32px;background:var(--well);padding:11.2px;min-height:124px;display:grid;gap:8px;align-content:center}
.mini-screen.seller{border-color:var(--feature-border);background:var(--seller-screen);color:var(--on-feature)}
.mini-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.16px;font-weight:730}
.minigrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6.4px}
.minisleeve{padding:5.28px;background:var(--paper);border:1px solid var(--line);border-radius:3.84px;min-width:0;font:10.72px/1.26 ui-monospace,Consolas,monospace}
.minisleeve span{display:block;height:22px;margin-bottom:4px;border-radius:2px;background:var(--cardBg);border-left:4px solid var(--cardMark)}
.minisleeve b{display:block;overflow-wrap:anywhere;font-weight:740}
.seller-row{display:grid;grid-template-columns:minmax(63px,1fr) auto auto;gap:7.2px;line-height:1.3;font-size:11.52px;padding:4.48px 0.64px;border-bottom:1px solid var(--feature-border);align-items:center}
.seller-row span:nth-child(2){color:var(--feature-muted);text-align:right}
.seller-row strong{font-variant-numeric:tabular-nums}
.show-callout{margin:16px 0 0;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:20px;border:1px solid var(--line);background:var(--well);border-radius:10.88px;padding:16px 20px}
.show-callout p{font-size:14.4px;color:var(--muted);max-width:78ch}
.show-callout h3{font-size:19.2px;letter-spacing:-.03em;margin-bottom:4px}
.show-callout .tag{display:inline-block;margin-bottom:5.6px}
.feature-zone{margin-top:clamp(54.4px,7vw,96px)}
.feature-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.feature-panel{border-top:1px solid var(--stroke);padding:14.4px 0.8px 0}
.feature-panel h3{font-size:19.2px;letter-spacing:-.03em}
.feature-panel p{margin:5.12px 0 13.6px;color:var(--muted);font-size:14.72px;min-height:2.75em}
details{border-block-start:1px solid var(--line);margin-top:4.48px;color:var(--muted);font-size:14.4px}
summary{cursor:pointer;color:var(--ink);font-weight:740;padding:12px 3.2px;min-height:44px}
details ul{padding:0 0 12.8px 20px;margin:2.08px 0 4px}details li{margin:6.08px 0}
.details-link{display:inline-flex;align-items:center;min-height:44px;color:var(--rail);font-weight:720}
.trust-grid{margin-top:44.8px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.trust-grid>section{border:1px solid var(--line);background:var(--paper);border-radius:10.24px;padding:18.4px 20.8px}
.trust-grid h3{font-size:18.56px;letter-spacing:-.026em}
.trust-grid p{color:var(--muted);margin:5.76px 0 6.4px;font-size:14.56px}
.endcap{margin-top:clamp(54.4px,7vw,96px);padding:clamp(20.8px,4vw,54.4px);background:var(--field);border:1px solid var(--line);border-radius:14.4px;display:grid;grid-template-columns:1fr auto;align-items:center;gap:17.6px}
.endcap p{color:var(--muted);margin-top:7.36px}
.endcap .actions{margin-top:0}
.hero { padding-top: clamp(32px, 6vw, 84px); }
.hero-visual { align-content: stretch; grid-template-rows: auto 1fr auto; }
.art-stack { align-self: center; }
.art-status { margin: 0; }
.hero-visual .figure-meta > * { min-width: 0; overflow-wrap: anywhere; }
.trust-grid .transfer-actions { margin-block: 10px 2px; }
.endcap { margin-bottom: 32px; }
.product-hunt-badge { display: inline-grid; grid-template-columns: 28px minmax(0, 1fr) 14px; gap: 8px; align-items: center; min-height: 44px; max-width: 100%; margin-top: 13px; padding: 5px 9px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; color: var(--text-primary); text-decoration: none; }
.product-hunt-badge:hover { border-color: var(--rail); background: var(--bg-hover); }
.hunt-mark { width: 27px; aspect-ratio: 1; display: grid; place-items: center; border-radius: 6px; background: var(--rail); color: var(--rail-text); font-weight: 850; line-height: 1; }
.hunt-text { color: var(--text-secondary); font-size: .7rem; font-weight: 720; line-height: 1.32; }
.hunt-text strong { display: block; color: var(--text-primary); font-size: .86rem; line-height: 1.08; }
.hunt-arrow { color: var(--rail); font-size: .95rem; text-align: end; }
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
.paths { padding-block: clamp(30px, 5vw, 60px) 0; }
.paths-heading h2 { font-size: clamp(25px, 3.8vw, 42px); }
@media (max-width: 1000px) {
  .hero { gap: 29px; }
.hero-visual { min-height: 365px; }
.art-stack { height: clamp(176px, 25vw, 240px); }
}
@media (max-width: 720px) {
  .hero { padding: 36px 0 32px; grid-template-columns: 1fr; gap: 22px; }
.hero h1 { font-size: clamp(42px, 10.5vw, 75px); }
.hero-visual { min-height: 320px; padding: 11px; }
.art-stack { height: clamp(170px, 53vw, 248px); margin: 14px 0 0; }
.art-stack .sample-card { max-width: 156px; }
.section-head { grid-template-columns: 1fr; gap: 9px; }
.roles, .feature-grid, .show-callout, .trust-grid, .endcap { grid-template-columns: 1fr; }
.feature-panel p { min-height: 0; }
.show-callout .btn { justify-self: start; }
.games { gap: 7px 14px; }
.games strong { flex-basis: 100%; }
}
@media (max-width: 340px) {
  .hero h1 { font-size: 40px; }
.hero-visual { min-height: 280px; }
.art-stack { height: 150px; }
.figure-meta { font-size: 9.5px; }
.role, .show-callout { padding: 14px; }
.actions .btn { width: 100%; }
}
</style>
