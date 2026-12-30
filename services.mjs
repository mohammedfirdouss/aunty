// The outside world. On a Sprite every call goes through a connector, so no key is ever on this machine.
// With AUNTY_LOCAL=1 (tests and laptops) Box is a folder and nothing is sent anywhere.
import { readdir, readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { DATA } from './store.mjs'

const LOCAL = process.env.AUNTY_LOCAL === '1'
const VOICE = process.env.AUNTY_VOICE || 'regina'

let cache = { at: 0, list: [] }
async function connections() {
  if (Date.now() - cache.at < 60_000) return cache.list
  const url = process.env.GATEWAY_LIST || (LOCAL ? null : 'http://sprite.internal/v1/gateway/list')
  if (!url) return []
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`${res.status} from the connector list`)
  cache = { at: Date.now(), list: (await res.json()).connections ?? [] }
  return cache.list
}

export async function connector(name) {
  const hit = (await connections()).find(c => [c.provider, c.provider_account_name, c.display_name].some(v => v?.toLowerCase() === name))
  return hit?.gateway_base_url?.replace(/\/$/, '')
}

async function box() {
  const base = await connector('box')
  if (!base && !LOCAL) throw new Error('Box is not connected.')
  return base
}

// The gateway sometimes answers 500 for a moment, so reads get two more tries. Writes don't: they could happen twice.
// 429 means "too busy, nothing was done", so anything may try that again.
async function call(url, options = {}) {
  let res
  for (const wait of [0, 1000, 4000]) {
    if (wait) await new Promise(r => setTimeout(r, wait))
    res = await fetch(url, { signal: AbortSignal.timeout(60_000), ...options })
    if (res.status !== 429 && (options.method || res.status < 500)) break
  }
  if (!res.ok) throw Object.assign(new Error(`${res.status} from ${new URL(url).pathname}: ${(await res.text()).slice(0, 300)}`), { status: res.status })
  return res
}

// ---- Box: she reads "For Aunty" and files her replies in "From Aunty" ----

const folders = {}
// Saves run together, so they share one lookup. Otherwise each tries to create the folder and Box refuses all but one.
const boxFolder = (base, name) => (folders[name] ??= findFolder(base, name).catch(err => { delete folders[name]; throw err }))
async function findFolder(base, name) {
  const root = await (await call(`${base}/2.0/folders/0/items?limit=1000`)).json()
  const hit = root.entries.find(e => e.type === 'folder' && e.name === name)
  if (hit) return hit.id
  return (await (await call(`${base}/2.0/folders`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, parent: { id: '0' } }),
  })).json()).id
}

export async function listFiles() {
  const base = await box()
  if (!base) {
    const names = (await readdir('sample-box')).filter(n => !n.startsWith('.'))
    return Promise.all(names.map(async name => ({ id: name, name, version: String((await stat(path.join('sample-box', name))).mtimeMs) })))
  }
  const id = await boxFolder(base, 'For Aunty')
  const { entries } = await (await call(`${base}/2.0/folders/${id}/items?limit=100&fields=id,name,type,sha1`)).json()
  return entries.filter(e => e.type === 'file').map(e => ({ id: e.id, name: e.name, version: e.sha1 }))
}

const MEDIA = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }
export async function readFileFor(file) {
  const base = await box()
  const bytes = base
    ? Buffer.from(await (await call(`${base}/2.0/files/${file.id}/content`)).arrayBuffer())
    : await readFile(path.join('sample-box', path.basename(file.id)))
  const media_type = MEDIA[path.extname(file.name).toLowerCase()]
  if (!media_type) return { type: 'text', text: bytes.toString('utf8').slice(0, 20_000) || '(The file is empty.)' }
  if (bytes.length > 1e6) return { type: 'text', text: '(This file is too big for Aunty to open.)' }
  return { type: media_type === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type, data: bytes.toString('base64') } }
}

export async function saveToBox(name, bytes) {
  const base = await box()
  if (!base) {
    await mkdir(path.join(DATA, 'From Aunty'), { recursive: true })
    return writeFile(path.join(DATA, 'From Aunty', name), bytes)
  }
  const form = new FormData()
  form.append('attributes', JSON.stringify({ name, parent: { id: await boxFolder(base, 'From Aunty') } }))
  form.append('file', new Blob([bytes]), name)
  // 409 means an earlier try already put this file there.
  await call(`${base}/upload/files/content`, { method: 'POST', body: form }).catch(err => { if (err.status !== 409 || !/item_name_in_use/.test(err.message)) throw err })
}

// ---- YarnGPT: her voice ----

export async function speak(text) {
  const base = await connector('yarngpt')
  if (!base) return null
  const res = await call(`${base}/streaming/conversation`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
    body: JSON.stringify({ text, voice: VOICE, output_format: 'mp3' }),
  })
  return Buffer.from(await res.arrayBuffer())
}

// ---- Deepgram: her ears ----

// Words Deepgram gets wrong without a hint.
const WORDS = `how far, how you dey, na true, no be, make I, I wan, I don, I never, e don, dem dey, Aunty, Emeka, Tunde, Chinedu, Ngozi, Chioma, Yetunde, Bisi, Musa, Aisha, abi, abeg, oga, sha, sef, una, wetin, dey, wahala, japa, sapa, no vex, I don tire,
  jollof, egusi, suya, garri, amala, small chops, danfo, okada, keke, agbada, gele, aso ebi, owambe, NEPA, JAMB, WAEC, NYSC, ASUU, hackathon,
  Naija, Lekki, Yaba, Ikeja, Surulere, Ibadan, Abeokuta, Abuja, Enugu, Port Harcourt`.split(/,\s*/)

export async function listen(audio, type) {
  const base = await connector('deepgram')
  if (!base) throw new Error('Deepgram is not connected.')
  const query = new URLSearchParams([['model', 'nova-3'], ['language', 'en'], ['smart_format', 'true'], ...WORDS.map(w => ['keyterm', w])])
  const res = await call(`${base}/v1/listen?${query}`, { method: 'POST', headers: { 'content-type': type }, body: audio })
  const heard = await res.json()
  return { text: heard.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? '', seconds: heard.metadata?.duration ?? 30 }
}
