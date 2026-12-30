import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'

// A pretend gateway: Box, Claude, YarnGPT and Deepgram. Aunty runs as the real programs, the way a Sprite runs them.
export const reply = { title: 'Your CV', side_eye: 14, voice_note: 'Nine hackathons! And you finished four.', advice: 'Finish one.', card_headline: 'HAPPY <b>DAY</b>!', card_blessing: 'May your code compile & your mother smile', card_shade: 'Emeka finished five' }
export const use = (...calls) => calls.map(([name, input], i) => ({ type: 'tool_use', id: `c${i}`, name, input }))

export async function world(t, options = {}) {
  const w = {
    data: await mkdtemp(path.join(tmpdir(), 'aunty-')), files: [{ id: '1', type: 'file', name: 'cv.md', sha1: 'a' }],
    providers: ['box', 'anthropic', 'custom_api', 'deepgram'], folders: [], uploads: [], asked: [], usage: { input_tokens: 1000, output_tokens: 100 },
    claude: body => body.tools.length === 1 ? use(['reply', reply]) : body.messages.length === 1 ? use(['read_file', { id: '1' }]) : use(['remember', { fact: 'Tunde must call Mummy' }], ['check_back', { hours: 500, why: 'Did he call?' }], ['reply', reply]),
    ...options,
  }
  const gateway = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = Buffer.concat(chunks).toString()
    const send = (code, value) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    const at = req.url.split('?')[0]
    if (at === '/list' && w.listDown) return send(503, {})
    if (at === '/list') return send(200, { connections: w.providers.map(p => ({ provider: p, provider_account_name: p === 'custom_api' ? 'yarngpt' : p, gateway_base_url: `http://127.0.0.1:${gateway.address().port}/${p}` })) })
    if (at.endsWith('/count_tokens')) return send(200, { input_tokens: w.count?.(JSON.parse(body)) ?? w.tokens ?? 1000 })
    if (at === '/anthropic/v1/messages') {
      const ask = JSON.parse(body)
      w.asked.push(ask)
      const answer = await w.claude(ask)
      if (answer === 'drop') return req.socket.destroy()
      if (answer.status) return send(answer.status, { type: 'error', error: { type: 'invalid_request_error', message: 'no' } })
      // { stop: 'refusal' } is an answer that ended early, with nothing in it.
      if (answer.stop) return send(200, { type: 'message', role: 'assistant', model: ask.model, stop_reason: answer.stop, content: [], usage: w.usage })
      return send(200, { type: 'message', role: 'assistant', model: ask.model, stop_reason: 'tool_use', content: answer, usage: w.usage })
    }
    if (at === '/custom_api/streaming/conversation') return w.busy-- > 0 ? send(429, {}) : res.end('mp3')
    if (at === '/deepgram/v1/listen') return w.deaf ? send(400, {}) : send(200, { metadata: { duration: w.seconds ?? 5 }, results: { channels: [{ alternatives: [{ transcript: w.heard ?? 'I will start tomorrow' }] }] } })
    if (at === '/box/2.0/folders/0/items') return send(200, { entries: w.folders })
    if (at === '/box/2.0/folders') { const f = { type: 'folder', id: String(w.folders.length + 7), name: JSON.parse(body).name }; w.folders.push(f); return send(201, f) }
    if (at.endsWith('/items')) return send(200, { entries: w.files })
    // w.contents = { id: 'text' } sets what a file says; a number is an error status instead.
    const text = at.endsWith('/content') && req.method === 'GET' ? w.contents?.[at.split('/').at(-2)] : undefined
    if (typeof text === 'number') return send(text, {})
    if (text !== undefined) return res.end(text)
    if (at.endsWith('/content') && req.method === 'GET') return res.end('Hackathons: 9. Finished: 4.')
    if (at === '/box/upload/files/content') { if (w.boxDown) return send(503, {}); w.uploads.push(body.match(/"name":"([^"]+)"/)[1]); return send(201, {}) }
    send(404, {})
  })
  await new Promise(r => gateway.listen(0, '127.0.0.1', r))
  t.after(() => { gateway.closeAllConnections(); gateway.close(); return rm(w.data, { recursive: true, force: true }) })
  const env = { ...process.env, AUNTY_DATA: w.data, AUNTY_LOCAL: '', GATEWAY_LIST: `http://127.0.0.1:${gateway.address().port}/list` }
  w.visit = () => new Promise(done => {
    const child = spawn(process.execPath, ['visit.mjs'], { env })
    let out = ''
    child.stdout.on('data', d => (out += d)); child.stderr.on('data', d => (out += d))
    child.on('close', code => done({ code, out }))
  })
  // Runs a few lines of code as a separate program in this world, and gives back what it printed.
  w.run = code => new Promise(done => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env })
    let out = ''
    child.stdout.on('data', d => (out += d)); child.stderr.on('data', d => (out += d))
    child.on('close', status => done({ code: status, out }))
    w.child = child
  })
  w.open = async () => {
    const free = net.createServer(); await new Promise(r => free.listen(0, r)); const { port } = free.address(); await new Promise(r => free.close(r))
    const child = spawn(process.execPath, ['server.mjs'], { env: { ...env, PORT: port } })
    t.after(() => child.kill())
    await new Promise(r => child.stdout.once('data', r))
    w.port = port
    w.show = (message, who = '1.1.1.1', type = 'application/json') => fetch(`http://127.0.0.1:${port}/api/greet`, { method: 'POST', headers: { 'content-type': type, 'x-forwarded-for': who }, body: type === 'application/json' ? JSON.stringify({ message }) : message })
  }
  w.state = async () => JSON.parse(await readFile(`${w.data}/state.json`, 'utf8'))
  w.spent = async () => (await readFile(`${w.data}/spend.jsonl`, 'utf8')).split('\n').filter(Boolean).reduce((s, l) => s + JSON.parse(l).cost, 0)
  w.owe = async cost => { await writeFile(`${w.data}/state.json`, '{}'); await writeFile(`${w.data}/spend.jsonl`, JSON.stringify({ cost }) + '\n') }
  return w
}
