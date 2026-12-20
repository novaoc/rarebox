<template>
  <div ref="host" :style="{ minHeight: typeof height === 'number' ? height + 'px' : height }">
    <Chart v-if="visible" v-bind="$attrs" :height="height" />
  </div>
</template>

<script setup>
import { defineAsyncComponent, ref, onMounted, onBeforeUnmount } from 'vue'

defineOptions({ inheritAttrs: false })
defineProps({ height: [Number, String] })
const Chart = defineAsyncComponent(() => import('vue3-apexcharts'))
const host = ref(null)
const visible = ref(false)
let observer
onMounted(() => {
  if (!window.IntersectionObserver) {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return
    visible.value = true
    observer.disconnect()
  }, { rootMargin: '160px' })
  observer.observe(host.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>
