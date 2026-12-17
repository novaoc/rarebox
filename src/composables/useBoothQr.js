import { nextTick, onBeforeUnmount, ref } from 'vue'
import QRCode from 'qrcode'
import { buildFrames } from '../utils/qrTransfer'

export const SINGLE_BOOTH_QR_LIMIT = 2300
const FRAME_MS = 400

// Use the same error correction for static payloads and RBX2, with a full
// quiet zone. A 2.3 KB URL won't fit H-level error correction.
export function boothQrOptions(width) {
  return { width, margin: 4, color: { dark: '#141414', light: '#ffffff' }, errorCorrectionLevel: 'M' }
}

export function useBoothQr(canvas, size = () => 300) {
  const frameCount = ref(0)
  const currentFrame = ref(0)
  const qrError = ref(false)
  let epoch = 0
  let timer

  function reset() {
    epoch++
    clearInterval(timer)
    frameCount.value = 0
    currentFrame.value = 0
    qrError.value = false
    const el = canvas.value
    el?.getContext('2d')?.clearRect(0, 0, el.width, el.height)
  }

  async function show(url, bytes) {
    reset()
    const run = epoch
    await nextTick()
    if (run !== epoch || !canvas.value) return
    const draw = (payload) => QRCode.toCanvas(canvas.value, payload, boothQrOptions(size()))
    const fail = () => {
      if (run !== epoch) return
      reset()
      qrError.value = true
    }
    try {
      if (url.length <= SINGLE_BOOTH_QR_LIMIT) {
        await draw(url)
        if (run === epoch) frameCount.value = 1
        return
      }
      const frames = buildFrames(bytes)
      const drawFrame = i => draw([{ data: frames[i], mode: 'byte' }])
      await drawFrame(0)
      if (run !== epoch) return
      frameCount.value = frames.length
      timer = setInterval(() => {
        if (run !== epoch || !canvas.value) return
        currentFrame.value = (currentFrame.value + 1) % frames.length
        drawFrame(currentFrame.value).catch(fail)
      }, FRAME_MS)
    } catch { fail() }
  }

  onBeforeUnmount(reset)
  return { frameCount, currentFrame, qrError, reset, show }
}
