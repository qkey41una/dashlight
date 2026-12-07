// The agent dashboard as a real picture: thin rounded cards with a soft glow, round dots that
// travel along dashed lines, round-ended bars. Pure: the same view and time give the same pixels,
// so it can be previewed outside Claude Code. Text is ASCII from the bitmap font (plus a few drawn
// symbols); the pane draws the non-ASCII event log underneath as ordinary text.
//
// The picture is a stack of blocks. Optional blocks drop out, lowest priority first, when the
// pane is short, so the essentials (model, context, limits, main card) always stay.
import { CW, CH, createImage, mixColor, blend, roundRect, disc, pathInfo, dashed, bar, text, textWidth, fit, fitStart, pill, spinner, strokeLine } from './px.js'
import { glyph } from './deck-font.js'
import { COLORS, settings } from './settings.js'

export { COLORS }
const C = COLORS
// Resolved at draw time, so a change of palette or colour option shows at once
const accentOf = (kind) => ({ main: C.orange, advisor: C.purple, checker: C.blue, swarm: C.green }[kind] || C.amber)
const docColor = (type) => ({ memory: C.purple, rule: C.amber, skill: C.blue, claude: C.orange }[type] || C.soft)
const SPIN = ['|', '/', '-', '\\']
const MAX_ROWS = 64
const MAX_COLS = 120
const PAD = 2

// SPACING. HIG asks for aligned elements and consistent spacing (it names no grid, so these numbers are
// this picture's own): every card is inset the same on the left and right, the same above the first row and
// below the last, and has the same corner. Heights come from the content, not from a round number.
// Under this many rows the picture is the short strip: header, gauges and the cast only
export const STRIP_ROWS = 14
export const INSET_X = 16 // left and right, inside a card
export const INSET_Y = 12 // above the first row and below the last
const R_CARD = 12 // a card's corner
const R_INNER = 6 // a row or box inside a card
const TEXT_X = INSET_X + 16 // the text column of a card that has a status dot hanging in the gutter
const DOT_R = 4.5
export const H_ROWS3 = 3 * CH + 2 * INSET_Y // a card of three text rows: 90
// the least a docs card can be: its title row and one entry, with the inset above and below
const DOCS_MIN = 2 * CH + 2 * INSET_Y
export const H_AGENT = 3 * CH + (CH - 4) + 2 * INSET_Y // three rows and a row of chips: 108

// ------------------------------------------------------------------ small pieces

// The time of the picture being drawn, for the parts that move on their own (a card's travelling edge)
let frameNow = 0

// A comet: a bright head at distance d along a path, and a tail of fainter, smaller dots behind it
function comet(img, p, d, color, tail, r) {
  for (let k = tail; k >= 0; k--) {
    const at = d - k * 3.2
    if (at < 0 || at > p.total) continue
    const [x, y] = p.at(at)
    const f = 1 - k / (tail + 1)
    disc(img, x, y, Math.max(0.9, r * (0.35 + 0.65 * f)), color, 0.16 + 0.84 * f * f, k === 0 ? r * 2.2 : 0, 0.35)
  }
}

// A ring that grows out of a point and fades as it goes: phase 0..1
function ring(img, cx, cy, color, phase, maxR) {
  const r = 3 + maxR * phase
  const a = 0.6 * (1 - phase) * (1 - phase)
  for (let i = 0; i < 36; i++) {
    const t = (i / 36) * Math.PI * 2
    blend(img, cx + Math.cos(t) * r, cy + Math.sin(t) * r, color, a)
  }
}

// Bars that rise and fall out of step, like a level meter: something is being read or said right now
function equalizer(img, x, y, color) {
  for (let i = 0; i < 5; i++) {
    const h = 3 + Math.round(9 * (0.5 + 0.5 * Math.sin(frameNow / 150 + i * 1.7)) * (0.55 + 0.45 * Math.sin(frameNow / 410 + i)))
    roundRect(img, x + i * 5, y + 12 - h, 3, h, 1.5, { fill: color, fillAlpha: 0.9 })
  }
}

// A bright arc that travels around the edge of a working card
function edgeSweep(img, x, y, w, h, r, color) {
  const c = r * 0.55
  const pts = [[x + r, y], [x + w - r, y], [x + w - c, y + c], [x + w, y + r], [x + w, y + h - r], [x + w - c, y + h - c], [x + w - r, y + h], [x + r, y + h], [x + c, y + h - c], [x, y + h - r], [x, y + r], [x + c, y + c], [x + r, y]]
  const p = pathInfo(pts)
  const head = ((frameNow / 1000) * 210) % p.total
  for (let k = 0; k < 44; k++) {
    const at = (head - k * 2 + p.total) % p.total
    const [px, py] = p.at(at)
    const f = 1 - k / 44
    disc(img, px, py, 1.1 + 1.1 * f, color, Math.min(1, 1.1 * f * f), k === 0 ? 5 : 0, 0.4)
  }
}

function card(img, x, y, w, h, accent, active) {
  roundRect(img, x, y, w, h, R_CARD, {
    fill: C.panel,
    fillAlpha: settings.panelAlpha,
    glow: active ? accent : undefined,
    glowAlpha: 0.2,
    glowR: 16,
    // an edge is information: bright only on what is working, a faint outline on the rest
    stroke: active ? accent : C.line,
    strokeAlpha: active ? 0.95 : 0.4,
  })
  if (active) {
    roundRect(img, x + 1, y + 1, w - 2, h - 2, R_CARD - 1, { fill: accent, fillAlpha: 0.05 })
    edgeSweep(img, x, y, w, h, R_CARD, accent)
  }
}

// A gauge: a round track with quarter ticks, the fill, and a small lit point at its head
function gauge(img, x, y, w, frac, color) {
  const h = 10
  bar(img, x, y, w, h, frac, color)
  const f = Math.max(0, Math.min(1, frac))
  for (const k of [0.25, 0.5, 0.75]) {
    const tx = Math.round(x + w * k)
    for (let yy = y + 3; yy < y + h - 3; yy++) blend(img, tx, yy, C.bg, tx < x + w * f ? 0.28 : 0.5)
  }
  const fw = Math.round(w * f)
  if (fw >= h) {
    const hx = x + fw - h / 2
    disc(img, hx, y + h / 2, 1, color, 0, 9, 0.5)
    disc(img, hx, y + h / 2, 1.9, C.text, 0.9)
  }
}

// "153k/1M": tokens in thousands, a million-token window as 1M
export const kilo = (n) => (n >= 1000000 ? Math.round(n / 100000) / 10 + 'M' : Math.round(n / 1000) + 'k')

// The permission mode as the footer says it: nothing for the ordinary one, since that says nothing
export const MODE_LABEL = { auto: 'auto', acceptEdits: 'accept edits', plan: 'plan', bypassPermissions: 'bypass', dontAsk: "don't ask" }
export const modeColor = (mode) => ({ auto: C.purple, acceptEdits: C.amber, plan: C.blue, bypassPermissions: C.red, dontAsk: C.amber }[mode] || C.dim)
export const modeText = (mode) => (settings.features.mode && MODE_LABEL[mode]) || ''

// The colours and names of the context groups, in the order /context lists them
export const MIX_LABEL = { system: 'system', mcp: 'mcp', memory: 'memory', messages: 'messages', buffer: 'buffer' }
export const groupColor = (id) => ({ system: C.soft, mcp: C.purple, memory: C.amber, messages: C.orange, buffer: C.dim }[id] || C.soft)

// What fills the window, as one segmented bar (what the engine's /context lists as rows) with the
// biggest few named under it. The buffer the engine keeps back for compaction sits at the right end.
function mixRow(img, x, y, w, b) {
  const bx = x + 8 * CW
  const bw = w - 8 * CW
  text(img, 'window', x, y, C.dim)
  const h = 10
  const by = y + 6
  roundRect(img, bx, by, bw, h, h / 2, { fill: C.track })
  let cx = bx
  const drawSeg = (s, atRight) => {
    const sw = Math.max(3, Math.round(s.frac * bw)) - 1
    const sx = atRight ? bx + bw - sw : cx
    roundRect(img, sx, by, sw, h, Math.min(3, sw / 2), { fill: groupColor(s.id), fillAlpha: s.id === 'buffer' ? 0.35 : 0.92 })
    if (!atRight) cx += sw + 1
  }
  for (const s of b.segs) if (s.id !== 'buffer') drawSeg(s, false)
  const buf = b.segs.find((s) => s.id === 'buffer')
  if (buf) drawSeg(buf, true)
  // the legend: the biggest groups first, as many as fit; a compaction note, once there is one, keeps its
  // place at the right end and the legend gives way
  let note = ''
  if (b.compact) {
    const c = b.compact
    note = 'compacted ×' + c.count + (c.agoMs >= 60000 ? ' · ' + shortSpan(c.agoMs) + ' ago' : ' · just now')
  }
  const legendEnd = x + w - (note ? textWidth(note) + 16 : 0)
  let lx = bx
  const ly = y + CH
  // what is in use first, biggest first; the reserved buffer is not in use, so it comes last
  for (const s of [...b.segs].sort((p, q) => (p.id === 'buffer') - (q.id === 'buffer') || q.tokens - p.tokens)) {
    const t = MIX_LABEL[s.id] + ' ' + kilo(s.tokens)
    if (lx + 14 + textWidth(t) > legendEnd) break
    disc(img, lx + 4, ly + CH / 2 - 1, 3.5, groupColor(s.id), s.id === 'buffer' ? 0.5 : 1)
    text(img, t, lx + 12, ly, C.soft)
    lx += 12 + textWidth(t) + 12
  }
  if (note) text(img, note, x + w - textWidth(note), ly, C.amber)
}

