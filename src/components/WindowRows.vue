<script>
import { defineComponent, Fragment, h, ref, shallowRef, onMounted, onBeforeUnmount, onUpdated, watch, nextTick } from 'vue'

// Rows stay in normal flow (including real table rows). Use the grid's
// resolved tracks, so the component never duplicates a CSS breakpoint.
export default defineComponent({
  props: {
    items: { type: Array, required: true },
    tag: { type: String, default: 'div' },
    estimate: { type: Number, required: true },
    local: Boolean,
  },
  setup(props, { slots, expose }) {
    const root = ref()
    const ranges = shallowRef([])
    const sizes = new Map()
    let offsets = [0], columns = 1, width = 0, gap = 0
    let frame, observer, focused = -1
    let average = props.estimate
    const table = props.tag === 'tbody'
    const count = () => Math.ceil(props.items.length / columns)
    function rebuild() {
      offsets = [0]
      for (let i = 0; i < count(); i++) offsets.push(offsets[i] + (sizes.get(i) ?? average) + gap)
    }
    function rowAt(pixel) {
      let lo = 0, hi = Math.max(0, count() - 1)
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (offsets[mid] <= pixel) lo = mid
        else hi = mid - 1
      }
      return lo
    }
    function top() {
      return props.local ? root.value.scrollTop : -root.value.getBoundingClientRect().top
    }
    function update() {
      const el = root.value
      if (!el) return
      const y = top()
      const first = rowAt(y)
      const start = Math.max(0, first - 3)
      const end = Math.min(count(), rowAt(y + (props.local ? el.clientHeight : innerHeight)) + 4)
      const next = []
      function push(from, to) {
        next.push({ from, to, columns })
      }
      // Keep a focused input mounted even when a pointer scrolls far away.
      const pin = Math.floor(focused / columns)
      if (pin >= 0 && pin < start) push(pin, pin + 1)
      push(start, end)
      if (pin >= end && pin < count()) push(pin, pin + 1)
      let cursor = 0
      for (const r of next) {
        r.before = offsets[r.from] - offsets[cursor]
        cursor = r.to
      }
      next.at(-1).after = offsets[count()] - offsets[cursor]
      if (next.length !== ranges.value.length || next.some((row, i) => {
        const old = ranges.value[i]
        return row.from !== old.from || row.to !== old.to || row.columns !== old.columns ||
          row.before !== old.before || row.after !== old.after
      })) ranges.value = next
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update() })
    }
    function measure() {
      const el = root.value
      if (!el || !el.offsetWidth) return
      const css = getComputedStyle(el)
      const tracks = css.display === 'grid' ? css.gridTemplateColumns.split(' ').length : 1
      let dirty = tracks !== columns || width !== el.clientWidth || offsets.length !== count() + 1
      if (width !== el.clientWidth || tracks !== columns) {
        columns = tracks
        width = el.clientWidth
        gap = parseFloat(css.rowGap) || 0
        sizes.clear()
      }
      const measured = new Map()
      for (const child of el.children) {
        if (!child.hasAttribute('data-window-index')) continue
        const row = Math.floor(Number(child.dataset.windowIndex) / columns)
        measured.set(row, Math.max(measured.get(row) || 0, child.offsetHeight))
      }
      if (!sizes.size && measured.size) {
        average = Math.max(1, Math.round([...measured.values()].reduce((a,b) => a+b) / measured.size))
      }
      for (const [i, height] of measured) {
        if (height && sizes.get(i) !== height) {
          sizes.set(i, height)
          dirty = true
        }
      }
      if (dirty) rebuild()
      update()
    }
    function focus(event) {
      focused = Number(event.target.closest('[data-window-index]')?.dataset.windowIndex ?? -1)
      schedule()
    }
    async function reveal(index, offset = 90) {
      if (!root.value || index < 0 || index >= props.items.length) return
      const row = Math.floor(index / columns)
      const delta = offsets[row] - top() - offset
      if (props.local) root.value.scrollTop += delta
      else window.scrollBy(0, delta)
      update()
      await nextTick()
      const cell = root.value?.querySelector('[data-window-index="' + index + '"]')
      if (cell && !props.local) window.scrollBy(0, cell.getBoundingClientRect().top - offset)
      return cell
    }
    expose({ reveal })
    onMounted(() => {
      measure()
      observer = new ResizeObserver(measure)
      observer.observe(root.value)
      observer.observe(document.body)
      window.addEventListener('scroll', schedule, { passive: true })
      window.addEventListener('resize', schedule)
    })
    onUpdated(measure)
    watch(() => [props.items, props.items.length], () => {
      sizes.clear()
      rebuild()
      if (root.value) update()
    })
    onBeforeUnmount(() => {
      observer?.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    })
    function spacer(height, key) {
      const style = { height: Math.max(0, height - gap) + 'px', gridColumn: '1 / -1', flexShrink: 0 }
      return h(table ? 'tr' : 'div', { key, style, 'aria-hidden': 'true' },
        table ? [h('td', { colspan: 8, style: { padding: 0, border: 0 } })] : [])
    }
    return () => {
      const nodes = []
      const parts = ranges.value.length ? ranges.value : [{ from: 0, to: 12 }]
      for (const { from, to, before, after } of parts) {
        if (before) nodes.push(spacer(before, 'gap-' + from))
        const start = from * columns
        const rows = props.items.slice(start, to * columns)
        // Flatten the keyed v-for so a pinned cell retains its DOM identity
        // when moving between two separate ranges and one continuous range.
        const children = slots.default({ rows, start })
        for (const block of children) {
          if (block.type === Fragment && Array.isArray(block.children)) {
            nodes.push(...block.children)
          } else nodes.push(block)
        }
        if (after) nodes.push(spacer(after, 'end'))
      }
      return h(props.tag, {
        ref: root, onScroll: props.local ? schedule : undefined,
        onFocusin: focus, onFocusout: () => { focused = -1; schedule() },
      }, nodes)
    }
  },
})
</script>
