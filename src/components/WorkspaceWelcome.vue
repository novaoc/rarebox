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
    <section class="paths">
      <div>
        <span class="rail-kicker">01 · Binder</span>
        <h2>Find the printing. Finish the set.</h2>
        <p>Search cards by name, nickname or code. Add singles, slabs and sealed products. Follow value history, set alerts and see what your Master Set still needs.</p>
        <router-link to="/sets">Explore Sets →</router-link>
      </div>
      <div>
        <span class="rail-kicker">02 · Booth</span>
        <h2>From your shelf to the table.</h2>
        <p>Choose inventory, set asking prices and share your stock by QR. Record sales and trades as they happen, then take your ledger home.</p>
        <button @click="start('vendor')">Set up a booth →</button>
      </div>
      <div>
        <span class="rail-kicker">03 · Show day</span>
        <h2>See who has your wants.</h2>
        <p>Schedule a show, scan a booth and compare trades. Your usual Binder comes back the next day.</p>
        <router-link to="/show">Plan a show →</router-link>
      </div>
      <div>
        <span class="rail-kicker">04 · Play</span>
        <h2>Build from what you own.</h2>
        <p>Start a deck or explore meta lists. Check the cards already on your shelves and price the gaps.</p>
        <router-link to="/decks">Open Deck Builder →</router-link>
      </div>
    </section>
    <section class="transfer">
      <h2>Already have a collection?</h2>
      <p>Import from Collectr, paste a list or transfer a backup. Your shelves live on this device and work offline. New prices and uncached catalog results need a connection.</p>
      <div class="rail-actions">
        <router-link to="/settings#import" class="btn btn-primary">Import collection</router-link>
        <router-link to="/guide/shelves" class="btn btn-secondary">Shelf guide</router-link>
        <a href="https://www.producthunt.com/products/rarebox" target="_blank" rel="noopener noreferrer">Product Hunt ↗</a>
      </div>
    </section>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../composables/useWorkspace'
import { sleeveDataUri } from '../utils/offlineArt'
const { choose } = useWorkspace()
const router = useRouter()
function start(role) {
  choose(role)
  if (role === 'vendor') router.push('/booth')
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
.intro, .paths { display: grid; gap: clamp(18px, 4vw, 48px); padding-block: clamp(16px, 4vw, 56px); align-items: center; }
@media (min-width: 820px) { .intro, .paths { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
h1 { font-size: clamp(2.2rem, 7vw, 5rem); line-height: .98; letter-spacing: -.065em; font-weight: 840; margin: 12px 0; }
h1 span, .paths :is(a, button) { color: var(--rail); }
.lead { font-size: clamp(1.05rem, 1.7vw, 1.28rem); max-width: 38ch; margin: 18px 0 24px; }
.promise { margin-top: 16px; font-size: .92rem; }
.showcase, .transfer { padding: clamp(14px, 2.6vw, 28px); background: var(--bg-card); border-radius: var(--radius-lg); border: 1px solid var(--border); }
.display { display: flex; align-items: center; justify-content: center; padding: 8% 0; }
.display img { width: 32%; max-width: 164px; aspect-ratio: 63/88; object-fit: contain; border-radius: 6%; transform: rotate(-9deg); }
.display img:nth-child(2) { z-index: 1; margin-inline: -5%; transform: translateY(-6%); }
.display img:last-child { transform: rotate(9deg); }
.legend { border-top: 1px solid var(--border); padding-top: 10px; font-size: .88rem; }
.legend > div { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 2px 10px; padding: 4px 0; }
.legend span, p { color: var(--text-secondary); }
.games { padding: 18px 0; border-block: 1px solid var(--border); font-weight: 650; line-height: 1.9; text-align: center; }
.paths { align-items: start; }
.paths p, .transfer p { margin: 10px 0; max-width: 76ch; }
.paths :is(a, button) { background: none; border: none; cursor: pointer; font-weight: 730; min-height: 44px; display: inline-flex; align-items: center; }
</style>