// One meter: label, gauge, an optional trend line, then two right-aligned columns (the figure, and what
// goes with it) so the numbers of every row stand in line
const PCT_W = 4 * CW
const SEC_W = 8 * CW
function meterRow(img, x, y, w, m) {
  const statW = PCT_W + 16 + SEC_W
  const room = w - 8 * CW - statW - 12
  // a trend line only if the gauge keeps at least 110px beside it; otherwise the gauge has the room
  const sw = m.reserveSpark && room - (Math.min(96, Math.floor(w * 0.2)) + 12) >= 110 ? Math.min(96, Math.floor(w * 0.2)) + 12 : 0
  const bw = Math.max(20, room - sw)
  text(img, m.label, x, y, C.dim)
  gauge(img, x + 8 * CW, y + 6, bw, m.frac, m.color)
  if (m.trend && sw > 0) sparkline(img, x + 8 * CW + bw + 12, y, sw - 12, { ...m.trend, bare: true })
  const pct = String(m.pct) + '%'
  text(img, pct, x + w - SEC_W - 16 - textWidth(pct), y, m.pctColor || C.text, 1, true)
  if (m.secondary) text(img, m.secondary, x + w - textWidth(m.secondary), y, m.secColor || C.dim, 1, Boolean(m.secBold))
}

// A subagent slot with nobody in it: the same size as a card, drawn faint, so that an agent appearing
// fills it instead of adding a box and moving everything below
function emptySlot(img, x, y, w, h, label) {
  // a card at rest, as every other card is: its edge and its fill are there with nothing in it, so the box does not come and go
  roundRect(img, x, y, w, h, R_CARD, { fill: C.panel, fillAlpha: settings.panelAlpha, stroke: C.line, strokeAlpha: 0.4 })
  text(img, fit(label, w - 2 * INSET_X), x + INSET_X, y + Math.floor((h - CH) / 2), C.dim)
}

// The dot hangs in the card's left gutter: its left edge is the card's inset, the same line the first
// column of every other card's text starts on. `row` is the y of the text row it belongs to.
// A permission check as a small cell. HIG: convey information with more than colour alone, with distinct
// shapes in addition to colour. So each kind has its own shape as well as its own colour:
//   allowed   a solid cell         approved  a solid cell with a hole      (a rule let it through; a person did)
//   pending   a half-filled cell   denied    an empty outline with a slash (waiting; refused)
export function gateShape(img, kind, x, y, w, h, alpha) {
  const color = kind === 'allowed' ? C.green : kind === 'approved' ? C.blue : kind === 'pending' ? C.amber : C.red
  if (kind === 'allowed') roundRect(img, x, y, w, h, 2.5, { fill: color, fillAlpha: 0.92 * alpha })
  else if (kind === 'approved') {
    roundRect(img, x, y, w, h, 2.5, { fill: color, fillAlpha: 0.92 * alpha })
    disc(img, x + w / 2, y + h / 2, 1.7, C.panel, alpha)
  } else if (kind === 'pending') {
    roundRect(img, x, y, w, h, 2.5, { stroke: color, strokeAlpha: alpha })
    roundRect(img, x + 1, y + h / 2, w - 2, h / 2 - 1, 1.5, { fill: color, fillAlpha: 0.92 * alpha })
  } else {
    roundRect(img, x, y, w, h, 2.5, { stroke: color, strokeAlpha: alpha })
    strokeLine(img, x + 2, y + h - 3, x + w - 2, y + 3, color, alpha, 1.4)
  }
}

function statusDot(img, x, row, color, active, now) {
  dotAt(img, x + INSET_X + DOT_R, row + CH / 2, color, active, now)
}

// The dot itself, at a centre: a card hangs it in its gutter (above), the short strip puts it by the name
function dotAt(img, cx, cy, color, active, now) {
  if (active) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 260)
    disc(img, cx, cy, DOT_R, color, 1, 6 + 3 * pulse, 0.35)
  } else {
    disc(img, cx, cy, DOT_R, color, 0.55)
  }
}

// A dashed line with dots on it. `level` is how much is going on along it: 0 nothing (two dim dots at rest), 1 something
// is under way (one slow comet), 2 the line is in use (three comets with tails, a ring where each end is, and a
// brighter line). A boolean still works: true is 2.
function link(img, pts, color, level, now) {
  if (level === 'row') {
    // a line inside one text row: one rail, small comets, no rings, so nothing spills into the rows beside it
    dashed(img, pts, color, 0.55, 3, 4)
    const pr = pathInfo(pts)
    for (let k = 0; k < 2; k++) comet(img, pr, (((now / 1000) * 60 + (k * pr.total) / 2) % pr.total + pr.total) % pr.total, color, 5, 2.2)
    return
  }
  const lv = level === true ? 2 : level === false || level === undefined ? 0 : level
  const p = pathInfo(pts)
  if (lv === 0) {
    dashed(img, pts, color, 0.3, 4, 4)
    for (let k = 0; k < 2; k++) {
      const [x, y] = p.at(p.total * (0.35 + 0.3 * k))
      disc(img, x, y, 3, color, 0.5)
    }
    return
  }
  const t = now / 1000
  if (pts.length === 2 && p.total > 24) {
    // A straight line in use is two rails: a request travelling one way and the answer coming back on the other,
    // a node on each end, and a ring leaving each node in turn
    const [[x0, y0], [x1, y1]] = pts
    const nx = -(y1 - y0) / p.total
    const ny = (x1 - x0) / p.total
    const off = 5
    const rail = (sign) => [[x0 + nx * off * sign, y0 + ny * off * sign], [x1 + nx * off * sign, y1 + ny * off * sign]]
    const goes = rail(1)
    const back = rail(-1)
    dashed(img, goes, color, lv === 2 ? 0.5 : 0.32, 3, 5)
    dashed(img, back, color, lv === 2 ? 0.5 : 0.32, 3, 5)
    const pg = pathInfo(goes)
    const pb = pathInfo([back[1], back[0]])
    const n = lv === 2 ? 2 : 1
    const speed = lv === 2 ? 64 : 26
    for (let k = 0; k < n; k++) {
      comet(img, pg, (((t * speed + (k * pg.total) / n) % pg.total) + pg.total) % pg.total, color, lv === 2 ? 9 : 5, lv === 2 ? 3 : 2.4)
      if (lv === 2) comet(img, pb, (((t * speed * 0.8 + (k * pb.total) / n + pb.total / 3) % pb.total) + pb.total) % pb.total, color, 8, 2.6)
    }
    disc(img, x0, y0, 3.8, color, 0.95, 9, lv === 2 ? 0.4 : 0.2)
    disc(img, x1, y1, 3.8, color, 0.95, 9, lv === 2 ? 0.4 : 0.2)
    if (lv === 2) {
      const ph = (t / 1.1) % 1
      // small enough to stay in the card's padding and the gap, off the text of the cards it joins
      ring(img, x0, y0, color, ph, 9)
      ring(img, x1, y1, color, (ph + 0.5) % 1, 9)
    }
    return
  }
  dashed(img, pts, color, lv === 2 ? 0.62 : 0.38, 4, 4)
  const n = lv === 2 ? 3 : 1
  const speed = lv === 2 ? 70 : 28
  for (let k = 0; k < n; k++) {
    const d = (((t * speed + (k * p.total) / n) % p.total) + p.total) % p.total
    comet(img, p, d, color, lv === 2 ? 7 : 4, lv === 2 ? 3.2 : 2.6)
  }
  if (lv === 2) {
    const ph = (t / 1.1) % 1
    ring(img, pts[0][0], pts[0][1], color, ph, 14)
    const last = pts[pts.length - 1]
    ring(img, last[0], last[1], color, (ph + 0.5) % 1, 14)
  }
}

// CLAUDE CODE in chunky pixel letters, with two offset outlines behind the face
function banner(img, x, y, S) {
  const words = ['CLAUDE', 'CODE']
  let top = y
  for (const word of words) {
    const w = (word.length * 6 - 1) * S + 12
    const h = 5 * S + 12
    const mask = new Uint8Array(w * h)
    let gx = 0
    for (const ch of word) {
      const g = glyph(ch)
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if (g[r][c] === '#') for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) mask[(r * S + yy) * w + (gx + c) * S + xx] = 1
      gx += 6
    }
    const inMask = (px, py) => px >= 0 && py >= 0 && px < w && py < h && mask[py * w + px] === 1
    for (const [off, alpha] of [[8, 0.35], [4, 0.6]]) {
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          if (!inMask(px, py)) continue
          if (inMask(px - 1, py) && inMask(px + 1, py) && inMask(px, py - 1) && inMask(px, py + 1)) continue
          blend(img, x + px + off, top + py + off, C.orange, alpha)
        }
      }
    }
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) if (inMask(px, py)) blend(img, x + px, top + py, mixColor(C.orange, 0xffffff, py < S ? 0.16 : 0), 1)
    top += 5 * S + 14
  }
  return top - y
}

// The session's cost is Claude Code's own estimate at list price, not a bill, and inside a plan it is
// not charged at all: so it is always shown with a ~ in front
export const money = (n) => '~$' + (Number(n) || 0).toFixed(2)

// "42s" under a minute, then as shortSpan: for a turn's length
export function spanText(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return ''
  return ms < 60000 ? Math.max(1, Math.round(ms / 1000)) + 's' : shortSpan(ms)
}

// "1h05m", "23m", "4d"
export function shortSpan(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return ''
  const m = Math.floor(ms / 60000)
  if (m < 60) return Math.max(1, m) + 'm'
  const h = Math.floor(m / 60)
  if (h < 48) return h + 'h' + String(m % 60).padStart(2, '0') + 'm'
  return Math.floor(h / 24) + 'd'
}

// The prompt cache as a pill: hit rate, and how long it stays warm. Minutes, then "<1m" in the last
// minute, so the picture does not need to redraw every second to keep it right.
export function cachePill(cache) {
  if (!cache) return null
  const rate = cache.ratio === null ? '' : cache.ratio + '%'
  const left = cache.warm ? (cache.leftMs < 60000 ? '<1m' : shortSpan(cache.leftMs)) : 'cold'
  const tone = !cache.warm ? 'dim' : cache.leftMs < 60000 ? 'warn' : 'ok'
  return { label: 'cache', n: (rate ? rate + ' ' : '') + left, tone }
}

