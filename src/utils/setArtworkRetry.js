import { onMounted, onUnmounted, ref } from 'vue'

// A browser can bring a PWA back online without remounting the set route.
// Notify only failed artwork; loaded cards keep their decoded image.
export function useSetArtworkRetry() {
  const signal = ref(0)
  const reconnect = () => { signal.value++ }
  onMounted(() => window.addEventListener('online', reconnect))
  onUnmounted(() => window.removeEventListener('online', reconnect))
  return signal
}
