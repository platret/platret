// Draws my GitHub contributions as a mountain range that a small climber hikes, day by day.
// usage: GITHUB_TOKEN=... node range.mjs <login> <outDir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [login = 'platret', outDir = 'dist'] = process.argv.slice(2)
const font = JSON.parse(readFileSync(new URL('./glyphs.json', import.meta.url)))

// ---------- data ----------
async function load() {
  if (process.env.CALENDAR) return JSON.parse(readFileSync(process.env.CALENDAR))
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      query: 'query($l:String!){user(login:$l){contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}',
      variables: { l: login },
    }),
  })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}: ${await res.text()}`)
  return res.json()
}
const json = await load()
if (!json.data?.user) throw new Error(`No calendar for ${login}: ${JSON.stringify(json.errors ?? json)}`)
const calendar = json.data.user.contributionsCollection.contributionCalendar
const all = calendar.weeks.flatMap((w) => w.contributionDays)
// Start a few days before the first contribution, but never show less than 26 weeks.
const first = Math.max(0, all.findIndex((d) => d.contributionCount > 0))
const days = all.slice(Math.max(0, Math.min(first - 5, all.length - 182)))
const counts = days.map((d) => d.contributionCount)
const best = counts.indexOf(Math.max(...counts))

// ---------- grid ----------
const C = 5, GW = 296, GH = 90
const X0 = 12, X1 = 284, SPAN = X1 - X0
const GROUND = 78, RISE = 40
const dayAt = (x) => ((x - X0) / (SPAN - 1)) * (days.length - 1)
const xAt = (d) => Math.round(X0 + (d / (days.length - 1)) * (SPAN - 1))
const noise = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s) }
const bell = (x, sigma) => counts.reduce((sum, c, i) => c ? sum + c * Math.exp(-((dayAt(x) - i) ** 2) / (2 * sigma * sigma)) : sum, 0)
const columns = Array.from({ length: SPAN }, (_, i) => X0 + i)
// The sharp shape keeps the highest nearby day instead of a sum, so the best day is the highest summit.
const peak = (x, sigma) => counts.reduce((m, c, i) => Math.max(m, c * Math.exp(-((dayAt(x) - i) ** 2) / (2 * sigma * sigma))), 0)
const scaled = (sigma, shape = bell) => { const v = columns.map((x) => shape(x, sigma)); const m = Math.max(...v, 1); return v.map((n) => n / m) }
const sharp = scaled(2.6, peak), wide = scaled(4.5), far = scaled(13)
const ridge = columns.map((x, i) => {
  const v = Math.max(sharp[i], 0.5 * wide[i])
  const hills = 2.6 + 1.5 * Math.sin(x / 9) + 1.1 * Math.sin(x / 4.1 + 2)
  return Math.max(1, Math.round((hills + (noise(x) - 0.5) * 2) * (1 - v) + RISE * v ** 0.72))
})
const back = columns.map((x, i) => Math.round(9 + 16 * far[i] ** 0.8 + 3.5 * Math.sin(x / 13 + 1) + 2.2 * Math.sin(x / 5.3)))

// Every column belongs to the nearest summit; the line falling from the summit splits light from shadow.
const peaks = columns.map((_, i) => i).filter((i) => {
  for (let k = Math.max(0, i - 4); k <= Math.min(SPAN - 1, i + 4); k++) if (ridge[k] > ridge[i] || (ridge[k] === ridge[i] && k < i)) return false
  return true
})
const owner = columns.map((_, i) => {
  // Climb uphill from the column until a summit is reached.
  let p = peaks[0], score = -Infinity
  for (const q of peaks) { const s = ridge[q] - Math.abs(q - i) * 1.5; if (s > score) { score = s; p = q } }
  return p
})
const SNOW = RISE * 0.6

// ---------- drawing: vertical runs, dashed into dots ----------
const themes = {
  dark: { text: '#f2f0eb', muted: '#8b8a86', dim: '#272d36', far: '#171d26', lit: ['#ff7a3d', '#ff4a17', '#a8300f', '#6d2210'], snow: ['#ffffff', '#b9aea6'], accent: '#ff4a17' },
  light: { text: '#14120f', muted: '#77726a', dim: '#dedad4', far: '#f1efeb', lit: ['#ff7a4a', '#ff4a17', '#c23a10', '#8a2a0c'], snow: ['#c9c4bd', '#8f8981'], accent: '#ff4a17' },
}
const runs = (x, cells) => { // cells: [row, colour][] top to bottom
  const out = {}
  let from = null
  cells.forEach(([y, c], i) => {
    if (from === null) from = y
    const next = cells[i + 1]
    if (!next || next[1] !== c || next[0] !== y + 1) { (out[c] ??= []).push(`M${x * C + 2} ${from * C}V${(y + 1) * C - 1}`); from = null }
  })
  return out
}
const merge = (into, part) => { for (const c in part) (into[c] ??= []).push(...part[c]) }
const paths = (byColour) => Object.entries(byColour).map(([c, d]) => `<path stroke="${c}" d="${d.join('')}"/>`).join('')
const mix = (a, o) => a + ['', '59', 'a6', ''][o]

function write(string, size, x, baseline, colour) {
  const f = font[size], cells = {}
  for (const ch of string) {
    if (ch === ' ') { x += f.space; continue }
    const [advance, rows] = f.glyphs[ch]
    rows.forEach((row, r) => [...row].forEach((v, k) => { if (+v) (cells[x + k] ??= []).push([baseline - f.up + r, mix(colour, +v)]) }))
    x += advance
  }
  const out = {}
  for (const k in cells) merge(out, runs(+k, cells[k]))
  return { svg: paths(out), end: x }
}
const width = (string, size) => write(string, size, 0, 0, '#000').end

function sprite(rows, colours) {
  const out = {}
  for (let x = 0; x < rows[0].length; x++) merge(out, runs(x, rows.map((r, y) => [y, colours[r[x]]]).filter(([, c]) => c)))
  return paths(out)
}

// ---------- timing ----------
const LOOP = 24, WALK = 0.7, REST = 0.95
const when = (i) => +((i / (SPAN - 1)) * WALK * 100).toFixed(2)
const month = (d, o) => new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })

function draw(t) {
  const dim = {}, distant = {}, lit = [], css = []
  columns.forEach((x, i) => {
    const top = GROUND - ridge[i], farTop = GROUND - back[i]
    merge(distant, runs(x, Array.from({ length: Math.max(0, top - farTop) }, (_, k) => [farTop + k, t.far])))
    merge(dim, runs(x, Array.from({ length: ridge[i] }, (_, k) => [top + k, t.dim])))
    const p = owner[i], cells = []
    for (let y = top; y < GROUND; y++) {
      const h = GROUND - y, below = ridge[p] - h
      const spine = p + Math.round(Math.sin(below / 3.2 + p) * 1.6 + below * 0.12)
      const light = i <= spine
      const gully = noise(Math.floor((i - p) / 2) * 3.1 + Math.floor((below + Math.abs(i - p)) / 5) * 7.7 + p)
      const snowLine = SNOW + (noise(i * 1.7 + p) - 0.5) * 9
      const colour = h > snowLine ? t.snow[light ? 0 : 1] : t.lit[light ? (gully > 0.62 ? 0 : 1) : (gully > 0.6 ? 3 : 2)]
      cells.push([y, colour])
    }
    const own = {}
    merge(own, runs(x, cells))
    lit.push(`<g class="c" style="animation-name:c${i}">${paths(own)}</g>`)
    css.push(`@keyframes c${i}{0%,${when(i)}%{opacity:0}${(when(i) + 0.5).toFixed(2)}%,${REST * 100}%{opacity:1}99%,to{opacity:0}}`)
  })

  // The climber stands on the ridge; the path is smoothed so single dots do not shake the figure.
  const feet = columns.map((_, i) => Math.max(...ridge.slice(Math.max(0, i - 1), i + 2)))
  const SH = 9
  css.push(`@keyframes walk{${columns.map((x, i) => `${i === SPAN - 1 ? `${when(i)}%,to` : `${when(i)}%`}{transform:translate(${(x - 3) * C}px,${(GROUND - feet[i] - SH) * C}px)}`).join('')}}`)
  const who = { o: t.text, b: t.accent, p: t.muted }
  const body = ['..oo...', '..oo...', '.bboo..', 'bbooo.p', 'bboo.op', '..oo..p']
  const stepA = sprite([...body, '..oo..p', '.o..o.p', '.o..o.p'], who), stepB = sprite([...body, '..oo..p', '..oo..p', '..o.o.p'], who)

  // The flag marks the best day.
  const fx = xAt(best), span = ridge.slice(Math.max(0, fx - X0 - 3), fx - X0 + 4)
  const summit = Math.max(...span), fi = Math.max(0, fx - X0 - 3) + span.indexOf(summit), sx = X0 + fi
  const left = sx > GW * 0.6
  const pole = runs(sx, Array.from({ length: 10 }, (_, k) => [GROUND - summit - 10 + k, t.text]))
  const cloth = (wave) => {
    const out = {}
    for (let k = 1; k <= 7; k++) { const y = GROUND - summit - 10 + ((k + wave) % 4 < 2 ? 0 : 1); merge(out, runs(left ? sx - k : sx + k, [0, 1, 2, 3].map((r) => [y + r, t.accent]))) }
    return paths(out)
  }
  const label = `${counts[best]} on ${month(days[best], { day: 'numeric', month: 'short' })}`
  const lx = left ? sx - 11 - width(label, 'small') : sx + 11
  css.push(`@keyframes plant{0%,${when(fi)}%{opacity:0}${(when(fi) + 0.4).toFixed(2)}%,${REST * 100}%{opacity:1}99%,to{opacity:0}}`)

  // Month names under the range, each at its first day.
  let months = '', edge = X0 - 1
  days.forEach((d, i) => {
    if (!d.date.endsWith('-01')) return
    const name = month(d, { month: 'short' }).slice(0, 3), x = xAt(i)
    if (x < edge + 3 || x + width(name, 'small') > X1 + 1) return
    const w = write(name, 'small', x, GROUND + 10, t.muted); months += w.svg; edge = w.end
  })

  const total = calendar.totalContributions.toLocaleString('en-US')
  const since = `since ${month(all[first], { month: 'long', year: 'numeric' })}`
  const title = first > 7 ? since : 'in the last year'
  const alt = `${total} contributions ${title}, drawn as a mountain range. Best day: ${label}.`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GW * C} ${GH * C}" role="img" aria-label="${alt}"><title>${alt}</title><style>
svg{fill:none;stroke-width:4;stroke-dasharray:4 1}
.c,.f{animation:${LOOP}s linear infinite}.f{animation-name:plant}
.w{animation:walk ${LOOP}s step-end infinite}
.a,.b{animation:${LOOP / 60}s step-end infinite;animation-name:a}.b{animation-name:b}
@keyframes a{0%{opacity:1}50%{opacity:0}}@keyframes b{0%{opacity:0}50%{opacity:1}}
${css.join('')}
.c,.f,.w{animation-delay:-5s}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.b{opacity:0}.w{transform:translate(${(X1 - 4) * C}px,${(GROUND - feet[SPAN - 1] - SH) * C}px)}}
</style>
${write(`${total} contributions`, 'big', X0, 18, t.text).svg}${write(title, 'small', X0, 30, t.accent).svg}
${paths(distant)}${paths(dim)}${lit.join('')}${months}
<g class="f">${paths(pole)}<g class="a">${cloth(0)}</g><g class="b">${cloth(2)}</g>${write(label, 'small', lx, GROUND - summit - 3, t.text).svg}</g>
<g class="w"><g class="a">${stepA}</g><g class="b">${stepB}</g></g>
</svg>`
}

mkdirSync(outDir, { recursive: true })
for (const name in themes) writeFileSync(`${outDir}/range-${name}.svg`, draw(themes[name]))
console.log(`${calendar.totalContributions} contributions, ${days.length} days, best ${counts[best]} on ${days[best].date}`)