function toneColor(tone) {
  return tone === 'ok' ? C.green : tone === 'warn' ? C.amber : C.dim
}

// Place pills left to right, wrapping at the width, in at most `maxRows` rows. What does not fit
// is replaced by a "+N" pill on the last row. Returns { placed: [{ item, x, row }], rows, hidden }.
export function layoutPills(items, width, maxRows) {
  const gap = 6
  const wOf = (it) => textWidth(it.text) + 16
  const placed = []
  let x = 0
  let row = 0
  let i = 0
  for (; i < items.length; i++) {
    const w = wOf(items[i])
    if (x + w > width && x > 0) {
      if (row + 1 >= maxRows) break
      row += 1
      x = 0
    }
    placed.push({ item: items[i], x, row })
    x += w + gap
  }
  let hidden = items.length - placed.length
  if (hidden > 0) {
    // Make room for "+N" on the last row by dropping pills from its end
    const moreW = textWidth('+' + hidden) + 16
    while (placed.length > 0 && placed[placed.length - 1].row === row && placed[placed.length - 1].x + wOf(placed[placed.length - 1].item) + gap + moreW > width) {
      placed.pop()
      hidden += 1
    }
    const lastX = placed.length > 0 && placed[placed.length - 1].row === row ? placed[placed.length - 1].x + wOf(placed[placed.length - 1].item) + gap : 0
    placed.push({ item: { text: '+' + hidden, kind: 'more' }, x: lastX, row })
  }
  return { placed, rows: row + 1, hidden }
}

// Draw laid-out pills; `draw(img, x, y, item)` returns each pill's width
function pillFlow(img, x, y, width, items, draw, maxRows) {
  const lay = layoutPills(items, width, maxRows || 99)
  for (const p of lay.placed) draw(img, x + p.x, y + p.row * CH, p.item)
  return lay.rows
}

// ------------------------------------------------------------------ the HUD block

// What the turn row says: the turn's own figures, and the session's code change for the right end
export function turnPieces(r, changes) {
  const C2 = C
  const main = []
  // the separator belongs to the piece after it, so a cut never leaves one dangling at the end
  const add = (t, color, bold) => main.push([' \u00b7 ' + t, color, bold])
  main.push([spanText(r.durationMs) || '0s', C2.text, true])
  main.push([' ' + r.calls + ' tools', C2.soft])
  if (r.edits > 0) {
    add(r.edits + ' edit' + (r.edits === 1 ? '' : 's'), C2.soft)
  }
  if (r.added + r.removed > 0) {
    main.push([' +' + r.added, C2.green, true], [' -' + r.removed, C2.red, true])
  }
  if (r.errors > 0) {
    add(r.errors + ' err', C2.red)
  }
  if (r.denied > 0) {
    add(r.denied + ' denied', C2.red)
  }
  if (r.spawns > 0) {
    add(r.spawns + ' agent' + (r.spawns === 1 ? '' : 's'), C2.soft)
  }
  if (settings.features.cost && r.cost !== null && r.cost >= 0.005) {
    add(money(r.cost), C2.text)
  }
  const total = settings.features.changes && changes ? [['all ', C2.dim], ['+' + changes.added, C2.green, true], [' -' + changes.removed, C2.red, true], [' ' + changes.files + (changes.files === 1 ? ' file' : ' files'), C2.dim]] : null
  return { main, total }
}

