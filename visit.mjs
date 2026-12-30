// One visit from Aunty. The Sprite wakes itself on a schedule to run this.
// Ends with 0 when she visited or had no reason to, 1 when something broke, 2 when her allowance is finished.
import { visit } from './agent.mjs'

// She wraps up by herself after four minutes. This is for a call that hangs, so no visit runs all day.
setTimeout(() => {
  console.error('Visit failed: it took more than ten minutes.')
  process.exit(1)
}, 600_000).unref()

try {
  const { quiet, note } = await visit()
  console.log(quiet ? 'Nothing new. Aunty stayed home.' : `${note.title} (side-eye ${note.sideEye}/10): ${note.voice}`)
} catch (err) {
  console.error(`Visit failed: ${err.message}`)
  process.exitCode = err.code === 'broke' ? 2 : 1
}
