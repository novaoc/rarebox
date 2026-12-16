<template>
  <section class="all-tools" aria-labelledby="tools-heading">
    <header>
      <p class="tools-kicker">Binder &amp; Booth</p>
      <h1 id="tools-heading">All tools</h1>
      <p>Everything in Rarebox, whichever workspace you’re in.</p>
    </header>
    <div class="tools-columns">
      <section v-for="group in groups" :key="group.title" class="card tools-group">
        <h2><RbIcon :name="group.icon" :size="29" />{{ group.title }}</h2>
        <ul>
          <li v-for="entry in group.entries" :key="entry.text">
            <router-link v-if="entry.to" :to="entry.to" class="tool-row">
              <span><strong>{{ entry.text }}</strong><small>{{ entry.detail }}</small></span>
              <span aria-hidden="true">›</span>
            </router-link>
            <button v-else type="button" class="tool-row" @click="activate(entry.action)">
              <span><strong>{{ entry.text }}</strong><small>{{ entry.detail }}</small></span>
              <span aria-hidden="true">›</span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>

<script setup>
import RbIcon from '../components/icons/RbIcon.vue'

const emit = defineEmits(['open-shelf', 'open-scan', 'open-sealed'])
const activate = action => emit(action)

const groups = [
  { title: 'Collect', icon: 'binder', entries: [
    { to: '/binder', text: 'Binder dashboard', detail: 'Shelves, value history and set progress' },
    { action: 'open-shelf', text: 'Open a shelf', detail: 'Add, organize or import your collection' },
    { action: 'open-scan', text: 'Scan a card', detail: 'Identify a printing from the camera or a photo' },
    { to: '/search', text: 'Search cards', detail: 'Find printings and recorded prices' },
    { to: '/sets', text: 'Browse sets', detail: 'Explore supported games and sets' },
    { action: 'open-sealed', text: 'Add sealed', detail: 'Add a sealed product to your shelf' },
  ] },
  { title: 'Trade & sell', icon: 'swap', entries: [
    { to: '/booth', text: 'My booths', detail: 'Inventory, Table Mode and sharing' },
    { to: { path: '/booth', hash: '#wantlist' }, text: 'Wantlist', detail: 'Keep track of the cards you’re chasing' },
    { to: { path: '/booth', hash: '#saved-shops' }, text: 'Saved shops & booth scanner', detail: 'Scan a booth QR and compare listings' },
    { to: '/trade', text: 'Trade tools', detail: 'Compare collections and look for matches' },
    { to: '/trade/analyzer', text: 'Trade Analyzer', detail: 'Compare both sides of a deal' },
  ] },
  { title: 'Decks & settings', icon: 'shelf', entries: [
    { to: '/decks', text: 'Decks', detail: 'Build decks and check what you own' },
    { to: '/decks/meta', text: 'Meta decks', detail: 'Browse and import popular deck lists' },
    { to: '/settings', text: 'Settings & data', detail: 'Backup, restore, transfer, alerts and preferences' },
    { to: '/workspaces', text: 'Switch workspace', detail: 'Choose Binder or Booth' },
    { to: '/guide/shelves', text: 'Shelf guide', detail: 'Learn how to organize your collection' },
  ] },
]
</script>

<style scoped>
.all-tools { max-width: 65rem; margin: clamp(.75rem, 3vw, 2rem) auto; }
.all-tools header { margin: 0 0 1.2rem; }
.all-tools header h1 { font-size: clamp(2rem, 5vw, 3.4rem); line-height: 1; font-weight: 900; letter-spacing: -.05em; margin: .2em 0; }
.all-tools header p, .tool-row small { color: var(--text-secondary); }
.tools-kicker { font-size: .75rem; font-weight: 850; text-transform: uppercase; letter-spacing: .1em; }
.tools-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16.8rem), 1fr)); gap: .9rem; align-items: start; }
.tools-group h2 { display: flex; align-items: center; gap: .55rem; font-weight: 850; font-size: 1.24rem; line-height: 1.2; margin: 0 0 .6rem; }
.tools-group ul { list-style: none; padding: 0; margin: 0; }
.tools-group li + li { border-top: var(--bw) solid var(--border); }
.tool-row { min-height: 44px; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: .7rem; padding: .5rem .3rem; text-align: left; background: transparent; border: 0; color: var(--ink); }
.tool-row:hover { background: var(--bg-secondary); text-decoration: none; }
.tool-row small { display: block; font-size: .76rem; margin-top: .1rem; }
</style>