// Each row is { p: priority (0 always kept), h: height in rows, draw(img, x, y, w) }
function hudRows(view, now, dense) {
  const rows = []
  const limits = view.limits || []
  // The trend lines sit on the bars themselves, so they never cost a row of their own
  const trendFor = (label) => (settings.features.trends && (view.trends || []).find((t) => t.label === label)) || null
  // Every bar keeps the same length when any of them carries a line, so their ends stay aligned
  const hasTrends = Boolean(trendFor('ctx') || trendFor('5h'))
  const SPARK_W = (w) => Math.min(96, Math.floor(w * 0.2))

  // Usage: context, then every rate-limit window
  const level = (p, base) => (p > 80 ? C.red : p > 60 ? C.amber : base)
  rows.push({
    g: 'usage',
    p: 0,
    h: 1,
    draw(img, x, y, w) {
      meterRow(img, x, y, w, {
        label: 'context',
        frac: view.ctx.pct / 100,
        color: level(view.ctx.pct, C.orange),
        pct: view.ctx.pct,
        secondary: kilo(view.ctx.tokens) + '/' + kilo(view.ctx.window),
        trend: trendFor('ctx'),
        reserveSpark: hasTrends,
      })
    },
  })
  if (settings.features.limits && limits.length === 0) {
    rows.push({
      g: 'usage',
      p: 0,
      h: 1,
      draw(img, x, y, w) {
        text(img, 'limits', x, y, C.dim)
        text(img, fit('- no plan limits reported yet', w - 8 * CW), x + 8 * CW, y, C.dim)
      },
    })
  }
  for (const l of settings.features.limits ? limits : []) {
    rows.push({
      g: 'usage',
      p: 0,
      h: 1,
      draw(img, x, y, w) {
        // When it will run out at this pace, if that is before it resets, takes the place of the reset
        const out = settings.features.forecast && l.outInMs ? shortSpan(l.outInMs) : ''
        const reset = shortSpan(l.resetsInMs)
        meterRow(img, x, y, w, {
          label: l.label,
          frac: l.pct / 100,
          color: level(l.pct, C.blue),
          pct: l.pct,
          pctColor: out ? C.amber : C.text,
          secondary: out ? 'out ' + out : reset,
          secColor: out ? C.amber : C.dim,
          secBold: Boolean(out),
          trend: trendFor(l.label),
          reserveSpark: hasTrends,
        })
      },
    })
  }

  // What fills the window
  if (settings.features.breakdown) {
    rows.push({
      g: 'usage',
      // Kept like the bars: it is what the card is for. At a lower priority it came and went as other
      // rows changed height (a tool running makes the tools row two lines), which looked like flicker.
      p: 0,
      h: 2,
      draw(img, x, y, w) {
        if (view.breakdown) mixRow(img, x, y, w, { ...view.breakdown, compact: view.compact })
        else {
          text(img, 'window', x, y, C.dim)
          roundRect(img, x + 8 * CW, y + 6, w - 8 * CW, 10, 5, { fill: C.track })
          text(img, 'reading what fills the window', x + 8 * CW, y + CH, C.dim)
        }
      },
    })
  }

  // Configuration counts, counted the way claude-hud counts them, and the prompt cache beside them
  const countItems = []
  if (settings.features.env) {
    const e = view.env
    countItems.push(
      { label: 'CLAUDE.md', n: e ? String(e.claudeMd) : '-' },
      { label: 'rules', n: e ? String(e.rules) : '-' },
      { label: 'MCP', n: e ? (e.unreadable && e.mcp === 0 ? '?' : String(e.mcp)) : '-' },
      { label: 'hooks', n: e ? String(e.hooks) : '-' },
    )
  }
  const cache = settings.features.cache ? cachePill(view.cache) || { label: 'cache', n: '-', tone: 'dim' } : null
  if (cache) countItems.push(cache)
  // two more pills open the lists of what was read and what was run (the pane puts a button over each)
  if (settings.features.docs && view.fileLog) countItems.push({ label: 'files', n: String(view.fileLog.total), act: 'files' })
  if (settings.features.shells && view.cmdLog) countItems.push({ label: 'scripts', n: String(view.cmdLog.total), act: 'scripts' })
  if (countItems.length > 0) {
    const items = countItems.map((it) => ({ ...it, text: it.label + ' ' + it.n }))
    rows.push({
      g: 'setup',
      p: 1,
      h: 1,
      draw(img, x, y, w) {
        pillFlow(
          img,
          x,
          y,
          w,
          items,
          (im, cx, cy, it) => {
            if (it.kind === 'more') return pill(im, cx, cy, it.text, { color: C.dim, strokeAlpha: 0.5 })
            const width = textWidth(it.text) + 16
            // the pill whose list is open is filled, as a selected control is
            const open = it.act && view.activityOpen === it.act
            roundRect(im, cx, cy, width, CH - 2, (CH - 2) / 2, { stroke: open ? C.blue : it.tone ? toneColor(it.tone) : C.line, strokeAlpha: open ? 0.95 : it.tone ? 0.7 : 0.9, fill: open ? C.blue : undefined, fillAlpha: open ? 0.2 : undefined })
            if (it.act) hits.push({ key: it.act, x: cx, y: cy, w: width })
            text(im, it.label, cx + 8, cy - 1, open ? C.text : C.dim)
            text(im, ' ' + it.n, cx + 8 + it.label.length * CW, cy - 1, it.tone ? toneColor(it.tone) : C.text, 1, true)
            return width
          },
          2,
        )
      },
      // One row, or two when the pills do not fit: the card makes room for the second
      measure(w) {
        return layoutPills(items, w, 2).rows
      },
    })
  }

  // Tools: what is running now, then the finished tallies
  const tools = view.tools || { counts: [], running: [] }
  if (settings.features.tools) {
    const maxPill = 24 * CW
    const running = tools.running.slice(0, 2).map((t) => ({ text: '   ' + t.name + (t.detail ? ' ' + t.detail : ''), kind: 'run' }))
    const done = tools.counts.map((t) => ({
      text: (t.fail > 0 && t.ok === 0 ? '✗ ' : '✓ ') + t.name + ' ×' + (t.ok + t.fail),
      kind: t.fail > 0 ? 'fail' : 'ok',
    }))
    const items = [...running, ...done].map((it) => ({ ...it, text: fit(it.text, maxPill) }))
    rows.push({
      g: 'activity',
      p: 1,
      h: dense ? 1 : 2, // two rows (one in a short pane) whether there are two pills or twenty
      draw(img, x, y, w) {
        if (items.length === 0) {
          text(img, 'tools', x, y, C.dim)
          text(img, 'none yet', x + 8 * CW, y, C.dim)
          return
        }
        pillFlow(img, x, y, w, items, (im, cx, cy, it) => {
          if (it.kind === 'more') return pill(im, cx, cy, it.text, { color: C.dim, strokeAlpha: 0.5 })
          if (it.kind === 'run') {
            const wd = pill(im, cx, cy, it.text, { color: C.orange, fill: C.orange, fillAlpha: 0.14, strokeAlpha: 0.85, textColor: C.text })
            spinner(im, cx + 14, cy + CH / 2 - 1, 4.5, C.orange, now)
            return wd
          }
          const color = it.kind === 'fail' ? C.red : C.green
          return pill(im, cx, cy, it.text, { color, fill: color, fillAlpha: it.kind === 'fail' ? 0.16 : 0.11, strokeAlpha: 0, textColor: it.kind === 'fail' ? C.red : C.soft })
        }, dense ? 1 : 2)
      },
    })
  }

  // The turn: live while it runs, the receipt once it ends. The session's code change is at the right
  // end and is the first piece to go when the row is too narrow.
  if (settings.features.receipt) {
    rows.push({
      g: 'activity',
      p: 1,
      h: 1,
      draw(img, x, y, w) {
        if (!view.receipt) {
          text(img, 'turn', x, y, C.dim)
          text(img, 'waiting for a task', x + 5 * CW, y, C.dim)
          return
        }
        const pieces = turnPieces(view.receipt, view.changes)
        text(img, view.receipt.live ? 'turn' : 'last', x, y, C.dim)
        let cx = x + 5 * CW
        for (const [t, color, bold] of pieces.main) {
          if (cx + textWidth(t) > x + w) break
          text(img, t, cx, y, color, 1, bold)
          cx += textWidth(t)
        }
        if (pieces.total) {
          const tw = textWidth(pieces.total.map((p) => p[0]).join(''))
          if (cx + 2 * CW + tw <= x + w) {
            let tx = x + w - tw
            for (const [t, color, bold] of pieces.total) {
              text(img, t, tx, y, color, 1, bold)
              tx += textWidth(t)
            }
          }
        }
      },
    })
  }

  // In a short pane: what the todo list, the permission checks, the changed files and git say, folded into two lines.
  if (dense) {
    if (settings.features.files) {
      rows.push({
        id: 'changes-line',
        g: 'activity',
        p: 1,
        h: 1,
        draw(img, x, y, w) {
          text(img, 'changes', x, y, C.dim)
          const c = view.changes
          const bx = x + 8 * CW
          if (!c) {
            text(img, 'no edits yet', bx, y, C.dim)
            return
          }
          const a = '+' + c.added
          const r = ' -' + c.removed
          const files = '  ' + c.files + (c.files === 1 ? ' file' : ' files')
          text(img, a, bx, y, C.green, 1, true)
          text(img, r, bx + textWidth(a), y, C.red, 1, true)
          text(img, files, bx + textWidth(a + r), y, C.soft)
          // the file touched last, with its own lines, at the right if there is room
          const f = (view.files || []).slice(-1)[0]
          if (f) {
            const name = f.path.split('/').pop()
            const nums = ' +' + f.added + ' -' + f.removed
            const room = x + w - (bx + textWidth(a + r + files)) - 2 * CW
            if (room > 12 * CW) {
              const label = fit(name, room - textWidth(nums))
              const lx = x + w - textWidth(label + nums)
              text(img, label, lx, y, C.text)
              text(img, ' +' + f.added, lx + textWidth(label), y, C.green)
              text(img, ' -' + f.removed, lx + textWidth(label + ' +' + f.added), y, C.red)
            }
          }
        },
      })
    }
    if (settings.features.git || settings.features.gate || settings.features.todos) {
      rows.push({
        id: 'status-line',
        g: 'activity',
        p: 1,
        h: 1,
        draw(img, x, y, w) {
          let cx = x
          const put = (t, color, bold) => {
            if (cx + textWidth(t) > x + w) return false
            text(img, t, cx, y, color, 1, bold === true)
            cx += textWidth(t)
            return true
          }
          if (settings.features.git) {
            if (view.branch) {
              put('git:' + view.branch + (view.dirty ? '*' : ''), C.text, true)
              const g = view.git
              if (g) {
                if (g.files) put(' ' + g.files + (g.files === 1 ? ' file' : ' files'), C.soft)
                if (g.ahead) put(' ahead ' + g.ahead, C.green)
                if (g.behind) put(' behind ' + g.behind, C.amber)
              }
            } else put('no git repository', C.dim)
          }
          // the permission checks as counts, each with its own shape
          if (settings.features.gate && view.gate) {
            cx += 2 * CW
            for (const k of ['allowed', 'approved', 'pending', 'denied']) {
              const n = view.gate.counts[k]
              if (!n || cx + 14 + textWidth(String(n)) > x + w) continue
              gateShape(img, k, cx, y + 5, 9, 12, 1)
              cx += 14
              put(String(n) + ' ', C.soft)
            }
          }
          if (settings.features.todos && view.todos && view.todos.total > 0) {
            cx += CW
            put('todo ', C.dim)
            put(view.todos.done + '/' + view.todos.total, C.text, true)
          }
        },
      })
    }
  }

  // Todos: the task in progress, and how far through the list
  if (!dense && settings.features.todos) {
    rows.push({
      g: 'activity',
      p: 2,
      h: 1,
      draw(img, x, y, w) {
        const t = view.todos
        if (!t || t.total === 0) {
          text(img, '▸', x, y, C.dim)
          text(img, 'no todo list', x + CW + 4, y, C.dim)
          return
        }
        text(img, '▸', x, y, C.orange)
        const stat = '(' + t.done + '/' + t.total + ')'
        text(img, fit(t.current || 'todo list', w - 3 * CW - textWidth(stat)), x + CW + 4, y, C.text)
        text(img, stat, x + w - textWidth(stat), y, C.dim)
      },
    })
  }
  // Permission checks, one small cell each: green allowed by a rule, blue asked and approved, amber
  // waiting for an answer, red denied. Cells from a subagent are fainter.
  if (!dense && settings.features.gate) {
    rows.push({
      g: 'activity',
      p: 2,
      h: 1,
      draw(img, x, y, w) {
        if (!view.gate) {
          text(img, 'gate', x, y, C.dim)
          text(img, 'no checks yet', x + 5 * CW, y, C.dim)
          return
        }
        const g = view.gate
        const kinds = [['allowed', C.green], ['approved', C.blue], ['pending', C.amber], ['denied', C.red]].filter(([k]) => g.counts[k] > 0)
        const statW = kinds.reduce((s, [k]) => s + 14 + textWidth(String(g.counts[k])) + 8, 0)
        text(img, 'gate', x, y, C.dim)
        const x0 = x + 5 * CW
        const room = Math.max(0, w - 5 * CW - statW - 8)
        const maxCells = Math.floor(room / 12)
        for (const [i, cell] of g.cells.slice(Math.max(0, g.cells.length - maxCells)).entries()) {
          const pulse = cell.status === 'pending' ? 0.55 + 0.45 * Math.sin(now / 300) : 1
          gateShape(img, cell.status, x0 + i * 12, y + 5, 9, 12, (cell.sub ? 0.45 : 1) * pulse)
        }
        let sx = x + w - statW
        for (const [k] of kinds) {
          gateShape(img, k, sx, y + (CH - 12) / 2 + 1, 9, 12, 1)
          const n = String(g.counts[k])
          text(img, n, sx + 14, y, C.soft)
          sx += 14 + textWidth(n) + 8
        }
      },
    })
  }

  // The files Claude changed, and the repository's own state. Always these five rows (a title, the git line
  // and three files), with a dim note where there is nothing yet.
  if (!dense && settings.features.files) {
    rows.push({
      g: 'changes',
      // every row of this card is the lowest priority, so in a short pane the whole card goes at once: a
      // card with only its title left says nothing and takes the room the docs card needs
      p: 2,
      h: 1,
      draw(img, x, y, w) {
        text(img, 'changes', x, y, C.dim)
        const c = view.changes
        if (!c) {
          text(img, 'no edits yet', x + 8 * CW, y, C.dim)
          return
        }
        const files = c.files + (c.files === 1 ? ' file' : ' files')
        text(img, files, x + w - textWidth(files), y, C.soft)
        const nums = '+' + c.added + ' -' + c.removed
        let nx = x + w - textWidth(files) - 2 * CW - textWidth(nums)
        text(img, '+' + c.added, nx, y, C.green, 1, true)
        text(img, ' -' + c.removed, nx + textWidth('+' + c.added), y, C.red, 1, true)
      },
    })
    rows.push({
      g: 'changes',
      p: 2,
      h: 1,
      draw(img, x, y, w) {
        text(img, 'git', x, y, C.dim)
        const gx = x + 8 * CW
        if (!view.branch) {
          text(img, 'no git repository here', gx, y, C.dim)
          return
        }
        const g = view.git
        const pieces = [[view.branch, C.text, true]]
        if (g) {
          pieces.push([g.files === 0 ? '  clean' : '  ' + g.files + (g.files === 1 ? ' file changed' : ' files changed'), g.files === 0 ? C.dim : C.soft])
          if (g.ahead) pieces.push(['  ahead ' + g.ahead, C.green])
          if (g.behind) pieces.push(['  behind ' + g.behind, C.amber])
        }
        let px = gx
        for (const [t, color, bold] of pieces) {
          if (px + textWidth(t) > x + w) break
          text(img, t, px, y, color, 1, bold === true)
          px += textWidth(t)
        }
      },
    })
    for (let i = 0; i < 3; i++) {
      rows.push({
        g: 'changes',
        p: 2,
        h: 1,
        draw(img, x, y, w) {
          const f = (view.files || [])[i]
          if (!f) return
          // the last two parts of the path: the file and the folder it is in
          const short = f.path.split('/').slice(-2).join('/')
          const nums = '+' + f.added + ' -' + f.removed
          text(img, fit(short, w - textWidth(nums) - 3 * CW), x, y, C.text)
          const nx = x + w - textWidth(nums)
          text(img, '+' + f.added, nx, y, C.green, 1, true)
          text(img, ' -' + f.removed, nx + textWidth('+' + f.added), y, C.red, 1, true)
        },
      })
    }
  }

  return rows
}

