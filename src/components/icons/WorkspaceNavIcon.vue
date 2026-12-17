<template>
  <svg class="workspace-glyph" width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <template v-if="name === 'binder'">
      <path class="inlay" d="M8.5 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h2.5Z" />
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8.5 4v16M12.25 8h4.25v5h-4.25z" />
    </template>
    <template v-else-if="name === 'search'">
      <circle class="inlay" cx="10.5" cy="10.5" r="5.75" />
      <circle cx="10.5" cy="10.5" r="5.75" />
      <path d="m15 15 4.5 4.5" />
    </template>
    <template v-else-if="name === 'add'">
      <rect class="inlay" x="3.5" y="3.5" width="17" height="17" rx="5" />
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <path d="M12 8v8m-4-4h8" />
    </template>
    <template v-else-if="name === 'sets'">
      <path class="inlay" d="m12 3.5 8.5 4.25L12 12 3.5 7.75 12 3.5Z" />
      <path d="m12 3.5 8.5 4.25L12 12 3.5 7.75 12 3.5Zm-8.5 8.75L12 16.5l8.5-4.25m-17 4.5L12 21l8.5-4.25" />
    </template>
    <template v-else-if="name === 'trade'">
      <path class="inlay" d="M6 8h12v8H6Z" />
      <path d="m15.5 4.5 4 3.5-4 3.5M4.5 8h15m-11 4.5-4 3.5 4 3.5m11-3.5h-15" />
    </template>
    <template v-else-if="name === 'booth'">
      <path class="inlay" d="M6 5.5h12l3 5H3l3-5Z" />
      <path d="M6 5.5h12l3 5H3l3-5Zm0 5v8h12v-8m-8 8V15h4v3.5m-4.5-13-1 5m6-5 1 5" />
    </template>
    <template v-else-if="name === 'stock'">
      <path class="inlay" d="m12 4 8 4-8 4-8-4 8-4Z" />
      <path d="m12 4 8 4v8l-8 4-8-4V8l8-4Zm0 8v8m-8-12 8 4 8-4m-12-2 8 4" />
    </template>
    <template v-else-if="name === 'wants'">
      <path class="inlay" d="M8 5h8v13l-4-2.75L8 18V5Z" />
      <path d="M6 4.5h12a1 1 0 0 1 1 1v14l-7-4.25-7 4.25v-14a1 1 0 0 1 1-1Zm3.5 4.25h5" />
    </template>
    <template v-else-if="name === 'qr'">
      <path class="inlay" d="M8 8h3v3H8zm5 0h3v3h-3zm-5 5h3v3H8z" />
      <path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M8 8h3v3H8zm5 0h3v3h-3zm-5 5h3v3H8zm5 0h3v3h-3" />
    </template>
  </svg>
</template>

<script setup>
defineProps({ name: { type: String, required: true } })
</script>

<style scoped>
.workspace-glyph { display: block; }
.inlay { fill: var(--nav-hue); fill-opacity: .28; stroke: none; }
</style>
