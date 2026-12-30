// The good-morning card. Every bad decision in here is deliberate, except that you can always read the words.
const esc = s => String(s).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i)).join('')

// The same note always gets the same card, and every note gets its own.
function random(seed) {
  let n = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  return () => ((n = (n * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

// ---- Fitting words. Box and phones may not have our fonts, so widths are guessed and every line is then held to its guess. ----

const letters = text => [...new Intl.Segmenter().segment(text)].map(s => s.segment)
const wide = c => /^[ilIjJ1!.,:;'’| ]/.test(c) ? 0.36 : /^[MW@%&]/.test(c) ? 1.02 : /^[mw]/.test(c) ? 0.86 : /^[A-Z0-9]/.test(c) ? 0.7 : c.codePointAt(0) > 0x2000 ? 1.25 : 0.58
const width = text => letters(text).reduce((sum, c) => sum + wide(c), 0)

function wrap(text, most) {
  const lines = ['']
  for (const word of text.split(' ')) {
    if (lines.at(-1) && width(`${lines.at(-1)} ${word}`) > most) lines.push('')
    if (lines.at(-1)) lines[lines.length - 1] += ' '
    for (const c of letters(word)) { // a word too long for any line is cut
      if (lines.at(-1) && width(lines.at(-1) + c) > most) lines.push('')
      lines[lines.length - 1] += c
    }
  }
  return lines
}

// The biggest letters that fit the space.
function fit(text, w, h, biggest) {
  for (let size = biggest; ; size--) {
    const lines = wrap(text, w / size)
    if (lines.length * size * 1.14 <= h || size <= 12) return { size, lines }
  }
}

const block = (text, x, y, w, h, biggest, narrow) => {
  const { size, lines } = fit(text, w / narrow, h, biggest)
  return `<g font-size="${size}">${lines.map((line, i) => `<text x="${x}" y="${(y + (i - (lines.length - 1) / 2) * size * 1.14 + size * 0.34).toFixed(1)}" textLength="${Math.round(width(line) * size * narrow)}" lengthAdjust="spacingAndGlyphs">${esc(line)}</text>`).join('')}</g>`
}

// WordArt: every letter is placed by hand along a curve, so it bends the same way everywhere.
function wordArt(text, bend) {
  const one = { size: Math.min(100, 690 / width(text)), lines: [text] }
  const two = fit(text, 690, 164, 74)
  const { size, lines } = one.size >= 70 || two.lines.length > 2 && one.size > two.size ? one : two
  return lines.map((line, row) => {
    let x = -width(line) * size / 2
    return letters(line).map(c => {
      const at = x + wide(c) * size / 2
      x += wide(c) * size
      const y = 122 + (row - (lines.length - 1) / 2) * size * 1.06 + size * 0.3 + bend * ((at / 345) ** 2 - 0.4) * 34
      return `<text transform="translate(${(400 + at).toFixed(1)} ${y.toFixed(1)}) rotate(${(bend * at / 31).toFixed(1)})" font-size="${size.toFixed(1)}">${esc(c)}</text>`
    }).join('')
  }).join('')
}

// ---- The decorations ----

const burst = (points, out, inn) => `M${times(points * 2, i => { const a = i * Math.PI / points, r = i % 2 ? inn : out; return `${i ? 'L' : ''}${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}` })}z`
const HEART = 'M0 30C-60-10-34-46 0-20C34-46 60-10 0 30z'
const leaves = '<path d="M-6 26q-34-6-42 18q26 10 42-18zM8 26q34-8 44 14q-26 12-44-14z" fill="#0b8f3c" stroke="#045a22" stroke-width="2"/>'

const FLOWERS = [
  c => `${leaves}<circle r="34" fill="${c}"/><path d="M-34 0a34 34 0 0 1 60-22q-20-8-34 6q-16 14-26 16zM34 4a34 34 0 0 1-58 24q24 4 36-10q12-12 22-14z" opacity=".18"/><path d="M-16-4q4-18 20-14q16 6 8 20q-8 12-20 4q-8-8 2-14q10-4 10 4" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="4" stroke-linecap="round"/>`,
  c => `${leaves}${times(5, i => `<ellipse cy="-21" rx="17" ry="22" fill="${c}" stroke="#fff" stroke-width="2" transform="rotate(${i * 72})"/>`)}<path d="M0 0L20-34" stroke="#ffe600" stroke-width="6" stroke-linecap="round" stroke-dasharray="1 7"/><circle r="8" fill="#7a0030"/>`,
  c => `${leaves}<path d="${burst(14, 37, 20)}" fill="${c}" stroke="#fff" stroke-width="2"/><circle r="14" fill="#5a2a00"/><circle r="9" fill="none" stroke="#ffc400" stroke-width="4" stroke-dasharray="2 4"/>`,
]

// They face right; the one on the right is turned round.
const FRIENDS = [
  () => '<path d="M-40 0q30-6 44 14q10-12 26-8q-10 6-10 14q-4 26-36 24q-30-2-44-24q14 6 24 2q-22-18-20-46q18 6 16 24z" fill="#fff" stroke="#58a" stroke-width="3"/><circle cx="14" cy="14" r="3"/><path d="M28 10l16 8M34 13l2 12M40 16l6 8" stroke="#0b8f3c" stroke-width="4"/>',
  c => `<g stroke="#2d0716" stroke-width="3"><path d="M0 0C-14-60-74-40-50-4C-74 6-50 54 0 10C50 54 74 6 50-4C74-40 14-60 0 0z" fill="${c}"/><circle cx="-34" cy="-16" r="9" fill="#ffe600"/><circle cx="34" cy="-16" r="9" fill="#ffe600"/><path d="M0-14V26M0-14l-12-20M0-14l12-20" stroke-width="7" stroke-linecap="round"/></g>`,
  () => '<g fill="#b0692e" stroke="#5a2a00" stroke-width="3"><circle cx="-24" cy="-32" r="13"/><circle cx="24" cy="-32" r="13"/><ellipse cy="38" rx="32" ry="28"/><circle cy="-10" r="34"/></g><ellipse cy="2" rx="15" ry="11" fill="#ffe0b0"/><circle cx="-13" cy="-16" r="4.500"/><circle cx="13" cy="-16" r="4.500"/><path d="M-5-2h10l-5 6z"/><path transform="translate(0 40) scale(.7)" d="M0 30C-60-10-34-46 0-20C34-46 60-10 0 30z" fill="#ff0040" stroke="#fff" stroke-width="4"/>',
  () => '<path d="M-20-8h40v58h-40z" fill="#fff8e0" stroke="#c9a94a" stroke-width="3"/><path d="M-20 4q8 18 14 2q6 26 14 0q6 10 12-4v-10h-40z" fill="#fff"/><path class="flame" d="M0-50q22 26 0 42q-22-16 0-42z" fill="#ff9100" stroke="#ffe600" stroke-width="5"/><ellipse cy="52" rx="36" ry="9" fill="#d4a017"/>',
]

// Panels are always near-white with room for the words in the middle.
const PANELS = [
  '<ellipse rx="338" ry="170"/>',
  '<rect x="-300" y="-146" width="600" height="292" rx="46"/>',
  `<path transform="scale(1 .52)" d="${burst(30, 352, 318)}"/>`,
  '<path d="M-250-110q30-60 100-40q60-46 140-10q80-40 150 6q90-20 110 44q70 30 54 92q26 76-54 98q-40 70-130 46q-70 40-140 4q-80 38-140-6q-90 14-104-54q-74-30-50-92q-20-70 64-88z"/>',
]

const STICKERS = ['100%/BLESSED', 'AMEN/OOOO!', 'SEND TO/10 PEOPLE', 'NO/VEX', 'GOD/WHEN?', 'AUNTY/APPROVED', 'E GO/BETTER', 'TOO/MUCH!']
const ENDINGS = ['Forwarded many times by Aunty', 'Forwarded as received. Aunty did not check it', 'Send this to 10 people. Aunty will know', 'Good morning to those who greeted Aunty. Only them']

export function card({ id, headline, blessing, shade }) {
  const r = random(id)
  const pick = list => list[Math.floor(r() * list.length)]
  const hue = Math.floor(r() * 360)
  const color = (turn, light = 52) => `hsl(${(hue + turn) % 360} 100% ${light}%)`
  const ink = color(230, 22)
  const side = r() < 0.5 ? 1 : -1
  const [flower, friend, panel] = [pick(FLOWERS), pick(FRIENDS), pick(PANELS)]
  const rainbow = r() < 0.5
  const patterns = [
    () => `<g fill="#fff" opacity=".34"><path transform="translate(400 400)" d="${burst(16, 1300, 60)}"/></g>`,
    () => `<g fill="none" stroke="#fff" stroke-width="16" opacity=".34">${times(11, i => `<circle cx="400" cy="400" r="${30 + i * 52}" stroke-dasharray="${i % 2 ? '26 14' : 'none'}"/>`)}</g>`,
    () => `<g fill="#fff" opacity=".42">${times(49, i => `<path d="${HEART}" transform="translate(${(i % 7) * 132 + (Math.floor(i / 7) % 2) * 66 - 30} ${Math.floor(i / 7) * 126 + 24}) rotate(${i % 2 ? 14 : -14})"/>`)}</g>`,
    () => `<g stroke="#fff" stroke-width="30" opacity=".32">${times(22, i => `<path d="M${i * 80 - 800} 800L${i * 80} 0"/>`)}</g>`,
  ]
  const art = wordArt(headline, r() < 0.7 ? 1 : -1)
  const layer = attributes => `<g ${attributes}>${art}</g>`
  let n = 0
  const top = art.replace(/<text/g, () => `<text fill="${rainbow ? `hsl(${(n++ * 47 + hue) % 360} 100% 62%)` : `url(#gold-${id})`}"`)
  const [first, second] = pick(STICKERS).split('/')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" role="img" aria-label="${esc(`${headline}. ${blessing}. ${shade}`)}">
<defs><linearGradient id="bg-${id}" x2="1" y2="1"><stop stop-color="${color(0)}"/><stop offset=".5" stop-color="${color(70 + r() * 60, 58)}"/><stop offset="1" stop-color="${color(190 + r() * 60)}"/></linearGradient>
<linearGradient id="gold-${id}" y2="1" x2="0"><stop stop-color="#fffbd0"/><stop offset=".45" stop-color="#ffd000"/><stop offset=".55" stop-color="#d98a00"/><stop offset="1" stop-color="#fff07a"/></linearGradient></defs>
<style>.sp{animation:sp 1.2s infinite alternate}.bulbs{animation:sp .5s steps(2) infinite alternate}.flame{animation:sp .3s infinite alternate}@keyframes sp{from{opacity:.25}to{opacity:1}}@media(prefers-reduced-motion:reduce){.sp,.bulbs,.flame{animation:none}}</style>
<rect width="800" height="800" fill="url(#bg-${id})"/>${pick(patterns)()}
${times(34, () => `<path class="sp" style="animation-delay:${(r() * 1.6).toFixed(2)}s" transform="translate(${Math.round(r() * 800)} ${Math.round(r() * 700)}) scale(${(0.4 + r() * 1.3).toFixed(2)})" d="M0-20Q2-2 20 0Q2 2 0 20Q-2 2-20 0Q-2-2 0-20z" fill="#fff"/>`)}
<g transform="translate(400 398)" stroke-linejoin="round"><g fill="${color(180, 45)}" stroke="${color(180, 45)}" stroke-width="40">${panel}</g><g fill="#fffdf2" stroke="url(#gold-${id})" stroke-width="20">${panel}</g><g fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-dasharray="0 21">${panel}</g></g>
<g font-family="'Comic Neue','Comic Sans MS',cursive" font-weight="700" text-anchor="middle" fill="${ink}">${block(blessing, 400, 398, 490, 206, 58, 0.9)}</g>
<g transform="translate(${400 - side * 322} 262) scale(${side * 1.15} 1.15)">${friend(color(300))}</g><g transform="translate(${400 + side * 322} 262) scale(${side * -1.15} 1.15)">${friend(color(130))}</g>
<g font-family="Lobster,'Brush Script MT',cursive" text-anchor="middle" stroke-linejoin="round">${layer(`fill="${ink}" stroke="${ink}" stroke-width="24" transform="translate(6 10)"`)}${layer('fill="#fff" stroke="#fff" stroke-width="16"')}${layer(`fill="${ink}" stroke="${ink}" stroke-width="7"`)}${top}</g>
${times(13, i => `<g transform="translate(${20 + i * 64} ${Math.round(716 + (i % 2) * 30 + r() * 12)}) scale(${(0.95 + r() * 0.35).toFixed(2)}) rotate(${Math.round(r() * 40 - 20)})">${flower(i % 3 ? '#f0003c' : color(300))}</g>`)}
<g transform="translate(${400 + side * 56} 620) rotate(${side * -2})"><rect x="-288" y="-40" width="576" height="80" rx="40" fill="#fff200" stroke="#e4002b" stroke-width="7"/><rect x="-277" y="-29" width="554" height="58" rx="29" fill="none" stroke="#e4002b" stroke-width="2" stroke-dasharray="8 6"/><g font-family="Impact,'Arial Black',sans-serif" text-anchor="middle" fill="#b0001e">${block(shade, 0, 0, 500, 58, 36, 0.8)}</g></g>
<g transform="translate(${400 - side * 306} 606) rotate(${side * -13})"><path d="${burst(16, 88, 70)}" fill="#e4002b" stroke="#fff" stroke-width="5"/><g font-family="Impact,'Arial Black',sans-serif" text-anchor="middle" fill="#fff">${block(first, 0, -14, 112, 34, 32, 0.8)}${block(second, 0, 17, 112, 34, 32, 0.8)}</g></g>
<rect class="bulbs" x="10" y="10" width="780" height="780" rx="12" fill="none" stroke="#ffe600" stroke-width="13" stroke-linecap="round" stroke-dasharray="0 26"/>
<text x="400" y="781" font-family="Georgia,serif" font-style="italic" font-weight="700" font-size="23" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="6" stroke-linejoin="round" paint-order="stroke">${pick(ENDINGS)}</text>
</svg>`
}