// Scale a history to 0..1 over its own range, so a trend is visible whatever level it sits at. The
// range is never less than 10 points, so a figure that barely moves stays nearly flat.
export function trendScale(values) {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = Math.max(hi - lo, 10)
  const base = lo - (span - (hi - lo)) / 2
  return values.map((v) => Math.max(0, Math.min(1, (v - base) / span)))
}

// A small line with a soft fill under it and a dot on the latest value
function sparkline(img, x, y, w, t) {
  const last = t.values[t.values.length - 1]
  const color = t.kind === 'ctx' ? (last > 80 ? C.red : last > 60 ? C.amber : C.orange) : last > 80 ? C.red : last > 60 ? C.amber : C.blue
  const lead = t.bare ? 0 : (t.label.length + 1) * CW
  if (!t.bare) text(img, t.label, x, y, C.dim)
  const x0 = x + lead
  const sw = Math.max(20, w - lead)
  const top = y + 3
  const h = CH - 8
  const scaled = trendScale(t.values)
  const pts = scaled.map((v, i) => [x0 + (sw * i) / (scaled.length - 1), top + h - h * v])
  // the fill: a faint column under each segment
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]
    const [bx, by] = pts[i]
    for (let px = Math.floor(ax); px <= Math.floor(bx); px++) {
      const k = bx === ax ? 0 : (px - ax) / (bx - ax)
      const py = ay + (by - ay) * k
      for (let yy = Math.floor(py); yy < top + h; yy++) blend(img, px, yy, color, 0.1)
    }
  }
  for (let i = 1; i < pts.length; i++) strokeLine(img, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], color, 0.95, 1.4)
  // a compaction: a faint tick where it fell, with a small dot at the top
  for (const m of t.marks || []) {
    const mx = Math.round(x0 + sw * m)
    for (let yy = top - 1; yy < top + h + 1; yy++) blend(img, mx, yy, C.amber, 0.55)
    disc(img, mx, top - 1, 1.6, C.amber, 0.95)
  }
  const [lx, ly] = pts[pts.length - 1]
  disc(img, lx, ly, 2.4, color, 1, 4, 0.3)
}

// LAYOUT DOES NOT FOLLOW DATA. What is on the screen where, and how big each box is, depends on the
// pane's size and the user's switches, never on what the session is doing: a card that grew when an agent
// appeared, a row that came and went with the first tool, made the whole picture jump. Data fills the
// boxes; an empty box says so in dim text.
//
// The HUD is three separate cards with air between them, each about one thing:
//   usage     context, plan limits, and how both have moved
//   activity  the turn, tools running and done, the todo in progress, permission checks
//   changes   the files Claude changed with their lines, and the git state
//   setup     what is configured (CLAUDE.md, rules, MCP, hooks) and the prompt cache
const GROUP_GAP = 12
const ROW_GAP = 4 // air between the rows of a card
const CARD_PAD = INSET_Y // above the first row and below the last

// Which rows of the groups asked for fit in `budget` text rows, lowest priority dropped first, as
// [{ group, rows }]. A card costs its rows, a little padding, and the gap to the next.
export function hudPlan(view, now, w, groups, budget, dense) {
  const inner = w - 2 * INSET_X
  const all = hudRows(view, now, dense).map((r) => ({ ...r, h: r.measure ? r.measure(inner) : r.h }))
  const plan = groups.map((g) => ({ group: g, rows: all.filter((r) => r.g === g) })).filter((c) => c.rows.length > 0)
  // a card with no rows left costs nothing
  const cost = () => plan.reduce((s, c) => s + (c.rows.length ? c.rows.reduce((t, r) => t + r.h, 0) + 2 : 0), 0)
  for (const p of [2, 1]) {
    while (cost() > budget && plan.some((c) => c.rows.some((r) => r.p === p))) {
      // setup is the least urgent card, so it goes before the others lose anything
      const c = plan.filter((k) => k.rows.some((r) => r.p === p)).sort((x, y) => (y.group === 'setup') - (x.group === 'setup') || y.rows.length - x.rows.length)[0]
      // the changes card is only useful whole: when it is the one to give, all of it goes
      if (c.group === 'changes') c.rows.length = 0
      else c.rows.splice(c.rows.map((r) => r.p).lastIndexOf(p), 1)
    }
  }
  return plan.filter((c) => c.rows.length > 0)
}

const cardHeight = (c) => c.rows.reduce((t, r) => t + r.h * CH + ROW_GAP, 0) - ROW_GAP + 2 * CARD_PAD

// Draw the cards and return the pixel height they took
function hudCards(img, view, now, x, y, w, plan) {
  const inner = w - 2 * INSET_X
  let cy = y
  for (const c of plan) {
    const h = cardHeight(c)
    roundRect(img, x, cy, w, h, R_CARD, { fill: C.panel, fillAlpha: settings.panelAlpha, stroke: C.line, strokeAlpha: 0.4 })
    let ry = cy + CARD_PAD
    c.rows.forEach((r, i) => {
      if (i > 0) {
        for (let dx = INSET_X; dx < w - INSET_X; dx += 1) blend(img, x + dx, ry - Math.ceil(ROW_GAP / 2) - 1, C.line, 0.14)
      }
      r.draw(img, x + INSET_X, ry, inner)
      ry += r.h * CH + ROW_GAP
    })
    cy += h + GROUP_GAP
  }
  return cy - y - (plan.length ? GROUP_GAP : 0)
}

// The line above the HUD: model, effort, project, branch, how long
function header(img, view, w) {
  let x = PAD + 2
  const y = 1
  if (view.model) x += pill(img, x, y, view.model, { color: C.orange, fill: C.orange, fillAlpha: 0.18, strokeAlpha: 0.9, bold: true, textColor: C.orange }) + 6
  else x += pill(img, x, y, 'model -', { color: C.dim }) + 6
  if (view.effort) {
    text(img, view.effort, x, y, C.dim)
    x += (view.effort.length + 1) * CW
  }
  const mode = modeText(view.mode)
  if (mode && x + (mode.length + 1) * CW < w * 0.55) {
    text(img, mode, x, y, modeColor(view.mode))
    x += (mode.length + 1) * CW
  }
  if (view.switched) x += pill(img, x, y, fit(view.switched.from + ' > ' + view.switched.to, 24 * CW), { color: C.amber, fill: C.amber, fillAlpha: 0.14, textColor: C.amber }) + 6

  // From the right: demo tag, cost, duration, branch, project
  let rx = w - PAD - 2
  // each right-hand item is drawn only if it leaves a gap before the left group, so they never overlap it
  const roomFor = (t, gap) => rx - textWidth(t) - gap > x + 2 * CW
  if (view.demo && roomFor('DEMO', 10)) {
    rx -= textWidth('DEMO')
    text(img, 'DEMO', rx, y, C.amber, 1, true)
    rx -= 10
  }
  if (settings.features.cost && view.cost !== null && view.cost !== undefined && roomFor(money(view.cost), 12)) {
    const t = money(view.cost)
    rx -= textWidth(t)
    text(img, t, rx, y, C.text)
    rx -= 12
  }
  if (view.elapsedMs !== null && view.elapsedMs !== undefined && roomFor(shortSpan(view.elapsedMs), 12)) {
    const t = shortSpan(view.elapsedMs)
    rx -= textWidth(t)
    text(img, t, rx, y, C.soft)
    rx -= 12
  }
  if (view.branch && settings.features.git) {
    const t = fit('git:' + view.branch + (view.dirty ? '*' : ''), 22 * CW)
    const wd = textWidth(t) + 16
    if (rx - wd > x + 6 * CW) {
      rx -= wd
      pill(img, rx, y, t, { color: C.purple, textColor: C.purple })
      rx -= 8
    }
  }
  if (view.project && rx - x > 6 * CW) {
    const t = fit(view.project, rx - x - 8)
    rx -= textWidth(t)
    text(img, t, rx, y, C.soft)
  }
}

// ------------------------------------------------------------------ cards

function effortLevel(effort) {
  return { low: 1, medium: 2, high: 3, xhigh: 4, max: 5 }[effort] || 0
}

function mainCard(img, x, y, w, h, view, now, handOver) {
  // Waiting for the person outranks everything else the card says: it turns amber, pulses, and names what
  // it waits on in words, so it does not rest on the colour
  const att = view.attention
  const active = Boolean(att) || (view.main.status !== 'idle' && view.main.status !== 'done')
  const accent = att ? C.amber : C.orange
  card(img, x, y, w, h, accent, active)
  const r1 = y + INSET_Y // the three text rows
  const r2 = r1 + CH
  const r3 = r2 + CH
  statusDot(img, x, r1, accent, active, now)
  const title = (view.model || 'model') + ' · ' + (view.effort || '-')
  const status = att ? 'waiting for you' : view.main.status
  const room = w - TEXT_X - INSET_X - (status.length + 2) * CW
  text(img, fit(title + (room > 24 * CW ? ' · main session' : ''), room), x + TEXT_X, r1, active ? accent : C.text, 1, true)
  text(img, status, x + w - INSET_X - textWidth(status), r1, active ? accent : C.dim, 1, Boolean(att))
  text(img, fit(att ? 'waiting for ' + att.label : view.main.task, w - TEXT_X - INSET_X), x + TEXT_X, r2, att ? C.amber : C.soft)
  text(img, 'effort', x + TEXT_X, r3, C.dim)
  const lvl = effortLevel(view.effort)
  // five capsules, centred on the text row
  for (let i = 0; i < 5; i++) roundRect(img, x + TEXT_X + 8 * CW + i * 18, r3 + (CH - 8) / 2, 14, 8, 4, { fill: i < lvl ? C.orange : C.track })
  // (only when the agent has no card of its own to be joined to: the pane is too short for one)
  if (handOver) delegation(img, x + TEXT_X + 8 * CW + 5 * 18 + 24, x + w - INSET_X, r3, view, now)
}

