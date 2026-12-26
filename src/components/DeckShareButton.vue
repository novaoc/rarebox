<template>
  <button class="btn btn-primary" :disabled="!deck.cards.length" @click="open">Share deck</button>
  <dialog ref="dialog" class="modal deck-share" aria-label="Share deck" @click.self="dialog.close()" @close="reset">
    <div class="modal-header">
      <h3>Share deck</h3>
      <button class="btn btn-ghost btn-icon" aria-label="Close" @click="dialog.close()">✕</button>
    </div>
    <div class="modal-body">
      <p>Anyone with the link can read this deck’s name and card list. Your shelves and prices stay private.</p>
      <template v-if="url">
        <section v-for="item in links" :key="item.label" class="link-block">
          <div class="link-title">
            <strong>{{ item.label }}</strong>
            <span class="text-muted">{{ item.url.length }} characters</span>
          </div>
          <input class="input" :aria-label="item.label" :value="item.url" readonly @click="$event.target.select()" />
          <p v-if="!item.short && url.length > 2000" class="text-secondary">Some chats may cut off this link.</p>
          <div class="modal-footer">
            <button v-if="nativeShare" class="btn btn-secondary" :aria-label="'Share ' + item.label.toLowerCase()" @click="share(item.url)">Share via…</button>
            <button class="btn btn-primary" @click="copy(item)">
              {{ copied === item.url ? 'Copied!' : item.short ? 'Copy short link' : 'Copy link' }}
            </button>
          </div>
        </section>
        <div class="short-option">
          <p class="text-secondary" :id="hintId">{{ hint }}</p>
          <button v-if="!shortUrl" class="btn btn-secondary shorten" :aria-describedby="hintId"
            :disabled="!online || shortening" @click="shorten">
            {{ shortening ? 'Shortening…' : 'Shorten for socials' }}
          </button>
        </div>
      </template>
      <p v-else-if="!error" role="status">Preparing link…</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
  </dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, useId } from 'vue'
import { deckShareUrl } from '../utils/deckShare.js'
import { shortenWithTinyUrl } from '../utils/shortLink.js'

const props = defineProps({ deck: { type: Object, required: true } })
const dialog = ref(null)
const url = ref('')
const shortUrl = ref('')
const copied = ref('')
const error = ref('')
const online = ref(true)
const shortening = ref(false)
const nativeShare = typeof navigator.share === 'function'
const hintId = useId()
const links = computed(() => [
  { label: 'Full deck link', url: url.value },
  { label: 'Short deck link', url: shortUrl.value, short: true },
].filter(item => item.url))
const hint = computed(() => {
  if (!online.value) return 'You’re offline. You can still copy the full link. Short links need internet access.'
  if (shortUrl.value) return 'The TinyURL link opens the same snapshot online. For a direct deck preview, use the full link.'
  return 'Shortening sends the full deck link to TinyURL. Opening the short link requires internet access.'
})

let revision = 0
let request
function cancelRequest() {
  request?.abort()
  request = null
  shortening.value = false
}

function onConnectivity() {
  online.value = navigator.onLine !== false
  if (!online.value) cancelRequest()
}

function reset() {
  revision++
  cancelRequest()
  window.removeEventListener('online', onConnectivity)
  window.removeEventListener('offline', onConnectivity)
  url.value = shortUrl.value = copied.value = error.value = ''
}
onBeforeUnmount(reset)

async function open() {
  reset()
  const run = revision
  onConnectivity()
  window.addEventListener('online', onConnectivity)
  window.addEventListener('offline', onConnectivity)
  dialog.value.showModal()
  try {
    const full = await deckShareUrl(props.deck)
    if (run === revision) url.value = full
  } catch (err) {
    if (run !== revision) return
    error.value = err instanceof RangeError
      ? 'This deck is too large for one link. Try a smaller list.'
      : 'Couldn’t make a link. Check the deck name, card details and quantities.'
  }
}

async function shorten() {
  if (!online.value || !url.value || shortUrl.value || shortening.value) return
  const current = new AbortController()
  request = current
  shortening.value = true
  error.value = ''
  try {
    const short = await shortenWithTinyUrl(url.value, current.signal)
    if (!current.signal.aborted) shortUrl.value = short
  } catch {
    if (!current.signal.aborted) error.value = 'Couldn’t shorten this deck link. Try again or copy the full link.'
  } finally {
    if (request === current) {
      request = null
      shortening.value = false
    }
  }
}

async function copy(item) {
  error.value = copied.value = ''
  try {
    await navigator.clipboard.writeText(item.url)
    copied.value = item.url
  } catch {
    const input = dialog.value?.querySelector(`input[aria-label="${item.label}"]`)
    input?.focus()
    input?.select()
    error.value = 'Copy the selected link using your device’s copy command.'
  }
}

async function share(value) {
  error.value = ''
  try { await navigator.share({ title: props.deck.name, url: value }) }
  catch (err) { if (err.name !== 'AbortError') error.value = 'Sharing failed. Copy the link instead.' }
}
</script>

<style scoped>
.deck-share { margin: auto; color: var(--text-primary); width: min(460px, 94vw); padding: 0; }
.deck-share[open] { border: var(--bw) solid var(--ink); border-radius: var(--radius-lg); }
.deck-share::backdrop { background: color-mix(in srgb, var(--ink) 35%, transparent); }
.modal-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding-bottom: 20px; }
.link-block, .short-option { display: grid; gap: 10px; }
.link-title { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 4px; }
.link-title span, .text-secondary { font-size: 13px; }
.link-block input { min-width: 0; font: 13px monospace; }
.modal-footer { margin: 0; padding: 0; border: none; flex-wrap: wrap; }
.short-option, .link-block + .link-block { border-top: var(--bw) solid var(--border-subtle); padding-top: 14px; }
.btn { min-height: 44px; }
.modal-footer .btn { flex-grow: 1; }
</style>
