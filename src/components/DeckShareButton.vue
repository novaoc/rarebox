<template>
  <button class="btn btn-primary" :disabled="!deck.cards.length" @click="open">Share deck</button>
  <dialog ref="dialog" class="modal deck-share" aria-label="Share deck" @click.self="dialog.close()" @close="cancel">
    <div class="modal-header">
      <h3>Share deck</h3>
      <button class="btn btn-ghost btn-icon" aria-label="Close" @click="dialog.close()">✕</button>
    </div>
    <div class="modal-body">
      <p>Anyone with this link can read the deck name and card list. Keep personal details out of the name. Previews and visits send the link to Rarebox. Your shelves and prices stay private.</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="url">
        <input ref="link" class="input" :aria-label="short ? 'Short deck link' : 'Full deck link'" :value="url" readonly @click="$event.target.select()" />
        <p class="text-muted">{{ url.length }} characters · {{ url.length > 2000 ? 'Some chats may truncate this link. Check the full link before sending.' : 'Edits won’t change this snapshot.' }}</p>
        <template v-if="available">
          <p v-if="!short" class="text-muted">Create a public copy of this deck name and list on the local preview server. Local links expire when the server stops.</p>
          <p v-else class="text-muted">Local preview only. This link works on this device until the preview server stops.</p>
          <button v-if="!short" class="btn btn-secondary" :disabled="creating" @click="create">
            {{ creating ? 'Creating…' : 'Create short link' }}
          </button>
          <button v-else class="btn btn-secondary" @click="useFull">Use full link</button>
        </template>
      </template>
      <p v-else-if="!error" role="status">Preparing link…</p>
    </div>
    <div class="modal-footer" v-if="url">
      <button v-if="nativeShare" class="btn btn-secondary" @click="share">Share via…</button>
      <button class="btn btn-primary" @click="copy">{{ copied ? 'Copied!' : 'Copy link' }}</button>
    </div>
  </dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { deckShareUrl } from '../utils/deckShare.js'
import { createShortLink, localLinksAvailable } from '../utils/shortDeck.js'

const props = defineProps({ deck: { type: Object, required: true } })
const dialog = ref(null)
const link = ref(null)
const full = ref('')
const short = ref('')
const url = computed(() => short.value || full.value)
const available = ref(false)
const creating = ref(false)
const copied = ref(false)
const error = ref('')
const nativeShare = typeof navigator.share === 'function'

let generation = 0
function cancel() { generation++ }
onBeforeUnmount(cancel)

async function open() {
  const run = ++generation
  full.value = short.value = error.value = ''
  available.value = creating.value = false
  copied.value = false
  dialog.value.showModal()
  try {
    const link = await deckShareUrl(props.deck)
    if (run !== generation) return
    full.value = link
    const enabled = await localLinksAvailable()
    if (run === generation) available.value = enabled
  } catch (err) {
    if (run !== generation) return
    error.value = err instanceof RangeError
      ? 'This deck is too large for one link. Try a smaller list.'
      : 'Couldn’t make a link. Check the deck name, card details and quantities.'
  }
}

function useFull() {
  short.value = error.value = ''
  copied.value = false
}

async function create() {
  const run = generation
  creating.value = true
  error.value = ''
  try {
    const result = await createShortLink(full.value)
    if (run !== generation) return
    short.value = result
    copied.value = false
  } catch {
    if (run === generation) error.value = 'Short link unavailable. You can still copy the full link.'
  } finally {
    if (run === generation) creating.value = false
  }
}

async function copy() {
  const selected = url.value
  try {
    await navigator.clipboard.writeText(selected)
    if (url.value === selected) copied.value = true
  } catch {
    link.value.focus()
    link.value.select()
    error.value = 'Copy the selected link using your device’s copy command.'
  }
}

async function share() {
  try { await navigator.share({ title: props.deck.name, url: url.value }) }
  catch (err) { if (err.name !== 'AbortError') error.value = 'Sharing failed. Copy the link instead.' }
}
</script>

<style scoped>
.deck-share { margin: auto; color: var(--text-primary); width: min(460px, 94vw); padding: 0; }
.deck-share[open] { border: var(--bw) solid var(--ink); border-radius: var(--radius-lg); }
.deck-share::backdrop { background: color-mix(in srgb, var(--ink) 35%, transparent); }
.modal-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding-bottom: 20px; }
.modal-body input { min-width: 0; font: 13px monospace; }
.modal-footer { flex-wrap: wrap; }
.btn { min-height: 44px; }
</style>