// While the main session has handed work to another agent, the right of its effort row shows the hand-over: dots
// travelling from the card to the agent's name and what it is doing. It is drawn in a row the card already has, so no
// layout moves when an agent starts or ends; nothing is drawn when none is running.
function delegation(img, x0, x1, row, view, now) {
  if (!settings.features.agents) return
  // the newest running one, as the cards pick them
  const a = [...(view.agents || [])].reverse().find((g) => g.status === 'running')
  if (!a || x1 - x0 < 22 * CW) return
  const accent = accentOf(a.kind)
  const mid = row + CH / 2
  const lineW = 5 * CW
  link(img, [[x0, mid], [x0 + lineW, mid]], accent, 'row', now)
  const nameX = x0 + lineW + 12
  const name = fit(a.label, x1 - nameX)
  text(img, SPIN[Math.floor(now / 140) % 4], nameX, row, accent)
  text(img, name, nameX + 2 * CW, row, accent, 1, true)
  const dx = nameX + 2 * CW + textWidth(name) + CW
  const doing = a.detail || a.task || ''
  if (doing !== '' && x1 - dx > 6 * CW) text(img, fit(doing, x1 - dx), dx, row, C.soft)
  if (!shownAgents.includes(a.id)) shownAgents.push(a.id)
}

// Folded to a few rows while idle; opens to show the three moments while it is consulting
// One height for the card, from the pane alone: folded (a line of text) in a narrow or short pane, with
// the three moments always shown in a wide one, and room left under it for the docs. Consulting only
// lights a moment up; it never resizes the card.
function advisorHeight(view, compact, tight) {
  // folded: three text rows. wide: the title block, the three moments, and the footer line
  return tight || compact ? H_ROWS3 : INSET_Y + 2 * CH + 8 + 3 * (CH + 6) + CH + INSET_Y
}

function advisorCard(img, x, y, w, h, view, now, compact, tight) {
  const adv = view.advisor
  const active = adv.status === 'consulting'
  card(img, x, y, w, h, C.purple, active)
  const r1 = y + INSET_Y
  statusDot(img, x, r1, C.purple, active, now)
  text(img, fit(adv.label + ' · on call', w - TEXT_X - INSET_X), x + TEXT_X, r1, active ? C.purple : C.text, 1, true)
  text(img, fit(w >= 34 * CW ? '/advisor · reads the full session' : '/advisor · full session', w - TEXT_X - INSET_X), x + TEXT_X, r1 + CH, C.dim)
  if (compact || tight) {
    // Folded: one line, naming the moment that is open while it is consulting
    const lit = adv.chips.find((c) => c.lit)
    const line = active ? 'consulting · ' + (lit ? lit.label : 'reviewing') : 'consults ' + adv.consults + ' · idle'
    text(img, fit(line, w - TEXT_X - INSET_X), x + TEXT_X, r1 + 2 * CH, active ? C.purple : C.dim)
    return
  }
  let cy = r1 + 2 * CH + 8
  adv.chips.forEach((chip) => {
    const lit = chip.lit
    // a row inside the card: its corner is the inner one, and its text starts a fixed step in
    roundRect(img, x + INSET_X, cy, w - 2 * INSET_X, CH, R_INNER, {
      fill: lit ? C.purple : undefined,
      fillAlpha: 0.5,
      stroke: lit ? C.purple : chip.done ? mixColor(C.line, C.purple, 0.5) : C.line,
      strokeAlpha: lit ? 1 : 0.8,
      glow: lit ? C.purple : undefined,
      glowAlpha: 0.25,
      glowR: 10,
    })
    text(img, fit((chip.done && !lit ? '+ ' : '') + chip.label, w - 2 * INSET_X - 20), x + INSET_X + 10, cy, lit ? 0xffffff : chip.done ? C.soft : C.dim)
    cy += CH + 6
  })
  text(img, 'consults ' + adv.consults + ' · moments inferred', x + INSET_X, y + h - INSET_Y - CH, C.dim)
}

function agentCard(img, x, y, w, h, a, now) {
  const accent = accentOf(a.kind)
  const active = a.status === 'running'
  card(img, x, y, w, h, accent, active)
  const r1 = y + INSET_Y
  statusDot(img, x, r1, accent, active, now)
  // what it has cost (an estimate) and how full its context is, when the engine reports them
  const costText = settings.features.agentUsage && settings.features.cost && Number.isFinite(a.cost) ? money(a.cost) : ''
  const ctxText = settings.features.agentUsage && Number.isFinite(a.ctxPct) ? a.ctxPct + '%' : ''
  let metaW = 0
  if (ctxText) {
    text(img, ctxText, x + w - INSET_X - textWidth(ctxText), r1, a.ctxPct > 80 ? C.red : a.ctxPct > 60 ? C.amber : C.soft, 1, a.ctxPct > 60)
    metaW += textWidth(ctxText) + CW
  }
  if (costText) {
    text(img, costText, x + w - INSET_X - metaW - textWidth(costText), r1, C.soft)
    metaW += textWidth(costText) + CW
  }
  text(img, fit(a.label + (w >= 30 * CW ? ' · ' + a.role : ''), w - TEXT_X - INSET_X - metaW), x + TEXT_X, r1, C.text, 1, true)
  text(img, fit(a.role + ' · ' + a.task, w - TEXT_X - INSET_X), x + TEXT_X, r1 + CH, C.soft)
  const sg = a.status === 'running' ? SPIN[Math.floor(now / 140) % 4] : a.status === 'done' ? '+' : a.status === 'failed' ? 'x' : '.'
  const color = a.status === 'failed' ? C.red : a.status === 'done' ? C.green : active ? accent : C.dim
  text(img, fit(sg + ' ' + a.detail, w - TEXT_X - INSET_X), x + TEXT_X, r1 + 2 * CH, color)
  // an agent with no chips shows its latest command, else its latest file, on that row
  const lastCmd = a.cmds && a.cmds.length ? a.cmds[a.cmds.length - 1] : null
  const lastFile = a.files && a.files.length ? a.files[a.files.length - 1] : null
  if (!(a.chips && a.chips.length) && (lastCmd || lastFile)) {
    // whichever of the two came last
    const cmdLast = lastCmd && (!lastFile || (lastCmd.seq || 0) >= (lastFile.seq || 0))
    const line = cmdLast ? '$ ' + lastCmd.command.split('\n')[0] : (lastFile.kind === 'write' ? 'SAVED ' : 'READ ') + lastFile.path
    text(img, fit(line, w - TEXT_X - INSET_X), x + TEXT_X, r1 + 3 * CH, cmdLast && lastCmd.status === 'failed' ? C.red : C.dim)
  }
  if (a.chips && a.chips.length) {
    let cx = x + TEXT_X
    const cy = r1 + 3 * CH
    for (const ch of a.chips) {
      const wChip = (ch.label.length + 2) * CW
      if (cx + wChip > x + w - INSET_X) break
      const done = ch.state === 'done'
      // capsules, like every other pill
      roundRect(img, cx, cy, wChip, CH - 4, (CH - 4) / 2, { stroke: done ? C.green : ch.state === 'running' ? C.text : C.line, strokeAlpha: 0.9, fill: done ? C.green : undefined, fillAlpha: 0.12 })
      text(img, ch.label, cx + CW, cy - 2, done ? C.green : ch.state === 'running' ? C.text : C.dim)
      cx += wChip + 6
    }
  }
}

// The files Claude has read or written (any kind), newest first
function docsCard(img, x, y, w, h, view) {
  card(img, x, y, w, h, C.line, false)
  const t = view.docsTotals || { read: 0, write: 0 }
  const top = y + INSET_Y
  text(img, fit('files · ' + t.read + ' read · ' + t.write + ' saved', w - 2 * INSET_X), x + INSET_X, top, C.soft, 1, true)
  const docs = view.docs || []
  const n = Math.max(0, Math.floor((h - 2 * INSET_Y) / CH) - 1)
  if (docs.length === 0) {
    text(img, fit('no files read yet', w - 2 * INSET_X), x + INSET_X, top + CH, C.dim)
    return
  }
  const kindX = x + INSET_X + 2 * DOT_R + 6 // after the type dot, which sits on the inset
  docs.slice(0, n).forEach((d, i) => {
    const yy = top + (i + 1) * CH
    disc(img, x + INSET_X + 3.2, yy + CH / 2, 3.2, docColor(d.type))
    text(img, d.kind === 'write' ? 'SAVED' : 'READ', kindX, yy, d.kind === 'write' ? C.green : C.dim, 1, d.kind === 'write')
    const count = d.count > 1 ? ' x' + d.count : ''
    const nameX = kindX + 7 * CW
    const room = x + w - INSET_X - nameX - count.length * CW
    // the whole path when the view has it (home as ~), its end kept when it does not fit
    text(img, d.shown ? fitStart(d.shown, room) : fit(d.name, room), nameX, yy, C.text)
    if (count) text(img, count, x + w - INSET_X - count.length * CW, yy, C.dim)
  })
}

// The commands Claude ran in the main loop, newest first: a dot for how each ended, then the command
function scriptsCard(img, x, y, w, h, view) {
  card(img, x, y, w, h, C.line, false)
  const cl = view.cmdLog
  const top = y + INSET_Y
  text(img, fit('scripts · ' + cl.total + ' run' + (cl.failed > 0 ? ' · ' + cl.failed + ' err' : ''), w - 2 * INSET_X), x + INSET_X, top, C.soft, 1, true)
  const n = Math.max(0, Math.floor((h - 2 * INSET_Y) / CH) - 1)
  if (cl.items.length === 0) {
    text(img, fit('no commands yet', w - 2 * INSET_X), x + INSET_X, top + CH, C.dim)
    return
  }
  const textX = x + INSET_X + 2 * DOT_R + 6
  cl.items.slice(0, n).forEach((c, i) => {
    const yy = top + (i + 1) * CH
    disc(img, x + INSET_X + 3.2, yy + CH / 2, 3.2, c.status === 'failed' ? C.red : c.status === 'running' ? C.orange : C.green)
    text(img, fit(c.command.split('\n')[0], x + w - INSET_X - textX), textX, yy, c.status === 'failed' ? C.red : C.text)
  })
}

