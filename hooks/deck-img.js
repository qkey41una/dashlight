// The agent dashboard as a real picture: thin rounded cards with a soft glow, round dots that
// travel along dashed lines, round-ended bars. Pure: the same view and time give the same pixels,
// so it can be previewed outside Claude Code. Text is ASCII from the bitmap font (plus a few drawn
// symbols); the pane draws the non-ASCII event log underneath as ordinary text.
//
// The picture is a stack of blocks. Optional blocks drop out, lowest priority first, when the
// pane is short, so the essentials (model, context, limits, main card) always stay.
import { CW, CH, createImage, mixColor, blend, roundRect, disc, pathInfo, dashed, bar, text, textWidth, fit, fitStart, fitMiddle, pill, strokeLine } from './px.js'
import { glyph } from './deck-font.js'
import { COLORS, settings } from './settings.js'

export { COLORS }
const C = COLORS
// Resolved at draw time, so a change of palette or colour option shows at once
const accentOf = (kind) => ({ main: C.orange, advisor: C.purple, checker: C.blue, swarm: C.green }[kind] || C.amber)
const docColor = (type) => ({ memory: C.purple, rule: C.amber, skill: C.blue, claude: C.orange }[type] || C.soft)
// Marks for where something stands. Running is a still triangle, not a turning one: the picture is redrawn only now and
// then, and a spinner that does not turn reads as stuck. The light of the call is what moves
const MARK = { running: '▸', done: '✓', failed: '✗' }
const MAX_ROWS = 64
const MAX_COLS = 120
// One margin and one gap for the whole picture: everything (the header, every card, the text the pane writes under it)
// starts and ends on the same two lines, and cards are GROUP_GAP apart. The margin is one column, so the pane's text
// can line up with it exactly; a call's line runs down its middle.
const SIDE = CW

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
const TILES_MIN_W = 54 * CW // narrower than this, two tiles side by side have no room for a name
const DOCS_MIN = 2 * CH + 2 * INSET_Y
// where the value of a labelled row starts, for every row of the HUD (turn, changes, git): one column, so they line up
const LABEL_COL = 8 * CW
export const H_AGENT = 3 * CH + (CH - 4) + 2 * INSET_Y // three rows and a row of chips: 108

