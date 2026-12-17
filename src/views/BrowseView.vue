<template>
  <div class="browse-view">
    <nav class="set-tabs" aria-label="Explore sets and checklists">
      <router-link to="/sets" :aria-current="!master ? 'page' : null">Explore Sets</router-link>
      <router-link to="/sets?tab=master" :aria-current="master ? 'page' : null">
        Master Sets <span v-if="rows.length">{{ rows.length }}</span>
      </router-link>
    </nav>

    <section v-if="master" class="master-list">
      <header class="master-head">
        <h2>Your checklists</h2>
        <router-link class="btn btn-secondary" to="/sets">Choose a set</router-link>
      </header>
      <p v-if="!store.initialized" role="status">Opening shelves…</p>
      <p v-else-if="!rows.length">
        Open a set and choose <strong>Track Master Set</strong>. Start with an empty shelf
        or see which cards you’re missing from one you already have.
      </p>
      <article v-for="r in rows" :key="r.portfolioId + ':' + r.key" class="master-row">
        <div class="master-heading">
          <span>{{ gameNames[r.game] || r.game }} · {{ r.lang === 'ja' ? 'JP' : 'EN' }}</span>
          <h3>{{ r.name }}</h3>
          <router-link :to="{ name: 'Portfolio', params: { id: r.portfolioId } }">{{ r.portfolioName }}</router-link>
        </div>
        <div class="master-progress">
          <span>{{ r.owned }}{{ r.total ? ' / ' + r.total : '' }} owned</span>
          <progress v-if="r.total" :aria-label="r.name + ' completion'" :value="r.owned" :max="r.total" />
        </div>
        <router-link class="btn btn-secondary" :to="huntRoute(r.portfolioId, r.key)">
          {{ r.complete ? 'View cards' : r.missing == null ? 'Hunt missing cards' : 'Hunt ' + r.missing + ' missing' }}
        </router-link>
      </article>
    </section>

    <div v-else class="tcg-grid">
      <component
        v-for="t in tcgs"
        :key="t.id"
        :is="t.available ? 'router-link' : 'div'"
        :to="t.available ? t.route : undefined"
        class="tcg-tile"
        :class="{ 'tcg-disabled': !t.available }"
      >
        <div aria-hidden="true" class="tcg-logo" v-html="t.logoSvg"></div>
        <div class="tcg-body">
          <div class="tcg-name">{{ t.name }}</div>
          <div class="tcg-tagline">{{ languages(t) }}</div>
        </div>
        <span v-if="!t.available" class="badge tcg-soon">Soon</span>
        <template v-else>
          <!-- Binder completion, visible at the hub level -->
          <span v-if="completion[t.id]" class="badge badge-accent tcg-completion">{{ completion[t.id].pct }}%</span>
          <span class="tcg-arrow" aria-hidden="true">→</span>
        </template>
      </component>
    </div>

    <!-- Browse-adjacent destinations (relocated from the old More tab) -->
    <div class="hub-links mt-4">
      <router-link to="/decks" class="card hub-link">
        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 2h10"/><path d="M5 6h14"/><rect width="18" height="12" x="3" y="10" rx="2"/></svg>
        <span class="hub-link-body">
          <span class="hub-link-name">Decks</span>
          <span class="hub-link-sub">Build, price, and import the current meta</span>
        </span>
        <span class="tcg-arrow" aria-hidden="true">→</span>
      </router-link>
      <router-link to="/booth" class="card hub-link">
        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 11.5V21h14v-9.5"/><path d="M9 21v-6h6v6"/></svg>
        <span class="hub-link-body">
          <span class="hub-link-name">Card Booth</span>
          <span class="hub-link-sub">Sell IRL — QR booth, table mode, wantlist matching</span>
        </span>
        <span class="tcg-arrow" aria-hidden="true">→</span>
      </router-link>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { TCGS } from '../services/tcg/providers'
import { usePortfolioStore } from '../stores/portfolio'
import { useRoute } from 'vue-router'
import { binderRows, gameCompletion, huntRoute } from '../utils/binderProgress'

const route = useRoute()
const master = computed(() => route.query.tab === 'master')
const tcgs = TCGS
const gameNames = Object.fromEntries(tcgs.map(game => [game.id, game.name]))
const languages = t => t.id === 'pokemon' || t.id === 'one-piece' ? 'English · Japanese' : 'English'
const rows = computed(() => binderRows(store.portfolios))
const store = usePortfolioStore()
const completion = computed(() => gameCompletion(store.portfolios))
</script>