// The room a scripts card may have below the docs card: none when the switch is off or the view has no list
const scriptsWanted = (view) => settings.features.shells && Boolean(view.cmdLog) && !skipScripts

// What must stay free under the one-line agent slot: the files card (when the picture draws it), else the scripts card
const keepBelowStrip = (view) => (docsOn() || scriptsWanted(view) ? DOCS_MIN + GROUP_GAP : 0)

// The line from the main card down to an agent, and its name beside it, treated exactly as the advisor's line above:
// at rest its dots show in the agent's colour (blue when there is no agent yet) with a dim label, when the main
// session is at work a slow current runs, and when the agent is running the label takes its colour and the line is in use
function handOverLink(img, x, y0, y1, a, view, now, first = true) {
  const color = a ? accentOf(a.kind) : C.blue
  const on = Boolean(a) && a.status === 'running'
  // a further empty slot only rests: it names nothing and carries no current, as nothing is being handed to it
  if (!first && !a) {
    link(img, [[x, y0], [x, y1]], color, 0, now)
    return
  }
  // with no agent there is nothing to hand to: the line rests, whatever the main session is doing
  link(img, [[x, y0], [x, y1]], color, on ? 2 : a && mainBusy(view) ? 1 : 0, now)
  text(img, 'delegate', x + 14, y0 + Math.round((y1 - y0) / 2 - CH / 2), on ? color : C.dim)
}

// An agent in one line, when there is no room for its card: the dot, its name, and what it is doing now. With no
// agent it is the same dim empty slot the cards use, so the chain from the main card is always there.
function agentStrip(img, x, y, w, h, a, now) {
  if (!a) {
    emptySlot(img, x, y, w, h, 'no subagents running')
    return
  }
  const accent = accentOf(a.kind)
  const active = a.status === 'running'
  card(img, x, y, w, h, accent, active)
  const r1 = y + INSET_Y
  statusDot(img, x, r1, accent, active, now)
  const name = fit(a.label + (a.role && a.role !== a.label ? ' ' + a.role : ''), w - TEXT_X - INSET_X)
  text(img, name, x + TEXT_X, r1, C.text, 1, true)
  const nameW = textWidth(name) + 2 * CW
  const color = a.status === 'failed' ? C.red : a.status === 'done' ? C.green : active ? accent : C.dim
  const sg = active ? SPIN[Math.floor(now / 140) % 4] : a.status === 'done' ? '+' : a.status === 'failed' ? 'x' : '.'
  // then what it was asked (the command or the task, as claude-hud writes it) and what it is doing now
  let left = w - TEXT_X - INSET_X - nameW
  let cx = x + TEXT_X + nameW
  if (a.task && a.task !== a.label && left > 30 * CW) {
    const t = fit(a.task, Math.min(left - 8 * CW, 22 * CW))
    text(img, t, cx, r1, C.dim)
    cx += textWidth(t) + 2 * CW
    left -= textWidth(t) + 2 * CW
  }
  if (left > 4 * CW) text(img, fit(sg + ' ' + (a.detail || a.status), left), cx, r1, color)
}

// Which agents to draw when there is room for only n: the running ones, then the newest,
// kept in spawn order so a card does not jump around
export function pickAgents(agents, n) {
  if (n <= 0) return []
  if (agents.length <= n) return agents
  const ranked = agents.map((a, i) => ({ a, i, run: a.status === 'running' ? 1 : 0 }))
  ranked.sort((x, y) => y.run - x.run || y.i - x.i)
  return ranked.slice(0, n).sort((x, y) => x.i - y.i).map((r) => r.a)
}

// The main session is at work (the lines that join the cards then keep a slow current going)
const mainBusy = (view) => view.main.status !== 'idle' && view.main.status !== 'done'

const whoColor = (who) => ({ advisor: C.purple, sonnet: C.blue, checker: C.blue, haiku: C.green, swarm: C.green, update: C.amber, main: C.orange, agent: C.amber, model: C.amber }[who] || C.soft)

// Log lines drawn into the picture; only used for previews (the pane uses text for these)
function previewLog(img, y, view) {
  text(img, 'EVENTS', 0, y, C.dim)
  view.log.slice(-6).forEach((l, i) => {
    const yy = y + (i + 1) * CH
    disc(img, 5, yy + CH / 2, 3.5, whoColor(l.who))
    text(img, fit(l.who, 9 * CW), 16, yy, whoColor(l.who))
    text(img, fit(l.text, img.w - 16 - 10 * CW), 16 + 10 * CW, yy, l.kind === 'error' ? C.red : l.kind === 'done' ? C.green : l.kind === 'edit' ? C.amber : C.soft)
  })
}

function crop(img, rows) {
  const h = Math.max(1, Math.min(img.h / CH, rows)) * CH
  return { w: img.w, h, data: img.data.subarray(0, img.w * h * 4) }
}

// ------------------------------------------------------------------ layouts

// Where the setup row's expand pills (files, scripts) were drawn, in picture pixels: the pane lays a pressable, invisible
// button over each, since a picture cannot be pressed
let hits = []
// The ids of the agents the last picture drew a card or a line for: the pane writes the others as text under it
let shownAgents = []
// the pane draws the files card itself, as a real box whose paths can be pressed: the picture leaves it out
let skipDocs = false
let skipScripts = false
const docsOn = () => settings.features.docs && !skipDocs

export function drawDeckImage(view, now, colsIn, rowsIn, opts) {
  shownAgents = []
  hits = []
  frameNow = now
  skipDocs = Boolean(opts && opts.noDocs)
  skipScripts = Boolean(opts && opts.noScripts)
  const cols = Math.min(MAX_COLS, Math.max(30, colsIn))
  const rows = Math.min(MAX_ROWS, Math.max(6, rowsIn))
  const W = cols * CW
  const img = createImage(W, rows * CH, C.bg, settings.background === 'solid' ? 1 : 0)
  // The two-column layout needs the advisor and the agents; with either off, use the single column
  // The two-column layout needs about 35 rows (four HUD cards beside the cast); a shorter pane uses the
  // single column, which is made for short panes, instead of being cropped
  const wide = cols >= 78 && rows >= 36 && settings.features.advisor && settings.features.agents
  const strip = rows < STRIP_ROWS

  header(img, view, W)
  let y = 1 // rows used so far

  if (strip) {
    // never more rows than the pane has: the picture is cropped to them, and the count must say so
    const used = Math.min(rows, stripLines(img, view, now, cols, rows, y))
    return { img: crop(img, used), rows: used, agentsShown: shownAgents, hits }
  }

  // A big banner only when there is plenty of height to spare
  if (rows >= 54 && settings.features.banner) {
    const S = Math.max(3, Math.min(6, Math.floor((W * 0.55) / 35)))
    const bh = banner(img, PAD + 4, y * CH + 8, S)
    y += Math.ceil((bh + 14) / CH)
  }

  // Four cards at the top, with air between them. In a short pane (under 36 rows) the HUD keeps the share it
  // always had, so the docs card is not squeezed out; a taller pane gives the changes card room as well.
  // When the pane is short, setup goes first
  // Under 44 rows the todo, the permission checks, the changed files and git do not fit as rows of their own. They are
  // not dropped: they are folded into two lines (and the tools into one), so that every one of them has a place in
  // any pane a person is likely to have.
  const dense = rows < 44
  // the setup row (what is configured, the cache) is two rows and the least urgent card: in a pane with the height for it
  // it is given its own room, so it is there in a real session as it is in the demo, and does not go first as the share tightens
  const setupRoom = rows >= 28 && settings.features.env && view.env ? 2 : 0
  const plan = hudPlan(view, now, W - 2 * PAD, ['usage', 'activity', 'changes', 'setup'], (wide ? 22 : Math.max(9, Math.floor(rows * (rows < 36 ? 0.45 : 0.58)))) + setupRoom, dense)
  // Positions from here on are in pixels with a fixed gap, not rounded to text rows: every card is
  // the same distance from the one above
  const cardsTop = y * CH + 6
  y = (cardsTop + hudCards(img, view, now, PAD, cardsTop, W - 2 * PAD, plan) + GROUP_GAP) / CH

  const graphRows = wide ? wideGraph(img, view, now, cols, rows, y) : stackGraph(img, view, now, cols, rows, y)
  const used = Math.min(rows, graphRows)
  const usedAll = used
  const total = opts && opts.log ? Math.min(rows, usedAll + 8) : usedAll
  if (opts && opts.log) previewLog(img, usedAll * CH + 4, view)
  return { img: crop(img, total), rows: total, agentsShown: shownAgents, hits }
}

