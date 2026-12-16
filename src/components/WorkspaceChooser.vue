<template>
  <section class="workspace-picker" aria-labelledby="workspace-heading" data-workspace-picker>
    <header class="workspace-heading">
      <p class="workspace-kicker">{{ first ? 'Welcome to Rarebox' : 'Rarebox workspaces' }}</p>
      <h1 id="workspace-heading">Binder &amp; Booth</h1>
      <p>One collection, two ways to work. Switch back any time.</p>
    </header>
    <div class="workspace-doors">
      <article class="card workspace-door binder-door">
        <div class="workspace-door-top">
          <span class="badge badge-info">Collector</span>
          <RbIcon name="binder" :size="68" />
        </div>
        <h2>The Binder</h2>
        <p>Organize your shelves, track value over time, and keep a wantlist for the cards you’re chasing.</p>
        <button type="button" class="btn btn-primary" data-workspace-choice="collector" @click="choose('collector')">Open Binder</button>
      </article>
      <article class="card workspace-door booth-door">
        <div class="workspace-door-top">
          <span class="badge badge-accent">Vendor</span>
          <RbIcon name="box" :size="68" />
        </div>
        <h2>The Booth</h2>
        <p>Set up an event table, manage listings, and record sales or trades in Table Mode.</p>
        <button type="button" class="btn btn-primary" data-workspace-choice="vendor" @click="choose('vendor')">Open Booth</button>
      </article>
    </div>
    <p class="workspace-foot"><RbIcon name="lock" :size="22" /><span>This choice stays on this device. It doesn’t move your cards or booths.</span></p>
    <router-link v-if="!first" to="/tools" class="btn btn-secondary">All tools</router-link>
  </section>
</template>

<script setup>
import { inject } from 'vue'
import RbIcon from './icons/RbIcon.vue'
import { workspaceContext } from '../utils/workspaces.js'

defineProps({ first: Boolean })
const { choose } = inject(workspaceContext)
</script>

<style scoped>
.workspace-picker { max-width: 55rem; margin: clamp(1.25rem, 5vw, 3.8rem) auto 0; }
.workspace-heading { margin-bottom: clamp(1rem, 3.5vw, 2rem); }
.workspace-heading h1 {
  font-size: clamp(2.25rem, 7vw, 5rem);
  font-weight: 900;
  letter-spacing: -.065em;
  line-height: .96;
  color: var(--ink);
  margin: .28em 0 .18em;
}
.workspace-heading p, .workspace-door p, .workspace-foot { color: var(--text-secondary); }
.workspace-kicker { font-size: .75rem; font-weight: 850; text-transform: uppercase; letter-spacing: .1em; }
.workspace-doors { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(.82rem, 2.5vw, 1.5rem); }
.workspace-door { display: flex; flex-direction: column; min-width: 0; align-items: flex-start; gap: .5rem; overflow-wrap: anywhere; }
.workspace-door-top { width: 100%; display: flex; align-items: flex-start; justify-content: space-between; gap: .35rem; }
.workspace-door-top svg { flex-shrink: 0; }
.workspace-door h2 { color: var(--ink); font-size: clamp(1.65rem, 4vw, 2.6rem); line-height: 1; font-weight: 900; letter-spacing: -.045em; margin: 0; }
.workspace-door p { max-width: 34ch; margin: 0 0 .5rem; }
.workspace-door button { margin-top: auto; min-height: 44px; }
.binder-door { border-top: .4rem solid var(--info); }
.booth-door { border-top: .4rem solid var(--accent); }
.workspace-foot { display: flex; align-items: center; gap: .45rem; font-size: .82rem; margin: 1.05rem 0; }
.workspace-foot svg { flex: none; }
@media(max-width: 590px) {
  .workspace-heading h1 { font-size: clamp(2.25rem, 10vw, 3.65rem); }
  .workspace-doors { grid-template-columns: 1fr; }
  .workspace-door { position: relative; gap: .48rem; }
  .workspace-door-top svg { position: absolute; inset: .55rem .65rem auto auto; width: 50px; height: 50px; }
  .workspace-door h2 { padding-right: 2.8rem; }
}
</style>