// "since 10:45": when it started, by the clock on the wall. Nothing for a time that is not a real date
export function sinceText(at) {
  if (!Number.isFinite(at) || at < 1e12) return ''
  const d = new Date(at)
  return 'since ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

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
// The context window as one bar, in what fills it; the buffer the engine keeps back sits at the right end
function segmentBar(img, bx, by, bw, segs) {
  const h = 10
  roundRect(img, bx, by, bw, h, h / 2, { fill: C.track })
  let cx = bx
  const drawSeg = (s, atRight) => {
    const sw = Math.max(3, Math.round(s.frac * bw)) - 1
    const sx = atRight ? bx + bw - sw : cx
    roundRect(img, sx, by, sw, h, Math.min(3, sw / 2), { fill: groupColor(s.id), fillAlpha: s.id === 'buffer' ? 0.35 : 0.92 })
    if (!atRight) cx += sw + 1
  }
  for (const s of segs) if (s.id !== 'buffer') drawSeg(s, false)
  const buf = segs.find((s) => s.id === 'buffer')
  if (buf) drawSeg(buf, true)
}

// The groups, resized so that what is in use adds up to the live figure: the breakdown is an estimate read less often
function scaledSegs(segs, used) {
  const sum = segs.reduce((n, s) => (s.id === 'buffer' ? n : n + s.frac), 0)
  return sum > 0 ? segs.map((s) => (s.id === 'buffer' ? s : { ...s, frac: (s.frac * used) / sum })) : segs
}

// What the segments of the context bar are
function mixRow(img, x, y, w, b) {
  const bx = x + 8 * CW
  // the legend: the biggest groups first, as many as fit; a compaction note, once there is one, keeps its
  // place at the right end and the legend gives way
  let note = ''
  if (b.compact) {
    const c = b.compact
    note = 'compacted ×' + c.count + (c.agoMs >= 60000 ? ' · ' + shortSpan(c.agoMs) + ' ago' : ' · just now')
  }
  const legendEnd = x + w - (note ? textWidth(note) + 16 : 0)
  let lx = bx
  const ly = y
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
const SEC_W = 10 * CW // the longest thing in it: "out 2h58m"
function meterRow(img, x, y, w, m) {
  const statW = PCT_W + 16 + SEC_W
  const labelW = m.labelW || 8 * CW
  const room = w - labelW - statW - 12
  // a trend line only if the gauge keeps at least 110px beside it; otherwise the gauge has the room
  const sw = m.reserveSpark && room - (Math.min(96, Math.floor(w * 0.2)) + 12) >= 110 ? Math.min(96, Math.floor(w * 0.2)) + 12 : 0
  const bw = Math.max(20, room - sw)
  text(img, m.label, x, y, C.dim)
  if (m.segs) segmentBar(img, x + labelW, y + 6, bw, m.segs)
  else gauge(img, x + labelW, y + 6, bw, m.frac, m.color)
  if (m.trend && sw > 0) sparkline(img, x + labelW + bw + 12, y, sw - 12, { ...m.trend, bare: true })
  const pct = String(m.pct) + '%'
  text(img, pct, x + w - SEC_W - 16 - textWidth(pct), y, m.pctColor || C.text, 1, true)
  if (m.secondary) text(img, m.secondary, x + w - textWidth(m.secondary), y, m.secColor || C.dim, 1, Boolean(m.secBold))
}

// A subagent slot with nobody in it: the same size as a card, drawn faint, so that an agent appearing
// fills it instead of adding a box and moving everything below
function emptySlot(img, x, y, w, h, label) {
  // a card at rest, as every other card is: its edge and its fill are there with nothing in it, so the box does not come and go
  roundRect(img, x, y, w, h, R_CARD, { fill: C.panel, fillAlpha: settings.panelAlpha, stroke: C.line, strokeAlpha: 0.4 })
  if (h >= 2 * CH + 2 * INSET_Y) {
    // a tall slot reads like the cards around it: its words start at the same inset, on the first row, with a second line
    text(img, fit(label, w - 2 * INSET_X), x + INSET_X, y + INSET_Y, C.soft, 1, true)
    text(img, fit('what main hands off shows up here', w - 2 * INSET_X), x + INSET_X, y + INSET_Y + CH, C.dim)
    return
  }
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
    // a line inside one text row: one rail, small comets, so nothing spills into the rows beside it
    dashed(img, pts, color, 0.55, 3, 4)
    const pr = pathInfo(pts)
    for (let k = 0; k < 2; k++) comet(img, pr, (((now / 1000) * 60 + (k * pr.total) / 2) % pr.total + pr.total) % pr.total, color, 5, 2.2)
    return
  }
  const lv = level === true ? 2 : level === false || level === undefined ? 0 : level
  const p = pathInfo(pts)
  // A line is there only while something goes along it: nothing joins two cards that have nothing to say to each other
  if (lv === 0) return
  if (lv === 2) for (let i = 1; i < pts.length; i++) strokeLine(img, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], color, 0.1, 6)
  dashed(img, pts, color, lv === 2 ? 0.62 : lv === 1 ? 0.38 : 0.3, 4, 4)
  const n = lv === 2 ? 2 : 1
  const speed = lv === 2 ? 64 : 28
  const t = now / 1000
  for (let k = 0; k < n; k++) {
    const d = (((t * speed + (k * p.total) / n) % p.total) + p.total) % p.total
    comet(img, p, d, color, lv === 2 ? 8 : 4, lv === 2 ? 3.2 : 2.6)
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
  main.push([' ' + r.calls + (r.calls === 1 ? ' tool' : ' tools'), C2.soft])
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
        // the colours of the bar are the groups now, so the figure carries the warning
        pctColor: level(view.ctx.pct, C.text),
        segs: settings.features.breakdown && view.breakdown ? scaledSegs(view.breakdown.segs, view.ctx.pct / 100) : null,
        trend: trendFor('ctx'),
        reserveSpark: hasTrends,
      })
    },
  })
  if (settings.features.breakdown) {
    rows.push({
      g: 'usage',
      // Kept like the bars: it is what the card is for. At a lower priority it came and went as other
      // rows changed height (a tool running makes the tools row two lines), which looked like flicker.
      p: 0,
      h: 1,
      draw(img, x, y, w) {
        if (view.breakdown) mixRow(img, x, y, w, { ...view.breakdown, compact: view.compact })
        else text(img, 'reading what fills the window', x + 8 * CW, y, C.dim)
      },
    })
  }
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
        meterRow(img, x, y, w, {
          label: l.label,
          frac: l.pct / 100,
          color: level(l.pct, C.blue),
          pct: l.pct,
          pctColor: out ? C.amber : C.text,
          secondary: out ? 'out ' + out : shortSpan(l.resetsInMs),
          secColor: out ? C.amber : C.dim,
          secBold: Boolean(out),
          trend: trendFor(l.label),
          reserveSpark: hasTrends,
        })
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
            roundRect(im, cx, cy, width, CH - 2, (CH - 2) / 2, { stroke: it.tone ? toneColor(it.tone) : C.line, strokeAlpha: it.tone ? 0.7 : 0.9 })
            text(im, it.label, cx + 8, cy - 1, C.dim)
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
    const running = tools.running.slice(0, 2).map((t) => ({ text: MARK.running + ' ' + t.name + (t.detail ? ' ' + t.detail : ''), kind: 'run' }))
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
          if (it.kind === 'run') return pill(im, cx, cy, it.text, { color: C.orange, fill: C.orange, fillAlpha: 0.14, strokeAlpha: 0.85, textColor: C.text })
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
          text(img, 'waiting for a task', x + LABEL_COL, y, C.dim)
          return
        }
        const pieces = turnPieces(view.receipt, view.changes)
        text(img, view.receipt.live ? 'turn' : 'last', x, y, C.dim)
        let cx = x + LABEL_COL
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
          const bx = x + LABEL_COL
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
              const label = fitMiddle(name, room - textWidth(nums))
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
              // the same label column as the rows above it
              put('git', C.dim)
              cx = x + LABEL_COL
              put(view.branch + (view.dirty ? '*' : ''), C.text, true)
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
          const room = w - textWidth(nums) - 3 * CW
          // the folder is dropped before any of the file's own name is
          text(img, textWidth(short) <= room ? fit(short, room) : fitMiddle(f.path.split('/').pop(), room), x, y, C.text)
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
function header(img, view, w, top) {
  let x = SIDE
  const y = top + 1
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
  if (view.switched) x += pill(img, x, y, fit(view.switched.from + ' → ' + view.switched.to, 24 * CW), { color: C.amber, fill: C.amber, fillAlpha: 0.14, textColor: C.amber }) + 6

  // From the right: demo tag, cost, duration, branch, project
  let rx = w - SIDE
  // each right-hand item is drawn only if it leaves a gap before the left group, so they never overlap it
  const roomFor = (t, gap) => rx - textWidth(t) - gap > x + 2 * CW
  if (view.demo && roomFor('demo', 10)) {
    rx -= textWidth('demo')
    text(img, 'demo', rx, y, C.amber, 1, true)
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

function mainCard(img, x, y, w, h, view, now, nameAgent) {
  // Waiting for the person outranks everything else the card says: it turns amber, pulses, and names what
  // it waits on in words, so it does not rest on the colour
  const att = view.attention
  const calls = view.calls || {}
  const active = Boolean(att) || (view.main.status !== 'idle' && view.main.status !== 'done') || Boolean(calls.files || calls.scripts)
  const accent = att ? C.amber : C.orange
  card(img, x, y, w, h, accent, active)
  const r1 = y + INSET_Y // the three text rows
  const r2 = r1 + CH
  const r3 = r2 + CH
  statusDot(img, x, r1, accent, active, now)
  const title = (view.model || 'model') + (view.effort ? ' · ' + view.effort : '')
  const status = att ? 'waiting for you' : view.main.status
  const room = w - TEXT_X - INSET_X - (status.length + 2) * CW
  text(img, fit(title + (room > 24 * CW ? ' · main session' : ''), room), x + TEXT_X, r1, active ? accent : C.text, 1, true)
  text(img, status, x + w - INSET_X - textWidth(status), r1, active ? accent : C.dim, 1, Boolean(att))
  text(img, fit(att ? 'waiting for ' + att.label : view.main.task, w - TEXT_X - INSET_X), x + TEXT_X, r2, att ? C.amber : C.soft)
  text(img, 'effort', x + TEXT_X, r3, C.dim)
  const lvl = effortLevel(view.effort)
  // five capsules, centred on the text row
  for (let i = 0; i < 5; i++) roundRect(img, x + TEXT_X + 8 * CW + i * 18, r3 + (CH - 8) / 2, 14, 8, 4, { fill: i < lvl ? C.orange : C.track })
  const g = nameAgent ? [...(view.agents || [])].reverse().find((q) => q.status === 'running') : null
  const gx = x + TEXT_X + 8 * CW + 5 * 18 + 3 * CW
  if (g && x + w - INSET_X - gx > 10 * CW) {
    text(img, fit(MARK.running + ' ' + g.label + '  ' + (g.detail || g.task || ''), x + w - INSET_X - gx), gx, r3, accentOf(g.kind))
    if (!shownAgents.includes(g.id)) shownAgents.push(g.id)
  }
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
    text(img, fit((chip.done && !lit ? '✓ ' : '') + chip.label, w - 2 * INSET_X - 20), x + INSET_X + 10, cy, lit ? 0xffffff : chip.done ? C.soft : C.dim)
    cy += CH + 6
  })
  text(img, 'consults ' + adv.consults + ' · moments inferred', x + INSET_X, y + h - INSET_Y - CH, C.dim)
}

