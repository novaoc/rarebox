import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { parse, compileScript } from '@vue/compiler-sfc'
import { transformWithOxc } from 'vite'
import { root } from './lib.mjs'

async function compiled(relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8')
  const { descriptor } = parse(source, { filename: relativePath })
  const content = compileScript(descriptor, { id: relativePath }).content
  return descriptor.scriptSetup?.lang === 'ts'
    ? (await transformWithOxc(content, relativePath + '.ts')).code
    : content
}

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker)
  const end = source.indexOf(endMarker, start)
  assert(start >= 0 && end > start, `Missing function segment ${startMarker}`)
  return source.slice(start, end)
}

const booth = await compiled('src/views/BoothView.vue')
const boothFunctions = between(booth, 'async function startScan()', 'onMounted(() =>')
const viewfinder = await compiled('src/components/scanner/CameraViewfinder.vue')
const viewfinderFunctions = between(viewfinder, 'async function startCamera()', 'function captureFrame()')

function track() {
  return { stopped: 0, stop() { this.stopped++ } }
}

function deferredStream(firstTrack) {
  let resolve
  const permission = new Promise(done => { resolve = done })
  return {
    permission,
    resolve: () => resolve({ getTracks: () => [firstTrack] }),
  }
}

function boothHarness(firstTrack) {
  const camera = deferredStream(firstTrack)
  const video = { srcObject: null, play: async () => {} }
  const context = {
    navigator: { mediaDevices: { getUserMedia: () => camera.permission } },
    videoEl: { value: video },
    scanning: { value: false },
    scanError: { value: '' },
    scanGot: { value: 0 },
    scanTotal: { value: 0 },
    collectorGot: { value: 0 },
    collectorTotal: { value: 0 },
    setInterval: () => 123,
    clearInterval: () => {},
    document: { createElement: () => ({}) },
  }
  const factory = new Function('context', 'FrameCollector', `
    const { navigator, videoEl, scanning, scanError, scanGot, scanTotal, collectorGot, collectorTotal, setInterval, clearInterval, document } = context
    let mediaStream = null
    let scanGeneration = 0
    let scanTimer = null
    let collector = null
    let scanCanvas = null
    ${boothFunctions}
    return { startScan, stopScan, activeStream: () => mediaStream, videoEl, scanning, scanError }
  `)
  return { ...factory(context, class {}), camera }
}

function viewfinderHarness(firstTrack) {
  const camera = deferredStream(firstTrack)
  const video = { srcObject: null, play: async () => {} }
  const context = {
    navigator: { mediaDevices: { getUserMedia: () => camera.permission } },
    videoRef: { value: video },
    cameraActive: { value: false },
    cameraError: { value: '' },
  }
  const factory = new Function('context', `
    const { navigator, videoRef, cameraActive, cameraError } = context
    let cameraGeneration = 0
    const stream = { value: null }
    ${viewfinderFunctions}
    return { startCamera, stopCamera, activeStream: () => stream.value, videoRef, cameraActive }
  `)
  return { ...factory(context), camera }
}

{
  const permissionTrack = track()
  const app = boothHarness(permissionTrack)
  const starting = app.startScan()
  app.camera.resolve()
  await starting
  assert.equal(app.activeStream()?.getTracks()[0], permissionTrack, 'successful booth scan reaches stream assignment')
  assert.equal(app.videoEl.value.srcObject, app.activeStream())
  app.stopScan()
  assert.equal(permissionTrack.stopped, 1)
}

{
  const permissionTrack = track()
  const app = boothHarness(permissionTrack)
  const starting = app.startScan()
  app.stopScan()
  app.camera.resolve()
  await starting
  assert.equal(permissionTrack.stopped, 1, 'unmount during permission stops the late booth stream')
  assert.equal(app.activeStream(), null)
}

{
  const permissionTrack = track()
  const app = viewfinderHarness(permissionTrack)
  const starting = app.startCamera()
  app.camera.resolve()
  await starting
  assert.equal(app.cameraActive.value, true)
  assert.equal(app.videoRef.value.srcObject, app.activeStream())
  app.stopCamera()
  assert.equal(permissionTrack.stopped, 1)
}

{
  const permissionTrack = track()
  const app = viewfinderHarness(permissionTrack)
  const starting = app.startCamera()
  app.stopCamera()
  app.camera.resolve()
  await starting
  assert.equal(permissionTrack.stopped, 1, 'stop during permission stops the late viewfinder stream')
  assert.equal(app.activeStream(), null)
}

assert.match(booth, /onBeforeUnmount\(\(\) => \{\s*stopScan\(\)/)
assert.match(viewfinder, /onBeforeUnmount\(\(\) => \{\s+stopCamera\(\)/)
console.log('PASS camera success paths assign streams and canceled permission prompts release tracks')
