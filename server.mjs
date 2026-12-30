// The parlour: one page, her notes, and a door for visitors. Visits themselves run from visit.mjs.
import http from 'node:http'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { greet, sweep } from './agent.mjs'
import { listen } from './services.mjs'
import { DATA, change, load } from './store.mjs'

const VISITORS_PER_DAY = 60
const VISITORS_PER_HOUR = 20 // everybody together, so one person making up addresses can't use up the whole day
const LISTENING_PER_DAY = 900 // seconds of speech, to protect the Deepgram credit
const last = new Map()
let hour = []
let busy = 0

class Refused extends Error {
  constructor(code, message) { super(message); this.code = code }
}

// Checked and counted in one go, with nothing to wait for, so a crowd arriving together can't slip past.
// Two at a time, because the voice service allows three and her own visits need one.
function enter(who) {
  const now = Date.now()
  for (const [key, at] of last) if (now - at > 12_000) last.delete(key)
  hour = hour.filter(at => now - at < 3600_000)
  if (busy >= 2 || last.has(who)) throw new Refused(429, 'Ah ah, one at a time! Give Aunty a moment.')
  if (hour.length >= VISITORS_PER_HOUR) throw new Refused(429, 'Too many visitors this hour. Aunty is resting her feet. Come back later.')
  last.set(who, now)
  hour.push(now)
  busy++
}

// Only the last address was added by the proxy in front of us. Visitors can write anything before it.
const address = req => String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',').at(-1).trim()

async function hear(bytes, type) {
  if ((await load()).today.listened >= LISTENING_PER_DAY) throw new Refused(429, 'Aunty has listened enough today. Type it for her instead.')
  const { text, seconds } = await listen(bytes, type).catch(err => {
    if (err.status === 400) throw new Refused(422, 'Aunty could not make out that recording. Try again, or type it for her.')
    throw err
  })
  await change(state => { state.today.listened = (state.today.listened ?? 0) + seconds })
  if (text.length < 3) throw new Refused(422, 'Aunty did not hear anything. Speak up, my dear.')
  return text
}

async function body(req, most) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    // Read a too-big message to its end, within reason, or the browser never sees the answer.
    if ((size += chunk.length) > 5e6) break
    if (size <= most) chunks.push(chunk)
  }
  if (size > most) throw new Refused(413, 'That is too much for Aunty. Make it shorter.')
  return Buffer.concat(chunks)
}

function message(bytes) {
  let text
  try { text = JSON.parse(bytes)?.message } catch {}
  if (typeof text !== 'string' || text.trim().length < 3) throw new Refused(400, 'Show Aunty something first.')
  return text
}

const publicNote = n => ({ id: n.id, at: n.at, title: n.title, sideEye: n.sideEye, voice: n.voice, advice: n.advice, hasAudio: n.hasAudio, files: n.files ?? [], trail: (n.trail ?? []).slice(0, 12) })

// The page may run its own script, use its own microphone and load its fonts from Google. Nothing else.
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'microphone=(self), camera=(), geolocation=()' }
const policy = html => {
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  return `default-src 'none'; script-src ${scripts.join(' ') || "'none'"}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
}

export const server = http.createServer(async (req, res) => {
  const json = (code, value) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value))
  for (const [name, value] of Object.entries(SAFE)) res.setHeader(name, value)
  try {
    const pathname = req.url.split('?')[0]
    if (req.method === 'GET' && pathname === '/') {
      const html = await readFile('public/index.html', 'utf8')
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy(html) }).end(html)
    }
    if (req.method === 'GET' && pathname === '/api/parlour') {
      const state = await load()
      return json(200, { notes: state.notes.map(publicNote), memory: state.memory.slice(-6).map(m => m.fact) })
    }
    const media = pathname.match(/^\/media\/([a-f0-9]{8})\.(svg|mp3)$/)
    if (req.method === 'GET' && media) {
      const file = await readFile(`${DATA}/media/${media[1]}.${media[2]}`)
      const headers = { 'content-type': media[2] === 'svg' ? 'image/svg+xml' : 'audio/mpeg', 'accept-ranges': 'bytes', 'content-security-policy': policy('') }
      // iPhones ask for sound in pieces and may not play it otherwise.
      const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
      if (!range) return res.writeHead(200, { ...headers, 'content-length': file.length }).end(file)
      const from = Number(range[1]), to = Math.min(range[2] ? Number(range[2]) : Infinity, file.length - 1)
      if (from > to) return res.writeHead(416, { 'content-range': `bytes */${file.length}` }).end()
      return res.writeHead(206, { ...headers, 'content-range': `bytes ${from}-${to}/${file.length}`, 'content-length': to - from + 1 }).end(file.subarray(from, to + 1))
    }
    if (req.method === 'POST' && pathname === '/api/greet') {
      const type = req.headers['content-type'] ?? ''
      const spoken = /^audio\/(webm|mp4|ogg)\b/.test(type)
      if (!spoken && /^(audio|video)\//.test(type)) throw new Refused(415, 'Aunty cannot play that kind of recording. Type it for her instead.')
      const bytes = await body(req, spoken ? 250_000 : 8000) // thirty seconds from the page is about 180 KB
      const typed = spoken ? null : message(bytes)
      enter(address(req))
      try {
        if (await change(state => ++state.today.visitors > VISITORS_PER_DAY)) throw new Refused(429, 'Aunty has seen enough people today. Come back tomorrow.')
        const heard = typed ?? await hear(bytes, type)
        return json(200, { ...publicNote(await greet(heard, spoken)), heard: spoken ? heard : undefined })
      } catch (err) {
        // Our fault, not theirs, so it doesn't use up one of today's places.
        if (!(err instanceof Refused)) await change(state => { state.today.visitors-- })
        throw err
      } finally { busy-- }
    }
    json(404, { error: 'Nothing here, my dear.' })
  } catch (err) {
    if (err instanceof Refused) return json(err.code, { error: err.message })
    if (err.code === 'ENOENT' && req.method === 'GET') return json(404, { error: 'Nothing here, my dear.' })
    console.error(err)
    json(500, { error: 'Aunty is on another call. Try again in a minute.' })
  }
})

if (import.meta.main) {
  const tidy = () => sweep().catch(err => console.error('sweep:', err.message))
  tidy() // she may have been asleep for hours
  setInterval(tidy, 60_000).unref()
  server.listen(process.env.PORT || 8080, () => console.log(`Aunty is home on port ${process.env.PORT || 8080}`))
}
