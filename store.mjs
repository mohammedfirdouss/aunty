// Her memory on disk. Visits and the web page are separate programs, so every change waits for a lock.
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'

export const DATA = process.env.AUNTY_DATA || '.data'
export const STATE = `${DATA}/state.json`
export const LEDGER = `${DATA}/spend.jsonl`
const blank = () => ({ seen: {}, trouble: {}, memory: [], checks: [], notes: [], today: { day: '', visitors: 0, voices: 0 } })

export async function readOr(file, fallback) {
  try { return await readFile(file, 'utf8') } catch (err) {
    if (err.code === 'ENOENT') return fallback
    throw err
  }
}

// One at a time, across programs. SQLite is here only for its file lock: the system lets go of it the moment
// a program dies, so there is never a leftover lock to clear, and no guessing about whether one is stale.
export async function locked(name, work) {
  await mkdir(`${DATA}/media`, { recursive: true })
  const lock = new DatabaseSync(`${DATA}/${name}.lock.db`, { timeout: 0 })
  try {
    for (let tries = 0; ; tries++) {
      try { lock.exec('BEGIN EXCLUSIVE'); break } catch (err) {
        if (err.errcode !== 5 || tries > 600) throw err // 5 means "someone else has it"
        await new Promise(r => setTimeout(r, 25))
      }
    }
    return await work()
  } finally { lock.close() }
}

export async function load() {
  const state = { ...blank(), ...JSON.parse(await readOr(STATE, '{}')) }
  const day = new Date().toISOString().slice(0, 10)
  if (state.today.day !== day) state.today = { day, visitors: 0, voices: 0 }
  return state
}

export const change = edit => locked('state', async () => {
  // Her spending record starts with her memory, and starts with a line in it.
  // So if it is ever missing or empty after this, something went wrong and she refuses to spend.
  if ((await readOr(STATE, null)) === null) await appendFile(LEDGER, JSON.stringify({ at: new Date().toISOString(), model: 'opening', cost: 0 }) + '\n')
  const state = await load()
  const result = edit(state)
  await writeFile(`${STATE}.tmp`, JSON.stringify(state, null, 1))
  await rename(`${STATE}.tmp`, STATE)
  return result
})
