// Loopback Vite preview and tests only. This is intentionally absent from
// the deployed function. A restart discards every locally generated code.
export function memoryDeckStore({ maxEntries = 1000, maxBytes = 1024 * 1024 } = {}) {
  const records = new Map()
  let used = 0
  return {
    async get(code) {
      const value = records.get(code)
      return value ? Buffer.from(value) : null
    },
    async putIfAbsent(code, bytes) {
      const existing = records.get(code)
      if (existing) return Buffer.from(existing)
      if (records.size >= maxEntries || used + bytes.length > maxBytes) throw new Error('Deck store full')
      records.set(code, Buffer.from(bytes))
      used += bytes.length
      return null
    },
  }
}
