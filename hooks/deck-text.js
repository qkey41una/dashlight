// The dashboard as plain text elements, for terminals that cannot show pictures (or when the user
// asks for it). It draws the same view as the picture, with the same colours and switches, using
// only Box and Text, so it works anywhere Claude Code does.
import { COLORS, settings, hex } from './settings.js'
import { shortSpan, cachePill, trendScale, turnPieces, money, groupColor, MIX_LABEL, modeText, modeColor, kilo } from './deck-img.js'

const C = COLORS

// A history as one line of block characters, lowest to highest
function sparkText(values) {
  const blocks = '\u2581\u2582\u2583\u2584\u2585\u2586\u2587\u2588'
  return trendScale(values).map((v) => blocks[Math.min(7, Math.floor(v * 8))]).join('')
}

function barText(frac, width) {
  const n = Math.round(Math.max(0, Math.min(1, frac)) * width)
  return '█'.repeat(n) + '░'.repeat(width - n)
}

const accentOf = (kind) => ({ main: C.orange, advisor: C.purple, checker: C.blue, swarm: C.green }[kind] || C.amber)

// What a short pane's picture has no room for, as rows of text under it: the task in hand, the tools, the code
// changes with git, and the documents read. One row for each of these that is switched on (four at most), with a
// dim line where there is nothing yet, so the pane does not change height as things happen. Nothing the user typed: that says nothing the user does
// not already know.
// a long task name must not push the counter after it out of the row
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '\u2026' : s)
export function digestRows(els, v) {
  const { Box, Text } = els
  const f = settings.features
  const out = []
  const row = (key, pieces) =>
    Box({
      key: 'dg-' + key,
      flexDirection: 'row',
      children: pieces.map(([t, color, bold], i) => Text({ key: 'p' + i, color: color === undefined ? undefined : hex(color), bold: bold === true, wrap: 'truncate-end', children: [t] })),
    })
  if (f.todos || f.tools) {
    const run = v.tools && v.tools.running[0]
    if (f.todos && v.todos && v.todos.total > 0) out.push(row('work', [['\u25b8 ', C.orange], [clip(v.todos.current || 'todo list', 40), C.text], ['  (' + v.todos.done + '/' + v.todos.total + ')', C.dim]]))
    else if (f.tools && run) out.push(row('work', [['\u25d0 ', C.orange], [clip(run.name + (run.detail ? ' ' + run.detail : ''), 40), C.text]]))
    else out.push(row('work', [['\u25b8 ', C.dim], [f.todos ? 'no todo list' : 'nothing running', C.dim]]))
  }
  if (f.tools) {
    const counts = (v.tools && v.tools.counts) || []
    if (counts.length === 0) out.push(row('tools', [['tools ', C.dim], ['none yet', C.dim]]))
    else out.push(row('tools', [['tools ', C.dim], ...counts.slice(0, 5).map((t) => [(t.fail > 0 && t.ok === 0 ? '\u2717 ' : '\u2713 ') + t.name + ' \u00d7' + (t.ok + t.fail) + '  ', t.fail > 0 && t.ok === 0 ? C.red : C.green])]))
  }
  if (f.changes || f.git) {
    const c = v.changes
    const g = v.git
    // a git-only row says git, and is left out when there is no branch to say
    if (f.changes || v.branch) {
      const pieces = [[f.changes ? 'edits ' : 'git ', C.dim]]
      if (f.changes) pieces.push(...(c ? [['+' + c.added, C.green, true], [' -' + c.removed, C.red, true], ['  ' + c.files + (c.files === 1 ? ' file' : ' files'), C.soft]] : [['none yet', C.dim]]))
      if (f.git && v.branch) pieces.push(...(f.changes ? [['  \u00b7  ', C.dim]] : []), [v.branch + (v.dirty ? '*' : ''), C.text, true], ...(g ? [[g.files === 0 ? '  clean' : '  ' + g.files + ' changed', C.soft], ...(g.ahead ? [['  ahead ' + g.ahead, C.green]] : []), ...(g.behind ? [['  behind ' + g.behind, C.amber]] : [])] : []))
      out.push(row('edits', pieces))
    }
  }
  if (f.docs) {
    const t = v.docsTotals || { read: 0, write: 0 }
    const last = (v.docs || [])[0]
    out.push(row('docs', [['docs ', C.dim], [t.read + ' read \u00b7 ' + t.write + ' saved', t.read + t.write > 0 ? C.soft : C.dim], ...(last ? [['  \u00b7  ', C.dim], [last.name, C.text]] : [])]))
  }
  return out
}