function agentCard(img, x, y, w, h, a, now) {
  const active = a.status === 'running'
  const held = active && a.waiting === true
  const accent = held ? C.amber : accentOf(a.kind)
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
  text(img, fit(a.label + (w >= 30 * CW && a.role ? ' · ' + a.role : ''), w - TEXT_X - INSET_X - metaW), x + TEXT_X, r1, C.text, 1, true)
  const since = active ? sinceText(a.startedAt) : ''
  const sinceW = since ? textWidth(since) + 2 * CW : 0
  if (since) text(img, since, x + w - INSET_X - textWidth(since), r1 + CH, C.dim)
  text(img, fit([w >= 30 * CW ? '' : a.role, a.task].filter(Boolean).join(' · '), w - TEXT_X - INSET_X - sinceW), x + TEXT_X, r1 + CH, C.soft)
  const sg = MARK[a.status] || '·'
  const color = a.status === 'failed' ? C.red : a.status === 'done' ? C.green : active ? accent : C.dim
  text(img, fit(sg + ' ' + (held ? 'waiting · ' : '') + a.detail, w - TEXT_X - INSET_X), x + TEXT_X, r1 + 2 * CH, color)
  // an agent with no chips shows its latest command, else its latest file, on that row
  const lastCmd = a.cmds && a.cmds.length ? a.cmds[a.cmds.length - 1] : null
  const lastFile = a.files && a.files.length ? a.files[a.files.length - 1] : null
  if (!(a.chips && a.chips.length) && (lastCmd || lastFile)) {
    // whichever of the two came last
    const cmdLast = lastCmd && (!lastFile || (lastCmd.seq || 0) >= (lastFile.seq || 0))
    const line = cmdLast ? '$ ' + lastCmd.command.split('\n')[0] : (lastFile.kind === 'write' ? 'saved ' : 'read ') + lastFile.path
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
function docsCard(img, x, y, w, h, view, tile) {
  const lit = Boolean(view.calls && view.calls.files)
  card(img, x, y, w, h, lit ? C.blue : C.line, lit)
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
  if (tile) {
    // a tile half the pane wide: the dot, the file's own name (green when it was saved) and how many times
    docs.slice(0, n).forEach((d, i) => {
      const yy = top + (i + 1) * CH
      disc(img, x + INSET_X + 3.2, yy + CH / 2, 3.2, docColor(d.type))
      const count = d.count > 1 ? ' ×' + d.count : ''
      const base = String(d.shown || d.name).split('/').pop()
      text(img, fitMiddle(base, x + w - INSET_X - kindX - count.length * CW), kindX, yy, d.kind === 'write' ? C.green : C.text)
      if (count) text(img, count, x + w - INSET_X - count.length * CW, yy, C.dim)
    })
    return
  }
  docs.slice(0, n).forEach((d, i) => {
    const yy = top + (i + 1) * CH
    disc(img, x + INSET_X + 3.2, yy + CH / 2, 3.2, docColor(d.type))
    text(img, d.kind === 'write' ? 'saved' : 'read', kindX, yy, d.kind === 'write' ? C.green : C.dim, 1, d.kind === 'write')
    const count = d.count > 1 ? ' ×' + d.count : ''
    const nameX = kindX + 7 * CW
    const room = x + w - INSET_X - nameX - count.length * CW
    // the whole path when the view has it (home as ~), its end kept when it does not fit
    text(img, d.shown ? fitStart(d.shown, room) : fit(d.name, room), nameX, yy, C.text)
    if (count) text(img, count, x + w - INSET_X - count.length * CW, yy, C.dim)
  })
}

// A command without the `cd somewhere &&` in front of it: where it ran is not what it did, and it took the whole line
export function withoutCd(command) {
  const rest = String(command).replace(/^(\s*cd[ \t]+("[^"]*"|'[^']*'|[^\s;&|]+)\s*(&&|;|\n))+\s*/, '')
  return rest === '' ? String(command) : rest
}

// The commands Claude ran in the main loop, newest first: a dot for how each ended, then the command
function scriptsCard(img, x, y, w, h, view) {
  const lit = Boolean(view.calls && view.calls.scripts)
  card(img, x, y, w, h, lit ? C.green : C.line, lit)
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
    text(img, fit(withoutCd(c.command).split('\n')[0], x + w - INSET_X - textX), textX, yy, c.status === 'failed' ? C.red : C.text)
  })
}

// The room a scripts card may have below the docs card: none when the switch is off or the view has no list
const scriptsWanted = (view) => settings.features.shells && Boolean(view.cmdLog)

// The room the files and scripts tiles need under the agents: their title and two entries side by side, or the least of
// each one under the other. Kept back before an agent's card is given room, so the two are always there.
const tilesKeep = (view, w) => {
  if (settings.features.docs && scriptsWanted(view)) return (w >= TILES_MIN_W ? 3 * CH + 2 * INSET_Y : 2 * DOCS_MIN + GROUP_GAP) + GROUP_GAP
  return settings.features.docs || scriptsWanted(view) ? DOCS_MIN + GROUP_GAP : 0
}

// the way of a call: out of the main card, down or up the margin and into the card, the two turns rounded
function beamPath(sx, sy, gx, ty, ex, r) {
  const dx = Math.sign(gx - sx)
  const dy = Math.sign(ty - sy)
  const dx2 = Math.sign(ex - gx)
  const rr = Math.min(r, Math.abs(gx - sx), Math.abs(ty - sy) / 2)
  const pts = [[sx, sy]]
  for (let i = 0; i <= 6; i++) {
    const t = ((i / 6) * Math.PI) / 2
    pts.push([gx - dx * rr + dx * rr * Math.sin(t), sy + dy * rr * (1 - Math.cos(t))])
  }
  for (let i = 0; i <= 6; i++) {
    const t = ((i / 6) * Math.PI) / 2
    pts.push([gx + dx2 * rr * (1 - Math.cos(t)), ty - dy * rr + dy * rr * Math.sin(t)])
  }
  pts.push([ex, ty])
  return pts
}

// a stretch of light along a path: bright in its middle, gone at both ends
function glint(img, p, head, len, color, rad) {
  for (let k = 0; k <= len; k += 1.2) {
    const d = head - k
    if (d < 0 || d > p.total) continue
    const f = Math.sin(Math.PI * (k / len))
    const [x, y] = p.at(d)
    disc(img, x, y, rad * (0.45 + 0.55 * f), color, 0.9 * f * f + 0.05, f > 0.93 ? 6 : 0, 0.18)
  }
}

// A call, drawn while it happens, as an animated beam: a faint solid line from the middle of the main card's side into
// the middle of the side of the card being used, and a stretch of light sweeping along it that way. The light goes at
// one speed on every line: a lap that took the same time on all of them made it jump 20 pixels a frame on a long one
const BEAM_PX_PER_S = 250
function paintBeam(img, pts, color, now) {
  const p = pathInfo(pts)
  for (let i = 1; i < pts.length; i++) strokeLine(img, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], color, 0.28, 1.4)
  const head = ((now / 1000) * BEAM_PX_PER_S) % (p.total + 80)
  glint(img, p, head, 80, color, 2.6)
  glint(img, p, head - 22, 30, mixColor(color, 0xffffff, 0.55), 1.4)
  const [sx, sy] = pts[0]
  const [ex, ey] = pts[pts.length - 1]
  disc(img, sx, sy, 2.6, color, 0.9)
  disc(img, ex, ey, 2.6, color, 0.9, head > p.total ? 8 : 0, 0.5)
}

// `side` is the margin the line takes. With the pane splitting the picture, the line is only noted: it moves in a strip
// of its own, which is cheap enough to repaint many times a second while the picture beside it is not
function callLink(img, from, to, side, color, now) {
  const right = side === 'right'
  // the ends stand a little off the cards, so their dots are whole inside the margin
  const off = right ? 3 : -3
  const edge = right ? from.x + from.w : from.x
  const sx = edge + off
  const gx = right ? edge + SIDE - 2 : edge - SIDE + 2
  const ex = (right ? to.x + to.w : to.x) + off
  const pts = beamPath(sx, from.y + Math.floor(from.h / 2), gx, to.y + Math.floor(to.h / 2), ex, 6)
  if (beams) beams.push({ side, pts, color })
  else paintBeam(img, pts, color, now)
}

// One of the two margin strips at a moment: the margin as the picture left it, with the lines that run in it. `x0` is
// where the strip starts in the picture
export function beamStrip(base, lines, side, x0, now) {
  const img = { w: base.w, h: base.h, data: base.data.slice() }
  for (const b of lines) if (b.side === side) paintBeam(img, b.pts.map(([x, y]) => [x - x0, y]), b.color, now)
  return img
}

// An agent in one line, when there is no room for its card: the dot, its name, and what it is doing now. With no
// agent it is the same dim empty slot the cards use, so the chain from the main card is always there.
function agentStrip(img, x, y, w, h, a, now) {
  if (!a) {
    emptySlot(img, x, y, w, h, 'no subagents running')
    return
  }
  const active = a.status === 'running'
  const held = active && a.waiting === true
  const accent = held ? C.amber : accentOf(a.kind)
  card(img, x, y, w, h, accent, active)
  const r1 = y + INSET_Y
  statusDot(img, x, r1, accent, active, now)
  const name = fit(a.label + (a.role && a.role !== a.label ? ' ' + a.role : ''), w - TEXT_X - INSET_X)
  text(img, name, x + TEXT_X, r1, C.text, 1, true)
  const nameW = textWidth(name) + 2 * CW
  const color = a.status === 'failed' ? C.red : a.status === 'done' ? C.green : active ? accent : C.dim
  const sg = MARK[a.status] || '·'
  // then what it was asked (the command or the task, as claude-hud writes it) and what it is doing now
  let left = w - TEXT_X - INSET_X - nameW
  let cx = x + TEXT_X + nameW
  const since = active ? sinceText(a.startedAt) : ''
  if (since && left > textWidth(since) + 14 * CW) {
    text(img, since, x + w - INSET_X - textWidth(since), r1, C.dim)
    left -= textWidth(since) + 2 * CW
  }
  if (a.task && a.task !== a.label && left > 30 * CW) {
    const t = fit(a.task, Math.min(left - 8 * CW, 22 * CW))
    text(img, t, cx, r1, C.dim)
    cx += textWidth(t) + 2 * CW
    left -= textWidth(t) + 2 * CW
  }
  if (left > 4 * CW) text(img, fit(sg + ' ' + (held ? 'waiting · ' : '') + (a.detail || a.status), left), cx, r1, color)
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

const whoColor = (who) => ({ advisor: C.purple, sonnet: C.blue, checker: C.blue, haiku: C.green, swarm: C.green, update: C.amber, main: C.orange, agent: C.amber, model: C.amber }[who] || C.soft)

// Log lines drawn into the picture; only used for previews (the pane uses text for these)
function previewLog(img, y, view) {
  // as the pane writes it under the picture: a dot, who, and what, from the cards' own left edge
  view.log.slice(-7).forEach((l, i) => {
    const yy = y + i * CH
    disc(img, SIDE + 4, yy + CH / 2, 3.5, whoColor(l.who))
    text(img, fit(l.who, 9 * CW), SIDE + 2 * CW, yy, whoColor(l.who))
    text(img, fit(l.text, img.w - 2 * SIDE - 12 * CW), SIDE + 12 * CW, yy, l.kind === 'error' ? C.red : l.kind === 'done' ? C.green : l.kind === 'edit' ? C.amber : C.soft)
  })
}

function crop(img, rows) {
  const h = Math.max(1, Math.min(img.h / CH, rows)) * CH
  return { w: img.w, h, data: img.data.subarray(0, img.w * h * 4) }
}

// ------------------------------------------------------------------ layouts

// The ids of the agents the last picture drew a card or a line for: the pane writes the others as text under it
let shownAgents = []
// The calls' lines, when the pane draws them in strips of their own (else null, and they go into the picture)
let beams = null
const docsOn = () => settings.features.docs

export function drawDeckImage(view, now, colsIn, rowsIn, opts) {
  shownAgents = []
  beams = opts && opts.split ? [] : null
  frameNow = now
  const cols = Math.min(MAX_COLS, Math.max(30, colsIn))
  const rows = Math.min(MAX_ROWS, Math.max(6, rowsIn))
  const W = cols * CW
  const img = createImage(W, rows * CH, C.bg, settings.background === 'solid' ? 1 : 0)
  // The two-column layout needs the advisor and the agents; with either off, use the single column
  // The two-column layout needs about 35 rows (four HUD cards beside the cast); a shorter pane uses the
  // single column, which is made for short panes, instead of being cropped
  const wide = cols >= 78 && rows >= 36 && settings.features.advisor && settings.features.agents
  const strip = rows < STRIP_ROWS

  // the session's name is written above the picture by the pane: one gap between it and the header, as between cards
  const top = settings.features.session && view.sessionName ? GROUP_GAP : 0
  header(img, view, W, top)
  let y = 1 + top / CH // rows used so far

  if (strip) {
    // never more rows than the pane has: the picture is cropped to them, and the count must say so
    const used = Math.min(rows, Math.ceil(stripLines(img, view, now, cols, rows, y))) // whole rows: the top gap is not one
    return { img: crop(img, used), rows: used, agentsShown: shownAgents, beams: beams || [] }
  }

  // A big banner only when there is plenty of height to spare
  if (rows >= 54 && settings.features.banner) {
    const S = Math.max(3, Math.min(6, Math.floor((W * 0.55) / 35)))
    const bh = banner(img, SIDE, y * CH + 8, S)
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
  const plan = hudPlan(view, now, W - 2 * SIDE, ['usage', 'activity', 'changes', 'setup'], (wide ? 22 : Math.max(9, Math.floor(rows * (rows < 36 ? 0.45 : 0.58)))) + setupRoom, dense)
  // Positions from here on are in pixels with a fixed gap, not rounded to text rows: every card is
  // the same distance from the one above
  // the header's pills end two pixels above its row: the first card is one gap under them, as every card is
  const cardsTop = Math.round(y * CH) - 2 + GROUP_GAP
  y = (cardsTop + hudCards(img, view, now, SIDE, cardsTop, W - 2 * SIDE, plan) + GROUP_GAP) / CH

  const graphRows = wide ? wideGraph(img, view, now, cols, rows, y) : stackGraph(img, view, now, cols, rows, y)
  const used = Math.min(rows, graphRows)
  const usedAll = used
  const total = opts && opts.log ? Math.min(rows, usedAll + 8) : usedAll
  if (opts && opts.log) previewLog(img, usedAll * CH + 4, view)
  return { img: crop(img, total), rows: total, agentsShown: shownAgents, beams: beams || [] }
}

// wide: advisor and docs on the left, main and the agents on the right
function wideGraph(img, view, now, cols, rows, y0) {
  const W = img.w
  const advCols = Math.max(28, Math.min(34, Math.round(cols * 0.3)))
  const mainCol = advCols + 7
  const mainWpx = W - mainCol * CW - SIDE
  const top = y0 * CH
  const advActive = view.advisor.status === 'consulting'
  const advH = advisorHeight(view, false, rows < 34)
  advisorCard(img, SIDE, top, advCols * CW - SIDE, advH, view, now, false, rows < 34)
  mainCard(img, mainCol * CW, top, mainWpx, H_ROWS3, view, now)

  const my = top + Math.round(H_ROWS3 / 2)
  link(img, [[advCols * CW, my], [mainCol * CW, my]], C.purple, advActive ? 2 : 0, now)
  if (advActive) text(img, 'consult', advCols * CW + 6, my - CH - 2, C.purple)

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
    docsCard(img, SIDE, leftTop, advCols * CW - SIDE, docsH, view)
    scriptsCard(img, SIDE, leftTop + docsH + GROUP_GAP, advCols * CW - SIDE, leftH - docsH - GROUP_GAP, view)
  } else if (leftH >= DOCS_MIN && docsOn()) docsCard(img, SIDE, leftTop, advCols * CW - SIDE, leftH, view) // its bottom edge is the back card's
  else if (leftH >= DOCS_MIN && scriptsWanted(view)) scriptsCard(img, SIDE, leftTop, advCols * CW - SIDE, leftH, view)
  return Math.ceil(rightBottom / CH) + 1
}

// stack: one column, for narrow panes
function stackGraph(img, view, now, cols, rows, y0) {
  const W = img.w
  // a margin on each side is where a call's line runs; it is empty the rest of the time
  const left = SIDE
  const wCard = W - 2 * SIDE
  const spaceRows = rows * CH
  const f = settings.features
  let y = y0 * CH
  const calls = view.calls || {}
  const at = {} // where each card was drawn, for the lines

  // advisor (folded unless it is consulting and there is room), then the main session. In a short pane
  // the advisor is the first thing to go, so the main card is never cut in half.
  const advRoom = y + advisorHeight(view, true, rows < 34) + GROUP_GAP + H_ROWS3 <= spaceRows
  if (f.advisor && advRoom) {
    const advH = advisorHeight(view, true, rows < 34)
    advisorCard(img, left, y, wCard, advH, view, now, true, rows < 34)
    at.advisor = { x: left, y, w: wCard, h: advH }
    y += advH + GROUP_GAP
  }
  const room = spaceRows - (y + H_ROWS3 + GROUP_GAP) - tilesKeep(view, wCard)
  mainCard(img, left, y, wCard, H_ROWS3, view, now, f.agents && room < CH + 2 * INSET_Y + GROUP_GAP)
  at.main = { x: left, y, w: wCard, h: H_ROWS3 }
  y += H_ROWS3 + GROUP_GAP

  // agents: a fixed number of slots, from the pane alone (two in a tall pane, else one). An agent that
  // appears takes a slot; it does not add a card.
  if (f.agents) {
    const subH = H_AGENT
    const slots = Math.min(rows >= 56 ? 2 : 1, Math.max(0, Math.floor((spaceRows - y - tilesKeep(view, wCard)) / (subH + GROUP_GAP))))
    const shown = pickAgents(view.agents, slots)
    shownAgents = [...new Set([...shownAgents, ...shown.map((a) => a.id)])]
    // No room for a whole card: a one-line slot, there with an agent or without, so the pane's size alone decides it
    const stripH = CH + 2 * INSET_Y
    if (slots === 0 && spaceRows - y - tilesKeep(view, wCard) >= stripH + GROUP_GAP) {
      const a = pickAgents(view.agents, 1)[0]
      agentStrip(img, left, y, wCard, stripH, a, now)
      if (a) shownAgents = [...new Set([...shownAgents, a.id])]
      if (a && a.status === 'running') at.agents = [{ x: left, y, w: wCard, h: stripH, color: accentOf(a.kind) }]
      y += stripH + GROUP_GAP
    }
    for (let i = 0; i < slots; i++) {
      const a = shown[i]
      if (a) {
        agentCard(img, left, y, wCard, subH, a, now)
        if (a.status === 'running') (at.agents = at.agents || []).push({ x: left, y, w: wCard, h: subH, color: accentOf(a.kind) })
      } else emptySlot(img, left, y, wCard, subH, i === 0 && view.agents.length === 0 ? 'no subagents running' : 'free subagent slot')
      y += subH + GROUP_GAP
    }
  }

  // The files and the scripts in what remains: side by side as two tiles of one height when the pane is wide enough for
  // both, one under the other when it is not. Both are always there, whatever the session is doing: nothing swaps.
  const showFiles = settings.features.docs
  const showScripts = scriptsWanted(view)
  if (showFiles && showScripts && wCard >= TILES_MIN_W) {
    // down to one gap above the picture's end, which falls on a whole row; where that would leave no room for the tiles,
    // they take the rest instead of going missing
    const gapped = Math.floor(Math.min(spaceRows, y + 7 * CH + GROUP_GAP) / CH) * CH - GROUP_GAP - y
    const h = gapped >= DOCS_MIN ? gapped : Math.min(7 * CH, Math.floor(spaceRows - y))
    if (h >= DOCS_MIN) {
      const half = Math.floor((wCard - GROUP_GAP) / 2)
      docsCard(img, left, y, half, h, view, true)
      scriptsCard(img, left + half + GROUP_GAP, y, wCard - half - GROUP_GAP, h, view)
      at.files = { x: left, y, w: half, h }
      at.scripts = { x: left + half + GROUP_GAP, y, w: wCard - half - GROUP_GAP, h }
      y += h
    }
  } else {
    if (showFiles) {
      // as tall as what is left, up to seven rows; shown as long as the title and one entry fit with the inset
      // (one under the other: the files card leaves the scripts card its least)
      const docH = Math.min(7 * CH, Math.floor(spaceRows - y - (showScripts && spaceRows - y >= 2 * DOCS_MIN + GROUP_GAP ? DOCS_MIN + GROUP_GAP : 0)))
      if (docH >= DOCS_MIN) {
        docsCard(img, left, y, wCard, docH, view)
        at.files = { x: left, y, w: wCard, h: docH }
        y += docH
      }
    }
    if (showScripts) {
      // (a gap only after the files card: the card before it has left one already)
      const gap = at.files ? GROUP_GAP : 0
      const sH = Math.min(5 * CH, Math.floor(spaceRows - y - gap))
      if (sH >= DOCS_MIN) {
        y += gap
        scriptsCard(img, left, y, wCard, sH, view)
        at.scripts = { x: left, y, w: wCard, h: sH }
        y += sH
      }
    }
  }

  // the calls under way, each from the main card to what it is using
  if (at.advisor && view.advisor.status === 'consulting') callLink(img, at.main, at.advisor, 'right', C.purple, now)
  for (const a of at.agents || []) callLink(img, at.main, a, 'right', a.color, now)
  if (at.files && calls.files) callLink(img, at.main, at.files, 'left', C.blue, now)
  if (at.scripts && calls.scripts) callLink(img, at.main, at.scripts, 'right', C.green, now)
  return Math.ceil((y + (at.files || at.scripts ? GROUP_GAP : 0)) / CH)
}

// strip: one line per agent, for very short panes
function stripLines(img, view, now, cols, rows, y0) {
  const W = img.w
  const limits = settings.features.limits ? (view.limits || []).slice(0, 2) : []
  bar(img, SIDE, y0 * CH + 8, W - 2 * SIDE, 6, view.ctx.pct / 100, view.ctx.pct > 80 ? C.red : C.orange)
  let y = y0 + 1
  if (limits.length) {
    text(img, limits.map((l) => l.label + ' ' + l.pct + '%').join('   '), SIDE, y * CH, C.dim)
    y += 1
  }
  const lines = [
    { color: C.orange, name: view.model || 'model', role: 'main', status: view.main.status, detail: view.main.task, active: view.main.status !== 'idle' && view.main.status !== 'done' },
  ]
  if (settings.features.advisor) lines.push({ color: C.purple, name: view.advisor.label, role: 'advisor', status: view.advisor.status, detail: view.advisor.consults + (view.advisor.consults === 1 ? ' consult' : ' consults'), active: view.advisor.status === 'consulting' })
  const room = Math.max(1, rows - y)
  const stripPick = settings.features.agents ? pickAgents(view.agents, Math.max(0, room - lines.length)) : []
  shownAgents = stripPick.map((a) => a.id)
  for (const a of stripPick) lines.push({ color: accentOf(a.kind), name: a.label, role: a.role, status: a.status, detail: a.detail || a.task, active: a.status === 'running' })
  const max = Math.max(1, Math.min(lines.length, room))
  lines.slice(0, max).forEach((l, i) => {
    const yy = (y + i) * CH
    dotAt(img, SIDE + DOT_R, yy + CH / 2, l.color, l.active, now)
    // as wide as the longest title (14) and a model's name (10)
    text(img, fit(l.name, 14 * CW), SIDE + 2 * CW, yy, l.active ? C.text : C.soft)
    text(img, fit(l.role, 10 * CW), SIDE + 17 * CW, yy, C.dim)
    text(img, fit((l.active ? MARK.running : MARK[l.status] || '·') + ' ' + l.status, 12 * CW), SIDE + 28 * CW, yy, l.active ? l.color : C.dim)
    text(img, fit(l.detail, W - 2 * SIDE - 41 * CW), SIDE + 41 * CW, yy, C.dim)
  })
  return y + max + 1
}
