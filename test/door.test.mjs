import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, utimes, writeFile } from 'node:fs/promises'
import { reply, use, world } from './world.mjs'

const today = () => new Date().toISOString().slice(0, 10)
const already = (w, counts) => writeFile(`${w.data}/spend.jsonl`, '{"cost":0}\n').then(() => writeFile(`${w.data}/state.json`, JSON.stringify({ today: { day: today(), visitors: 0, voices: 0, ...counts } })))
const sound = Buffer.from('sound')

test('a crowd arriving together: two get in, the rest wait', async t => {
  const w = await world(t, { claude: () => new Promise(r => setTimeout(r, 300, use(['reply', reply]))) })
  await w.open()
  const crowd = await Promise.all([...'abcdefgh'].map(who => w.show('my excuse', who)))
  assert.deepEqual(crowd.map(r => r.status).sort(), [200, 200, 429, 429, 429, 429, 429, 429])
})

test('made-up addresses do not get a second turn', async t => {
  const w = await world(t)
  await w.open()
  const knock = headers => fetch(`http://127.0.0.1:${w.port}/api/greet`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"message":"my excuse"}' }).then(r => r.status)
  assert.equal(await knock({ 'x-forwarded-for': 'real', 'fly-client-ip': '1' }), 200)
  assert.equal(await knock({ 'x-forwarded-for': 'fake, real', 'fly-client-ip': '2' }), 429)
})

test('twenty visitors an hour, whoever they are', async t => {
  const w = await world(t)
  await w.open()
  const codes = []
  for (let i = 0; i < 21; i++) codes.push((await w.show('my excuse', `v${i}`)).status)
  assert.deepEqual([codes.slice(0, 20).every(c => c === 200), codes[20]], [true, 429])
})

test('sixty visitors a day, and our own failures do not use up a place', async t => {
  const w = await world(t, { claude: () => ({ status: 401 }) })
  await already(w, { visitors: 59 })
  await w.open()
  assert.equal((await w.show('my excuse', 'a')).status, 500)
  w.claude = () => use(['reply', reply])
  assert.equal((await w.show('my excuse', 'b')).status, 200)
  const calls = w.asked.length
  assert.equal((await w.show('my excuse', 'c')).status, 429)
  assert.equal(w.asked.length, calls)
})

test('visitors cannot use up the voice she needs for her own visits', async t => {
  const w = await world(t)
  await already(w, { voices: 30 })
  await w.open()
  assert.equal((await (await w.show('my excuse')).json()).hasAudio, false)
  await w.visit()
  assert.equal((await w.state()).notes[0].hasAudio, true)
})

test('recordings that are too big, the wrong kind or unreadable are turned away kindly, before Claude', async t => {
  const w = await world(t)
  await w.open()
  assert.equal((await w.show(Buffer.alloc(250_001), 'a', 'audio/webm')).status, 413)
  assert.equal((await w.show(sound, 'b', 'audio/wav')).status, 415)
  assert.equal((await w.show(sound, 'c', 'video/mp4')).status, 415)
  w.deaf = true
  const res = await w.show(sound, 'd', 'audio/webm')
  assert.deepEqual([res.status, (await res.json()).error], [422, 'Aunty could not make out that recording. Try again, or type it for her.'])
  assert.equal(w.asked.length, 0)
})

test('she listens for fifteen minutes a day, then asks people to type', async t => {
  const w = await world(t, { seconds: 850 })
  await already(w, { listened: 100 })
  await w.open()
  assert.equal((await w.show(sound, 'a', 'audio/webm')).status, 200)
  assert.equal((await w.show(sound, 'b', 'audio/webm')).status, 429)
  assert.equal((await w.show('typed instead', 'c')).status, 200)
})

test('old visitor files are gone as soon as she wakes up, and her own notes stay', async t => {
  const w = await world(t)
  await w.visit()
  const [note] = (await w.state()).notes
  const media = `${w.data}/media`
  await mkdir(media, { recursive: true })
  const old = new Date(Date.now() - 11 * 60_000)
  for (const name of ['aaaaaaaa.svg', 'aaaaaaaa.mp3', 'bbbbbbbb.svg']) await writeFile(`${media}/${name}`, 'x')
  for (const name of ['aaaaaaaa.svg', 'aaaaaaaa.mp3', `${note.id}.svg`]) await utimes(`${media}/${name}`, old, old)
  await w.open()
  let left
  for (let i = 0; i < 40; i++) {
    left = await readdir(media)
    if (!left.includes('aaaaaaaa.svg') && !left.includes('aaaaaaaa.mp3')) break
    await new Promise(r => setTimeout(r, 50))
  }
  assert.deepEqual(left.sort(), ['bbbbbbbb.svg', `${note.id}.mp3`, `${note.id}.svg`].sort())
})

test('a broken connector list is an error, not "nothing is connected"', async t => {
  const w = await world(t, { listDown: true })
  const { code, out } = await w.visit()
  assert.equal(code, 1)
  assert.match(out, /503 from the connector list/)
})

test('the page is locked down but keeps its script, microphone and sound', async t => {
  const w = await world(t)
  await w.visit()
  await w.open()
  const get = (url, headers) => fetch(`http://127.0.0.1:${w.port}${url}`, { headers })
  const page = await get('/')
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'; script-src 'sha256-/)
  // The policy must name the exact script on the page, or browsers refuse to run it.
  const script = (await page.text()).match(/<script[^>]*>([\s\S]*?)<\/script>/)[1]
  assert.ok(page.headers.get('content-security-policy').includes(`'sha256-${createHash('sha256').update(script).digest('base64')}'`))
  assert.match(page.headers.get('content-security-policy'), /media-src 'self' blob:/) // the moment of silence that unlocks sound on phones
  assert.match(page.headers.get('permissions-policy'), /microphone=\(self\)/)
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
  const { notes } = await (await get('/api/parlour')).json()
  assert.ok(Array.isArray(notes[0].trail))
  const part = await get(`/media/${notes[0].id}.mp3`, { range: 'bytes=0-1' })
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 0-1/3', 'mp'])
  assert.equal((await get(`/media/${notes[0].id}.mp3`, { range: 'bytes=9-' })).status, 416)
})