// els: { Box, Text } from $.ui.resolve(e). Returns an array of rows (elements).
export function textRows(els, v, now) {
  const { Box, Text } = els
  const f = settings.features
  const out = []
  let k = 0
  // One row of coloured pieces: each piece is [text, colorNumber|undefined, bold?]
  const row = (pieces) =>
    Box({
      key: 'r' + k++,
      flexDirection: 'row',
      children: pieces.map(([t, color, bold], i) => Text({ key: 'p' + i, color: color === undefined ? undefined : hex(color), bold: bold === true, wrap: 'truncate-end', children: [t] })),
    })

  if (f.session && v.sessionName) out.push(row([['\u25cf ', C.orange], [v.sessionName, C.text, true]]))

  // header: model, effort, a recent switch, then project, branch, time, cost
  const head = [[v.model || 'model -', v.model ? C.orange : C.dim, true], [v.effort ? ' ' + v.effort : '', C.dim]]
  if (modeText(v.mode)) head.push([' ' + modeText(v.mode), modeColor(v.mode)])
  if (v.switched) head.push(['  ' + v.switched.from + ' → ' + v.switched.to, C.amber])
  const tail = []
  if (v.project) tail.push(v.project)
  if (f.git && v.branch) tail.push('git:' + v.branch + (v.dirty ? '*' : ''))
  if (v.elapsedMs !== null && v.elapsedMs !== undefined) tail.push(shortSpan(v.elapsedMs))
  if (f.cost && v.cost !== null && v.cost !== undefined) tail.push(money(v.cost))
  if (v.demo) tail.push('demo')
  out.push(row([...head, ['   ' + tail.join('  '), C.soft]]))
  // waiting for the person comes straight after the header, in words as well as colour
  if (f.attention && v.attention) out.push(row([['! waiting for ' + v.attention.label, C.amber, true]]))

  // usage
  const ctx = v.ctx
  out.push(row([['context  ', C.dim], [barText(ctx.pct / 100, 16), ctx.pct > 80 ? C.red : ctx.pct > 60 ? C.amber : C.orange], ['  ' + ctx.pct + '%  ' + kilo(ctx.tokens) + '/' + kilo(ctx.window), C.text]]))
  if (f.limits) {
    if ((v.limits || []).length === 0) out.push(row([['limits   ', C.dim], ['- no plan limits reported yet', C.dim]]))
    for (const l of v.limits || []) {
      const reset = shortSpan(l.resetsInMs)
      const runOut = f.forecast && l.outInMs ? shortSpan(l.outInMs) : ''
      out.push(row([[l.label.padEnd(9), C.dim], [barText(l.pct / 100, 16), l.pct > 80 ? C.red : l.pct > 60 ? C.amber : C.blue], ['  ' + l.pct + '%' + (runOut ? '  out ' + runOut : reset ? '  ' + reset : ''), runOut ? C.amber : C.text]]))
    }
  }
  const cache = f.cache ? cachePill(v.cache) : null
  const cacheColor = cache ? (cache.tone === 'ok' ? C.green : cache.tone === 'warn' ? C.amber : C.dim) : C.dim
  if (f.env && v.env) {
    out.push(row([['CLAUDE.md ', C.dim], [String(v.env.claudeMd), C.text, true], ['  rules ', C.dim], [String(v.env.rules), C.text, true], ['  MCP ', C.dim], [v.env.unreadable && v.env.mcp === 0 ? '?' : String(v.env.mcp), C.text, true], ['  hooks ', C.dim], [String(v.env.hooks), C.text, true], ...(cache ? [['  cache ', C.dim], [cache.n, cacheColor, true]] : [])]))
  } else if (cache) {
    out.push(row([['cache ', C.dim], [cache.n, cacheColor, true]]))
  }
  if (f.tools && v.tools && (v.tools.counts.length > 0 || v.tools.running.length > 0)) {
    const pieces = []
    for (const t of v.tools.running.slice(0, 2)) pieces.push(['◐ ' + t.name + (t.detail ? ' ' + t.detail : '') + '  ', C.orange])
    for (const t of v.tools.counts.slice(0, 6)) pieces.push([(t.fail > 0 && t.ok === 0 ? '✗ ' : '✓ ') + t.name + ' ×' + (t.ok + t.fail) + '  ', t.fail > 0 && t.ok === 0 ? C.red : C.green])
    out.push(row(pieces))
  }
  if (f.breakdown && v.breakdown) {
    const b = v.breakdown
    const cells = 24
    const bar = []
    // each group at least one cell, then the largest give cells back until the bar fits its width
    const sizes = b.segs.map((s) => Math.max(1, Math.round(s.frac * cells)))
    while (sizes.reduce((p, q) => p + q, 0) > cells && Math.max(...sizes) > 1) sizes[sizes.indexOf(Math.max(...sizes))] -= 1
    b.segs.forEach((s, i) => bar.push([('\u2588').repeat(sizes[i]), groupColor(s.id)]))
    const kilo = (n) => (n >= 1000000 ? Math.round(n / 100000) / 10 + 'M' : Math.round(n / 1000) + 'k')
    const top = [...b.segs].sort((p, q) => q.tokens - p.tokens).slice(0, 3).map((s) => [' ' + MIX_LABEL[s.id] + ' ' + kilo(s.tokens), groupColor(s.id)])
    out.push(row([['window ', C.dim], ...bar, ...top, ...(v.compact ? [['  compacted ×' + v.compact.count, C.amber]] : [])]))
  }
  if (f.receipt && v.receipt) {
    const p = turnPieces(v.receipt, v.changes)
    out.push(row([[(v.receipt.live ? 'turn ' : 'last '), C.dim], ...p.main, ...(p.total ? [['  ', C.dim], ...p.total] : [])]))
  }
  if (f.files) {
    const c = v.changes
    out.push(row([['changes ', C.dim], ...(c ? [['+' + c.added, C.green, true], [' -' + c.removed, C.red, true], ['  ' + c.files + (c.files === 1 ? ' file' : ' files'), C.soft]] : [['no edits yet', C.dim]])]))
    if (v.branch) {
      const g = v.git
      out.push(row([['git ', C.dim], [v.branch, C.text, true], ...(g ? [[g.files === 0 ? '  clean' : '  ' + g.files + ' changed', C.soft], ...(g.ahead ? [['  ahead ' + g.ahead, C.green]] : []), ...(g.behind ? [['  behind ' + g.behind, C.amber]] : [])] : [])]))
    }
    for (const fl of v.files || []) out.push(row([['  ' + fl.path.split('/').slice(-2).join('/') + ' ', C.text], ['+' + fl.added, C.green], [' -' + fl.removed, C.red]]))
  }
  if (f.gate && v.gate) {
    const g = v.gate
    // a different glyph for each kind as well as a different colour: colour alone is not enough
    const mark = { allowed: ['\u25aa', C.green], approved: ['\u25c6', C.blue], pending: ['\u25ab', C.amber], denied: ['\u2717', C.red] }
    const pieces3 = []
    pieces3.push(['gate ', C.dim], ...g.cells.slice(-30).map((c) => mark[c.status] || mark.allowed))
    for (const k of ['allowed', 'approved', 'pending', 'denied']) if (g.counts[k] > 0) pieces3.push([' ' + k + ' ' + g.counts[k], mark[k][1]])
    out.push(row(pieces3))
  }
  if (f.trends && v.trends && v.trends.length > 0) {
    const pieces = []
    for (const tr of v.trends) pieces.push([tr.label + ' ', C.dim], [sparkText(tr.values) + '  ', tr.kind === 'ctx' ? C.orange : C.blue])
    out.push(row(pieces))
  }
  if (f.todos && v.todos && v.todos.total > 0) out.push(row([['▸ ', C.orange], [v.todos.current || 'todo list', C.text], ['  (' + v.todos.done + '/' + v.todos.total + ')', C.dim]]))

  // the cast: advisor, main session, each agent
  const status = (s) => (s === 'running' || s === 'consulting' || s === 'driving' || s === 'planning' || s === 'verifying' ? '●' : '○')
  out.push(row([[' ', undefined]]))
  if (f.advisor) {
    const a = v.advisor
    const lit = a.chips.find((c) => c.lit)
    out.push(row([[status(a.status) + ' ', C.purple], [a.label + ' ', C.text, true], [a.status === 'consulting' ? 'consulting · ' + (lit ? lit.label : 'reviewing') : 'consults ' + a.consults + ' · idle', a.status === 'consulting' ? C.purple : C.dim]]))
  }
  out.push(row([[status(v.main.status) + ' ', C.orange], [(v.model || 'main') + ' ', C.text, true], [v.main.status + ' · ' + v.main.task, C.soft]]))
  if (f.agents) {
    for (const a of v.agents.slice(-4)) out.push(row([[status(a.status) + ' ', accentOf(a.kind)], [a.label + ' ', C.text, true], [[a.role, a.detail].filter(Boolean).join(' · ') + (f.agentUsage && f.cost && Number.isFinite(a.cost) ? ' · ' + money(a.cost) : '') + (f.agentUsage && Number.isFinite(a.ctxPct) ? ' · ctx ' + a.ctxPct + '%' : ''), a.status === 'failed' ? C.red : a.status === 'done' ? C.green : C.soft]]))
  }

  if (f.docs) {
    const t = v.docsTotals || { read: 0, write: 0 }
    out.push(row([[' ', undefined]]))
    out.push(row([['docs ', C.soft, true], [t.read + ' read · ' + t.write + ' saved', C.dim]]))
    for (const d of (v.docs || []).slice(0, 5)) out.push(row([[(d.kind === 'write' ? 'saved ' : 'read  '), d.kind === 'write' ? C.green : C.dim], [d.name, C.text], [d.count > 1 ? '  ×' + d.count : '', C.dim]]))
  }
  return out
}
