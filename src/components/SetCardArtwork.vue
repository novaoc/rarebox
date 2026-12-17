<template>
  <span class="set-art">
    <img v-if="source" :key="attempt + ':' + source" :src="source" :alt="name"
      :loading="eager ? 'eager' : 'lazy'" decoding="async" draggable="false"
      :class="{ 'is-loaded': loaded }" @load="onLoad" @error="onError" />
    <span v-if="!loaded" class="set-art-placeholder" :aria-hidden="source ? 'true' : undefined">
      <span>{{ name }}</span><small v-if="number">#{{ number }}</small>
    </span>
    <button v-if="failed" type="button" class="set-art-retry" :aria-label="'Retry image for ' + name"
      @click.stop="retry">Retry image</button>
  </span>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
const props = defineProps({
  name: { type: String, required: true },
  number: { type: [String, Number], default: '' },
  primary: { type: String, default: '' },
  alternate: { type: String, default: '' },
  eager: { type: Boolean, default: false },
  retrySignal: { type: Number, default: 0 },
})
const attempt = ref(0)
const loaded = ref(false)
const failed = ref(false)
const index = ref(0)
const sources = computed(() => [...new Set([props.primary, props.alternate].filter(Boolean))])
const source = computed(() => failed.value ? '' : sources.value[index.value] || '')
function retry() {
  attempt.value++
  index.value = 0
  loaded.value = false
  failed.value = false
}
function onLoad(event) {
  if (event.currentTarget.naturalWidth > 0) loaded.value = true
}
function onError(event) {
  loaded.value = false
  // The app-level offline handler swaps the URL in capture phase. Keep
  // the element mounted so that sleeve can load and the URL can be restored.
  if (!navigator.onLine && event.currentTarget.dataset.oaSrc) return
  if (navigator.onLine && index.value + 1 < sources.value.length) index.value++
  else failed.value = true
}
watch(sources, retry)
watch(() => props.retrySignal, () => { if (failed.value) retry() })
</script>

<style scoped>
.set-art { position: absolute; inset: 4px; display: block; }
.set-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0; pointer-events: none; }
.set-art img.is-loaded { opacity: 1; }
.set-art-placeholder { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; gap: 4px; padding: 6px; text-align: center; background: var(--bg-secondary); color: var(--text-secondary); font-size: .7rem; }
.set-art-placeholder small { color: var(--text-muted); }
.set-art-retry { position: absolute; z-index: 2; inset: auto 0 0; min-height: 44px; background: var(--bg-card); color: var(--text-primary); font: inherit; font-size: .7rem; border: 1px solid var(--border-subtle); border-radius: 6px; }
</style>
