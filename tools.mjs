// What Aunty can do on a visit. Nothing here is saved until she has replied (see `keep`), so a visit that
// fails halfway changes nothing. A tool that can't help throws a sentence telling her what to do instead.
import { readFileFor } from './services.mjs'
import { change } from './store.mjs'

const MOST_TEXT = 60_000 // characters a visit, about 15,000 tokens
const MOST_FILES = 12 // a visit
const MOST_FACTS = 40
const MOST_CHECKS = 20

export const REPLY = {
  name: 'reply',
  description: 'Send your reaction: a voice note and a greeting card. This ends your turn.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'What this is about, 2 to 5 words' },
      side_eye: { type: 'integer', description: 'How disappointed you are, 0 (proud) to 10 (calling their mother)' },
      voice_note: { type: 'string', description: 'What you say out loud: two or three short sentences, about 35 words and never over 50. Plain speech, no emoji' },
      advice: { type: 'string', description: 'The one useful thing they should do next, under 20 words' },
      card_headline: { type: 'string', description: 'Shouty card headline, at most 4 words, for example "HAPPY WEDNESDAY!"' },
      card_blessing: { type: 'string', description: 'A sweet blessing about their actual situation, under 16 words' },
      card_shade: { type: 'string', description: 'Small print at the bottom: polite shade, or a kind line when it is serious. Under 10 words' },
    },
    required: ['title', 'side_eye', 'voice_note', 'advice', 'card_headline', 'card_blessing', 'card_shade'],
  },
}

const tool = (name, description, properties = {}, optional = []) => ({
  name, description, input_schema: { type: 'object', properties, required: Object.keys(properties).filter(p => !optional.includes(p)) },
})
export const TOOLS = [
  tool('list_box', 'See what is in the "For Aunty" Box folder and which files are new or changed.'),
  tool('read_file', 'Open one file.', { id: { type: 'string', description: 'The id from list_box' } }),
  tool('remember', 'Keep one short fact to bring up later: a promise, a deadline, a habit. If it updates something you already remember, replace the old one.', {
    fact: { type: 'string', description: 'Under 30 words' },
    instead_of: { type: 'integer', description: 'The number of the memory this replaces, if any' },
  }, ['instead_of']),
  tool('forget', 'Drop a memory that is no longer true or no longer matters.', { number: { type: 'integer', description: 'The number of the memory' } }),
  tool('check_back', 'Decide to follow up on something later. You will be woken and reminded, once.', {
    hours: { type: 'integer', description: 'How many hours from now, 1 to 72' }, why: { type: 'string', description: 'What to ask or look for' },
  }),
  tool('close_check', 'Cancel a check-back that is settled, so you are not woken for it.', { number: { type: 'integer', description: 'The number of the check-back' } }),
  REPLY,
]

export const lagos = (date, parts) => date.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', ...parts })
// Also drops characters that would make her card an invalid file.
export const clip = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000e-\u001f\ufffe\uffff]/g, '').replace(/\s+/g, ' ').trim().slice(0, max).toWellFormed()
// For the list of steps on her page: whole words, with dots when there was more.
const brief = text => (clip(text, 91).length <= 90 ? clip(text, 90) : `${clip(text, 90).replace(/\s+\S*$/, '')}…`)
const plain = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const day = at => lagos(new Date(at), { weekday: 'long', day: 'numeric', month: 'long' })
const numbered = (list, show) => list.map((x, i) => x && `${i + 1}. ${show(x)}`).filter(Boolean).join('\n')