// wide: advisor and docs on the left, main and the agents on the right
function wideGraph(img, view, now, cols, rows, y0) {
  const W = img.w
  const advCols = Math.max(28, Math.min(34, Math.round(cols * 0.3)))
  const mainCol = advCols + 7
  const mainWpx = W - mainCol * CW - PAD
  const top = y0 * CH
  const advActive = view.advisor.status === 'consulting'
  const advH = advisorHeight(view, false, rows < 34)
  advisorCard(img, PAD, top, advCols * CW, advH, view, now, false, rows < 34)
  mainCard(img, mainCol * CW, top, mainWpx, H_ROWS3, view, now, false)

  const my = top + Math.round(H_ROWS3 / 2)
  link(img, [[PAD + advCols * CW, my], [mainCol * CW, my]], C.purple, advActive ? 2 : mainBusy(view) ? 1 : 0, now)
  text(img, 'consult', PAD + advCols * CW + 6, my - CH - 2, advActive ? C.purple : C.dim)
  if (advActive) equalizer(img, PAD + advCols * CW + 6 + 8 * CW, my - CH - 1, C.purple)

  // a fixed number of slots, from the pane's width alone: an agent takes a slot, it never resizes the rest
  const n = mainWpx >= 640 ? 3 : 2
  const shown = pickAgents(view.agents, n)
  // (an agent the slots leave out is written under the picture by the pane)
  shownAgents = [...new Set([...shownAgents, ...shown.map((a) => a.id)])]
  const gap = 12
  const cw = Math.floor((mainWpx - gap * (n - 1)) / n)
  const subTop = top + H_ROWS3 + 3 * CH
  const subH = H_AGENT
  for (let i = shown.length; i < n; i++) emptySlot(img, mainCol * CW + i * (cw + gap), subTop, cw, subH, i === 0 && view.agents.length === 0 ? 'no subagents running' : 'free slot')
  const fromX = mainCol * CW + Math.floor(mainWpx / 2)
  const fromY = top + H_ROWS3
  shown.forEach((a, i) => {
    const x = mainCol * CW + i * (cw + gap)
    const tx = x + Math.floor(cw / 2)
    const midY = subTop - Math.floor(1.5 * CH)
    link(img, [[fromX, fromY], [fromX, midY], [tx, midY], [tx, subTop]], accentOf(a.kind), a.status === 'running', now)
    agentCard(img, x, subTop, cw, subH, a, now)
  })
  const verifying = view.main.status === 'verifying' || view.main.status === 'done'
  const backTop = subTop + subH + Math.floor(1.5 * CH)
  const backW = Math.min(mainWpx, 32 * CW)
  const backX = mainCol * CW + Math.floor((mainWpx - backW) / 2)
  const backH = CH + 2 * INSET_Y
  card(img, backX, backTop, backW, backH, C.orange, verifying)
  text(img, 'back to main · verify · ship', backX + INSET_X, backTop + INSET_Y, verifying ? C.text : C.dim)
  shown.forEach((a, i) => {
    const x = mainCol * CW + i * (cw + gap)
    const tx = x + Math.floor(cw / 2)
    const upY = subTop + subH
    const y2 = upY + Math.floor(0.75 * CH)
    link(img, [[tx, upY], [tx, y2], [backX + backW / 2, y2], [backX + backW / 2, backTop]], C.orange, verifying && a.status === 'done', now)
  })

  // Docs under the advisor, in whatever height is left on the left
  const leftTop = top + advH + GROUP_GAP
  const rightBottom = backTop + backH
  const leftRows = Math.floor((rightBottom - leftTop) / CH)
  const leftH = rightBottom - leftTop
  const both = scriptsWanted(view) && docsOn() && leftH >= 2 * DOCS_MIN + GROUP_GAP
  if (both) {
    // docs take the larger share; the scripts card sits under it, its bottom edge the back card's
    const docsH = Math.min(leftH - GROUP_GAP - DOCS_MIN, Math.max(DOCS_MIN, Math.round((leftH - GROUP_GAP) * 0.6)))
    docsCard(img, PAD, leftTop, advCols * CW, docsH, view)
    scriptsCard(img, PAD, leftTop + docsH + GROUP_GAP, advCols * CW, leftH - docsH - GROUP_GAP, view)
  } else if (leftH >= DOCS_MIN && docsOn()) docsCard(img, PAD, leftTop, advCols * CW, leftH, view) // its bottom edge is the back card's
  else if (leftH >= DOCS_MIN && scriptsWanted(view)) scriptsCard(img, PAD, leftTop, advCols * CW, leftH, view)
  return Math.ceil(rightBottom / CH) + 1
}

// stack: one column, for narrow panes
function stackGraph(img, view, now, cols, rows, y0) {
  const W = img.w
  const left = PAD
  const wCard = W - 2 * PAD
  // Links run down the middle of the cards, as a flow from one to the next
  const lineX = Math.floor(W / 2)
  const spaceRows = rows * CH
  const f = settings.features
  let y = y0 * CH
  const linkH = Math.round(1.8 * CH)

  // advisor (folded unless it is consulting and there is room), then the main session. In a short pane
  // the advisor is the first thing to go, so the main card is never cut in half.
  const advRoom = y + advisorHeight(view, true, rows < 34) + linkH + H_ROWS3 <= spaceRows
  if (f.advisor && advRoom) {
    const advH = advisorHeight(view, true, rows < 34)
    const advActive = view.advisor.status === 'consulting'
    advisorCard(img, left, y, wCard, advH, view, now, true, rows < 34)
    y += advH
    link(img, [[lineX, y], [lineX, y + linkH]], C.purple, advActive ? 2 : mainBusy(view) ? 1 : 0, now)
    text(img, 'consult', lineX + 14, y + Math.round(linkH / 2 - CH / 2), advActive ? C.purple : C.dim)
    if (advActive) equalizer(img, lineX + 14 + 8 * CW, y + Math.round(linkH / 2 - CH / 2) + 1, C.purple)
    y += linkH
  }
  const mainH = H_ROWS3
  // does the pane have room for an agent's card under the main one? Not: the main card carries the hand-over itself
  const cardRoom = f.agents && Math.floor((spaceRows - (y + mainH + linkH)) / (H_AGENT + linkH)) >= 1
  // the one-line slot below stands in for a card that does not fit; the main card carries the hand-over only when even that has no room
  const stripRoom = f.agents && spaceRows - (y + mainH + linkH) - keepBelowStrip(view) >= CH + 2 * INSET_Y + GROUP_GAP
  mainCard(img, left, y, wCard, mainH, view, now, f.agents && !cardRoom && !stripRoom)
  y += mainH

  // agents: a fixed number of slots, from the pane alone (two in a tall pane, else one). An agent that
  // appears takes a slot; it does not add a card.
  if (f.agents) {
    y += linkH
    const subH = H_AGENT
    const slots = Math.min(rows >= 56 ? 2 : 1, Math.max(0, Math.floor((spaceRows - y) / (subH + linkH))))
    const shown = pickAgents(view.agents, slots)
    shownAgents = [...new Set([...shownAgents, ...shown.map((a) => a.id)])]
    // No room for a whole card: a one-line slot, so the chain from the main card is there with an agent or without, and
    // the pane's size alone decides it. The files card, when the picture draws it, keeps its minimum.
    const stripH = CH + 2 * INSET_Y
    if (slots === 0 && spaceRows - y - keepBelowStrip(view) >= stripH + GROUP_GAP) {
      const a = pickAgents(view.agents, 1)[0]
      handOverLink(img, lineX, y - linkH, y, a, view, now)
      agentStrip(img, left, y, wCard, stripH, a, now)
      if (a) shownAgents = [...new Set([...shownAgents, a.id])]
      y += stripH + linkH
    }
    for (let i = 0; i < slots; i++) {
      const a = shown[i]
      if (a) {
        handOverLink(img, lineX, y - linkH, y, a, view, now)
        agentCard(img, left, y, wCard, subH, a, now)
      } else {
        handOverLink(img, lineX, y - linkH, y, null, view, now, i === 0)
        emptySlot(img, left, y, wCard, subH, i === 0 && view.agents.length === 0 ? 'no subagents running' : 'free subagent slot')
      }
      y += subH + linkH
    }
    y -= linkH - GROUP_GAP
  } else {
    y += GROUP_GAP
  }

  // docs in what remains
  if (docsOn()) {
    // as tall as what is left, up to seven rows; shown as long as the title and one entry fit with the inset
    const docH = Math.min(7 * CH, Math.floor(spaceRows - y))
    if (docH >= DOCS_MIN) {
      docsCard(img, left, y, wCard, docH, view)
      y += docH
    }
  }
  // scripts under it, in what remains after the docs card, up to five rows
  if (scriptsWanted(view)) {
    const sH = Math.min(5 * CH, Math.floor(spaceRows - y - GROUP_GAP))
    if (sH >= DOCS_MIN) {
      y += GROUP_GAP
      scriptsCard(img, left, y, wCard, sH, view)
      y += sH
    }
  }
  return Math.ceil((y + 8) / CH)
}

// strip: one line per agent, for very short panes
function stripLines(img, view, now, cols, rows, y0) {
  const W = img.w
  const limits = settings.features.limits ? (view.limits || []).slice(0, 2) : []
  bar(img, 2, y0 * CH + 8, W - 4, 6, view.ctx.pct / 100, view.ctx.pct > 80 ? C.red : C.orange)
  let y = y0 + 1
  if (limits.length) {
    text(img, limits.map((l) => l.label + ' ' + l.pct + '%').join('   '), 2, y * CH, C.dim)
    y += 1
  }
  const lines = [
    { color: C.orange, name: view.model || 'model', role: 'main', status: view.main.status, detail: view.main.task, active: view.main.status !== 'idle' && view.main.status !== 'done' },
  ]
  if (settings.features.advisor) lines.push({ color: C.purple, name: view.advisor.label, role: 'advisor', status: view.advisor.status, detail: view.advisor.consults + ' consults', active: view.advisor.status === 'consulting' })
  const room = Math.max(1, rows - y)
  const stripPick = settings.features.agents ? pickAgents(view.agents, Math.max(0, room - lines.length)) : []
  shownAgents = stripPick.map((a) => a.id)
  for (const a of stripPick) lines.push({ color: accentOf(a.kind), name: a.label, role: a.role, status: a.status, detail: a.detail || a.task, active: a.status === 'running' })
  const max = Math.max(1, Math.min(lines.length, room))
  lines.slice(0, max).forEach((l, i) => {
    const yy = (y + i) * CH
    dotAt(img, 8, yy + CH / 2, l.color, l.active, now)
    text(img, fit(l.name, 12 * CW), 22, yy, l.active ? C.text : C.soft)
    text(img, fit(l.role, 9 * CW), 22 + 13 * CW, yy, C.dim)
    text(img, fit((l.active ? SPIN[Math.floor(now / 140) % 4] + ' ' : '. ') + l.status, 12 * CW), 22 + 23 * CW, yy, l.active ? l.color : C.dim)
    text(img, fit(l.detail, W - 22 - 36 * CW), 22 + 36 * CW, yy, C.dim)
  })
  return y + max + 1
}
