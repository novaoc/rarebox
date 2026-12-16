<template>
  <section class="set-tracker" aria-label="Master Set checklist">
    <div class="set-tracker-copy">
      <strong>Master Set</strong>
      <span v-if="tracked">{{ owned }} owned{{ missing != null ? ' · ' + missing + ' missing' : '' }}</span>
      <span v-else>Track what’s missing without adding cards you don’t own.</span>
    </div>
    <label class="set-tracker-shelf">
      Shelf
      <select class="input" v-model="shelfId" :disabled="!store.initialized || saving" @change="saveError = false">
        <option v-for="p in store.portfolios" :value="p.id" :key="p.id">{{ p.name }}</option>
        <option value="">＋ New shelf…</option>
      </select>
    </label>
    <label v-if="!shelfId" class="set-tracker-shelf">
      Shelf name
      <input class="input" v-model.trim="newName" :placeholder="set.name" maxlength="80" />
    </label>
    <span v-if="saving" role="status">Saving checklist…</span>
    <div v-else-if="saveError" role="alert">
      Couldn’t save your checklist on this device.
      <button type="button" class="btn btn-secondary" @click="track">Retry save</button>
    </div>
    <router-link v-else-if="tracked" class="btn btn-primary" :to="huntRoute(shelf.id, key)">
      {{ missing === 0 ? 'View Master Set' : 'Hunt missing cards' }}
    </router-link>
    <button v-else type="button" class="btn btn-secondary" :disabled="!store.initialized || !set.id || (!!shelfId && !shelf)" @click="track">
      Track Master Set
    </button>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { usePortfolioStore } from '../stores/portfolio'
import { huntRoute, masterKey, setItems, uniquePrintings } from '../utils/binderProgress'

const props = defineProps({
  game: { type: String, required: true },
  set: { type: Object, required: true },
  lang: { type: String, default: 'en' },
  total: { type: Number, default: null },
})
const store = usePortfolioStore()
const router = useRouter()
const shelfId = ref('')
const newName = ref('')
const saving = ref(false)
const saveError = ref(false)
const key = computed(() => masterKey(props.game, props.set.id, props.lang))
const shelf = computed(() => store.portfolios.find(p => p.id === shelfId.value))
const tracked = computed(() => shelf.value?.masterSets?.[key.value])
const owned = computed(() => uniquePrintings(setItems(shelf.value, props.game, props.set, props.lang)))
const missing = computed(() => {
  const total = tracked.value?.total || props.total
  return total ? Math.max(0, total - owned.value) : null
})

// Resume an existing checklist first, then prefer the current shelf.
watch([() => store.initialized, key], () => {
  const p = store.portfolios.find(p => p.masterSets?.[key.value])
    || store.portfolios.find(p => p.id === store.activePortfolioId)
    || store.portfolios[0]
  shelfId.value = p?.id || ''
  newName.value = ''
  saveError.value = false
}, { immediate: true })

async function track() {
  if (!store.initialized || !props.set.id || saving.value || (tracked.value && !saveError.value)) return
  const route = router.currentRoute.value
  const targetKey = key.value
  const target = shelfId.value ? shelf.value : store.createPortfolio(newName.value || props.set.name)
  if (!target) return
  shelfId.value = target.id
  if (!tracked.value) store.showcaseMasterSet(target.id, targetKey, {
    game: props.game, name: props.set.name, setId: props.set.id,
    lang: props.lang, logo: props.set.logo || props.set.images?.logo || '',
    total: props.total || null,
  })
  saving.value = true
  try {
    // Do not expose a working Hunt URL until the actual checklist is durable.
    if (!await store.persistNow()) throw new Error('Checklist save failed')
    if (route === router.currentRoute.value && key.value === targetKey && target.id === shelfId.value) {
      await router.push(huntRoute(target.id, targetKey))
    }
  } catch {
    if (key.value === targetKey) saveError.value = true
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.set-tracker {
  display: flex; flex-wrap: wrap; align-items: end; gap: .75rem;
  padding: .9rem 0; margin-bottom: 1rem; border-block: 1px solid var(--border);
}
.set-tracker-copy { flex: 1 1 14rem; align-self: center; display: grid; gap: .25rem; }
.set-tracker-copy span, .set-tracker-shelf { color: var(--text-secondary); font-size: .82rem; }
.set-tracker-shelf { display: grid; gap: .25rem; min-width: 0; flex: 0 1 12rem; }
.set-tracker .input, .set-tracker .btn { min-width: 0; width: 100%; min-height: 44px; }
.set-tracker .btn { width: auto; white-space: normal; }
@media (max-width: 560px) {
  .set-tracker-shelf, .set-tracker .btn { flex: 1 1 100%; }
}
</style>