export function handbag(state, files, fresh, now) {
  // The numbers she uses are places in these lists. Dropping something leaves a gap, so numbers never move.
  let bag = { memory: state.memory, checks: state.checks, opened: [], trail: [] }
  let oneAtATime = false, enough = false
  const shut = new Set() // files that would not open

  const pick = (list, number, what) => {
    const i = Number(number) - 1
    if (list[i]) return i
    const open = list.flatMap((x, n) => (x ? [n + 1] : [])).join(', ')
    throw new Error(open ? `There is no ${what} number ${clip(number, 20)}. You have: ${open}.` : `You have no ${what} to change.`)
  }
  const known = (list, text, field) => list.findIndex(x => x && plain(x[field]) === plain(text))
  const swap = (list, i, value) => list.map((x, n) => (n === i ? value : x))

  const hands = {
    list_box: () => JSON.stringify(files.map(f => ({ id: f.id, name: f.name, is_new: fresh.includes(f) }))),

    async read_file({ id }, turn) {
      const file = files.find(f => f.id === String(id))
      if (!file) throw new Error(files.length ? `No file has that id. Use one of these: ${files.slice(0, 20).map(f => `${f.id} (${f.name})`).join(', ')}.` : 'The folder is empty, so there is nothing to open. Just reply.')
      if (shut.has(file.id)) throw new Error('That file will not open. Leave it and carry on.')
      if (bag.opened.some(o => o.id === file.id)) throw new Error('You already opened that one. It is further up.')
      if (oneAtATime && turn.length) throw new Error('One file at a time, please. Ask for this one again next.')
      const full = 'You have read enough for today. This one can wait for your next visit. React to what you have seen.'
      if (enough || bag.opened.length >= MOST_FILES) throw new Error(full)
      let block
      try { block = await readFileFor(file) } catch (err) {
        console.error('box:', err.message)
        shut.add(file.id)
        // 4xx is Box saying no, and it will say no again. Anything else may pass, so it gets three visits.
        const never = err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status)
        await giveUp(file, never ? 3 : 1)
        bag.trail.push(`Could not open ${clip(file.name, 60)}`)
        throw new Error('That file would not open. Leave it and carry on with the others.')
      }
      const size = block.type === 'text' ? block.text.length : 0
      if (bag.opened.reduce((sum, o) => sum + o.size, size) > MOST_TEXT) throw new Error(full)
      bag.opened.push({ id: file.id, name: file.name, version: file.version, size })
      bag.trail.push(`Opened ${clip(file.name, 60)}`)
      turn.push(file)
      return [block]
    },

    remember({ fact, instead_of }) {
      const text = clip(fact, 200)
      if (!text) throw new Error('Say what to remember, in one short sentence.')
      const twin = known(bag.memory, text, 'fact')
      if (twin >= 0) throw new Error(`You already remember that. It is number ${twin + 1}.`)
      const entry = { fact: text, at: new Date(now).toISOString() }
      if (instead_of != null) {
        const i = pick(bag.memory, instead_of, 'memory')
        bag.memory = swap(bag.memory, i, entry)
        bag.trail.push(`Corrected herself: ${brief(text)}`)
        return `Number ${i + 1} now says that.`
      }
      if (bag.memory.filter(Boolean).length >= MOST_FACTS) throw new Error('Your memory is full. Replace an old fact with instead_of, or forget one first.')
      bag.memory = [...bag.memory, entry]
      bag.trail.push(`Remembered: ${brief(text)}`)
      return `Noted as number ${bag.memory.length}.`
    },

    forget({ number }) {
      const i = pick(bag.memory, number, 'memory')
      bag.trail.push('Let go of something she remembered') // not what it was: the page is public
      bag.memory = swap(bag.memory, i, null)
      return 'Forgotten.'
    },

    check_back({ hours, why }) {
      const text = clip(why, 200)
      if (!text) throw new Error('Say what you want to check, in one short sentence.')
      if (hours == null || !Number.isFinite(Number(hours))) throw new Error('Give hours as a whole number from 1 to 72.')
      const twin = known(bag.checks, text, 'why')
      if (twin >= 0 && bag.checks[twin].at > now) throw new Error(`You already plan to check that. It is number ${twin + 1}.`)
      if (bag.checks.filter(c => c?.at > now).length >= MOST_CHECKS) throw new Error('You are already checking on too many things. Close one first.')
      const at = now + Math.max(1, Math.min(72, Number(hours))) * 3600_000
      bag.checks = [...bag.checks, { at, why: text }]
      bag.trail.push(`Will check on ${lagos(new Date(at), { weekday: 'long' })}: ${brief(text)}`)
      return `You will check on ${day(at)}.`
    },

    close_check({ number }) {
      const i = pick(bag.checks, number, 'check-back')
      bag.trail.push(`Settled: ${brief(bag.checks[i].why)}`)
      bag.checks = swap(bag.checks, i, null)
      return 'Closed.'
    },
  }

  return {
    get opened() { return bag.opened.map(o => o.name) },
    get trail() { return bag.trail.slice(0, 12) },
    memories: () => numbered(bag.memory, m => `${m.fact} (${day(m.at)})`) || 'nothing yet',
    checkBacks: () => numbered(bag.checks, c => `${c.at <= now ? 'DUE NOW' : day(c.at)}: ${c.why}`) || 'nothing',

    // `turn` collects the files opened in this turn, so the loop knows what to suspect if Claude chokes.
    async use(name, input, turn) {
      if (!Object.hasOwn(hands, name)) throw new Error(`There is no tool called ${clip(name, 40)}. You have: ${TOOLS.map(t => t.name).join(', ')}.`)
      return hands[name](input ?? {}, turn)
    },

    // For going back to an earlier point in the visit.
    save: () => structuredClone(bag),
    restore(saved, without) {
      bag = structuredClone(saved)
      for (const file of without) {
        bag.opened = bag.opened.filter(o => o.id !== file.id)
        bag.trail = bag.trail.filter(t => t !== `Opened ${clip(file.name, 60)}`)
      }
    },
    slowDown() { oneAtATime = true },
    stopReading() { enough = true },
    shutFile(file) { shut.add(file.id); bag.trail.push(`Could not open ${clip(file.name, 60)}`) },

    // Puts the visit into her real memory. Only what she changed is touched. A due reminder rings once, then goes.
    keep(real) {
      for (const o of bag.opened) { real.seen[o.id] = o.version; delete real.trouble[o.id] }
      real.memory = merge(real.memory, state.memory, bag.memory)
      real.checks = merge(real.checks, state.checks, bag.checks.filter(c => c?.at > now))
    },
  }
}

function merge(real, before, after) {
  const key = x => JSON.stringify(x)
  const was = new Set(before.map(key)), is = new Set(after.filter(Boolean).map(key))
  return [...real.filter(x => !was.has(key(x)) || is.has(key(x))), ...after.filter(x => x && !was.has(key(x)))]
}

// After three strikes she stops trying a file until it changes. Each try costs money.
export const giveUp = (file, strikes = 3) => change(state => {
  const before = state.trouble[file.id]
  const times = (before?.version === file.version ? before.times : 0) + strikes
  if (times < 3) state.trouble[file.id] = { version: file.version, times }
  else { state.seen[file.id] = file.version; delete state.trouble[file.id] }
})
