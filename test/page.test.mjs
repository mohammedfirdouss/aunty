// The page's own script, run against a pretend browser, to prove the microphone never stays on.
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8')
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms))

function element(id = '') {
  const names = new Set()
  return {
    id, dataset: {}, children: [], style: { setProperty() {} }, hidden: false, textContent: '', value: '',
    classList: { add: n => names.add(n), remove: n => names.delete(n), toggle() {}, contains: n => names.has(n) },
    setAttribute() {}, append() {}, focus() {}, scrollIntoView() {}, contains: () => false,
    getBoundingClientRect: () => ({ top: 0 }), replaceChildren(...all) { this.children = all },
  }
}

// `permission` is how the browser answers when it is asked for the microphone.
function browser(t, permission = async () => {}) {
  const b = { tracks: [], recorders: [], sent: [], on: {}, now: 0 }
  const elements = {}
  const $ = b.$ = id => (elements[id] ??= element(id))
  $('room').parentElement = element()
  class MediaRecorder {
    state = 'inactive'
    mimeType = 'audio/webm'
    constructor() { b.recorders.push(this) }
    start() { this.state = 'recording' }
    stop() { this.state = 'inactive'; setTimeout(() => { this.ondataavailable({ data: 'sound' }); this.onstop?.() }) }
  }
  const window = {
    MediaRecorder, Blob, AbortSignal, Uint8Array, atob, setTimeout, clearInterval,
    setInterval: (...args) => { const id = setInterval(...args); t.after(() => clearInterval(id)); return id },
    URL: { createObjectURL: () => 'blob:' }, performance: { now: () => b.now }, requestAnimationFrame() {},
    matchMedia: () => ({ matches: false }), addEventListener: (name, f) => (b.on[name] = f),
    Audio: class { paused = true; async play() {} pause() {} },
    navigator: { mediaDevices: { getUserMedia: async () => {
      await permission()
      const track = { live: true, stop() { this.live = false } }
      b.tracks.push(track)
      return { getTracks: () => [track] }
    } } },
    document: {
      getElementById: $, createElement: () => element(), querySelectorAll: () => [], body: element(), activeElement: null,
      addEventListener: (name, f) => (b.on[name] = f),
    },
    fetch: async (url, options) => {
      if (url === '/api/greet') b.sent.push(options)
      return { ok: true, json: async () => (url === '/api/greet' ? { error: 'no' } : { notes: [], memory: [] }) }
    },
  }
  window.window = window
  vm.runInNewContext(script, window)
  b.stage = () => window.document.body.dataset.stage
  b.live = () => b.tracks.filter(track => track.live).length
  return b
}

test('two taps while the browser asks for permission open one microphone, and it closes', async t => {
  const b = browser(t, () => tick(30))
  b.$('mic').onclick()
  b.$('mic').onclick()
  await tick(60)
  assert.equal(b.stage(), 'recording')
  assert.equal(b.tracks.length, 1)
  b.now = 3000
  b.$('mic').onclick()
  await tick(10)
  assert.equal(b.live(), 0)
  assert.equal(b.sent.length, 1)
})

test('leaving, before or after permission is given, turns the microphone off and sends nothing', async t => {
  for (const wait of [0, 60]) {
    const b = browser(t, () => tick(30))
    b.$('mic').onclick()
    await tick(wait)
    b.on.pagehide()
    await tick(60)
    assert.equal(b.tracks.length, 1)
    assert.equal(b.live(), 0)
    assert.equal(b.sent.length, 0)
    assert.equal(b.stage(), 'idle')
  }
})

test('a broken or very short recording is dropped, with a reason', async t => {
  for (const [spoil, reason] of [[b => b.recorders[0].onerror(), /broke/], [b => { b.now = 200; b.$('mic').onclick() }, /too quick/]]) {
    const b = browser(t)
    b.$('mic').onclick()
    await tick(10)
    spoil(b)
    await tick(10)
    assert.equal(b.live(), 0)
    assert.equal(b.sent.length, 0)
    assert.match(b.$('problem').textContent, reason)
  }
})

test('no permission and no microphone each get their own words', async t => {
  for (const [name, reason] of [['NotAllowedError', /blocking/], ['NotFoundError', /find a microphone/]]) {
    const b = browser(t, async () => { throw Object.assign(new Error(), { name }) })
    b.$('mic').onclick()
    await tick(10)
    assert.equal(b.stage(), 'idle')
    assert.match(b.$('problem').textContent, reason)
  }
})
