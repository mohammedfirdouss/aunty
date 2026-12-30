// Her brain. Opus writes for the person she knows, Haiku handles strangers at the door.
// She sets money aside before every call, so she can never think her way past her allowance.
import Anthropic from '@anthropic-ai/sdk'
import { appendFile } from 'node:fs/promises'
import { connector } from './services.mjs'
import { LEDGER, STATE, locked, readOr } from './store.mjs'

const ALLOWANCE = Number(process.env.AUNTY_ALLOWANCE ?? 10) // dollars, for her whole life
const MAX_TOKENS = 3000
const TOO_LONG = 60_000 // tokens
const FAMILY = 'claude-opus-5-6'
const STRANGER = 'claude-haiku-5-5'
const PRICE = { [FAMILY]: [4, 20], [STRANGER]: [0.1, 0.5] } // dollars per million tokens, in and out
const DEAREST = [5, 25] // a fallback model can cost this much

// `code` tells the loop in agent.mjs what went wrong, so it can decide whether to carry on.
const problem = (code, message) => Object.assign(new Error(message), { code })

export const costOf = (model, usage) => {
  const [input, output] = PRICE[model] ?? DEAREST
  // Opus 5.6 charges 0.05 for a cached token. A fallback can charge 0.1, so count that for both.
  const read = (usage.input_tokens ?? 0) + 0.1 * (usage.cache_read_input_tokens ?? 0) + 1.25 * (usage.cache_creation_input_tokens ?? 0)
  return (read * input + (usage.output_tokens ?? 0) * output) / 1e6
}

export async function spent() {
  const lines = (await readOr(LEDGER, '')).split('\n').filter(Boolean)
  // Only somebody brand new can have no record at all.
  if (!lines.length && (await readOr(STATE, null)) !== null) throw new Error('Her spending record is missing, so she will not spend.')
  const sum = lines.reduce((total, line) => total + JSON.parse(line).cost, 0)
  if (!Number.isFinite(sum)) throw new Error('Her spending record is damaged, so she will not spend.')
  return sum
}

const write = (model, cost) => appendFile(LEDGER, JSON.stringify({ at: new Date().toISOString(), model, cost }) + '\n')

export const setAside = (model, most) => locked('spend', async () => {
  // Written this way round so that a broken number also means no.
  if (!((await spent()) + most <= ALLOWANCE)) throw problem('broke', 'Aunty has spent her allowance.')
  await write(`${model} (set aside)`, most)
})

export async function think({ stranger = false, system, messages, tools }) {
  const base = await connector('anthropic')
  if (!base) throw new Error('No model connector on this machine.')
  // The connector adds the real key on the way out, so this one is only a placeholder.
  const client = new Anthropic({ baseURL: base, apiKey: 'held-by-the-connector', maxRetries: 0, timeout: 90_000 })
  const model = stranger ? STRANGER : FAMILY
  const request = { model, max_tokens: MAX_TOKENS, system, messages, tools, output_config: { effort: stranger ? 'low' : 'medium' } }

  let most
  if (stranger) most = costOf(model, { input_tokens: JSON.stringify(request).length, output_tokens: MAX_TOKENS })
  else {
    // One visit is a few calls within minutes that each repeat everything before, so caching pays from the second call.
    // Strangers get a single short call, where it would only cost more.
    request.cache_control = { type: 'ephemeral' }
    const { input_tokens } = await client.beta.messages.countTokens({ model, system, messages, tools }, { maxRetries: 2 }) // free, so trying again is safe
    if (input_tokens > TOO_LONG) throw problem('too_long', 'That is too much for Aunty to read.')
    // Twice, because a refusal can bill both the first model and the one that steps in.
    most = 2 * costOf('dearest', { cache_creation_input_tokens: input_tokens * 1.1, output_tokens: MAX_TOKENS })
  }

  for (let last = false; ; last = true) {
    await setAside(model, most)
    let reply
    try {
      reply = stranger
        ? await client.messages.create(request)
        : await client.beta.messages.create({ ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
    } catch (err) {
      // 4xx means Claude turned the request away, which is free. After a 5xx or a dropped line the work
      // may have been done and billed, so that money stays set aside.
      if (err.status >= 400 && err.status < 500) await write(`${model} (returned)`, -most)
      if (last || !(err.status === 429 || err.status >= 500)) throw err
      await new Promise(r => setTimeout(r, 2000))
      continue
    }
    const tries = reply.usage.iterations?.length ? reply.usage.iterations : [reply.usage]
    const cost = tries.reduce((sum, usage) => sum + costOf(usage.model ?? reply.model, usage), 0)
    await write(reply.model, cost - most)
    console.log(`${reply.model}: ${reply.stop_reason}, ${reply.usage.output_tokens} tokens out, $${cost.toFixed(4)}`)
    if (reply.stop_reason === 'refusal') throw problem('refused', 'Aunty would rather not talk about that.')
    if (reply.stop_reason === 'max_tokens') throw problem('cut_short', 'Aunty talked too long and never replied.')
    return reply.content
  }
}