<style scoped>
.browse-view { max-width: 1000px; margin: 0 auto; }
.set-tabs { display: flex; flex-wrap: wrap; gap: 1rem; border-bottom: 1px solid var(--border-subtle); margin-bottom: 1.25rem; }
.set-tabs a { display: inline-flex; align-items: center; min-height: 48px; font-weight: 750; color: var(--text-secondary); border-bottom: 3px solid transparent; text-decoration: none; }
.set-tabs a[aria-current="page"] { color: var(--text-primary); border-color: var(--accent); }
.set-tabs span { margin-left: .35rem; font-size: .8rem; font-variant-numeric: tabular-nums; }
.master-head, .master-row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
.master-head { margin-bottom: 1rem; }
.master-row { padding: 1rem 0; border-bottom: 1px solid var(--border-subtle); }
.master-heading { flex: 2 1 14rem; overflow-wrap: anywhere; }
.master-heading span { color: var(--text-secondary); font-size: .82rem; }
.master-heading a { display: inline-flex; align-items: center; min-height: 44px; text-decoration: underline; }
.master-progress { flex: 1 1 9rem; min-width: 0; font-variant-numeric: tabular-nums; }
.master-progress progress { display: block; width: 100%; height: .68rem; accent-color: var(--accent); }
.master-list .btn { min-height: 44px; white-space: normal; }
@media (max-width: 520px) {
  .master-row { gap: .55rem; }
  .master-heading { flex-basis: 100%; }
  .master-progress { flex-basis: 7rem; }
  .master-progress span { font-size: .82rem; }
}
.tcg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  gap: 14px;
}

.tcg-tile {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  box-shadow: var(--shadow-xs);
  text-decoration: none;
  color: var(--text-primary);
  overflow: hidden;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.tcg-tile:hover { transform: translate(-1px, -1px); box-shadow: var(--shadow-sm); }
.tcg-disabled { opacity: 0.55; cursor: not-allowed; box-shadow: none; }
.tcg-disabled:hover { transform: none; box-shadow: none; }

.tcg-logo {
  /* the brand SVGs are 200x80 — give them a wide stage, not a square */
  width: 112px;
  min-width: 112px;
  height: 68px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fff;
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  box-shadow: var(--shadow-pressed);
  padding: 6px 8px;
}
.tcg-logo :deep(svg) { width: 100%; height: 100%; }
/* dark: the white stage glares on coal — logos sit on a card surface */
:root[data-theme='dark'] .tcg-logo { background: var(--bg-card); }

.tcg-body { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.tcg-name { font-size: 15px; font-weight: 700; }
.tcg-tagline { font-size: 12px; color: var(--text-muted); margin-top: 3px; }

.tcg-arrow { color: var(--text-muted); font-size: 18px; flex-shrink: 0; transition: transform 0.12s ease, color 0.12s ease; }
.tcg-tile:hover .tcg-arrow { color: var(--ink); transform: translateX(2px); }
.tcg-soon { flex-shrink: 0; background: var(--bg-secondary); color: var(--text-secondary); }

@media (prefers-reduced-motion: reduce) {
  .tcg-tile { transition: none; }
  .tcg-tile:hover { transform: none; }
}
@media (max-width: 480px) {
  .tcg-logo { width: 80px; min-width: 80px; height: 50px; }
  .tcg-tile { gap: .55rem; padding: .7rem; }
  .tcg-name { font-size: .9rem; }
}

@media (max-width: 350px) { .tcg-logo { display: none; } .set-tabs { gap: .5rem; font-size: .83rem; } }
.tcg-completion { font-family: var(--font-mono, monospace); flex-shrink: 0; }

.hub-links { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); }
.hub-link { display: flex; align-items: center; gap: 14px; padding: 16px 18px; text-decoration: none; color: var(--ink); min-height: 64px; }
.hub-link:hover { text-decoration: none; transform: translate(-1px, -1px); box-shadow: var(--shadow-sm); }
.hub-link-body { min-width: 0; overflow-wrap: anywhere; display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
.hub-link-name { font-weight: 800; font-size: 15px; }
.hub-link-sub { font-size: 12.5px; color: var(--text-secondary); }

</style>
