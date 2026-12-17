<template>
  <div class="show-view">
    <section class="rail-heading">
      <div>
        <p class="rail-kicker">Collector · Card show</p>
        <h1>{{ showToday ? 'On the floor' : 'Plan a show' }}</h1>
      </div>
      <router-link v-if="showToday" class="btn btn-primary" to="/booth?scan=1">Scan a booth</router-link>
    </section>
    <section class="show-plan card">
      <template v-if="showToday">
        <p>Today your wantlist opens first. Your Binder returns tomorrow ({{ event.zone }}).</p>
        <button class="btn btn-secondary" @click="leave">End show mode</button>
      </template>
      <template v-else>
        <p v-if="event && event.date >= today">Scheduled for <strong>{{ event.date }}</strong> · {{ event.zone }}.</p>
        <p>Open your wantlist instead of your portfolio for one day. This uses your device’s time zone, not your location.</p>
        <form class="rail-actions" @submit.prevent="plan">
          <label>Show date<input v-model="date" class="input" type="date" required :min="today" /></label>
          <button class="btn btn-primary" :disabled="!date || date < today">{{ date === today ? 'Start today' : 'Save date' }}</button>
          <button v-if="event" type="button" class="btn btn-ghost" @click="cancel">Clear date</button>
        </form>
        <p v-if="role === 'vendor'">Scheduling makes Binder your default. Your booth and listings stay intact.</p>
      </template>
      <p v-if="message" role="status">{{ message }}</p>
    </section>
    <nav class="rail-actions" aria-label="Show tools">
      <router-link v-if="!showToday" class="btn btn-secondary" to="/booth?scan=1">Scan a booth</router-link>
      <router-link class="btn btn-secondary" to="/search">Check a price</router-link>
      <router-link class="btn btn-secondary" to="/sets?tab=master">Master Sets</router-link>
      <router-link class="btn btn-secondary" to="/trade/analyzer?from=show">Compare a trade</router-link>
      <router-link class="btn btn-secondary" to="/booth">Saved shops</router-link>
    </nav>
    <WantlistPanel />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../composables/useWorkspace'
import WantlistPanel from '../components/WantlistPanel.vue'
const router = useRouter()
const { today, role, event, showToday, schedule, cancel } = useWorkspace()
const date = ref(event.value?.date >= today.value ? event.value.date : today.value)
const message = ref('')
function plan() {
  message.value = schedule(date.value) ? 'Show day set.' : 'Choose today or a future date.'
}
function leave() {
  cancel()
  router.replace('/')
}
</script>

<style scoped>
.show-view { max-width: 860px; margin: auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; }
.show-plan { display: grid; gap: 12px; justify-items: start; color: var(--text-secondary); }
.show-plan label { font-weight: 700; flex: 0 1 14rem; min-width: 0; }
.show-plan input { margin-top: 4px; width: 100%; }
.show-plan form { align-items: flex-end; }
.show-view :deep(.booth-section-head) { flex-wrap: wrap; gap: 8px; }
@media (max-width: 380px) { .show-view :deep(.wl-controls) { flex-wrap: wrap; } }
</style>
