import { expect, mock, test } from 'claude-code/testing'

const HOME = '/home/u'

test('a tool call passes through untouched', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  const out = await $.tool.call({ tool: 'Read', file_path: HOME + '/proj/notes.md' })
  expect(out.result).toBe('ok')
})








const DECK = {
  plugin: 'dashlight',
  component: 'Pane',
  requestId: 'deck',
  viewport: { columns: 140, rows: 60 },
  props: {
    title: 'Deck',
    isFocused: true,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 50 },
    view: {},
  },
} as const

test('the dashboard draws a picture, and nothing the user typed is shown anywhere in it', async ($, on) => {
  mock.clock(on)
  on('ui.blit', () => ({ value: {} }))
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  const started = await $.turn.start({ turnId: 't1', text: 'Move the API to Rust' })
  expect(started.turnId).toBe('t1')
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Move the API to Rust' })).toBeUndefined()
  await ui.unmount()
  // not in the log either: the prompt is no event worth a line
  expect(snapshot(1000).log.some((l: any) => l.who === 'you')).toBe(false)
  expect(JSON.stringify(snapshot(1000))).not.toContain('Move the API to Rust')
})

test('a short pane has a digest under its picture: the task, the tools, the edits and git, the documents', async () => {
  applyOptions({})
  const Box = (p: any) => ({ box: true, key: p.key, children: p.children })
  const Text = (p: any) => ({ text: p.children.join('') })
  const flat = (rows: any[]) => rows.map((r: any) => r.children.map((c: any) => c.text).join(''))
  // nothing yet: four rows all the same, each a dim line, so the height does not follow the data
  resetDeck()
  const empty = flat(digestRows({ Box, Text }, snapshot(1000)))
  expect(empty).toEqual(['\u25b8 no todo list', 'tools none yet', 'edits none yet', 'docs 0 read \u00b7 0 saved'])
  // with a session under way
  resetDeck()
  const $ = fake$({})
  await setSession($, '/work', '/home/u')
  await onToolEnd($, { tool: 'Bash', tool_use_id: 'a' }, { result: 'ok' })
  await onToolEnd($, { tool: 'Edit', tool_use_id: 'e', file_path: '/work/a.ts' }, { result: { filePath: '/work/a.ts', structuredPatch: [{ lines: ['+1', '+2', '-3'] }] } })
  await onDoc($, '/work/guide.md', 'read')
  const rows = flat(digestRows({ Box, Text }, snapshot(1000)))
  expect(rows[1]).toContain('Bash \u00d71')
  expect(rows[2]).toContain('+2')
  expect(rows[2]).toContain('1 file')
  expect(rows[3]).toContain('1 read')
  expect(rows[3]).toContain('guide.md')
  // only git on, with no branch: no empty row; with a branch: a row that says git
  applyOptions({ show_changes: false })
  expect(flat(digestRows({ Box, Text }, snapshot(1000))).some((r: string) => r.startsWith('edits'))).toBe(false)
  applyOptions({})
  // a switch takes its row away
  applyOptions({ show_tools: false, show_docs: false })
  expect(digestRows({ Box, Text }, snapshot(1000))).toHaveLength(2)
  applyOptions({})
  resetDeck()
})

test('the demo animates the dashboard', async ($, on) => {
  const clock = mock.clock(on)
  const blits: any[] = []
  on('ui.blit', ($: any, e: any) => {
    blits.push(e)
    return { value: {} }
  })
  on('command.register', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  await $.command.run({ command: 'deck-demo', args: '' })
  await clock.advance(1000)
  expect(blits.length).toBeGreaterThan(3)
  await ui.unmount()
})

import { redact, prettyModel, isDenied, resetDeck, snapshot, onStepDone, onToolStart, onToolEnd, onDoc, onFile, onTurnStep, onMeasure, refreshGit, setEnv, findTitle, findTitleKind, refreshTitle, setSession, forecastOut, bandPieces, fitPieces, bandTree, resampleTrend, demoActive, startDemo, onTurnComplete, onAgentSpawn, onTurnStart, onToolCheck, patchLines, refreshBreakdown, onCompact, emptyView, refreshTranscript, shellsTree, listsTree, compactRows, modeLine, agentRows, safeElement, pickLog, onModeSet, toggleList, toggleShell, onSessionState, refreshAgents, primeUsage, replayHistory } from '../hooks/deck-live.js'
import { toBase64Manual, fromBase64Manual, toBase64, fromBase64 } from '../hooks/b64.js'
import { scanEnv } from '../hooks/env.js'
import { bashNotes } from '../hooks/bash-notes.js'
import { drawDeckImage, pickAgents, layoutPills, cachePill, trendScale, turnPieces, hudPlan, money, modeText, gateShape, INSET_X, INSET_Y, H_ROWS3, H_AGENT, sinceText, beamStrip } from '../hooks/deck-img.js'
import { encodePng } from '../hooks/png.js'
import { createImage, text as pxText, fit, CW, CH } from '../hooks/px.js'
import { demoState } from '../hooks/deck-demo.js'
import { parseCell } from '../hooks/cell.js'
import { resample, fitMiddle } from '../hooks/px.js'
import { withoutCd } from '../hooks/deck-img.js'
import { parseTranscript, shellStatus, tailLines, stripAnsi } from '../hooks/shells.js'
import { digestRows } from '../hooks/deck-text.js'
import { replayTranscript } from '../hooks/replay.js'
import { settings, COLORS, PALETTES, contrastRatio, behindCard, TEXT_COLOURS, MIN_TEXT_CONTRAST, applyOptions, parseHex, pickTheme, resolveRenderer } from '../hooks/settings.js'
import { textRows } from '../hooks/deck-text.js'

test('credentials are masked before they are drawn', async () => {
  expect(redact('curl -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def"')).not.toContain('eyJhbGci')
  expect(redact('export API_KEY=sk-abcdefghijklmnop1234')).not.toContain('abcdefghijklmnop1234')
  expect(redact('nothing secret here')).toBe('nothing secret here')
})

test('model ids become short names, and a date is not a version', async () => {
  expect(prettyModel('claude-sonnet-5-5')).toBe('Sonnet 5.5')
  expect(prettyModel('claude-opus-4-20250514')).toBe('Opus 4')
  expect(prettyModel('claude-3-5-sonnet-20241022')).toBe('Sonnet 3.5')
})

test('a shell command marks only the files it writes', async () => {
  expect(bashNotes('cat a.md > b.md')).toEqual([['a.md', 'read'], ['b.md', 'write']])
  expect(bashNotes('cp a.md b.md')).toEqual([['a.md', 'read'], ['b.md', 'write']])
  expect(bashNotes('mv old.md new.md')).toEqual([['new.md', 'write']])
  expect(bashNotes('sed -n 1,5p a.md && cat b.md')).toEqual([['a.md', 'read'], ['b.md', 'read']])
})

test('the dashboard picture fits its pane in every layout', async () => {
  for (const [cols, rows] of [[100, 44], [50, 46], [70, 30], [90, 12]]) {
    const { img, rows: used } = drawDeckImage(demoState(12), 12000, cols, rows, {})
    expect(img.w).toBe(cols * CW)
    expect(img.h).toBe(used * CH)
    expect(used).toBeLessThanOrEqual(rows)
  }
})

test('text at a fractional row lands where it should, not elsewhere', async () => {
  const img = createImage(300, 60, 0)
  pxText(img, 'consult', 38, 10.5, 0xffffff)
  let min = 1e9
  let max = -1
  for (let y = 0; y < 60; y++) {
    for (let x = 0; x < 300; x++) {
      if (img.data[(y * 300 + x) * 4] > 40) {
        min = Math.min(min, x)
        max = Math.max(max, x)
      }
    }
  }
  expect(min).toBeGreaterThanOrEqual(38)
  expect(max).toBeLessThan(38 + 7 * CW)
})

test('the PNG encoder writes a valid, much smaller file', async () => {
  const w = 400
  const h = 200
  const img = createImage(w, h, 0x0a0a0e)
  pxText(img, 'hello', 20, 20, 0xffffff)
  const png = encodePng(img.data, w, h)
  expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  expect(png.length).toBeLessThan(w * h * 4 * 0.1)
})

test('a missing cost does not break the dashboard', async ($, on) => {
  mock.clock(on)
  on('ui.blit', () => ({ value: {} }))
  on('session.measure', () => ({ changed: [] }))
  await $.session.measure({ context: { window: 200000 }, rateLimits: [{ kind: 'five_hour' }], cost: {}, changed: [] })
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  await ui.unmount()
})



test('secrets with underscores, quotes and flags are masked whole', async () => {
  for (const input of [
    'export GITHUB_TOKEN=ghp_abcdefghijklmnop1234',
    'DB_PASSWORD=hunter2 ./run',
    'curl -H "Authorization: Basic dXNlcjpwYXNz"',
    'AWS_SECRET_ACCESS_KEY="abc def ghi"',
    'tool --token s3cr3tvalue --other ok',
  ]) {
    const out = redact(input)
    for (const leak of ['abcdefghijklmnop1234', 'hunter2', 'dXNlcjpwYXNz', 'abc def', 's3cr3tvalue']) expect(out).not.toContain(leak)
  }
  expect(redact('tool --other ok')).toBe('tool --other ok')
})

test('a copy to a folder leaves the .md source a read, and lookalike names are ignored', async () => {
  expect(bashNotes('cp plan.md /tmp/backup/')).toEqual([['plan.md', 'read']])
  expect(bashNotes('cp plan.md copy.md')).toEqual([['plan.md', 'read'], ['copy.md', 'write']])
  expect(bashNotes('rm notes.md.bak && cat readme.mdx')).toEqual([])
})

test('only a real refusal counts as denied', async () => {
  expect(isDenied({ deny: 'no' })).toBe(true)
  expect(isDenied({ deny: false })).toBe(false)
  expect(isDenied({ deny: null })).toBe(false)
  expect(isDenied({ result: 'ok' })).toBe(false)
  expect(isDenied(undefined)).toBe(false)
})

test('the dashboard keeps running and recent agents when space is short', async () => {
  const agents = [
    { id: 'a', status: 'done' }, { id: 'b', status: 'done' }, { id: 'c', status: 'running' },
    { id: 'd', status: 'done' }, { id: 'e', status: 'running' },
  ]
  expect(pickAgents(agents, 3).map((a: any) => a.id)).toEqual(['c', 'd', 'e'])
  expect(pickAgents(agents, 0)).toEqual([])
  expect(pickAgents(agents, 9)).toHaveLength(5)
})


// A stand-in for `$` that the live-state functions need: a clock and a redraw request
function fake$(over: any = {}) {
  let t = 1000
  return { clock: { now: async () => t, every: () => ({ cancel() {} }), after: () => ({ cancel() {} }) }, ui: { invalidate() {} }, tick: (ms: number) => (t += ms), ...over } as any
}

test('tools are counted once each, failures apart, and show as running while in flight', async () => {
  resetDeck()
  const $ = fake$()
  await onToolStart($, { tool: 'Bash', tool_use_id: 'a', command: 'npm test' })
  expect(snapshot(2000).tools.running).toHaveLength(1)
  expect(snapshot(2000).tools.running[0].name).toBe('Bash')
  await onToolEnd($, { tool: 'Bash', tool_use_id: 'a', command: 'npm test' }, { result: 'ok' })
  await onToolStart($, { tool: 'Bash', tool_use_id: 'b', command: 'ls' })
  await onToolEnd($, { tool: 'Bash', tool_use_id: 'b', command: 'ls' }, { result: 'ok' })
  await onToolStart($, { tool: 'Bash', tool_use_id: 'c', command: 'false' })
  await onToolEnd($, { tool: 'Bash', tool_use_id: 'c', command: 'false' }, { result: 'x', isError: true })
  // a call that threw leaves no result behind, and must not stay "running"
  await onToolStart($, { tool: 'Read', tool_use_id: 'd', file_path: '/x/a.md' })
  await onToolEnd($, { tool: 'Read', tool_use_id: 'd', file_path: '/x/a.md' }, undefined)
  // a subagent's calls are not the main loop's
  await onToolStart($, { tool: 'Grep', tool_use_id: 'e', agentId: 'sub1', pattern: 'x' })
  await onToolEnd($, { tool: 'Grep', tool_use_id: 'e', agentId: 'sub1', pattern: 'x' }, { result: 'ok' })
  const v = snapshot(3000)
  expect(v.tools.running).toHaveLength(0)
  expect(v.tools.counts.find((c: any) => c.name === 'Bash' && c.ok > 0).ok).toBe(2)
  expect(v.tools.counts.find((c: any) => c.name === 'Bash' && c.fail > 0).fail).toBe(1)
  expect(v.tools.counts.find((c: any) => c.name === 'Read' && c.fail > 0).fail).toBe(1)
  expect(v.tools.counts.some((c: any) => c.name === 'Grep')).toBe(false)
})

test('todo progress comes from the TodoWrite input', async () => {
  resetDeck()
  const $ = fake$()
  const todos = [
    { content: 'a', status: 'completed', activeForm: 'Doing a' },
    { content: 'b', status: 'in_progress', activeForm: 'Doing b' },
    { content: 'c', status: 'pending', activeForm: 'Doing c' },
  ]
  await onToolStart($, { tool: 'TodoWrite', tool_use_id: 't', todos })
  await onToolEnd($, { tool: 'TodoWrite', tool_use_id: 't', todos }, { result: 'ok' })
  expect(snapshot(2000).todos).toEqual({ done: 1, total: 3, current: 'Doing b' })
})

test('markdown files are listed by kind, with a count and read or saved', async () => {
  resetDeck()
  const $ = fake$()
  await onDoc($, '/home/u/proj/docs/a.md', 'read')
  await onDoc($, '/home/u/proj/docs/a.md', 'read')
  await onDoc($, '/home/u/.claude/rules/style.md', 'read')
  await onDoc($, '/home/u/.claude/skills/kb-ingest/SKILL.md', 'read')
  await onDoc($, '/home/u/proj/CLAUDE.md', 'write')
  await onDoc($, '/home/u/.claude/projects/-home-u-proj/memory/MEMORY.md', 'read')
  const v = snapshot(2000)
  const by = (name: string) => v.docs.find((d: any) => d.name === name)
  expect(by('docs/a.md')).toMatchObject({ type: 'doc', count: 2, kind: 'read' })
  expect(by('rules/style.md').type).toBe('rule')
  expect(by('kb-ingest/SKILL.md').type).toBe('skill')
  expect(by('CLAUDE.md')).toMatchObject({ type: 'claude', kind: 'write' })
  expect(by('MEMORY.md').type).toBe('memory')
  expect(v.docsTotals).toEqual({ read: 5, write: 1 })
})

test('a model switch is noticed and shown for a while', async () => {
  resetDeck()
  const $ = fake$()
  await onTurnStep($, { model: 'claude-sonnet-5-5', effort: 'high' })
  expect(snapshot(1000).switched).toBe(null)
  $.tick(5000)
  await onTurnStep($, { model: 'claude-opus-5-5', effort: 'high' })
  const v = snapshot(7000)
  expect(v.model).toBe('Opus 5.5')
  expect(v.switched).toEqual({ from: 'Sonnet 5.5', to: 'Opus 5.5' })
  expect(snapshot(200000).switched).toBe(null)
})

test('rate limits keep their window name and reset time, and none shows as none', async () => {
  resetDeck()
  const $ = fake$()
  expect(snapshot(1000).limits).toEqual([])
  const in2h = new Date(Date.now() + 2 * 3600000).toISOString()
  await onMeasure($, {
    context: { window: 200000, percent: 12.4, tokens: 24800 },
    cost: { usd: 0.5 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 23.5, resetsAt: in2h }, { kind: 'seven_day', percentUsed: 7 }],
  })
  const v = snapshot(2000)
  expect(v.limits.map((l: any) => l.label)).toEqual(['5h', '7d'])
  expect(v.limits[0].pct).toBe(24)
  expect(v.limits[0].resetsInMs).toBeGreaterThan(1.9 * 3600000)
  expect(v.limits[1].resetsInMs).toBe(null)
  expect(v.ctx.pct).toBe(12)
})

test('configuration counts follow claude-hud: files, folders and which scope', async () => {
  const files: Record<string, string> = {
    '/h/.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [], Stop: [] }, mcpServers: { a: {} } }),
    '/h/.claude.json': JSON.stringify({ mcpServers: { b: {}, gone: {} }, disabledMcpServers: ['gone'] }),
    '/p/.claude/settings.json': JSON.stringify({ hooks: { Stop: [] }, mcpServers: { a: {} } }),
    '/p/.claude/settings.local.json': JSON.stringify({ disabledMcpjsonServers: ['off'] }),
    '/p/.mcp.json': JSON.stringify({ mcpServers: { c: {}, off: {} } }),
  }
  const dirs: Record<string, any[]> = {
    '/h/.claude/rules': [{ name: 'one.md', kind: 'file' }, { name: 'sub', kind: 'dir' }, { name: 'note.txt', kind: 'file' }],
    '/h/.claude/rules/sub': [{ name: 'two.md', kind: 'file' }],
    '/p/.claude/rules': [{ name: 'three.md', kind: 'file' }],
  }
  const present = new Set(['/h/.claude/CLAUDE.md', '/p/CLAUDE.md', '/p/CLAUDE.local.md', '/p/.claude/CLAUDE.md', ...Object.keys(files)])
  const $: any = {
    fs: {
      read: async (p: string) => {
        if (files[p] === undefined) throw new Error('missing')
        return files[p]
      },
      exists: async (p: string) => present.has(p),
      list: async (p: string) => {
        if (!dirs[p]) throw new Error('missing')
        return dirs[p]
      },
    },
  }
  const r = await scanEnv($, '/h', '/p', '/h/.claude')
  expect(r.claudeMd).toBe(4) // user, project, local, .claude/CLAUDE.md
  expect(r.rules).toBe(3) // one, sub/two, project three
  // user: a + b (gone is disabled); project: a (same name, counted again) + c (off is disabled)
  expect(r.mcp).toBe(4)
  expect(r.hooks).toBe(3) // PreToolUse + Stop from user, Stop from project
  expect(r.unreadable).toBe(false)
})

test('a configuration file too large to read is reported, not counted as zero', async () => {
  const $: any = {
    fs: {
      read: async () => {
        throw new Error('over 4 MiB')
      },
      exists: async (p: string) => p === '/h/.claude.json',
      list: async () => {
        throw new Error('missing')
      },
    },
  }
  const r = await scanEnv($, '/h', '', '/h/.claude')
  expect(r.unreadable).toBe(true)
})

test('git: a branch with changes, a detached head, and not a repository', async () => {
  resetDeck()
  const run = (answers: Record<string, any>) => fake$({ process: { run: async (argv: string[]) => answers[argv.slice(1).join(' ')] ?? { exitCode: 1, stdout: '' } } })
  await refreshGit(run({ 'branch --show-current': { exitCode: 0, stdout: 'main\n' }, '--no-optional-locks status --porcelain': { exitCode: 0, stdout: ' M a.txt\n' } }), '/p')
  expect(snapshot(1000)).toMatchObject({ branch: 'main', dirty: true })
  await refreshGit(run({ 'branch --show-current': { exitCode: 0, stdout: '\n' }, 'rev-parse --short HEAD': { exitCode: 0, stdout: 'abc1234\n' }, '--no-optional-locks status --porcelain': { exitCode: 0, stdout: '' } }), '/p')
  expect(snapshot(1000)).toMatchObject({ branch: 'abc1234', dirty: false })
  await refreshGit(run({ 'branch --show-current': { exitCode: 128, stdout: '' } }), '/nowhere')
  expect(snapshot(1000)).toMatchObject({ branch: '', dirty: false })
})

test('quoted JSON keys, URL passwords and curl -u are masked', async () => {
  expect(redact('curl -d \'{"password": "hunter2"}\' https://api')).not.toContain('hunter2')
  expect(redact('mysql://root:secret@db/x')).not.toContain('secret')
  expect(redact('curl -u bob:pw123 https://x')).not.toContain('pw123')
  expect(redact('git clone https://github.com/a/b')).toBe('git clone https://github.com/a/b')
})

test('the tool pills never take more than two rows, and say how many are hidden', async () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ text: '\u2713 Tool' + i + ' \u00d7' + (i + 1), kind: 'ok' }))
  const lay = layoutPills(items, 480, 2)
  expect(lay.rows).toBeLessThanOrEqual(2)
  expect(lay.hidden).toBeGreaterThan(0)
  expect(lay.placed[lay.placed.length - 1].item.kind).toBe('more')
  expect(layoutPills(items.slice(0, 3), 480, 2).hidden).toBe(0)
})

test('file names with other scripts keep their readable part', async () => {
  expect(fit('CRR\u91cd\u6784\u65b9\u6848.md', 500)).toBe('CRR~.md')
  expect(fit('plain-name.md', 500)).toBe('plain-name.md')
})




test('colour options accept six hex digits and ignore anything else', async () => {
  expect(parseHex('#d97757')).toBe(0xd97757)
  expect(parseHex('  3FE08A ')).toBe(0x3fe08a)
  expect(parseHex('red')).toBe(null)
  expect(parseHex('#12345')).toBe(null)
  expect(parseHex('')).toBe(null)
  applyOptions({ color_main: '#112233', color_error: 'nonsense' })
  expect(COLORS.orange).toBe(0x112233)
  expect(COLORS.red).toBe(PALETTES.dark.red)
  applyOptions({})
  expect(COLORS.orange).toBe(PALETTES.dark.orange)
})

test('the theme follows the choice, or Claude Code when set to auto', async () => {
  expect(pickTheme('light', 'dark')).toBe('light')
  expect(pickTheme('dark', 'light')).toBe('dark')
  expect(pickTheme('auto', 'light')).toBe('light')
  expect(pickTheme('auto', 'dark-daltonized')).toBe('dark')
  expect(pickTheme('auto', undefined)).toBe('dark')
  applyOptions({ theme: 'light' })
  expect(COLORS.text).toBe(PALETTES.light.text)
  applyOptions({})
})

test('the renderer is picked from the terminal unless the user chose', async () => {
  expect(resolveRenderer('auto', { TERM_PROGRAM: 'ghostty' })).toBe('image')
  expect(resolveRenderer('auto', { TERM_PROGRAM: 'WezTerm' })).toBe('image')
  expect(resolveRenderer('auto', { TERM: 'xterm-kitty' })).toBe('image')
  expect(resolveRenderer('auto', { TERM_PROGRAM: 'Apple_Terminal' })).toBe('text')
  expect(resolveRenderer('auto', { TERM_PROGRAM: 'ghostty', TMUX: '/tmp/tmux-1/default,1,0' })).toBe('text')
  expect(resolveRenderer('auto', { TERM_PROGRAM: 'ghostty', SSH_CONNECTION: '1 2 3 4' })).toBe('text')
  expect(resolveRenderer('text', { TERM_PROGRAM: 'ghostty' })).toBe('text')
  expect(resolveRenderer('image', {})).toBe('image')
})

test('switching parts off makes the picture shorter', async () => {
  applyOptions({})
  const all = drawDeckImage(demoState(14), 14000, 50, 60, {}).rows
  applyOptions({ show_tools: false, show_todos: false, show_config_counts: false, show_docs: false, show_agents: false })
  const some = drawDeckImage(demoState(14), 14000, 50, 60, {}).rows
  applyOptions({})
  expect(some).toBeLessThan(all)
})

test('the background is transparent unless the user asks for a solid one', async () => {
  applyOptions({})
  const clear = drawDeckImage(demoState(14), 14000, 50, 34, {}).img
  expect(clear.data[(3 * clear.w + 3) * 4 + 3]).toBe(0)
  applyOptions({ background: 'solid' })
  const solid = drawDeckImage(demoState(14), 14000, 50, 34, {}).img
  expect(solid.data[(3 * solid.w + 3) * 4 + 3]).toBe(255)
  applyOptions({})
})

test('the text version shows the same facts, and honours the switches', async () => {
  applyOptions({})
  const calls: string[] = []
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const els = { Box: el('Box'), Text: el('Text') }
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const text = textRows(els, demoState(14), 14000).map(flat).join('\n')
  for (const want of ['Opus 5.5', 'context', '5h', '7d', 'CLAUDE.md', 'hooks', 'Bash', 'docs']) expect(text).toContain(want)
  applyOptions({ show_limits: false, show_docs: false, show_tools: false })
  const less = textRows(els, demoState(14), 14000).map(flat).join('\n')
  expect(less).not.toContain('7d')
  expect(less).not.toContain('docs')
  expect(less).not.toContain('Bash')
  applyOptions({})
})

test('with the text renderer the pane holds text and no picture', { options: { renderer: 'text' } }, async ($, on) => {
  mock.clock(on)
  on('ui.blit', () => ({ value: {} }))
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /context/ })).toBeDefined()
  await ui.unmount()
  applyOptions({})
})

test('the dashboard pane opens transparent by default', async ($, on) => {
  const seen: any[] = []
  on('command.register', () => ({ value: undefined }))
  on('ui.open', ($: any, e: any) => {
    seen.push(e)
    return { value: { isPlaced: true } }
  })
  await $.command.run({ command: 'deck', args: '' })
  expect(seen[0].backgroundColor).toBe('transparent')
})

test('the dashboard pane is left solid when the user asks for a solid background', { options: { background: 'solid' } }, async ($, on) => {
  const seen: any[] = []
  on('command.register', () => ({ value: undefined }))
  on('ui.open', ($: any, e: any) => {
    seen.push(e)
    return { value: { isPlaced: true } }
  })
  await $.command.run({ command: 'deck', args: '' })
  expect(seen[0].backgroundColor).toBeUndefined()
  applyOptions({})
})

test('the shell parser keeps quotes, prefixes and command words straight', async () => {
  expect(bashNotes('grep tee plan.md')).toEqual([['plan.md', 'read']])
  expect(bashNotes('sudo mv a.md b.md')).toEqual([['b.md', 'write']])
  expect(bashNotes('FOO=1 touch x.md')).toEqual([['x.md', 'write']])
  expect(bashNotes('echo "a; b" > x.md')).toEqual([['x.md', 'write']])
  expect(bashNotes('rm gone.md')).toEqual([])
  expect(bashNotes('sed -i s/a/b/ n.md')).toEqual([['n.md', 'write']])
  expect(bashNotes('sed -n 1p n.md')).toEqual([['n.md', 'read']])
})


test('a number that follows a token-like name is not masked, a password flag is', async () => {
  expect(redact('max_tokens=4096')).toBe('max_tokens=4096')
  expect(redact('mysql -u root -pSECRET db')).not.toContain('SECRET')
  expect(redact('export API_TOKEN=abc123xyz')).not.toContain('abc123xyz')
})


// True when two pictures hold exactly the same bytes
function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

test('switching docs off hides the card in the two column layout, and limits off in the short strip', async () => {
  applyOptions({})
  // At t=1 the advisor is idle, so the left column has room for the docs card
  const withDocs = drawDeckImage(demoState(1), 1000, 100, 46, {}).img.data
  applyOptions({ show_docs: false })
  const withoutDocs = drawDeckImage(demoState(1), 1000, 100, 46, {}).img.data
  expect(sameBytes(withDocs, withoutDocs)).toBe(false)
  applyOptions({})
  const stripOn = drawDeckImage(demoState(14), 14000, 90, 12, {}).img.data
  applyOptions({ show_limits: false })
  const stripOff = drawDeckImage(demoState(14), 14000, 90, 12, {}).img.data
  expect(sameBytes(stripOn, stripOff)).toBe(false)
  applyOptions({})
})

test('in text mode the demo paints no pictures', { options: { renderer: 'text' } }, async ($, on) => {
  const clock = mock.clock(on)
  const blits: any[] = []
  on('ui.blit', ($: any, e: any) => {
    blits.push(e)
    return { value: {} }
  })
  on('command.register', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  await $.command.run({ command: 'deck-demo', args: '' })
  await clock.advance(4000)
  expect(blits.length).toBe(0)
  await ui.unmount()
  applyOptions({})
})

test('a markdown file the model reads, and a tool it runs, show up in the dashboard', { options: { renderer: 'text' } }, async ($, on) => {
  mock.clock(on)
  on('ui.blit', () => ({ value: {} }))
  on('tool.call', () => ({ result: 'ok' }))
  const out = await $.tool.call({ tool: 'Read', file_path: '/home/u/proj/docs/architecture.md' })
  expect(out.result).toBe('ok')
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /docs\/architecture\.md/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Bash/ })).toBeDefined()
  await ui.unmount()
  applyOptions({})
})

test('a number is only spared when the name is a count, and a secret is masked to its end', async () => {
  expect(redact('password=12345678')).not.toContain('12345678')
  expect(redact('export TOKEN=98765432')).not.toContain('98765432')
  expect(redact('max_tokens=4096')).toBe('max_tokens=4096')
  expect(redact("curl 'https://x?api_key=ab&cd123'")).not.toContain('cd123')
  expect(redact('PASSWORD=a,b123')).not.toContain('b123')
})

test('old model ids with a version and no minor read as a name', async () => {
  expect(prettyModel('claude-3-sonnet-20240229')).toBe('Sonnet 3')
  expect(prettyModel('claude-3-opus-20240229')).toBe('Opus 3')
  expect(prettyModel('claude-sonnet-5-5')).toBe('Sonnet 5.5')
})

test('the shell parser ignores printed text, globs and redirects, and follows git mv', async () => {
  expect(bashNotes('git commit -m "fix docs.md"')).toEqual([])
  expect(bashNotes('ls *.md')).toEqual([])
  expect(bashNotes('echo "see notes.md" > log.txt')).toEqual([])
  expect(bashNotes('sed -i.bak s/a/b/ x.md')).toEqual([['x.md', 'write']])
  expect(bashNotes('cp a.md b.md > /dev/null')).toEqual([['a.md', 'read'], ['b.md', 'write']])
  expect(bashNotes('git mv a.md b.md')).toEqual([['b.md', 'write']])
  expect(bashNotes('cat "my note.md"')).toEqual([['my note.md', 'read']])
  expect(bashNotes('echo hi > "out.md"')).toEqual([['out.md', 'write']])
})

test('the session starts even when the display set-up fails', async ($, on) => {
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  // Every environment read is refused: the set-up cannot finish, the session must still start
  on('env.get', () => ({ deny: 'no environment' }))
  const result = await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
  expect(result.cwd).toBe('/work')
})

test('the pane width setting is kept between 40 and 120, and defaults to 64', async () => {
  applyOptions({ pane_columns: 200 })
  expect(settings.paneColumns).toBe(120)
  applyOptions({ pane_columns: 10 })
  expect(settings.paneColumns).toBe(40)
  applyOptions({})
  expect(settings.paneColumns).toBe(64)
  expect(settings.fps).toBe(30)
})

test('the dashboard asks for the pane width the user set', { options: { pane_columns: 72 } }, async ($, on) => {
  mock.clock(on)
  const seen: any[] = []
  on('command.register', () => ({ value: undefined }))
  on('ui.open', ($: any, e: any) => {
    seen.push(e)
    return { value: { isPlaced: true } }
  })
  await $.command.run({ command: 'deck', args: '' })
  expect(seen[0].columns).toBe(72)
})

test('without the setting the dashboard asks for 64 columns', async ($, on) => {
  mock.clock(on)
  const seen: any[] = []
  on('command.register', () => ({ value: undefined }))
  on('ui.open', ($: any, e: any) => {
    seen.push(e)
    return { value: { isPlaced: true } }
  })
  await $.command.run({ command: 'deck', args: '' })
  expect(seen[0].columns).toBe(64)
})

test('/deck-info says it has not been drawn, then reports the pane it was drawn in', { options: { renderer: 'text' } }, async ($, on) => {
  mock.clock(on)
  const before = await $.command.run({ command: 'deck-info', args: '' })
  expect(before.text).toContain('not been drawn')
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  const after = await $.command.run({ command: 'deck-info', args: '' })
  expect(after.text).toContain('100 columns')
  expect(after.text).toContain('text renderer')
  expect(after.text).toContain('asked for 64 columns')
  await ui.unmount()
})

test('a name set with /rename beats the generated title, and the newest of each kind wins', async () => {
  const gen = (s: string) => JSON.stringify({ type: 'ai-title', aiTitle: s })
  const custom = (s: string) => JSON.stringify({ type: 'custom-title', customTitle: s })
  expect(findTitle([gen('first'), gen('second')].join('\n'))).toBe('second')
  expect(findTitle([gen('made'), custom('mine'), gen('newer made')].join('\n'))).toBe('mine')
  expect(findTitle([custom('old'), custom('new')].join('\n'))).toBe('new')
  expect(findTitle('no titles here\n{"type":"user"}')).toBe('')
  // a line cut in half at the edge of the read is skipped, not fatal
  expect(findTitle('{"type":"ai-title","aiTi\n' + gen('whole'))).toBe('whole')
})

test('the title is read from the end of the transcript, then from its start', async () => {
  resetDeck()
  const big = 3 * 1048576
  const head = JSON.stringify({ type: 'ai-title', aiTitle: '早期标题 early' }) + '\n'
  const calls: any[] = []
  const $ = fake$({
    session: { info: async () => ({ transcriptPath: '/t.jsonl' }), usage: async () => ({ startedAt: 500 }) },
    fs: {
      stat: async () => ({ size: big }),
      read: async (_p: string, o: any) => {
        calls.push(o.offset)
        return o.offset === 0 ? head : 'x'.repeat(100)
      },
    },
  })
  await refreshTitle($)
  expect(snapshot(5000).sessionName).toBe('早期标题 early')
  expect(calls).toEqual([big - 1048576, 0])
})

test('the session length counts from when the session began, not from when the plugin loaded', async () => {
  resetDeck()
  const $ = fake$({ session: { usage: async () => ({ startedAt: 100 }), info: async () => ({}) } })
  await setSession($, '/home/u/proj')
  // the clock reads 1000; the session began at 100
  expect(snapshot(1000).elapsedMs).toBe(900)
  expect(snapshot(1000).project).toBe('proj')
  // when the engine does not say, fall back to when the plugin started
  resetDeck()
  await setSession(fake$({ session: { usage: async () => { throw new Error('no') } } }), '/home/u/proj')
  expect(snapshot(1000).elapsedMs).toBe(0)
})

test('the text version shows the session name first, and can switch it off', async () => {
  applyOptions({})
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const els = { Box: el('Box'), Text: el('Text') }
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const v = { ...demoState(14), sessionName: 'ascii-sharks 运行环境与支持软件' }
  const rows = textRows(els, v, 14000).map(flat)
  expect(rows[0]).toContain('ascii-sharks 运行环境与支持软件')
  applyOptions({ show_session_name: false })
  expect(textRows(els, v, 14000).map(flat).join('\n')).not.toContain('ascii-sharks')
  applyOptions({})
})

test('a name set with --name early in a long transcript beats a generated title near the end', async () => {
  resetDeck()
  const big = 3 * 1048576
  const custom = JSON.stringify({ type: 'custom-title', customTitle: '我的会话' }) + '\n'
  const generated = JSON.stringify({ type: 'ai-title', aiTitle: 'generated near the end' }) + '\n'
  const $ = fake$({
    session: { info: async () => ({ transcriptPath: '/t.jsonl' }), usage: async () => ({ startedAt: 1 }) },
    fs: { stat: async () => ({ size: big }), read: async (_p: string, o: any) => (o.offset === 0 ? custom : generated) },
  })
  await refreshTitle($)
  expect(snapshot(5000).sessionName).toBe('我的会话')
  expect(findTitleKind(generated)).toEqual({ name: 'generated near the end', custom: false })
})

test('${HOME} paths count, text in commit messages, flags and heredocs does not', async () => {
  expect(bashNotes('cat ${HOME}/v/index.md')).toEqual([['${HOME}/v/index.md', 'read']])
  expect(bashNotes('git commit -am "fix README.md"')).toEqual([])
  expect(bashNotes('gh pr create --body "see notes.md"')).toEqual([])
  expect(bashNotes('cat > x.sh <<EOF\nsee docs/guide.md\nEOF')).toEqual([])
  expect(bashNotes('cat > out.md <<EOF\nhello\nEOF')).toEqual([['out.md', 'write']])
  expect(bashNotes('ls {a,b}.md')).toEqual([])
})

test('a moved Claude config folder has its own global state file for MCP servers', async () => {
  const files: Record<string, string> = {
    '/h/.claude.json': JSON.stringify({ mcpServers: { default1: {}, default2: {} } }),
    '/cfg/.claude.json': JSON.stringify({ mcpServers: { work: {} } }),
  }
  const $: any = {
    fs: {
      read: async (p: string) => {
        if (files[p] === undefined) throw new Error('missing')
        return files[p]
      },
      exists: async (p: string) => files[p] !== undefined,
      list: async () => {
        throw new Error('missing')
      },
    },
  }
  expect((await scanEnv($, '/h', '', '/cfg')).mcp).toBe(1)
  expect((await scanEnv($, '/h', '', '/h/.claude')).mcp).toBe(2)
})

test('base64 works without the newer built-ins', async () => {
  const enc = (s: string) => new TextEncoder().encode(s)
  expect(toBase64Manual(enc('Man'))).toBe('TWFu')
  expect(toBase64Manual(enc('Ma'))).toBe('TWE=')
  expect(toBase64Manual(enc('M'))).toBe('TQ==')
  expect(new TextDecoder().decode(fromBase64Manual('TWFu'))).toBe('Man')
  expect(new TextDecoder().decode(fromBase64Manual('TWE='))).toBe('Ma')
  const bytes = new Uint8Array(300).map((_, i) => (i * 7) & 255)
  expect(Array.from(fromBase64Manual(toBase64Manual(bytes)))).toEqual(Array.from(bytes))
  expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes))
})

test('a short pane keeps the main card whole, and an unknown effort lights nothing', async () => {
  applyOptions({})
  const v: any = demoState(14)
  v.effort = ''
  for (const rows of [15, 17, 19, 22]) {
    const { img, rows: used } = drawDeckImage(v, 14000, 50, rows, {})
    expect(used).toBeLessThanOrEqual(rows)
    expect(img.h).toBe(used * CH)
  }
})

// A `$` that also records toasts, for the alerts
function toast$() {
  const toasts: any[] = []
  const $ = fake$({ ui: { invalidate() {}, toast: (text: string, o: any) => toasts.push([text, o]) } })
  return { $, toasts }
}
const measure = (pct: number, limits: any[] = [], extra: any = {}) => ({ context: { window: 200000, percent: pct, tokens: pct * 2000 }, rateLimits: limits, ...extra })

test('the cache hit rate is what the cache served of all the input, over the main loop only', async () => {
  resetDeck()
  const $ = fake$()
  await onStepDone($, { turnId: 't', agentId: undefined }, { usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 800, cache_creation_input_tokens: 100 } })
  // a subagent's response does not count towards the main conversation's cache
  await onStepDone($, { turnId: 't', agentId: 'sub' }, { usage: { input_tokens: 5000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } })
  expect(snapshot(1000).cache).toEqual({ ratio: 80, warm: false, leftMs: null })
})

test('the cache pill says how long it stays warm, and when it has gone cold', async () => {
  resetDeck()
  const $ = fake$()
  expect(snapshot(1000).cache).toBe(null)
  await onMeasure($, measure(10, [], { promptCache: { isWarm: true, expiresAt: 1000 + 4 * 60000, ttl: '5m' } }))
  expect(snapshot(1000).cache).toEqual({ ratio: null, warm: true, leftMs: 240000 })
  expect(cachePill(snapshot(1000).cache)).toEqual({ label: 'cache', n: '4m', tone: 'ok' })
  expect(cachePill({ ratio: 94, warm: true, leftMs: 30000 })).toEqual({ label: 'cache', n: '94% <1m', tone: 'warn' })
  expect(cachePill({ ratio: 94, warm: false, leftMs: null })).toEqual({ label: 'cache', n: '94% cold', tone: 'dim' })
  // past its expiry it reads cold even if no new measure arrived
  expect(snapshot(1000 + 5 * 60000).cache.warm).toBe(false)
})

test('the forecast needs five minutes and two points, and only shows when it beats the reset', async () => {
  const s = (t: number, pct: number) => ({ t: t * 60000, pct })
  const HOUR = 3600000
  expect(forecastOut([s(0, 10)], HOUR)).toBe(null)
  expect(forecastOut([s(0, 10), s(4, 20)], HOUR)).toBe(null) // under five minutes
  expect(forecastOut([s(0, 10), s(10, 11)], HOUR)).toBe(null) // under two points
  // 10 points in 10 minutes, at 20 now: 80 left at one point a minute is 80 minutes
  expect(forecastOut([s(0, 10), s(10, 20)], 3 * HOUR)).toBe(80 * 60000)
  // it does not beat a reset that comes first, nor can it be told without one
  expect(forecastOut([s(0, 10), s(10, 20)], HOUR)).toBe(null)
  expect(forecastOut([s(0, 10), s(10, 20)], null)).toBe(null)
  // only the last half hour counts
  expect(forecastOut([s(0, 0), s(60, 50), s(70, 60)], 3 * HOUR)).toBe(40 * 60000)
})

test('the 5 hour window gets a forecast from its own readings, the 7 day window does not, and a reset starts over', async () => {
  resetDeck()
  const $ = fake$()
  const soon = new Date(Date.now() + 3 * 3600000).toISOString()
  const readings = (pct5: number, pct7: number, resets = soon) => [
    { kind: 'five_hour', percentUsed: pct5, resetsAt: resets },
    { kind: 'seven_day', percentUsed: pct7, resetsAt: resets },
  ]
  await onMeasure($, measure(10, readings(10, 10)))
  $.tick(10 * 60000)
  await onMeasure($, measure(10, readings(20, 20)))
  const v = snapshot(1000 + 10 * 60000)
  expect(v.limits[0].outInMs).toBeGreaterThan(0)
  expect(v.limits[1].outInMs).toBe(null)
  // the window resets: its readings start over, so no forecast until it has been watched again
  $.tick(60000)
  await onMeasure($, measure(10, readings(2, 2, new Date(Date.now() + 5 * 3600000).toISOString())))
  expect(snapshot(1000 + 11 * 60000).limits[0].outInMs).toBe(null)
})

test('an alert shows once at the line, again only after a five point drop, and never at 0', async () => {
  resetDeck()
  applyOptions({ alert_context: 85, alert_limit: 90 })
  const { $, toasts } = toast$()
  await onMeasure($, measure(80))
  expect(toasts).toHaveLength(0)
  await onMeasure($, measure(86))
  expect(toasts).toHaveLength(1)
  expect(toasts[0][0]).toContain('86%')
  expect(toasts[0][1]).toMatchObject({ place: 'bar', key: 'dashlight-ctx' })
  await onMeasure($, measure(88)) // still past the line: no second message
  await onMeasure($, measure(84)) // hovering just below: still quiet, and not re-armed
  await onMeasure($, measure(86))
  expect(toasts).toHaveLength(1)
  await onMeasure($, measure(79)) // five points below: armed again
  await onMeasure($, measure(86))
  expect(toasts).toHaveLength(2)
  resetDeck()
  applyOptions({ alert_context: 0, alert_limit: 0 })
  const off = toast$()
  await onMeasure(off.$, measure(99, [{ kind: 'five_hour', percentUsed: 99 }]))
  expect(off.toasts).toHaveLength(0)
  applyOptions({})
})

test('a session that starts past the line says so once, and each limit has its own alert', async () => {
  resetDeck()
  applyOptions({ alert_context: 85, alert_limit: 90 })
  const { $, toasts } = toast$()
  await onMeasure($, measure(90, [{ kind: 'five_hour', percentUsed: 95 }, { kind: 'seven_day', percentUsed: 50 }]))
  const texts = toasts.map((x) => x[0])
  expect(texts).toHaveLength(2)
  expect(texts.some((x: string) => x.includes('Context'))).toBe(true)
  expect(texts.some((x: string) => x.includes('5h limit'))).toBe(true)
  expect(toasts.map((x) => x[1].key).sort()).toEqual(['dashlight-ctx', 'dashlight-limit-5h'])
  await onMeasure($, measure(91, [{ kind: 'five_hour', percentUsed: 96 }, { kind: 'seven_day', percentUsed: 92 }]))
  expect(toasts).toHaveLength(3) // only the 7 day window is new
  applyOptions({})
})

test('the band says the main things on one line, drops the tail when narrow, and never ends on a separator', async () => {
  applyOptions({})
  const live: any = { ...demoState(14), demo: false }
  const texts = (pieces: any[]) => pieces.map((p) => p[0]).join('')
  const full = texts(bandPieces(live))
  for (const want of ['Opus 5.5', 'ctx ', '5h ', '7d ', 'Bash', 'cache', '12m']) expect(full).toContain(want)
  const narrow = texts(fitPieces(bandPieces(live), 40))
  expect(narrow.length).toBeLessThanOrEqual(40)
  expect(narrow.startsWith('Opus 5.5')).toBe(true)
  expect(narrow.trimEnd().endsWith('\u2502')).toBe(false)
  applyOptions({ show_limits: false, show_cache: false, show_tools: false })
  const lean = texts(bandPieces(live))
  expect(lean).not.toContain('5h ')
  expect(lean).not.toContain('cache')
  expect(lean).not.toContain('Bash')
  applyOptions({})
})

test('the band stays out of the way when it is off or a question is being asked above the prompt', async () => {
  applyOptions({ show_band: false })
  const $: any = fake$()
  expect(await bandTree($, { props: { hasSurvey: false, maxRows: 3, bodyColumns: 80 } })).toBe(null)
  applyOptions({})
  expect(await bandTree($, { props: { hasSurvey: true, maxRows: 3, bodyColumns: 80 } })).toBe(null)
  expect(await bandTree($, { props: { hasSurvey: false, maxRows: 0, bodyColumns: 80 } })).toBe(null)
})

const BAND = {
  plugin: 'dashlight',
  component: 'AbovePrompt',
  requestId: 'band',
  viewport: { columns: 120, rows: 40 },
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 100, scroll: { offset: 0, bodyRows: 3 }, view: {} },
} as const

test('the band mounts above the prompt and shows the live model and context', async ($, on) => {
  mock.clock(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /ctx / })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /model -/ })).toBeDefined()
  await ui.unmount()
})

test('with the band switched off, the engine draws its own', { options: { show_band: false } }, async ($, on) => {
  mock.clock(on)
  on('ui.render', { plugin: 'dashlight' }, () => ({ type: 'Text', props: {}, children: ['drawn by Claude Code'] }))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /ctx / })).toBeUndefined()
  await ui.unmount()
})

test('when the count pills no longer fit on one line the card makes room for the second', async () => {
  applyOptions({})
  const bare = { ...demoState(14), fileLog: undefined, cmdLog: undefined } // (the files and scripts pills are two more)
  const withCache = drawDeckImage(bare, 14000, 50, 140, {}).rows
  applyOptions({ show_cache: false })
  const without = drawDeckImage(bare, 14000, 50, 140, {}).rows
  applyOptions({})
  // five pills do not fit in 50 columns: one more row than four do
  expect(withCache).toBeGreaterThan(without)
})

test('a trend needs two minutes and three points, and comes out as at most 24 values from 0 to 100', async () => {
  const pt = (min: number, v: number) => ({ t: min * 60000, v })
  expect(resampleTrend([], 0)).toBe(null)
  expect(resampleTrend([pt(0, 10), pt(1, 20)], 2 * 60000)).toBe(null) // two points
  expect(resampleTrend([pt(0, 10), pt(0.5, 20), pt(1, 30)], 60000)).toBe(null) // under two minutes
  const list = Array.from({ length: 60 }, (_, i) => pt(i, i * 2))
  const out: number[] = resampleTrend(list, 59 * 60000) as any
  expect(out).toHaveLength(24)
  expect(Math.min(...out)).toBeGreaterThanOrEqual(0)
  expect(Math.max(...out)).toBeLessThanOrEqual(100)
  // rising stays rising
  for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThanOrEqual(out[i - 1])
})

test('a compaction shows as a drop in the context line', async () => {
  const pt = (min: number, v: number) => ({ t: min * 60000, v })
  const list = [...Array.from({ length: 30 }, (_, i) => pt(i, 40 + i)), ...Array.from({ length: 30 }, (_, i) => pt(30 + i, 20 + i))]
  const out: number[] = resampleTrend(list, 59 * 60000) as any
  expect(Math.max(...out.slice(0, 14))).toBeGreaterThan(Math.min(...out.slice(14, 18)))
  const dropAt = out.findIndex((v, i) => i > 0 && v < out[i - 1] - 10)
  expect(dropAt).toBeGreaterThan(0)
})

test('a trend is scaled to its own range, never exaggerating a figure that barely moves', async () => {
  const flat = trendScale([50, 50, 50, 50])
  expect(flat.every((v) => v > 0.3 && v < 0.7)).toBe(true) // centred, not pinned to an edge
  const nudge = trendScale([50, 51, 50, 52])
  expect(Math.max(...nudge) - Math.min(...nudge)).toBeLessThan(0.3) // a 2 point wobble stays small
  const climb = trendScale([10, 30, 50, 70, 90])
  expect(climb[0]).toBe(0)
  expect(climb[4]).toBe(1)
})

test('readings come in every 20 seconds at most, a jump comes in at once, and the history is bounded', async () => {
  resetDeck()
  const $ = fake$()
  // a reading every 5 seconds for 4 minutes: about one point per 20 seconds
  for (let i = 0; i <= 48; i++) {
    await onMeasure($, measure(30 + Math.floor(i / 12)))
    $.tick(5000)
  }
  const v = snapshot(1000 + 49 * 5000)
  expect(v.trends.map((x: any) => x.label)).toEqual(['ctx'])
  expect(v.trends[0].values).toHaveLength(24)
  // a jump of five points is recorded even right after another reading
  resetDeck()
  const $2 = fake$()
  await onMeasure($2, measure(40))
  $2.tick(2000)
  await onMeasure($2, measure(20))
  $2.tick(2000)
  await onMeasure($2, measure(20))
  $2.tick(3 * 60000)
  await onMeasure($2, measure(21))
  $2.tick(3 * 60000)
  await onMeasure($2, measure(22))
  const w = snapshot(1000 + 6 * 60000 + 4000)
  // had the drop to 20 been held back by the 20 second spacing, the line would start at 40
  // and stay there for the first minutes; recorded at once, it starts at 20
  expect(w.trends[0].values[0]).toBe(20)
})

test('the trend lines sit on the bars: no row of their own, nothing to drop in a short pane, and a switch removes them', async () => {
  applyOptions({ show_trends: true })
  const on = drawDeckImage(demoState(14), 14000, 62, 60, {})
  applyOptions({ show_trends: false })
  const off = drawDeckImage(demoState(14), 14000, 62, 60, {})
  applyOptions({})
  // the same height either way: the lines cost no row, so a short pane cannot lose them
  expect(on.rows).toBe(off.rows)
  // but the picture differs where the lines are drawn
  let diff = 0
  const a = on.img.data
  const b = off.img.data
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++
  expect(diff).toBeGreaterThan(500)
  // squeezed hard, the picture still fits the pane
  expect(drawDeckImage(demoState(14), 14000, 50, 17, {}).rows).toBeLessThanOrEqual(17)
  applyOptions({})
})

test('the text version draws the trend as block characters, and respects the switch', async () => {
  applyOptions({ show_trends: true })
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const els = { Box: el('Box'), Text: el('Text') }
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const text = textRows(els, demoState(14), 14000).map(flat).join('\n')
  expect(/ctx [\u2581-\u2588]{6,}/.test(text)).toBe(true)
  applyOptions({ show_trends: false })
  expect(/ctx [\u2581-\u2588]{6,}/.test(textRows(els, demoState(14), 14000).map(flat).join('\n'))).toBe(false)
  applyOptions({})
  applyOptions({})
})

test('the demo plays two passes and ends, so a closed pane never leaves it running', async () => {
  resetDeck()
  const $ = fake$()
  await startDemo($)
  expect(demoActive(1000 + 30000)).toBe(true)
  expect(demoActive(1000 + 2 * 34000 + 5000)).toBe(false)
  // and a new demo can start again afterwards
  await startDemo($)
  expect(demoActive(1000 + 1000)).toBe(true)
})

test('a measure with no context still updates the limits, the cache and the cost', async () => {
  resetDeck()
  const $ = fake$()
  await onMeasure($, { rateLimits: [{ kind: 'five_hour', percentUsed: 33 }], cost: { usd: 2.5 }, promptCache: { isWarm: true, expiresAt: 61000, ttl: '5m' } })
  const v = snapshot(1000)
  expect(v.limits[0].pct).toBe(33)
  expect(v.cost).toBe(2.5)
  expect(v.cache.warm).toBe(true)
})

test('two parallel calls with no id are told apart, and one finishing takes only its own', async () => {
  resetDeck()
  const $ = fake$()
  await onToolStart($, { tool: 'Bash', command: 'sleep 1' })
  await onToolStart($, { tool: 'Read', file_path: '/a.md' })
  await onToolStart($, { tool: 'Bash', command: 'sleep 2' })
  expect(snapshot(2000).tools.running).toHaveLength(3)
  await onToolEnd($, { tool: 'Bash', command: 'sleep 1' }, { result: 'ok' })
  const names = snapshot(2000).tools.running.map((t: any) => t.name).sort()
  expect(names).toEqual(['Bash', 'Read'])
})

test('a turn that ends without a reason is called stopped, and does not stop the subagents', async () => {
  resetDeck()
  const $ = fake$()
  await onAgentSpawn($, { subagentType: 'general', description: 'x' }, { agentId: 'a1', model: 'claude-haiku-5-5' })
  await onTurnComplete($, { durationMs: 100 })
  const v = snapshot(2000)
  expect(v.main.task).toBe('stopped')
  expect(v.agents[0].status).toBe('running')
  await onTurnComplete($, { reason: 'aborted', durationMs: 100 })
  expect(snapshot(2000).agents[0].status).toBe('stopped')
})

test('a flag that takes a password is masked only for the tools that use it', async () => {
  expect(redact('docker run -u 1000:1000 img')).toBe('docker run -u 1000:1000 img')
  expect(redact('curl -u bob:pw123 https://x')).not.toContain('pw123')
  expect(redact('mariadb -uroot -psecret123 db')).not.toContain('secret123')
  expect(redact('mycli -h db -pS3cret')).not.toContain('S3cret')
})

test('a redirect that carries its own target does not swallow the next word', async () => {
  expect(bashNotes('cp a.md 2>&1 b.md')).toEqual([['a.md', 'read'], ['b.md', 'write']])
  expect(bashNotes('cp a.md b.md 2>&1')).toEqual([['a.md', 'read'], ['b.md', 'write']])
  expect(bashNotes('cat a.md > b.md')).toEqual([['a.md', 'read'], ['b.md', 'write']])
})

test('a cd or git -C in the command says which folder a relative file is in', async () => {
  expect(bashNotes('cd docs && cat guide.md')).toEqual([['guide.md', 'read', 'docs']])
  expect(bashNotes('cd docs && cd sub && cat x.md')).toEqual([['x.md', 'read', 'docs/sub']])
  expect(bashNotes('git -C repo add x.md')).toEqual([['x.md', 'read', 'repo']])
  expect(bashNotes('cd /abs && cat x.md')).toEqual([['x.md', 'read', '/abs']])
  expect(bashNotes('cd docs; cat /etc/a.md')).toEqual([['/etc/a.md', 'read']])
  expect(bashNotes('cat a.md')).toEqual([['a.md', 'read']])
})

test('a file read after a cd is listed under the folder the command moved to', { options: { renderer: 'text' } }, async ($, on) => {
  mock.clock(on)
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  on('tool.call', () => ({ result: 'ok' }))
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
  await $.tool.call({ tool: 'Bash', command: 'cd docs && cat guide.md' })
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  // /work/docs/guide.md, not /work/guide.md
  expect(await ui.find({ type: 'Text', text: /docs\/guide\.md/ })).toBeDefined()
  await ui.unmount()
})

test('lines changed are counted from the patch the tool reports, and from nothing else', async () => {
  const patch = [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 4, lines: [' keep', '-old a', '-old b', '+new a', '+new b', '+new c', ' keep'] }]
  expect(patchLines('Edit', { filePath: '/a.ts', structuredPatch: patch })).toEqual({ added: 3, removed: 2, file: '/a.ts' })
  // a new file with no patch: every line is an addition
  expect(patchLines('Write', { type: 'create', filePath: '/n.ts', content: 'a\nb\nc\n', structuredPatch: [] })).toEqual({ added: 3, removed: 0, file: '/n.ts' })
  // held back, other tools and junk count for nothing
  expect(patchLines('Edit', { staged: true, structuredPatch: patch })).toBe(null)
  expect(patchLines('MultiEdit', { structuredPatch: patch })).toBe(null)
  expect(patchLines('Edit', undefined)).toBe(null)
  expect(patchLines('Edit', { structuredPatch: 'nope' })).toEqual({ added: 0, removed: 0, file: null })
})

test('edits add to the session total and the turn, a failed or denied one adds nothing', async () => {
  resetDeck()
  const $ = fake$()
  await onTurnStart($, {})
  const out = (lines: string[]) => ({ result: { filePath: '/a.ts', structuredPatch: [{ lines }] } })
  await onToolStart($, { tool: 'Edit', tool_use_id: 'e1' })
  await onToolEnd($, { tool: 'Edit', tool_use_id: 'e1' }, out(['+x', '+y', '-z']))
  await onToolStart($, { tool: 'Edit', tool_use_id: 'e2' })
  await onToolEnd($, { tool: 'Edit', tool_use_id: 'e2' }, { ...out(['+nope']), isError: true })
  await onToolStart($, { tool: 'Edit', tool_use_id: 'e3' })
  await onToolEnd($, { tool: 'Edit', tool_use_id: 'e3' }, { deny: 'no' })
  const v = snapshot(2000)
  expect(v.changes).toEqual({ added: 2, removed: 1, files: 1 })
  expect(v.receipt.added).toBe(2)
  resetDeck()
  expect(snapshot(2000).changes).toBe(null)
})

test('only the model\'s own checks make a cell, and an ask is settled when the call finishes', async () => {
  resetDeck()
  const $ = fake$()
  await onToolCheck($, { tool: 'Bash', tool_use_id: 't1' }, { decision: 'allow' }, { plugin: 'engine', tier: 'core' })
  await onToolCheck($, { tool: 'Bash', tool_use_id: 't2' }, { decision: 'ask' }, { plugin: 'engine', tier: 'core' })
  await onToolCheck($, { tool: 'Bash', tool_use_id: 't3' }, { decision: 'deny' }, { plugin: 'engine', tier: 'core' })
  // a query with no call behind it, and a check some plugin raised, leave nothing
  await onToolCheck($, { tool: 'Read' }, { decision: 'allow' }, undefined)
  await onToolCheck($, { tool: 'Read', tool_use_id: 't4' }, { decision: 'allow' }, { plugin: 'some-mod', tier: 'user' })
  await onToolCheck($, { tool: 'Read', tool_use_id: 't5' }, undefined, undefined)
  let g = snapshot(2000).gate
  expect(g.cells.map((c: any) => c.status)).toEqual(['allowed', 'pending', 'denied'])
  await onToolStart($, { tool: 'Bash', tool_use_id: 't2' })
  await onToolEnd($, { tool: 'Bash', tool_use_id: 't2' }, { result: 'ok' })
  g = snapshot(2000).gate
  expect(g.cells.map((c: any) => c.status)).toEqual(['allowed', 'approved', 'denied'])
  expect(g.counts).toEqual({ allowed: 1, approved: 1, pending: 0, denied: 1 })
  // an ask the person refused
  await onToolCheck($, { tool: 'Bash', tool_use_id: 't6' }, { decision: 'ask' }, { plugin: 'engine', tier: 'core' })
  await onToolEnd($, { tool: 'Bash', tool_use_id: 't6' }, { deny: 'refused' })
  expect(snapshot(2000).gate.counts.denied).toBe(2)
})

test('the permission strip keeps the last 60 checks', async () => {
  resetDeck()
  const $ = fake$()
  for (let i = 0; i < 80; i++) await onToolCheck($, { tool: 'Read', tool_use_id: 'c' + i }, { decision: 'allow' }, undefined)
  expect(snapshot(2000).gate.cells.length).toBeLessThanOrEqual(40)
})

test('the turn is live while it runs, a receipt once it ends, and its cost is what the session rose by', async () => {
  resetDeck()
  const $ = fake$()
  await onMeasure($, measure(10, [], { cost: { usd: 1.0 } }))
  await onTurnStart($, {})
  $.tick(5000)
  const live = snapshot(6000).receipt
  expect(live.live).toBe(true)
  expect(live.durationMs).toBe(5000)
  await onTurnComplete($, { reason: 'answer', durationMs: 42000 })
  // the cost figure arrives after the turn is complete
  await onMeasure($, measure(12, [], { cost: { usd: 1.31 } }))
  const done = snapshot(60000).receipt
  expect(done.live).toBe(false)
  expect(done.durationMs).toBe(42000)
  expect(Math.round(done.cost * 100)).toBe(31)
  // the next turn starts afresh, and with no cost ledger there is no cost at all
  resetDeck()
  await onTurnStart($, {})
  expect(snapshot(2000).receipt.cost).toBe(null)
  resetDeck()
  expect(snapshot(2000).receipt).toBe(null)
})

test('the turn row says what happened, drops the session total first, and each part has a switch', async () => {
  applyOptions({})
  const r = { live: false, durationMs: 42000, calls: 12, edits: 3, errors: 1, spawns: 1, added: 45, removed: 12, denied: 2, cost: 0.31 }
  const p = turnPieces(r, { added: 120, removed: 34, files: 4 })
  const main = p.main.map((x: any) => x[0]).join('')
  expect(main).toBe('42s 12 tools · 3 edits +45 -12 · 1 err · 2 denied · 1 agent · ~$0.31')
  expect(p.total.map((x: any) => x[0]).join('')).toBe('all +120 -34 4 files')
  applyOptions({ show_changes: false })
  expect(turnPieces(r, { added: 1, removed: 1, files: 1 }).total).toBe(null)
  applyOptions({})
  // (without the demo's command list: the scripts tile would take up the spare height of so tall a pane)
  const row = (o: any) => drawDeckImage({ ...demoState(14), cmdLog: undefined }, 14000, 50, 140, o).rows
  const all = row({})
  applyOptions({ show_receipt: false })
  const noReceipt = row({})
  applyOptions({ show_gate: false })
  const noGate = row({})
  applyOptions({})
  // each switch takes away its own row (applyOptions resets what it is not given)
  expect(all).toBeGreaterThan(noReceipt)
  expect(all).toBeGreaterThan(noGate)
})

test('the text version shows the turn and the permission strip, and the band shows lines changed', async () => {
  applyOptions({})
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const els = { Box: el('Box'), Text: el('Text') }
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const text = textRows(els, demoState(14), 14000).map(flat).join('\n')
  expect(text).toMatch(/turn 13s/)
  expect(text).toMatch(/gate .*allowed \d+/)
  const band = bandPieces({ ...demoState(14), tools: null }).map((x: any) => x[0]).join('')
  expect(band).toMatch(/\+42 -7/)
  applyOptions({ show_changes: false })
  expect(bandPieces(demoState(14)).map((x: any) => x[0]).join('')).not.toMatch(/\+42 -7/)
  applyOptions({})
})

test('a tool.check seen by the mod is passed on unchanged, and a query leaves no cell', async ($, on) => {
  mock.clock(on)
  on('tool.check', () => ({ decision: 'ask', reason: 'engine says ask' }))
  const verdict = await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })
  expect(verdict.decision).toBe('ask')
  expect(verdict.reason).toBe('engine says ask')
  expect(snapshot(2000).gate).toBe(null)
})

test('review fixes: total label in ASCII, cost baseline, narrow strip, here-strings, long tokens only', async () => {
  const p = turnPieces({ live: false, durationMs: 1000, calls: 1, edits: 0, errors: 0, spawns: 0, added: 0, removed: 0, denied: 0, cost: null }, { added: 5, removed: 1, files: 1 })
  expect(p.total.map((x: any) => x[0]).join('')).toBe('all +5 -1 1 file')
  resetDeck()
  const $ = fake$()
  await onTurnStart($, {})
  await onMeasure($, measure(5, [], { cost: { usd: 2 } }))
  await onMeasure($, measure(6, [], { cost: { usd: 2.4 } }))
  expect(Math.round(snapshot(2000).receipt.cost * 100)).toBe(40)
  // the strip in a pane too narrow for any cell draws without throwing
  expect(() => drawDeckImage(demoState(14), 14000, 22, 60, {})).not.toThrow()
  expect(bashNotes('cat <<< foo\ncat notes.md\nfoo')).toEqual([['notes.md', 'read']])
  expect(redact('Basic settings page')).toBe('Basic settings page')
  expect(redact('Authorization: Basic dXNlcjpwYXNzd29yZDEyMzQ1')).not.toContain('dXNlcj')
})

test('the HUD is three cards, and a short pane gives up setup first, then the small rows, never the usage bars', async () => {
  applyOptions({})
  const v = demoState(14)
  const groups = ['usage', 'activity', 'setup']
  const names = (budget: number) => hudPlan(v, 14000, 468, groups, budget).map((c: any) => c.group + ':' + c.rows.length)
  const roomy = hudPlan(v, 14000, 468, groups, 40)
  expect(roomy.map((c: any) => c.group)).toEqual(groups)
  // every row sits in the card for its subject
  expect(roomy[0].rows.every((r: any) => r.g === 'usage')).toBe(true)
  // squeezed: setup is gone before the turn row or the usage bars lose anything
  // (the window row is kept like the bars, so below about 12 rows only the usage card is left)
  const tight = hudPlan(v, 14000, 468, groups, 13)
  expect(tight.map((c: any) => c.group)).not.toContain('setup')
  expect(tight.find((c: any) => c.group === 'usage').rows.length).toBeGreaterThanOrEqual(3)
  expect(tight.find((c: any) => c.group === 'activity').rows.some((r: any) => r.p === 1)).toBe(true)
  expect(names(1).length).toBeGreaterThan(0)
})

test('the demo tells one story: the turn runs, edits land with the log, the receipt settles at the end', async () => {
  expect(demoState(0.5).receipt).toBe(null)
  expect(demoState(0.5).gate).toBe(null)
  const mid = demoState(11.6)
  expect(mid.receipt.live).toBe(true)
  expect(mid.receipt.errors).toBe(1)
  expect(mid.receipt.added).toBe(42) // the +42 -7 edit the log shows at 9s
  expect(mid.gate.counts.denied).toBe(1)
  const end = demoState(30)
  expect(end.receipt.live).toBe(false)
  expect(end.receipt.durationMs).toBe(27000)
  expect(end.receipt.added).toBe(51) // plus the +9 at 18s
  expect(end.receipt.removed).toBe(10)
  expect(end.changes).toEqual({ added: 51, removed: 10, files: 2 }) // the two files on the changes card
  expect(end.gate.cells.length).toBeLessThanOrEqual(40)
  // the receipt stays put once the run is over
  expect(demoState(33).receipt.durationMs).toBe(27000)
})

test('the cost is always an estimate: shown with a ~, and hidden by its switch', async () => {
  applyOptions({})
  expect(money(54.664)).toBe('~$54.66')
  expect(money(undefined)).toBe('~$0.00')
  const r = { live: false, durationMs: 1000, calls: 1, edits: 0, errors: 0, spawns: 0, added: 0, removed: 0, denied: 0, cost: 0.31 }
  expect(turnPieces(r, null).main.map((x: any) => x[0]).join('')).toContain('~$0.31')
  applyOptions({ show_cost: false })
  expect(turnPieces(r, null).main.map((x: any) => x[0]).join('')).not.toContain('$')
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  expect(textRows({ Box: el('Box'), Text: el('Text') }, demoState(14), 14000).map(flat).join('\n')).not.toContain('$')
  applyOptions({})
  expect(textRows({ Box: el('Box'), Text: el('Text') }, demoState(14), 14000).map(flat).join('\n')).toContain('~$')
})

const crumbs = (rows: any[]) => ({ context: { window: 200000, percent: 20, tokens: 40000, breakdown: { categories: rows, rawMaxTokens: 200000, maxTokens: 200000 } } })

test('the context breakdown groups the engine\'s rows, leaves out what is not loaded, and asks for the local estimate', async () => {
  resetDeck()
  let asked: any = null
  const $ = fake$({
    session: {
      usage: async (args: any) => {
        asked = args
        return crumbs([
          { id: 'system_prompt', name: 'System prompt', tokens: 3000, kind: 'used', isDeferred: false },
          { id: 'system_tools', name: 'System tools', tokens: 11000, kind: 'used', isDeferred: false },
          { id: 'mcp_tools', name: 'MCP tools', tokens: 9000, kind: 'used', isDeferred: false },
          { id: 'mcp_tools_deferred', name: 'MCP tools (deferred)', tokens: 50000, kind: 'deferred', isDeferred: true },
          { id: 'memory_files', name: 'Memory files', tokens: 6000, kind: 'used', isDeferred: false },
          { id: 'messages', name: 'Messages', tokens: 12000, kind: 'used', isDeferred: false },
          { id: 'free_space', name: 'Free space', tokens: 120000, kind: 'free', isDeferred: false },
          { id: 'autocompact_buffer', name: 'Autocompact buffer', tokens: 33000, kind: 'buffer', isDeferred: false },
          { name: 'Something new', tokens: 1000, kind: 'used', isDeferred: false },
        ])
      },
    },
  })
  await refreshBreakdown($, 1000)
  // "full" would count through the token API, a request of its own: never asked for
  expect(asked).toEqual({ breakdown: 'summary' })
  const b = snapshot(2000).breakdown
  expect(b.segs.map((s: any) => s.id)).toEqual(['system', 'mcp', 'memory', 'messages', 'buffer'])
  const by = (id: string) => b.segs.find((s: any) => s.id === id)
  expect(by('system').tokens).toBe(15000) // the row this build does not know lands here too
  expect(by('mcp').tokens).toBe(9000) // the deferred 50k is not in the window
  expect(by('buffer').tokens).toBe(33000)
  expect(Math.round(by('messages').frac * 1000)).toBe(60) // 12k of 200k
})

test('the breakdown is read at most every 20 seconds, keeps the last reading on failure, and has a switch', async () => {
  applyOptions({})
  resetDeck()
  let calls = 0
  let fail = false
  const $ = fake$({
    session: {
      usage: async () => {
        calls++
        if (fail) throw new Error('gone')
        return crumbs([{ id: 'messages', name: 'Messages', tokens: 5000, kind: 'used', isDeferred: false }])
      },
    },
  })
  await refreshBreakdown($, 1000)
  await refreshBreakdown($, 5000)
  expect(calls).toBe(1)
  fail = true
  await refreshBreakdown($, 30000)
  expect(calls).toBe(2)
  expect(snapshot(31000).breakdown.segs[0].tokens).toBe(5000) // the last reading stays
  applyOptions({ show_breakdown: false })
  resetDeck()
  await refreshBreakdown($, 100000)
  expect(calls).toBe(2) // switched off: nothing asked
  expect(snapshot(100000).breakdown).toBe(null)
  applyOptions({})
  // nothing from an engine that sends no breakdown
  resetDeck()
  const $2 = fake$({ session: { usage: async () => ({ context: { window: 1, percent: 1 } }) } })
  await refreshBreakdown($2, 1000)
  expect(snapshot(1000).breakdown).toBe(null)
})

test('the window bar is drawn, switchable, and the text version names the groups', async () => {
  applyOptions({})
  // (the picture's own scripts card is left out here: the demo's lists would fill the spare height on one side only)
  const bare = { ...demoState(14), cmdLog: undefined }
  const on = drawDeckImage(bare, 14000, 64, 140, {})
  applyOptions({ show_breakdown: false })
  const off = drawDeckImage(bare, 14000, 64, 140, {})
  applyOptions({})
  expect(on.rows).toBeGreaterThan(off.rows)
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const text = textRows({ Box: el('Box'), Text: el('Text') }, demoState(14), 14000).map(flat).join('\n')
  expect(text).toMatch(/window .*messages \d+k/)
})

test('only a compaction that really ran is counted: not a precompute, a skip or a subagent\'s own', async () => {
  resetDeck()
  const $ = fake$()
  const ran = { messages: [], tokensBefore: 160000, tokensAfter: 34000 }
  await onCompact($, { trigger: 'precompute', messages: [] }, ran) // computed ahead, installs nothing
  await onCompact($, { trigger: 'auto', messages: [] }, { skip: 'vetoed' })
  await onCompact($, { trigger: 'auto', agentId: 'a1', messages: [] }, ran)
  await onCompact($, { trigger: 'auto', messages: [] }, undefined)
  expect(snapshot(2000).compact).toBe(null)
  await onCompact($, { trigger: 'auto', messages: [] }, ran)
  $.tick(5 * 60000)
  await onCompact($, { trigger: 'manual', messages: [] }, { messages: [] })
  const c = snapshot(1000 + 5 * 60000 + 100).compact
  expect(c.count).toBe(2)
  expect(c.trigger).toBe('manual')
  resetDeck()
  expect(snapshot(2000).compact).toBe(null)
})

test('a compaction shows as a tick on the context line, where it fell', async () => {
  resetDeck()
  const $ = fake$()
  // ten minutes of readings, a compaction at the halfway point
  for (let i = 0; i <= 30; i++) {
    await onMeasure($, measure(i < 15 ? 20 + i * 3 : 15 + (i - 15) * 2))
    if (i === 15) await onCompact($, { trigger: 'auto', messages: [] }, { messages: [] })
    $.tick(20000)
  }
  const ctx = snapshot(1000 + 31 * 20000).trends.find((t: any) => t.label === 'ctx')
  expect(ctx.marks).toHaveLength(1)
  expect(ctx.marks[0]).toBeGreaterThan(0.4)
  expect(ctx.marks[0]).toBeLessThan(0.6)
})

test('the window row names the compaction and keeps the in-use groups ahead of the reserved buffer', async () => {
  applyOptions({})
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const text = textRows({ Box: el('Box'), Text: el('Text') }, demoState(20), 20000).map(flat).join('\n')
  expect(text).toContain('compacted ×1')
  expect(() => drawDeckImage(demoState(20), 20000, 64, 60, {})).not.toThrow()
  expect(demoState(5).compact).toBe(null)
})

// ---------------------------------------------------------------------------------------------
// Visual regression: a fingerprint of the pixels of each fixed scene. When a design change is meant,
// run tools/golden.sh to take the new fingerprints, and look at the pictures before committing them.
// A failure here means the picture changed, and says which scene; it does not say how.
const GOLDEN: Record<string, string> = {
  // GOLDEN-START
  'dark-64x44-run': 'a4f4fbc1:640x968',
  'dark-64x44-end': '99273c03:640x968',
  'light-64x40-run': '69d48ec5:640x836',
  'dark-50x26-narrow': '0441f2aa:500x572',
  'dark-64x40-empty': 'd05a2ac3:640x814',
  'solid-64x30-run': '21d56025:640x660',
  // GOLDEN-END
}

function fingerprint(data: Uint8Array) {
  let h = 0x811c9dc5
  for (let i = 0; i < data.length; i++) {
    h ^= data[i]
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

const SCENES: Record<string, () => any> = {
  'dark-64x44-run': () => (applyOptions({ theme: 'dark' }), drawDeckImage(demoState(14), 14000, 64, 44, {})),
  'dark-64x44-end': () => (applyOptions({ theme: 'dark' }), drawDeckImage(demoState(30), 30000, 64, 44, {})),
  'light-64x40-run': () => (applyOptions({ theme: 'light' }), drawDeckImage(demoState(20), 20000, 64, 40, {})),
  'dark-50x26-narrow': () => (applyOptions({ theme: 'dark' }), drawDeckImage(demoState(14), 14000, 50, 26, {})),
  'dark-64x40-empty': () => (applyOptions({ theme: 'dark' }), drawDeckImage(emptyView(14000), 14000, 64, 40, {})),
  'solid-64x30-run': () => (applyOptions({ theme: 'dark', background: 'solid' }), drawDeckImage(demoState(14), 14000, 64, 30, {})),
}

test('visual regression: each fixed scene draws the same pixels as before', async () => {
  const changed: string[] = []
  for (const [name, draw] of Object.entries(SCENES)) {
    const { img } = draw()
    const print = fingerprint(img.data) + ':' + img.w + 'x' + img.h
    if (GOLDEN[name] !== print) changed.push('GOLDEN ' + name + " '" + print + "'")
  }
  applyOptions({})
  expect(changed).toEqual([])
})

test('the scenes are deterministic: drawing twice gives the same pixels', async () => {
  for (const [name, draw] of Object.entries(SCENES)) {
    expect(fingerprint(draw().img.data), name).toBe(fingerprint(draw().img.data))
  }
  applyOptions({})
})

test('every palette reads: each text colour reaches 4.5:1 on the card as it is actually drawn (HIG, text up to 17 pt)', async () => {
  const keys = Object.keys(PALETTES.dark)
  expect(Object.keys(PALETTES)).toEqual(['dark', 'light', 'tokyo-night', 'catppuccin-mocha', 'gruvbox-dark', 'nord', 'dracula', 'catppuccin-latte', 'solarized-light'])
  expect(MIN_TEXT_CONTRAST).toBe(4.5)
  for (const [name, p] of Object.entries(PALETTES) as [string, any][]) {
    expect(Object.keys(p).sort(), name).toEqual([...keys].sort())
    // the card is the panel at 55% over the terminal's background; a solid background makes it the opaque panel
    for (const role of TEXT_COLOURS) {
      expect(contrastRatio(p[role], behindCard(p)), name + ' ' + role + ' on the translucent card').toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p[role], p.panel), name + ' ' + role + ' on the solid card').toBeGreaterThanOrEqual(4.5)
    }
  }
})

test('permission checks differ by shape as well as colour (HIG: convey information with more than colour alone)', async () => {
  const masks: Record<string, string> = {}
  for (const kind of ['allowed', 'approved', 'pending', 'denied']) {
    const img = { w: 9, h: 12, data: new Uint8Array(9 * 12 * 4) }
    gateShape(img, kind, 0, 0, 9, 12, 1)
    // the shape alone: which pixels are drawn, and how strongly, ignoring the colour
    masks[kind] = Array.from({ length: 9 * 12 }, (_, i) => Math.round(img.data[i * 4 + 3] / 32)).join(',')
  }
  const kinds = Object.keys(masks)
  for (let i = 0; i < kinds.length; i++) for (let j = i + 1; j < kinds.length; j++) expect(masks[kinds[i]], kinds[i] + ' vs ' + kinds[j]).not.toBe(masks[kinds[j]])
  // and the text version has a glyph for each
  applyOptions({})
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const gateLine = textRows({ Box: el('Box'), Text: el('Text') }, demoState(22), 22000).map(flat).find((l: string) => l.startsWith('gate '))!
  for (const glyph of ['\u25aa', '\u25c6', '\u2717']) expect(gateLine).toContain(glyph)
})

test('one inset: a card has the same space above its first row as below its last, and heights come from the content', async () => {
  expect(INSET_X).toBe(16)
  expect(INSET_Y).toBe(12)
  expect(H_ROWS3).toBe(3 * CH + 2 * INSET_Y) // three rows, the same inset above and below
  expect(H_AGENT).toBe(3 * CH + (CH - 4) + 2 * INSET_Y) // three rows and a row of chips
})

test('a theme is picked by name, auto follows Claude Code, and anything else falls back to auto', async () => {
  expect(pickTheme('nord', 'light')).toBe('nord')
  expect(pickTheme('auto', 'light-daltonized')).toBe('light')
  expect(pickTheme('auto', 'dark')).toBe('dark')
  expect(pickTheme('nope', 'light')).toBe('light')
  for (const odd of ['__proto__', 'constructor', 'toString', undefined, 7, null]) expect(pickTheme(odd as any, 'dark')).toBe('dark')
  applyOptions({ theme: 'dracula' })
  expect(settings.theme).toBe('dracula')
  expect(COLORS.text).toBe(PALETTES.dracula.text)
  applyOptions({ theme: 'dracula', color_main: '#112233' })
  expect(COLORS.orange).toBe(0x112233) // a colour override still wins over the preset
  applyOptions({})
  expect(settings.theme).toBe('dark')
})

test('masking a long unbroken run takes linear time, and the secret next to it is still masked', async () => {
  const t0 = Date.now()
  redact('a'.repeat(200000))
  redact('-'.repeat(200000))
  redact('x'.repeat(100000) + ' API_TOKEN=abc123')
  // it was seconds, growing with the square of the length; linear it is a few milliseconds
  expect(Date.now() - t0).toBeLessThan(1500)
  expect(redact('x'.repeat(100) + ' API_TOKEN=abc123 --password hunter2')).not.toMatch(/abc123|hunter2/)
  expect(redact('MY_SERVICE_API_KEY=zzz')).toBe('MY_SERVICE_API_KEY=***')
})

test('the shell parser keeps a subshell\'s cd inside it, joins git -C to a cd, and ignores URLs', async () => {
  expect(bashNotes('(cd /a && cat x.md); cat y.md')).toEqual([['x.md', 'read', '/a'], ['y.md', 'read']])
  expect(bashNotes('cd /a && (cd b && cat k.md); cat z.md')).toEqual([['k.md', 'read', '/a/b'], ['z.md', 'read', '/a']])
  expect(bashNotes('cd /a && git -C sub add x.md')).toEqual([['x.md', 'read', '/a/sub']])
  expect(bashNotes('git -C /abs add x.md')).toEqual([['x.md', 'read', '/abs']])
  // a URL names no local file; what curl and wget save is a save
  expect(bashNotes('curl https://x/readme.md -o out.md')).toEqual([['out.md', 'write']])
  expect(bashNotes('wget -O out.md https://x/a.md')).toEqual([['out.md', 'write']])
  expect(bashNotes('curl https://x/readme.md')).toEqual([])
  // sudo -u root runs the command after root
  expect(bashNotes('sudo -u root tee x.md')).toEqual([['x.md', 'write']])
  expect(bashNotes('env -u FOO cat a.md')).toEqual([['a.md', 'read']])
})

test('a permission ask that never ran is settled when the turn ends, and an unknown decision is not guessed at', async () => {
  resetDeck()
  const $ = fake$()
  await onTurnStart($, {})
  await onToolCheck($, { tool: 'Bash', tool_use_id: 'q1' }, { decision: 'ask' }, { plugin: 'engine', tier: 'core' })
  await onToolCheck($, { tool: 'Bash', tool_use_id: 'q2' }, { decision: 'maybe' }, { plugin: 'engine', tier: 'core' })
  expect(snapshot(2000).gate.counts.pending).toBe(1)
  expect(snapshot(2000).gate.cells).toHaveLength(1) // the unknown decision left no cell
  await onTurnComplete($, { reason: 'aborted', durationMs: 1000 })
  const g = snapshot(3000)
  expect(g.gate.counts.pending).toBe(0)
  expect(g.gate.counts.denied).toBe(1)
  expect(g.receipt.denied).toBe(1)
})

test('in text mode the window bar never passes its width, however many groups there are', async () => {
  applyOptions({})
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const v = demoState(14)
  const mk = (id: string, frac: number) => ({ id, tokens: Math.round(frac * 200000), frac })
  v.breakdown = { max: 200000, segs: [mk('system', 0.01), mk('mcp', 0.01), mk('memory', 0.01), mk('messages', 0.45), mk('buffer', 0.16)] }
  const line = textRows({ Box: el('Box'), Text: el('Text') }, v, 14000).map(flat).find((l: string) => l.startsWith('window '))
  expect((line!.match(/\u2588/g) || []).length).toBeLessThanOrEqual(24)
})

test('the window row stays put at every pane height, whether or not a tool is running', async () => {
  applyOptions({})
  for (let budget = 6; budget <= 20; budget++) {
    const seen = [false, true].map((running) => {
      const v = demoState(14)
      v.tools.running = running ? [{ name: 'Edit', detail: 'a.ts' }] : []
      const plan = hudPlan(v, 14000, 468, ['usage', 'activity', 'setup'], budget)
      // the context bar, what fills it, and the two limit windows: four rows at any height
      return plan.some((c: any) => c.group === 'usage' && c.rows.length === 4)
    })
    expect(seen, 'budget ' + budget).toEqual([true, true])
  }
})

// ---------------------------------------------------------------------------------------------
// Background shells and the permission mode, read from the transcript
const J = (o: any) => JSON.stringify(o)
const launchLines = (id: string, path: string, cmd: string, tid = 'tu-' + id) => [
  J({ type: 'assistant', timestamp: '2026-12-04T10:00:00Z', message: { content: [{ type: 'tool_use', id: tid, name: 'Bash', input: { command: cmd, run_in_background: true } }] } }),
  J({ type: 'user', timestamp: '2026-12-04T10:00:01Z', toolUseResult: { backgroundTaskId: id, backgroundOutputPath: path }, message: { content: [{ type: 'tool_result', tool_use_id: tid, content: 'Command running in background with ID: ' + id + '. Output is being written to: ' + path + '.' }] } }),
]
const noticeText = (id: string, status: string, summary: string) => '<task-notification><task-id>' + id + '</task-id><status>' + status + '</status><summary>' + summary + '</summary></task-notification>'

test('the transcript parser finds launches, the three kinds of end notice, and the last permission mode', async () => {
  const text = [
    ...launchLines('b1', '/tmp/t/b1.output', 'npm run dev'),
    ...launchLines('b2', '/tmp/t/b2.output', 'npm test'),
    J({ type: 'queue-operation', operation: 'enqueue', content: noticeText('b2', 'completed', 'Background command "npm test" completed (exit code 0)') }),
    J({ type: 'permission-mode', permissionMode: 'plan' }),
    J({ type: 'permission-mode', permissionMode: 'auto' }),
    J({ type: 'attachment', attachment: { type: 'queued_command', prompt: noticeText('b3', 'completed', 'Background command "x" completed (exit code 2)') } }),
    J({ type: 'user', origin: { kind: 'task-notification' }, message: { content: noticeText('b4', 'killed', 'stopped') } }),
    'not json at all',
    '{"broken": ',
  ].join('\n')
  const r = parseTranscript(text, false)
  expect(r.launches.map((l: any) => [l.id, l.path, l.command])).toEqual([['b1', '/tmp/t/b1.output', 'npm run dev'], ['b2', '/tmp/t/b2.output', 'npm test']])
  expect(r.launches[0].at).toBe(Date.parse('2026-12-04T10:00:01Z'))
  expect(r.notices.get('b2')).toEqual({ status: 'done', exit: 0 })
  expect(r.notices.get('b3')).toEqual({ status: 'failed', exit: 2 }) // completed, but a non-zero exit
  expect(r.notices.get('b4')).toEqual({ status: 'stopped', exit: null })
  expect(r.notices.has('b1')).toBe(false)
  expect(r.mode).toBe('auto') // the last one wins
  // a chunk that starts mid-file: its first line may be cut and is skipped
  expect(parseTranscript('{"type":"permission-mode","permissionMode":"plan"}\n' + J({ type: 'permission-mode', permissionMode: 'auto' }), true).mode).toBe('auto')
  expect(parseTranscript('', false)).toEqual({ notices: new Map(), launches: [], mode: null })
  expect(parseTranscript(undefined as any, false).launches).toEqual([])
  // a launch with only the text of the result
  const onlyText = [call('x', 'Bash', { command: 'make' }), J({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: [{ type: 'text', text: 'Command running in background with ID: zz9. Output is being written to: /tmp/o/zz9.output. You will be notified' }] }] } })].join('\n')
  expect(parseTranscript(onlyText, false).launches[0]).toMatchObject({ id: 'zz9', path: '/tmp/o/zz9.output' })
})

test('a status this build does not know is an ended shell with no exit code claimed', async () => {
  expect(shellStatus('completed', 'x (exit code 0)')).toEqual({ status: 'done', exit: 0 })
  expect(shellStatus('stopped', '')).toEqual({ status: 'stopped', exit: null })
  expect(shellStatus('mystery', '')).toEqual({ status: 'ended', exit: null })
  expect(shellStatus(undefined, undefined)).toEqual({ status: 'ended', exit: null })
})

test('output lines lose colour codes, blanks and length', async () => {
  expect(stripAnsi('\u001b[32mok\u001b[0m \u001b[1;31mfail\u001b[0m\r')).toBe('ok fail')
  expect(tailLines('a\n\n  \nb\u001b[2K\nc', 2, 10)).toEqual(['b', 'c'])
  expect(tailLines('x'.repeat(50), 1, 10)).toEqual(['xxxxxxxxx…'])
  expect(tailLines('', 3, 10)).toEqual([])
})

const NOW = 100 * 60000
const rowsOf = (v: any) => shellsTree((p: any) => p, (p: any) => p, (p: any) => p, v).length
const shellFake = (files: Record<string, { size: number; mtimeMs: number; text: string }>, transcript: string) =>
  fake$({
    clock: { now: async () => NOW, every: () => ({ cancel() {} }), after: () => ({ cancel() {} }) },
    session: { info: async () => ({ transcriptPath: '/t.jsonl' }) },
    fs: {
      stat: async (p: string) => {
        if (p === '/t.jsonl') return { size: transcript.length, mtimeMs: NOW }
        if (!files[p]) throw new Error('ENOENT')
        return files[p]
      },
      read: async (p: string, o: any) => {
        if (p === '/t.jsonl') return transcript.slice(o.offset, o.offset + o.length)
        if (!files[p]) throw new Error('denied')
        return files[p].text.slice(o.offset, o.offset + o.length)
      },
    },
  })

test('after a reload only the shells that are still writing are taken on; a stale or missing one is not', async () => {
  resetDeck()
  const transcript = [
    ...launchLines('live', '/tmp/t/live.output', 'npm run dev'),
    ...launchLines('old', '/tmp/t/old.output', 'sleep 9999'), // no end notice, but its output stopped long ago
    ...launchLines('gone', '/tmp/t/gone.output', 'make'), // no end notice and no output file
    ...launchLines('fin', '/tmp/t/fin.output', 'npm test'),
    J({ type: 'queue-operation', operation: 'enqueue', content: noticeText('fin', 'completed', 'completed (exit code 0)') }),
    J({ type: 'permission-mode', permissionMode: 'auto' }),
  ].join('\n')
  const $ = shellFake({ '/tmp/t/live.output': { size: 5, mtimeMs: NOW - 60000, text: 'hello' }, '/tmp/t/old.output': { size: 5, mtimeMs: NOW - 40 * 60000, text: 'stale' }, '/tmp/t/fin.output': { size: 2, mtimeMs: NOW, text: 'ok' } }, transcript)
  await refreshTranscript($)
  const v = snapshot(NOW)
  expect(v.shells.items.map((i: any) => [i.id, i.status])).toEqual([['live', 'running']])
  expect(v.shells.running).toBe(1)
  expect(v.mode).toBe('auto')
})

test('a shell this mod saw start ends on its notice, goes quiet when its output stops, and stops on TaskStop', async () => {
  resetDeck()
  const files: any = { '/tmp/t/a.output': { size: 3, mtimeMs: NOW - 60000, text: 'abc' }, '/tmp/t/b.output': { size: 3, mtimeMs: NOW - 30 * 60000, text: 'abc' } }
  let transcript = ''
  const $ = shellFake(files, transcript)
  const result = (id: string) => ({ result: { backgroundTaskId: id, backgroundOutputPath: '/tmp/t/' + id + '.output' } })
  await onToolStart($, { tool: 'Bash', command: 'one', tool_use_id: 'u1' })
  await onToolEnd($, { tool: 'Bash', command: 'one', tool_use_id: 'u1' }, result('a'))
  await onToolStart($, { tool: 'Bash', command: 'two', tool_use_id: 'u2' })
  await onToolEnd($, { tool: 'Bash', command: 'two', tool_use_id: 'u2' }, result('b'))
  await onToolStart($, { tool: 'Bash', command: 'three', tool_use_id: 'u3' })
  await onToolEnd($, { tool: 'Bash', command: 'three', tool_use_id: 'u3' }, result('c'))
  expect(snapshot(NOW).shells.running).toBe(3)
  // b's output has not moved for 30 minutes: quiet, and not counted as running; a is fine; c has no file
  await refreshTranscript($)
  let by = Object.fromEntries(snapshot(NOW).shells.items.map((i: any) => [i.id, i.status]))
  expect(by.a).toBe('running')
  expect(by.b).toBe('quiet')
  expect(snapshot(NOW).shells.running).toBeLessThan(3)
  // a's notice arrives in the transcript
  transcript = J({ type: 'queue-operation', operation: 'enqueue', content: noticeText('a', 'completed', 'completed (exit code 1)') })
  const $2 = shellFake(files, transcript)
  await refreshTranscript($2)
  by = Object.fromEntries(snapshot(NOW).shells.items.map((i: any) => [i.id, i.status + ':' + i.exit]))
  expect(by.a).toBe('failed:1')
  // TaskStop ends b by hand
  await onToolStart($, { tool: 'TaskStop', task_id: 'b', tool_use_id: 'u4' })
  await onToolEnd($, { tool: 'TaskStop', task_id: 'b', tool_use_id: 'u4' }, { result: { message: 'ok' } })
  expect(snapshot(NOW).shells.items.find((i: any) => i.id === 'b').status).toBe('stopped')
  // a TaskStop that failed ends nothing
  await onToolEnd($, { tool: 'TaskStop', task_id: 'c', tool_use_id: 'u5' }, { result: undefined, isError: true })
  expect(snapshot(NOW).shells.items.find((i: any) => i.id === 'c').status).not.toBe('stopped')
})

test('an opened shell shows the end of its output with keys and colour codes removed, and is refused quietly', async () => {
  resetDeck()
  const text = 'start\n\u001b[32mbuilt\u001b[0m\nAPI_TOKEN=abc123secret\nlast line'
  const $ = shellFake({ '/tmp/t/a.output': { size: text.length, mtimeMs: NOW, text } }, '')
  await onToolEnd($, { tool: 'Bash', command: 'build', tool_use_id: 'u1' }, { result: { backgroundTaskId: 'a', backgroundOutputPath: '/tmp/t/a.output' } })
  await toggleShell($, 'a')
  const open = snapshot(NOW).shells.items[0]
  expect(open.open).toBe(true)
  expect(open.tail).toEqual(['start', 'built', 'API_TOKEN=***', 'last line'])
  expect(rowsOf(snapshot(NOW))).toBe(1 + 6) // its line, and always six rows for the output
  await toggleShell($, 'a')
  expect(rowsOf(snapshot(NOW))).toBe(1)
  // a file this mod may not read: the line stays, with the reason
  resetDeck()
  const $2 = shellFake({}, '')
  await onToolEnd($2, { tool: 'Bash', command: 'build', tool_use_id: 'u1' }, { result: { backgroundTaskId: 'z', backgroundOutputPath: '/private/tmp/z.output' } })
  await toggleShell($2, 'z')
  expect(snapshot(NOW).shells.items[0].tailNote).toBe('output not readable')
})

test('a shell line is a button in the pane: pressing it opens the output, pressing again folds it', { options: { renderer: 'text' } }, async ($, on) => {
  mock.clock(on)
  resetDeck()
  on('tool.call', () => ({ result: { stdout: '', backgroundTaskId: 'bg1', backgroundOutputPath: '/tmp/t/bg1.output' } }))
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', tool_use_id: 'u1' })
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  expect(await ui.find({ key: 'dashlight-shell:bg1' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /npm run dev/ })).toBeDefined()
  await ui.press({ key: 'dashlight-shell:bg1' })
  // the test environment has no file system, so the open line says why there is nothing to show
  expect(await ui.find({ type: 'Text', text: /output not readable/ })).toBeDefined()
  await ui.press({ key: 'dashlight-shell:bg1' })
  expect(await ui.find({ type: 'Text', text: /output not readable/ })).toBeUndefined()
  await ui.unmount()
})

test('the band offers a shell button while one runs, and pressing it opens the dashboard', async ($, on) => {
  mock.clock(on)
  resetDeck()
  const opened: any[] = []
  on('ui.open', ($: any, e: any) => {
    opened.push(e)
    return { value: { isPlaced: true } }
  })
  on('tool.call', () => ({ result: { stdout: '', backgroundTaskId: 'bg1', backgroundOutputPath: '/tmp/t/bg1.output' } }))
  const ui0 = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui0.find({ key: 'dashlight-shells-band' })).toBeUndefined() // no shell: no button
  await ui0.unmount()
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', tool_use_id: 'u1' })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'dashlight-shells-band' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /shell ×1/ })).toBeDefined()
  await ui.press({ key: 'dashlight-shells-band' })
  expect(opened.length).toBe(1)
  expect(opened[0].id).toBe('deck')
  await ui.unmount()
})

test('shells and the permission mode each have a switch', async () => {
  resetDeck()
  await onToolEnd(fake$(), { tool: 'Bash', command: 'npm run dev', tool_use_id: 'u1' }, { result: { backgroundTaskId: 'bg1', backgroundOutputPath: '/tmp/t/bg1.output' } })
  applyOptions({ show_shells: false })
  expect(rowsOf(snapshot(NOW))).toBe(0)
  applyOptions({})
  expect(rowsOf(snapshot(NOW))).toBe(1)
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  expect(textRows({ Box: el('Box'), Text: el('Text') }, demoState(14), 14000).map(flat).join('\n')).toContain(' auto')
  applyOptions({ show_mode: false })
  expect(textRows({ Box: el('Box'), Text: el('Text') }, demoState(14), 14000).map(flat).join('\n')).not.toMatch(/high auto/)
  applyOptions({})
})

test('the permission mode is the last switch in the transcript, else the settings\' default, else nothing', async () => {
  const withSettings = (transcript: string, read: () => Promise<any>) => {
    const $ = shellFake({}, transcript)
    $.settings = { read }
    return $
  }
  // no entry in the transcript: the default from the settings (a session that never switched)
  resetDeck()
  await refreshTranscript(withSettings('', async () => ({ defaultMode: 'auto', allow: ['Bash(ls)'] })))
  expect(snapshot(NOW).mode).toBe('auto')
  // a switch the transcript records beats the default
  resetDeck()
  await refreshTranscript(withSettings(J({ type: 'permission-mode', permissionMode: 'plan' }), async () => ({ defaultMode: 'auto' })))
  expect(snapshot(NOW).mode).toBe('plan')
  // settings that cannot be read, or hold no default: no mode is claimed
  resetDeck()
  await refreshTranscript(withSettings('', async () => { throw new Error('no') }))
  expect(snapshot(NOW).mode).toBe('')
  resetDeck()
  await refreshTranscript(withSettings('', async () => undefined))
  expect(snapshot(NOW).mode).toBe('')
  // only the ordinary mode has nothing to say
  expect(modeText('default')).toBe('')
  expect(modeText('auto')).toBe('auto')
  expect(modeText('bypassPermissions')).toBe('bypass')
})

test('review fixes: the mode keeps what it knew, limits survive a measure without them, nothing is drawn twice', async () => {
  // a long session: the tail has no switch entry, so the known mode stays rather than reverting to the default
  resetDeck()
  const mk = (transcript: string, def: string) => {
    const $ = shellFake({}, transcript)
    $.settings = { read: async () => ({ defaultMode: def }) }
    return $
  }
  await refreshTranscript(mk(J({ type: 'permission-mode', permissionMode: 'plan' }), 'auto'))
  expect(snapshot(NOW).mode).toBe('plan')
  await refreshTranscript(mk('', 'auto')) // 512 KB later: no entry in the tail
  expect(snapshot(NOW).mode).toBe('plan')
  // a measure with no rateLimits at all leaves the limits as they were; an empty list still clears them
  resetDeck()
  const $ = fake$()
  await onMeasure($, measure(10, [{ kind: 'five_hour', percentUsed: 40 }]))
  await onMeasure($, { context: { window: 200000, percent: 11, tokens: 22000 } })
  expect(snapshot(1000).limits).toHaveLength(1)
  await onMeasure($, measure(12, []))
  expect(snapshot(1000).limits).toHaveLength(0)
})

test('review fixes: a label is never left without its value, and a password with @ is masked to the end', async () => {
  const pieces: any[] = [['model', 0], [' \u2502 ', 0], ['ctx ', 0, false, true], ['42%', 0], [' \u2502 ', 0], ['5h ', 0, false, true], ['23%', 0]]
  for (let cols = 5; cols <= 30; cols++) {
    const out = fitPieces(pieces, cols).map((p: any) => p[0])
    expect(out.length === 0 || !out[out.length - 1].endsWith(' ') || out[out.length - 1] === ' \u2502 ', 'cols ' + cols).toBe(true)
  }
  expect(fitPieces(pieces, 14).map((p: any) => p[0]).join('')).toBe('model')
  expect(redact('mysql://root:pa@ss@10.0.0.1/db')).toBe('mysql://root:***@10.0.0.1/db')
  expect(redact('see https://example.com/a@b and mail me@x.org')).toBe('see https://example.com/a@b and mail me@x.org') // no password, nothing masked
})

test('review fixes: sudo with several flags, command substitution in a subshell, and git -C with mv or rm', async () => {
  expect(bashNotes('sudo -n -u root tee a.md')).toEqual([['a.md', 'write']])
  expect(bashNotes('sudo -E -u user cp x.md y.md')).toEqual([['x.md', 'read'], ['y.md', 'write']])
  expect(bashNotes('(cd sub && echo $(date) && cat b.md); cat c.md')).toEqual([['b.md', 'read', 'sub'], ['c.md', 'read']])
  expect(bashNotes('(cd x && cat a.md); cat b.md')).toEqual([['a.md', 'read', 'x'], ['b.md', 'read']])
  expect(bashNotes('git -C repo rm old.md')).toEqual([])
  expect(bashNotes('git -C d mv a.md b.md')).toEqual([['b.md', 'write', 'd']])
  expect(bashNotes('git -c core.x=1 rm old.md')).toEqual([])
})

test('the text version has the session name in one place only (the pane adds no second row)', async () => {
  applyOptions({})
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const v = { ...demoState(14), sessionName: 'Zebra migration plan' }
  const lines = textRows({ Box: el('Box'), Text: el('Text') }, v, 14000).map(flat)
  expect(lines.filter((l: string) => l.includes('Zebra migration plan')).length).toBe(1)
})

test('the layout does not follow the data: the picture keeps its size through the whole demo, at every pane size', async () => {
  applyOptions({ theme: 'dark' })
  // the moments that matter: empty, agents spawned, a test failing, consulting, a compaction, done
  for (const [cols, rows] of [[64, 50], [50, 26], [100, 46]]) {
    const sizes = new Set<string>()
    for (const t of [0.5, 7, 12, 16, 22, 30]) {
      const { img } = drawDeckImage(demoState(t), t * 1000, cols, rows, {})
      sizes.add(img.w + 'x' + img.h)
    }
    expect([...sizes], cols + 'x' + rows).toHaveLength(1)
  }
  applyOptions({})
})

test('an agent appearing, or the advisor consulting, moves no box: only what is inside them changes', async () => {
  applyOptions({ theme: 'dark' })
  const quiet = demoState(3.4) // before the agents spawn, the advisor idle
  const busy = demoState(15.5) // agents running, the advisor consulting
  for (const [cols, rows] of [[64, 50], [100, 46]]) {
    const a = drawDeckImage(quiet, 3400, cols, rows, {}).img
    const b = drawDeckImage(busy, 15500, cols, rows, {}).img
    expect(a.h, cols + 'x' + rows).toBe(b.h)
  }
  applyOptions({})
})

test('review fixes: a short pane reports the rows it drew, redirects are told apart, quotes survive masking, NaN options fall back', async () => {
  applyOptions({ theme: 'dark' })
  for (const rows of [6, 7, 8, 9]) {
    const out = drawDeckImage(demoState(14), 14000, 60, rows, {})
    expect(out.rows, 'rows ' + rows).toBeLessThanOrEqual(rows)
    expect(out.img.h, 'rows ' + rows).toBe(out.rows * CH)
  }
  applyOptions({})
  expect(bashNotes('cat a.md > a.md.bak')).toEqual([['a.md', 'read']])
  expect(bashNotes('cat a.md > b.md')).toEqual([['a.md', 'read'], ['b.md', 'write']])
  expect(bashNotes('tee -a x.md < in.md')).toEqual([['x.md', 'write'], ['in.md', 'read']])
  expect(redact('curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwx" https://x')).toBe('curl -H "Authorization=***" https://x')
  expect(redact('{"password": "hunter2", "x": 1}')).toBe('{"password": ***, "x": 1}')
  expect(redact('max_tokens=4096')).toBe('max_tokens=4096')
  applyOptions({ fps: NaN, alert_context: NaN, alert_limit: NaN, pane_columns: NaN } as any)
  expect([settings.fps, settings.alerts.context, settings.alerts.limit, settings.paneColumns]).toEqual([30, 85, 90, 64])
  applyOptions({})
})

test('a background shell is watched from the moment it starts, not only when the turn ends', async () => {
  resetDeck()
  let timers = 0 // the shell watch alone (every 15 s): a call also starts the faster repaint while its line shows
  const $ = fake$({ clock: { now: async () => 1000, every: (ms: number) => (ms === 15000 && timers++, { cancel() {} }), after: () => ({ cancel() {} }) } })
  await onToolEnd($, { tool: 'Bash', command: 'npm test', tool_use_id: 'u1' }, { result: { backgroundTaskId: 'w1', backgroundOutputPath: '/tmp/w1.output' } })
  expect(timers).toBe(1)
  await onToolEnd($, { tool: 'Bash', command: 'ls', tool_use_id: 'u2' }, { result: { stdout: 'x' } }) // not a background call
  expect(timers).toBe(1)
  resetDeck()
})

test('a narrow pane keeps its docs card: a title and one entry are enough, so a small loss of height does not drop it', async () => {
  applyOptions({ theme: 'dark' })
  const bare = { ...demoState(22), cmdLog: undefined } // the docs card alone
  const withDocs = drawDeckImage(bare, 22000, 64, 26, {})
  applyOptions({ theme: 'dark', show_docs: false })
  const without = drawDeckImage(bare, 22000, 64, 26, {})
  applyOptions({})
  expect(withDocs.rows).toBe(26) // the card fills what is left
  expect(without.rows).toBeLessThan(26) // and without it that space is unused
})

test('review fixes: the strip draws its dot by the name, a subagent\'s ask outlives the main turn, shell output is masked before it is cut', async () => {
  // the strip: the dot's pixels sit left of the name (which starts at x=22), not on it
  applyOptions({ theme: 'dark' })
  const strip = drawDeckImage(demoState(14), 14000, 90, 12, {}).img
  const green = PALETTES.dark.orange
  let dotOnName = 0
  let dotAtLeft = 0
  // only the agent rows: the bar and the limits above them run the whole width
  for (let y = 3 * CH; y < strip.h; y++) {
    for (let x = 0; x < 14; x++) {
      const i = (y * strip.w + x) * 4
      if (strip.data[i + 3] > 240 && Math.abs(strip.data[i] - ((green >> 16) & 255)) < 6 && Math.abs(strip.data[i + 1] - ((green >> 8) & 255)) < 6) dotAtLeft++
    }
    for (let x = 24; x < 34; x++) {
      const i = (y * strip.w + x) * 4
      // a solid disc of the main card's orange: far more pixels than any glyph stroke puts there
      if (strip.data[i + 3] > 240 && Math.abs(strip.data[i] - ((green >> 16) & 255)) < 6 && Math.abs(strip.data[i + 1] - ((green >> 8) & 255)) < 6) dotOnName++
    }
  }
  expect(dotAtLeft).toBeGreaterThan(15) // the dot is there, in the left margin
  expect(dotOnName).toBeLessThan(12) // and not on the name
  applyOptions({})
  // a pending ask of a background agent is not settled by the main turn ending
  resetDeck()
  const $ = fake$()
  await onTurnStart($, {})
  await onToolCheck($, { tool: 'Bash', tool_use_id: 'm1' }, { decision: 'ask' }, { plugin: 'engine', tier: 'core' })
  await onToolCheck($, { tool: 'Bash', tool_use_id: 's1', agentId: 'sub1' }, { decision: 'ask' }, { plugin: 'engine', tier: 'core' })
  await onTurnComplete($, { reason: 'answer', durationMs: 1000 })
  const g = snapshot(3000).gate
  expect(g.counts.pending).toBe(1) // the subagent's
  expect(g.counts.denied).toBe(1) // the main loop's own
  // more token shapes are masked whole
  expect(redact('x'.repeat(50) + ' ghp_abcdefghijklmnopqrstuvwxyz0123')).not.toContain('ghp_abcdefgh')
  expect(redact('AKIAIOSFODNN7EXAMPLE')).toBe('AKIA***')
  expect(redact('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc')).not.toContain('eyJhbGci')
  expect(redact('github_pat_11ABCDEFG0abcdefghijklmnopqrstu')).toBe('github_pat_***')
})

test('review fixes: a quoted destination with spaces is the saved file, and the last tally in the band is not lost to its separator', async () => {
  // a quoted path comes first in the list; what matters is which is the save
  expect(bashNotes('cp notes.md "my backup.md"').sort()).toEqual([['my backup.md', 'write'], ['notes.md', 'read']])
  expect(bashNotes('mv a.md "new name.md"')).toEqual([['new name.md', 'write']])
  // pieces that end in a space but are not labels (a tool tally) are not glued to what follows
  const pieces: any[] = [['model', 0], [' \u2502 ', 0], ['ctx ', 0, false, true], ['42%', 0], [' \u2502 ', 0], ['\u2713Read\u00d72 ', 0], [' \u2502 ', 0], ['12m', 0]]
  const out = fitPieces(pieces, 26).map((p: any) => p[0]).join('')
  expect(out).toContain('Read')
})

// ---------------------------------------------------------------------------------------------
// Waiting for the person, subagent usage, git state, and the files changed
test('the session waiting for you: shown at once, one message however long it waits, gone when answered', async () => {
  applyOptions({})
  resetDeck()
  const toasts: string[] = []
  const $ = fake$({ ui: { invalidate() {}, toast: (t: string) => toasts.push(t) } })
  expect(snapshot(1000).attention).toBe(null)
  await onSessionState($, { status: 'waiting', waitingFor: 'permission prompt' })
  expect(snapshot(1000).attention).toMatchObject({ label: 'permission' })
  await onSessionState($, { status: 'waiting', waitingFor: 'permission prompt' }) // the same wait again
  await onSessionState($, { status: 'waiting', waitingFor: 'input needed' }) // what it waits on changes
  expect(toasts).toEqual(['Claude is waiting for permission']) // once, at the start of the wait
  expect(snapshot(1000).attention.label).toBe('your answer')
  expect(bandPieces(snapshot(1000))[0][0]).toBe('waiting for your answer') // the band starts with it
  await onSessionState($, { status: 'busy' })
  expect(snapshot(1000).attention).toBe(null)
  await onSessionState($, { status: 'waiting', waitingFor: 'something new' }) // a reason this build does not know
  expect(snapshot(1000).attention.label).toBe('you')
  await onSessionState($, { status: 'idle' })
  // switched off: nothing shown and no message
  applyOptions({ show_attention: false })
  toasts.length = 0
  await onSessionState($, { status: 'waiting', waitingFor: 'permission prompt' })
  expect(snapshot(1000).attention).toBe(null)
  expect(toasts).toEqual([])
  applyOptions({})
  resetDeck()
})

test('waiting for you turns the main card amber and says so in words, without moving anything', async () => {
  applyOptions({ theme: 'dark' })
  const calm = demoState(5)
  const waiting = { ...demoState(5), attention: { label: 'permission', sinceMs: 1000 } }
  const a = drawDeckImage(calm, 5000, 64, 50, {}).img
  const b = drawDeckImage(waiting, 5000, 64, 50, {}).img
  expect(b.h).toBe(a.h) // the same size
  expect(sameBytes(a.data, b.data)).toBe(false) // but not the same picture
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  expect(textRows({ Box: el('Box'), Text: el('Text') }, waiting, 5000).map(flat).join('\n')).toContain('! waiting for permission')
  expect(demoState(12).attention).toMatchObject({ label: 'permission' })
  expect(demoState(3).attention).toBe(null)
  applyOptions({})
})

test('each subagent shows its cost and how full its context is, from the engine\'s own list', async () => {
  applyOptions({})
  resetDeck()
  let listed = 0
  let fail = false
  const $ = fake$({
    agent: {
      list: async () => {
        listed++
        if (fail) throw new Error('gone')
        return [
          { id: 'a1', cost: { usd: 0.42 }, tokenCount: 60000, contextWindowSize: 200000 },
          { id: 'a2', tokenCount: 5, contextWindowSize: 0 }, // no window: no percentage
          { id: 'nobody-we-draw', cost: { usd: 9 }, tokenCount: 1, contextWindowSize: 10 },
        ]
      },
    },
  })
  await onAgentSpawn($, { subagentType: 'general', description: 'x' }, { agentId: 'a1', model: 'claude-haiku-5-5' })
  await onAgentSpawn($, { subagentType: 'general', description: 'y' }, { agentId: 'a2', model: 'claude-haiku-5-5' })
  await refreshAgents($)
  const [a1, a2] = snapshot(2000).agents
  expect([a1.cost, a1.ctxPct]).toEqual([0.42, 30])
  expect([a2.cost, a2.ctxPct]).toEqual([null, null])
  expect(snapshot(2000).agents).toHaveLength(2) // the unknown agent did not become a card
  fail = true
  await refreshAgents($) // the list failing keeps what was known
  expect(snapshot(2000).agents[0].cost).toBe(0.42)
  // hidden by its switch, and by the cost switch for the money
  applyOptions({ show_agent_usage: false })
  const before = listed
  await refreshAgents($)
  expect(listed).toBe(before)
  applyOptions({})
  resetDeck()
})

test('git state: files changed, and how far ahead of or behind the upstream; none without one', async () => {
  applyOptions({})
  resetDeck()
  const run = (upstream: boolean) => async (argv: string[]) => {
    const cmd = argv.join(' ')
    if (cmd.includes('branch --show-current')) return { exitCode: 0, stdout: 'main\n' }
    if (cmd.includes('status --porcelain')) return { exitCode: 0, stdout: ' M a.ts\n?? b.ts\nA  c.ts\n' }
    if (cmd.includes('rev-list')) return upstream ? { exitCode: 0, stdout: '1\t2\n' } : { exitCode: 128, stdout: '' }
    return { exitCode: 1, stdout: '' }
  }
  await refreshGit(fake$({ process: { run: run(true) } }), '/work')
  expect(snapshot(1000).git).toEqual({ files: 3, ahead: 2, behind: 1 })
  expect(snapshot(1000).branch).toBe('main')
  await refreshGit(fake$({ process: { run: run(false) } }), '/work')
  expect(snapshot(1000).git).toEqual({ files: 3, ahead: null, behind: null })
  // not a repository
  await refreshGit(fake$({ process: { run: async () => ({ exitCode: 128, stdout: '' }) } }), '/work')
  expect(snapshot(1000).git).toBe(null)
  expect(snapshot(1000).branch).toBe('')
  resetDeck()
})

test('the changes card lists the newest three files in the order they were first touched, with running totals', async () => {
  resetDeck()
  const $ = fake$()
  const edit = (file: string, lines: string[]) => ({ result: { filePath: file, structuredPatch: [{ lines }] } })
  for (const [i, [file, lines]] of [['/p/a.ts', ['+1', '+2']], ['/p/b.ts', ['+1']], ['/p/a.ts', ['-1']], ['/p/c.ts', ['+1', '-1']], ['/p/d.ts', ['+1']]].entries() as any) {
    await onToolEnd($, { tool: 'Edit', tool_use_id: 'e' + i }, edit(file, lines))
  }
  const v = snapshot(2000)
  // a.ts was touched first and again later: its place does not move, and the oldest file falls off the list
  expect(v.files.map((f: any) => f.path)).toEqual(['/p/b.ts', '/p/c.ts', '/p/d.ts'])
  expect(v.changes).toEqual({ added: 5, removed: 2, files: 4 })
  const c = v.files.find((f: any) => f.path === '/p/c.ts')
  expect([c.added, c.removed]).toEqual([1, 1])
  resetDeck()
})

test('the changes card goes as a whole in a short pane, never leaving a lone title', async () => {
  applyOptions({})
  const v = demoState(22)
  for (let budget = 4; budget <= 30; budget++) {
    const plan = hudPlan(v, 22000, 468, ['usage', 'activity', 'changes', 'setup'], budget)
    const c = plan.find((x: any) => x.group === 'changes')
    if (c) expect(c.rows.length, 'budget ' + budget).toBeGreaterThan(1)
  }
  // and with its switch off it is not there at all
  applyOptions({ show_files: false })
  expect(hudPlan(v, 22000, 468, ['usage', 'activity', 'changes', 'setup'], 40).some((x: any) => x.group === 'changes')).toBe(false)
  applyOptions({})
})

test('review fixes: the destination is the file the command ends with, git options are read before the subcommand only, quoted phrases are text', async () => {
  expect(bashNotes('cp a.md backup/a.md')).toEqual([['a.md', 'read'], ['backup/a.md', 'write']])
  expect(bashNotes('mv a.md old/a.md')).toEqual([['old/a.md', 'write']])
  expect(bashNotes('cp README.md docs/README.md')).toEqual([['README.md', 'read'], ['docs/README.md', 'write']])
  expect(bashNotes('git diff -C a.md')).toEqual([['a.md', 'read']]) // copy detection, not a directory
  expect(bashNotes('git -C repo add x.md')).toEqual([['x.md', 'read', 'repo']])
  expect(bashNotes('grep "see notes.md" src')).toEqual([])
  expect(bashNotes('cat "my notes.md"')).toEqual([['my notes.md', 'read']]) // a file command may take a path with spaces
  expect(bashNotes('git show HEAD:README.md')).toEqual([['README.md', 'read']])
})

test('review fixes: a cost with no figure is no ledger, and the text version writes a million-token window as 1M', async () => {
  resetDeck()
  const $ = fake$()
  await onMeasure($, measure(10, [], { cost: { usd: 1.5 } }))
  await onMeasure($, measure(11, [], { cost: {} })) // no usable figure: the cost stays as it was
  expect(snapshot(1000).cost).toBe(1.5)
  resetDeck()
  await onMeasure($, measure(10, [], { cost: { usd: null } }))
  expect(snapshot(1000).cost).toBe(null) // never ~$0.00 for a session with no ledger
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (node: any): string => (Array.isArray(node) ? node.map(flat).join('') : node && typeof node === 'object' ? flat(node.children) : String(node ?? ''))
  const v = { ...demoState(14), ctx: { pct: 15, tokens: 153000, window: 1000000 } }
  applyOptions({})
  expect(textRows({ Box: el('Box'), Text: el('Text') }, v, 14000).map(flat).join('\n')).toContain('153k/1M')
  resetDeck()
})

test('review fixes: a short pane uses the single column rather than cropping the two-column one, and a narrow header does not overlap', async () => {
  applyOptions({ theme: 'dark' })
  // 100 columns but only 30 rows: the two-column layout needs about 35, so the single column is drawn and nothing is cut
  const short = drawDeckImage(demoState(22), 22000, 100, 30, {})
  expect(short.rows).toBeLessThanOrEqual(30)
  const tall = drawDeckImage(demoState(22), 22000, 100, 46, {})
  expect(tall.rows).toBeLessThan(46) // the wide layout fits and leaves room over
  // the header's right-hand figures are dropped, not drawn over the model switch, when the pane is too narrow for both
  const withCost = drawDeckImage(demoState(22), 22000, 30, 40, {}).img
  applyOptions({ theme: 'dark', show_cost: false })
  const withoutCost = drawDeckImage(demoState(22), 22000, 30, 40, {}).img
  expect(withCost.w).toBe(withoutCost.w)
  applyOptions({})
})

test('in a short pane nothing is dropped: the todo, the permission checks, the changes and git are folded into two lines', async () => {
  applyOptions({})
  const v = demoState(22)
  const ids = (budget: number, dense: boolean) => {
    const plan = hudPlan(v, 22000, 468, ['usage', 'activity', 'changes', 'setup'], budget, dense)
    return plan.flatMap((c: any) => c.rows.map((r: any) => r.id).filter(Boolean))
  }
  // the budgets of 30 to 43 rows (what a side pane usually is): the changes line is there, and at 30 rows and up the status line too
  for (const rows of [28, 30, 32, 34, 36, 40, 43]) {
    const budget = Math.max(9, Math.floor(rows * (rows < 36 ? 0.45 : 0.58)))
    expect(ids(budget, true), rows + ' rows').toContain('changes-line')
    if (rows >= 30) expect(ids(budget, true), rows + ' rows').toContain('status-line')
  }
  // a tall pane uses the full cards instead, and has no folded lines
  expect(ids(25, false)).toEqual([])
  // with the folded lines the tools take one row, not two
  const dense = hudPlan(v, 22000, 468, ['usage', 'activity'], 40, true).find((c: any) => c.group === 'activity')!
  const tall = hudPlan(v, 22000, 468, ['usage', 'activity'], 40, false).find((c: any) => c.group === 'activity')!
  expect(dense.rows.find((r: any) => r.p === 1 && r.h === 1 && !r.id && r.draw).h).toBe(1)
  expect(tall.rows.find((r: any) => r.h === 2).h).toBe(2)
})

test('the folded lines are drawn, follow their switches, and do not change the picture\'s size through the demo', async () => {
  applyOptions({ theme: 'dark' })
  const sizes = new Set<string>()
  for (const t of [0.5, 7, 12, 16, 22, 30]) {
    const { img } = drawDeckImage(demoState(t), t * 1000, 64, 34, {})
    sizes.add(img.w + 'x' + img.h)
  }
  expect([...sizes]).toHaveLength(1)
  const on = drawDeckImage(demoState(22), 22000, 64, 34, {}).img.data
  applyOptions({ theme: 'dark', show_files: false, show_gate: false, show_todos: false, show_git: false })
  const off = drawDeckImage(demoState(22), 22000, 64, 34, {}).img.data
  applyOptions({})
  expect(sameBytes(on, off)).toBe(false)
})

// ---------------------------------------------------------------------------------------------
// A session already under way: its figures and its history, read back instead of waiting for events
const call = (id: string, name: string, input: any, cwd = '/work') => J({ type: 'assistant', cwd, timestamp: '2026-12-04T10:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } })
const result = (id: string, isError = false, toolUseResult?: any) => J({ type: 'user', timestamp: '2026-12-04T10:00:05Z', toolUseResult, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError }] } })

test('the replay reads back tools, the last todo list, markdown files, edits and compactions from a transcript', async () => {
  const lines = [
    call('a', 'Bash', { command: 'npm test' }), result('a'),
    call('b', 'Bash', { command: 'false' }), result('b', true),
    call('c', 'Read', { file_path: '/work/docs/guide.md' }), result('c'),
    call('d', 'Write', { file_path: '/work/notes.md', content: 'x' }), result('d', false, { type: 'create', filePath: '/work/notes.md', content: 'a\nb\n', structuredPatch: [] }),
    call('e', 'Edit', { file_path: '/work/src/a.ts' }), result('e', false, { filePath: '/work/src/a.ts', structuredPatch: [{ lines: ['+x', '-y', ' z'] }] }),
    call('f', 'TodoWrite', { todos: [{ content: 'one', status: 'completed' }] }), result('f'),
    call('g', 'TodoWrite', { todos: [{ content: 'one', status: 'completed' }, { content: 'two', activeForm: 'Doing two', status: 'in_progress' }, { content: 'three', status: 'pending' }] }), result('g'),
    call('h', 'Bash', { command: 'cd sub && cat plan.md; cat $S/ghost.md; cat ~/home.md' }), result('h'),
    call('i', 'Read', { file_path: '/work/skipped.md' }), result('i', true), // a failed read is not a read
    J({ type: 'assistant', isSidechain: true, cwd: '/work', message: { content: [{ type: 'tool_use', id: 'z', name: 'Bash', input: { command: 'ls' } }] } }), // a subagent's own step
    J({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-04T09:00:00Z' }),
    'garbage', '{"broken":',
  ].join('\n')
  const r = replayTranscript(lines, false, '/work', '/home/u')
  expect(r.tools.get('Bash')).toMatchObject({ ok: 2, fail: 1 }) // the subagent's call is not counted
  expect(r.tools.get('Read')).toMatchObject({ ok: 1, fail: 1 })
  expect(r.todos).toHaveLength(3) // the last list wins
  const docs = r.docs.map((d: any) => d.kind + ' ' + d.path)
  expect(docs).toContain('read /work/docs/guide.md')
  expect(docs).toContain('write /work/notes.md')
  expect(docs).toContain('read /work/sub/plan.md') // relative to the folder the cd moved to
  expect(docs).toContain('read /home/u/home.md')
  expect(docs.some((d: string) => d.includes('ghost'))).toBe(false) // an unexpandable variable names no file
  expect(docs.some((d: string) => d.includes('skipped'))).toBe(false)
  expect(r.edits.map((e: any) => e.tool)).toEqual(['Write', 'Edit'])
  expect(r.compactions).toHaveLength(1)
  // a chunk that starts mid-file: its first line is skipped
  expect(replayTranscript('{"cut off', true, '/work', '/h').tools.size).toBe(0)
  expect(replayTranscript('', false, '', '').tools.size).toBe(0)
  expect(replayTranscript(undefined as any, false, '', '').docs).toEqual([])
})

test('a reopened session shows its history at once, and counts nothing twice', async () => {
  const transcript = [call('a', 'Bash', { command: 'ls' }), result('a'), call('b', 'Read', { file_path: '/work/a.md' }), result('b'), call('t', 'TodoWrite', { todos: [{ content: 'x', status: 'completed' }, { content: 'y', status: 'pending' }] }), result('t'),
    call('e', 'Edit', { file_path: '/work/s.ts' }), result('e', false, { filePath: '/work/s.ts', structuredPatch: [{ lines: ['+1', '+2', '-3'] }] }),
    J({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-04T09:00:00Z' })].join('\n')
  resetDeck()
  const $ = shellFake({}, transcript)
  await setSession($, '/work', '/home/u')
  await replayHistory($)
  let v = snapshot(NOW)
  expect(v.tools.counts.map((t: any) => t.name + t.ok)).toEqual(['Bash1', 'Read1', 'TodoWrite1', 'Edit1'].filter((x) => v.tools.counts.some((t: any) => t.name + t.ok === x)))
  expect(v.docsTotals).toEqual({ read: 1, write: 1 }) // the .md read, and the .ts the Edit saved: the files card totals every kind
  expect(v.changes).toEqual({ added: 2, removed: 1, files: 1 })
  expect(v.todos).toMatchObject({ done: 1, total: 2 })
  expect(v.compact.count).toBe(1)
  // done once per load: a second call adds nothing
  await replayHistory($)
  expect(snapshot(NOW).docsTotals.read).toBe(1)
  // and nothing is replayed over events the dashboard has already heard
  resetDeck()
  const $2 = shellFake({}, transcript)
  await setSession($2, '/work', '/home/u')
  await onToolEnd($2, { tool: 'Read', tool_use_id: 'live' }, { result: 'ok' })
  await replayHistory($2)
  expect(snapshot(NOW).tools.counts.find((t: any) => t.name === 'Read').ok).toBe(1)
  // the files, which no live event had filled, come from the replay; the tool counts stay as the live event made them
  expect(snapshot(NOW).docsTotals).toEqual({ read: 1, write: 1 })
  // a transcript that cannot be read leaves the dashboard as it was
  resetDeck()
  const $3 = shellFake({}, '')
  $3.session = { info: async () => ({ transcriptPath: '/nope.jsonl' }) }
  await replayHistory($3)
  expect(snapshot(NOW).tools.counts).toHaveLength(0)
  resetDeck()
})

test('a long transcript is read from its last part, in smaller pieces if one read is too much', async () => {
  resetDeck()
  const body = call('a', 'Bash', { command: 'ls' }) + '\n' + result('a') + '\n'
  const reads: number[] = []
  const $ = fake$({
    session: { info: async () => ({ transcriptPath: '/big.jsonl' }) },
    fs: {
      stat: async () => ({ size: 40 * 1048576 }),
      read: async (_p: string, o: any) => {
        reads.push(o.length)
        if (o.length > 5 * 1048576) throw new Error('too much for one read')
        return 'x'.repeat(10) + '\n' + body
      },
    },
  })
  await setSession($, '/work', '/home/u')
  await replayHistory($)
  expect(reads).toEqual([16 * 1048576, 4 * 1048576]) // it asked for less when the first was refused
  expect(snapshot(NOW).tools.counts.find((t: any) => t.name === 'Bash').ok).toBe(1)
  resetDeck()
})

test('a session under way starts with its figures: context, limits, cost, cache and the model', async () => {
  applyOptions({})
  resetDeck()
  const $ = fake$({
    session: {
      usage: async () => ({ startedAt: 500, context: { tokens: 60000, window: 200000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 42 }], cost: { usd: 2.5 }, promptCache: { isWarm: true, expiresAt: 61000, ttl: '5m' } }),
      model: async () => 'claude-sonnet-5-5',
    },
  })
  await primeUsage($)
  const v = snapshot(1000)
  expect(v.ctx.pct).toBe(30) // from tokens over the window, when no percent is given
  expect(v.limits[0].pct).toBe(42)
  expect(v.cost).toBe(2.5)
  expect(v.cache.warm).toBe(true)
  expect(v.model).toBe('Sonnet 5.5')
  // the model already known is not overwritten, and a failing usage leaves everything as it was
  resetDeck()
  const $2 = fake$({ session: { usage: async () => { throw new Error('no') }, model: async () => 'claude-opus-5-5' } })
  await primeUsage($2)
  expect(snapshot(1000).model).toBe('Opus 5.5')
  expect(snapshot(1000).ctx.pct).toBe(0)
  resetDeck()
})

test('review fixes: the replay resolves a cd folder like a file word, counts any tool that names a markdown file, and a quoted cd target is one argument', async () => {
  const mk = (cmd: string) => call('a', 'Bash', { command: cmd }, '/proj') + '\n' + result('a')
  const docsOf = (cmd: string) => replayTranscript(mk(cmd), false, '/proj', '/home/u').docs.map((d: any) => d.path)
  expect(docsOf('cd $HOME/notes && cat a.md')).toEqual(['/home/u/notes/a.md'])
  expect(docsOf('cd $WORK && cat b.md')).toEqual([]) // a folder we cannot know is no folder
  expect(docsOf('cd "my dir" && cat c.md')).toEqual(['/proj/my dir/c.md'])
  expect(bashNotes('cd "My Notes" && cat todo.md')).toEqual([['todo.md', 'read', 'My Notes']])
  // a Grep or Glob whose path is a markdown file counts as a read, as it does live
  const r = replayTranscript(call('g', 'Grep', { pattern: 'x', path: '/proj/docs/guide.md' }) + '\n' + result('g'), false, '/proj', '/home/u')
  expect(r.docs).toMatchObject([{ path: '/proj/docs/guide.md', kind: 'read' }])
  // the wording of a background launch counts only on the result of a Bash call
  const quote = J({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'r1', content: 'Command running in background with ID: ghost1. Output is being written to: /tmp/x/ghost1.output.' }] } })
  expect(parseTranscript(call('r1', 'Read', { file_path: '/p/log.txt' }) + '\n' + quote, false).launches).toEqual([])
  expect(parseTranscript(launchLines('real1', '/tmp/x/real1.output', 'sleep 1').join('\n'), false).launches.map((l: any) => l.id)).toEqual(['real1'])
})

test('review fixes: a replay that finds no transcript yet tries again, and fills each part on its own', async () => {
  const transcript = [call('a', 'Bash', { command: 'ls' }), result('a'), call('t', 'TodoWrite', { todos: [{ content: 'x', status: 'completed' }] }), result('t'),
    J({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-04T09:00:00Z' })].join('\n')
  // no transcript path at first: not given up on
  resetDeck()
  let ready = false
  const $ = shellFake({}, transcript)
  const info = $.session.info
  $.session = { info: async () => (ready ? info() : {}) }
  await setSession($, '/work', '/home/u')
  await replayHistory($)
  expect(snapshot(NOW).tools.counts).toHaveLength(0)
  ready = true
  await replayHistory($) // the next opening
  expect(snapshot(NOW).tools.counts.length).toBeGreaterThan(0)
  // a tool heard live meanwhile keeps the tool counts as they are, but the todo list and the compactions still come in
  resetDeck()
  const $2 = shellFake({}, transcript)
  await setSession($2, '/work', '/home/u')
  await onToolEnd($2, { tool: 'Glob', tool_use_id: 'live' }, { result: 'ok' })
  await replayHistory($2)
  const v = snapshot(NOW)
  expect(v.tools.counts.map((t: any) => t.name)).toEqual(['Glob']) // not replayed over
  expect(v.todos).toMatchObject({ done: 1, total: 1 })
  expect(v.compact.count).toBe(1)
  resetDeck()
})

test('review fixes: a width of nothing draws nothing', async () => {
  expect(fit('hello', 0)).toBe('')
  expect(fit('hello', -5)).toBe('')
  expect(fit('hello', 35)).toBe('he…')
})

// ---- scripts and files lists, and the dashboard opening by itself

const el = (type: string) => (props: any) => ({ type, props, children: props.children })
const flatNode = (node: any): string => (Array.isArray(node) ? node.map(flatNode).join('') : node && typeof node === 'object' ? flatNode(node.children) : String(node ?? ''))
const listText = (v: any) => listsTree(el('Box'), el('Text'), el('Button'), v).map(flatNode).join('\n')

test('every foreground command is kept with its output, a background one is left to the shells, and keys are masked', async () => {
  resetDeck()
  const $ = fake$()
  await onToolStart($, { tool: 'Bash', command: 'npm test', tool_use_id: 'a' })
  await onToolEnd($, { tool: 'Bash', command: 'npm test', tool_use_id: 'a' }, { result: { stdout: 'ok 1\nok 2\n', stderr: '' } })
  await onToolStart($, { tool: 'Bash', command: 'curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123" x', tool_use_id: 'b' })
  await onToolEnd($, { tool: 'Bash', command: 'curl', tool_use_id: 'b' }, { result: { stdout: '', stderr: 'boom' }, isError: true })
  await onToolStart($, { tool: 'Bash', command: 'npm run dev', tool_use_id: 'c' })
  await onToolEnd($, { tool: 'Bash', command: 'npm run dev', tool_use_id: 'c' }, { result: { backgroundTaskId: 'bg', backgroundOutputPath: '/tmp/t/bg.output' } })
  const v = snapshot(NOW)
  expect(v.cmdLog.total).toBe(2) // the background one is a shell, not here
  expect(v.cmdLog.items.map((i: any) => i.status)).toEqual(['failed', 'done']) // newest first
  expect(v.cmdLog.items[1].out).toEqual(['ok 1', 'ok 2'])
  expect(v.cmdLog.items[0].command).not.toContain('abcdefghijklmnop')
  expect(v.shells.items).toHaveLength(1)
})

test('files are kept whatever their kind, once each with a count, and the lists open and fold on a press', async () => {
  resetDeck()
  const $ = fake$()
  await onFile($, '/w/src/a.ts', 'read')
  await onFile($, '/w/src/a.ts', 'write')
  await onFile($, '/w/notes.md', 'read')
  let v = snapshot(NOW)
  expect(v.fileLog).toMatchObject({ total: 2, read: 1, write: 1, open: false })
  // folded: the headers only, so the pane's height does not follow the data
  expect(listText(v)).toContain('2 read'.replace('2', '1'))
  expect(listText(v)).not.toContain('/w/src/a.ts')
  await toggleList($, 'sec:files')
  v = snapshot(NOW)
  expect(listText(v)).toContain('/w/src/a.ts')
  expect(listText(v)).toContain('×2')
  await toggleList($, 'file:/w/src/a.ts')
  expect(listText(snapshot(NOW))).toContain('2 times')
  await toggleList($, 'sec:files')
  expect(listText(snapshot(NOW))).not.toContain('/w/src/a.ts')
})

test('scripts and files follow the shells and docs switches', async () => {
  resetDeck()
  await onFile(fake$(), '/w/a.ts', 'read')
  expect(listText(snapshot(NOW))).toContain('scripts')
  applyOptions({ show_shells: false })
  expect(listText(snapshot(NOW))).not.toContain('scripts')
  applyOptions({ show_docs: false })
  expect(listText(snapshot(NOW))).not.toContain('files')
  applyOptions({})
})

test('a replay brings back the commands and every file a tool named', async () => {
  const line = (o: any) => JSON.stringify(o)
  const chunk = [
    line({ type: 'assistant', cwd: '/w', timestamp: '2026-12-07T10:00:00Z', message: { content: [{ type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/w/src/a.ts' } }, { type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'ls' } }] } }),
    line({ type: 'user', timestamp: '2026-12-07T10:00:01Z', toolUseResult: { stdout: 'x' }, message: { content: [{ type: 'tool_result', tool_use_id: 'r1', content: 'ok' }, { type: 'tool_result', tool_use_id: 'b1', content: 'x' }] } }),
  ].join('\n')
  const r = replayTranscript(chunk, false, '/w', '/h')
  expect(r.files.map((f: any) => f.path)).toEqual(['/w/src/a.ts'])
  expect(r.cmds.map((c: any) => c.command)).toEqual(['ls'])
})

test('the dashboard opens by itself at session start, without taking focus', async ($, on) => {
  const clock = mock.clock(on)
  resetDeck()
  const opened: any[] = []
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  on('env.get', () => ({ value: '' }))
  on('ui.open', ($: any, e: any) => {
    opened.push(e)
    return { value: { isPlaced: false, reason: 'narrow' } } // a narrow terminal: it waits, and nothing breaks
  })
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
  await clock.advance(1000)
  expect(opened.length).toBeGreaterThanOrEqual(1)
  expect(opened[0].id).toBe('deck')
  expect(opened[0].focus).toBeUndefined()
})

test('in the pane, the files and scripts headers open on a press and each entry opens to its details', { options: { renderer: 'text' } }, async ($, on) => {
  mock.clock(on)
  resetDeck()
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  on('tool.call', () => ({ result: { stdout: 'built ok\n', stderr: '' } }))
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
  await $.tool.call({ tool: 'Read', file_path: '/work/src/main.ts', tool_use_id: 'r1' })
  await $.tool.call({ tool: 'Bash', command: 'make build', tool_use_id: 'b1' })
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /\/work\/src\/main\.ts/ })).toBeUndefined() // folded (the files row in the text version only has the short name)
  await ui.press({ key: 'dashlight-list:sec:files' })
  expect(await ui.find({ type: 'Text', text: /\/work\/src\/main\.ts/ })).toBeDefined()
  await ui.press({ key: 'dashlight-list:sec:cmds' })
  expect(await ui.find({ type: 'Text', text: /make build/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /built ok/ })).toBeUndefined()
  await ui.press({ key: 'dashlight-list:cmd:b1' })
  expect(await ui.find({ type: 'Text', text: /built ok/ })).toBeDefined()
  await ui.unmount()
})

test('an agent the engine tracks without agent.spawn (a forked skill) gets a card, and ends when the list says so', async () => {
  resetDeck()
  let list: any[] = [{ id: 'f1', kind: 'local_agent', status: 'running', type: 'code-review', description: 'review the diff', model: 'claude-sonnet-5-5', startTime: 500, tokenCount: 1200 }]
  const $ = fake$({ agent: { list: async () => list } })
  await refreshAgents($)
  let v = snapshot(NOW)
  expect(v.agents.map((a: any) => [a.id, a.status, a.task])).toEqual([['f1', 'running', 'review the diff']])
  // a teammate or an unknown id is not adopted twice
  await refreshAgents($)
  expect(snapshot(NOW).agents).toHaveLength(1)
  // its own calls are kept on the card, for the list
  await onToolStart($, { tool: 'Bash', command: 'git diff', tool_use_id: 'x1', agentId: 'f1' })
  await onToolEnd($, { tool: 'Bash', command: 'git diff', tool_use_id: 'x1', agentId: 'f1' }, { result: { stdout: '' } })
  await onToolStart($, { tool: 'Read', file_path: '/w/a.ts', tool_use_id: 'x2', agentId: 'f1' })
  v = snapshot(NOW)
  expect(v.agentLog.items[0].cmds).toMatchObject([{ id: 'x1', command: 'git diff', status: 'done' }])
  expect(v.agentLog.items[0].files).toMatchObject([{ path: '/w/a.ts', kind: 'read' }])
  expect(v.cmdLog.total).toBe(0) // not in the main loop's scripts
  list = [{ ...list[0], status: 'completed' }]
  await refreshAgents($)
  expect(snapshot(NOW).agents[0].status).toBe('done')
  // the list opens on a press, and the agent opens to its commands
  await toggleList($, 'sec:agents')
  await toggleList($, 'agent:f1')
  const text = listText(snapshot(NOW))
  expect(text).toContain('$ git diff')
  expect(text).toContain('/w/a.ts')
})

test('an agent card is headed by what the agent is: the skill or the type, then the model', async () => {
  resetDeck()
  // as Claude Code lists a forked /code-review
  const list = [{ id: 'f1', kind: 'local_agent', status: 'running', type: 'general-purpose', name: 'code-review', description: '/code-review medium a..b', model: 'claude-sonnet-5-5', startTime: 500 }]
  const $ = fake$({ agent: { list: async () => list } })
  await refreshAgents($)
  await onAgentSpawn($, { subagentType: 'web-fetch', description: 'read a page' }, { agentId: 'w1', model: 'claude-haiku-5-5' })
  await onAgentSpawn($, { subagentType: 'feature-dev:code-reviewer', description: 'x' }, { agentId: 'r1', model: 'claude-haiku-5-5' })
  await onAgentSpawn($, { subagentType: 'general-purpose', description: '/Users/me/notes' }, { agentId: 'g1', model: 'claude-haiku-5-5' })
  expect(snapshot(NOW).agents.map((a: any) => [a.label, a.role])).toEqual([['code-review', 'Sonnet 5.5'], ['web-fetch', 'Haiku 5.5'], ['code-reviewer', 'Haiku 5.5'], ['general-purpo…', 'Haiku 5.5']])
  // a type that says something is kept whatever the description starts with, and a spawn that names nothing keeps
  // the name the list gave
  await onAgentSpawn($, { subagentType: 'Explore', description: '/src audit' }, { agentId: 'e1', model: 'claude-haiku-5-5' })
  await onAgentSpawn($, { subagentType: 'general-purpose', description: 'review' }, { agentId: 'f1', model: 'claude-sonnet-5-5' })
  expect(snapshot(NOW).agents.slice(-2).map((a: any) => a.label)).toEqual(['Explore', 'code-review'])
  // the skill under way is named, not just "Skill"
  await onToolStart($, { tool: 'Skill', skill: 'code-review', tool_use_id: 's1' })
  expect(snapshot(NOW).main.task).toBe('Skill code-review')
})

test('in the framed box above the prompt only what is moving is drawn: main, the agents, the todo and the list headers', async ($, on) => {
  mock.clock(on)
  resetDeck()
  const ui = await $.ui.mount({ ...DECK, props: { ...DECK.props, placement: 'inline', scroll: { ...(DECK.props as any).scroll, bodyRows: 12 } }, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /^main$/ })).toBeDefined()
  expect(await ui.find({ type: 'Image' })).toBeUndefined() // no picture
  expect(await ui.find({ type: 'Text', text: /no todo list/ })).toBeUndefined()
  expect(await ui.find({ key: 'dashlight-list:sec:files' })).toBeDefined()
  await ui.unmount()
  // the side pane keeps the full picture
  const side = await $.ui.mount({ ...DECK, props: { ...DECK.props, placement: 'dock' }, surface: 'terminal' })
  expect(await side.find({ type: 'Image' })).toBeDefined()
  await side.unmount()
})

test('while the box above the prompt is open the band line is in the box, and the band under it steps aside', async ($, on) => {
  mock.clock(on)
  resetDeck()
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band.find({ key: 'dashlight-band' })).toBeDefined()
  const box = await $.ui.mount({ ...DECK, props: { ...DECK.props, placement: 'inline', scroll: { ...(DECK.props as any).scroll, bodyRows: 12 } }, surface: 'terminal' })
  expect(await box.find({ key: 'in-band' })).toBeDefined()
  expect(await band.find({ key: 'dashlight-band' })).toBeUndefined()
  await box.unmount()
  await band.unmount()
})

test('the box above the prompt also says what is configured and the permission mode, as claude-hud does', async () => {
  resetDeck()
  const v = { ...snapshot(NOW), env: { claudeMd: 1, rules: 2, mcp: 3, hooks: 16, unreadable: false }, mode: 'auto' }
  const text = compactRows(el('Box'), el('Text'), v).map(flatNode).join('\n')
  expect(text).toContain('1 CLAUDE.md')
  expect(text).toContain('16 hooks')
  expect(text).toContain('auto mode on')
  try {
    applyOptions({ show_config_counts: false, show_mode: false })
    expect(compactRows(el('Box'), el('Text'), v).map(flatNode).join('\n')).not.toMatch(/hooks|mode on/)
  } finally {
    applyOptions({})
  }
  // nothing known: no rows made up
  expect(compactRows(el('Box'), el('Text'), { ...v, env: null, mode: '' }).map(flatNode).join('\n')).not.toMatch(/hooks|mode on/)
})

test('the permission mode follows a change the engine reports, at once', async () => {
  resetDeck()
  const $ = fake$()
  await onModeSet($, 'plan')
  expect(snapshot(NOW).mode).toBe('plan')
  await onModeSet($, 'auto')
  expect(snapshot(NOW).mode).toBe('auto')
  await onModeSet($, 42) // not a mode: kept as it was
  expect(snapshot(NOW).mode).toBe('auto')
  // a transcript that has not caught up must not put the old mode back
  const t = [J({ type: 'permission-mode', permissionMode: 'default' })].join('\n')
  await refreshTranscript(shellFake({}, t))
  expect(snapshot(NOW).mode).toBe('auto')
})

test('the picture has a scripts card when the view has commands, follows the shells switch, and the agent card shows its latest command', () => {
  const v = { ...demoState(20), cmdLog: undefined }
  const plain = drawDeckImage(v, 20000, 100, 44, {}).img.data
  const withCmds = { ...v, cmdLog: { total: 2, failed: 0, open: false, more: 0, items: [{ key: 'a', command: 'npm test', status: 'done' }, { key: 'b', command: 'make', status: 'failed' }] } }
  const differs = (a: Uint8Array, b: Uint8Array) => a.length !== b.length || a.some((x, i) => x !== b[i])
  expect(differs(plain, drawDeckImage(withCmds, 20000, 100, 44, {}).img.data)).toBe(true)
  try {
    applyOptions({ show_shells: false })
    expect(differs(plain, drawDeckImage(withCmds, 20000, 100, 44, {}).img.data)).toBe(false)
  } finally {
    applyOptions({})
  }
  const withAgentCmd = { ...v, agents: v.agents.map((a: any, i: number) => (i === 0 ? { ...a, chips: [], cmds: [{ id: 'x', command: 'git diff', status: 'done' }] } : a)) }
  expect(differs(plain, drawDeckImage(withAgentCmd, 20000, 100, 44, {}).img.data)).toBe(true)
})

test('each permission mode is written as Claude Code writes it: manual and plan with a pause sign, the self-acting ones with a double play sign', () => {
  expect(modeLine('default')).toMatchObject({ symbol: '\u23f8', text: 'manual mode' })
  expect(modeLine('plan')).toMatchObject({ symbol: '\u23f8', text: 'plan mode' })
  expect(modeLine('acceptEdits')).toMatchObject({ symbol: '\u23f5\u23f5', text: 'accept edits' })
  expect(modeLine('bypassPermissions')).toMatchObject({ symbol: '\u23f5\u23f5', text: 'bypass permissions' })
  expect(modeLine('dontAsk')).toMatchObject({ symbol: '\u23f5\u23f5', text: "don't ask" })
  expect(modeLine('auto')).toMatchObject({ symbol: '\u23f5\u23f5', text: 'auto mode' })
  expect(modeLine('')).toBe(null) // not known: nothing is claimed
  const el = (type: string) => (props: any) => ({ type, props, children: props.children })
  const flat = (n: any): string => (Array.isArray(n) ? n.map(flat).join('') : n && typeof n === 'object' ? flat(n.children) : String(n ?? ''))
  expect(compactRows(el('Box'), el('Text'), { ...snapshot(NOW), mode: 'default' }).map(flat).join('\n')).toContain('\u23f8 manual mode on')
})

test('a running agent the picture has no card for is written under it, with what it is doing now; its progress line follows the engine', async () => {
  resetDeck()
  let list: any[] = [{ id: 'f1', kind: 'local_agent', status: 'running', type: 'code-review', description: 'review the diff', label: 'Reading Read tool output for hooks diff', model: 'claude-sonnet-5-5', startTime: 500, tokenCount: 10 }]
  const $ = fake$({ agent: { list: async () => list } })
  await refreshAgents($)
  expect(snapshot(NOW).agents[0].detail).toBe('Reading Read tool output for hooks diff')
  const text = agentRows(el('Box'), el('Text'), snapshot(NOW).agents).map(flatNode).join('\n')
  expect(text).toContain('Reading Read tool output for hooks diff')
  expect(text).toContain('code-review')
})

test('while an agent runs, the main card shows the hand-over on its effort row, and nothing moves when none runs', () => {
  const v = demoState(20)
  const none = { ...v, agents: [] }
  const running = { ...v, agents: [{ id: 'cr', kind: 'checker', label: 'code-review', role: 'Sonnet 5.5', status: 'running', task: 'review the diff', detail: 'Reading a file', chips: [], steps: 1, tokens: 1 }] }
  const a = drawDeckImage(none, 20000, 64, 36, {})
  const b = drawDeckImage(running, 20000, 64, 36, {})
  expect(b.rows).toBe(a.rows) // the same height with or without
  expect(b.agentsShown).toContain('cr')
  // the dots travel: the picture changes from one moment to the next
  const later = drawDeckImage(running, 20400, 64, 36, {})
  expect(later.img.data.some((x: number, i: number) => x !== b.img.data[i])).toBe(true)
})

test('the flow between the cards moves when something is under way, and is still when nothing is', () => {
  const differs = (a: Uint8Array, b: Uint8Array) => a.length !== b.length || a.some((x, i) => x !== b[i])
  const idle = { ...demoState(2), main: { status: 'idle', task: 'waiting for a task', doneAt: 0 }, agents: [], advisor: { ...demoState(2).advisor, status: 'idle' }, attention: null }
  expect(differs(drawDeckImage(idle, 1000, 64, 46, {}).img.data, drawDeckImage(idle, 1400, 64, 46, {}).img.data)).toBe(false)
  const consulting = { ...idle, advisor: { ...idle.advisor, status: 'consulting' } }
  expect(differs(drawDeckImage(consulting, 1000, 64, 46, {}).img.data, drawDeckImage(consulting, 1400, 64, 46, {}).img.data)).toBe(true)
  // a working main session keeps a slow current going on the line to the advisor
  const driving = { ...idle, main: { status: 'driving', task: 'x', doneAt: 0 } }
  expect(differs(drawDeckImage(driving, 1000, 64, 46, {}).img.data, drawDeckImage(driving, 1400, 64, 46, {}).img.data)).toBe(true)
})

test('the chain from the main card to an agent is there at rest too, drawn like the advisor line above it, whenever the pane has room for a line', () => {
  const differs = (a: Uint8Array, b: Uint8Array) => a.length !== b.length || a.some((x, i) => x !== b[i])
  const base = { ...demoState(2), cmdLog: undefined }
  const idle = { ...base, main: { status: 'idle', task: 'waiting for a task', doneAt: 0 }, agents: [], advisor: { ...base.advisor, status: 'idle' }, attention: null }
  const withAgents = drawDeckImage(idle, 5000, 64, 37, {})
  let without: any
  try {
    applyOptions({ show_agents: false })
    without = drawDeckImage(idle, 5000, 64, 37, {})
  } finally {
    applyOptions({})
  }
  // the slot is what the agents switch adds; the files and scripts tiles are there with it or without it
  expect(differs(withAgents.img.data, without.img.data)).toBe(true)
  // at rest nothing moves
  expect(differs(withAgents.img.data, drawDeckImage(idle, 5400, 64, 37, {}).img.data)).toBe(false)
  // an agent running takes that slot and is shown there
  const run = { ...idle, agents: [{ id: 'cr', kind: 'checker', label: 'code-review', role: '', status: 'running', task: 'review', detail: 'Reading a file', chips: [], steps: 1, tokens: 1 }] }
  const out = drawDeckImage(run, 5000, 64, 37, {})
  expect(out.agentsShown).toContain('cr')
  expect(out.rows).toBe(withAgents.rows) // the same height with or without an agent
})

test('changes: in a repository the card takes what git says the working tree changed, and keeps to it when a tool edit arrives', async () => {
  resetDeck()
  const run = (answers: Record<string, any>) => fake$({ process: { run: async (argv: string[]) => answers[argv.slice(1).join(' ')] ?? { exitCode: 1, stdout: '' } } })
  await refreshGit(
    run({
      'branch --show-current': { exitCode: 0, stdout: 'main\n' },
      '--no-optional-locks status --porcelain': { exitCode: 0, stdout: ' M src/a.ts\n M src/b.ts\n?? src/new.ts\n?? "\\344\\270\\255.md"\n' },
      '--no-optional-locks -c core.quotePath=false diff --numstat --no-renames HEAD': { exitCode: 0, stdout: '5\t2\tsrc/a.ts\n10\t0\tsrc/b.ts\n-\t-\tlogo.png\n' },
    }),
    '/p',
  )
  const v = snapshot(1000)
  expect(v.changes).toMatchObject({ added: 15, removed: 2, files: 5, fromGit: true })
  expect(v.files.length).toBe(3) // the first three, in git's order (a name with non-ASCII letters is read back whole, below)
  expect(v.files.map((f: any) => f.path)).toEqual(['src/a.ts', 'src/b.ts', 'logo.png']) // git's order
  // a tool edit does not switch the card to another base: git's figures stand until git itself says otherwise
  await onToolEnd(fake$(), { tool: 'Edit', file_path: '/p/x.ts', tool_use_id: 'e1' }, { result: { filePath: '/p/x.ts', structuredPatch: [{ lines: ['+a', '-b'] }] } })
  expect(snapshot(1000).changes).toMatchObject({ added: 15, removed: 2, files: 5, fromGit: true })
})

test('a tab or another control character in a command or a path never reaches a Text: the engine would refuse the whole pane', async () => {
  resetDeck()
  const $ = fake$()
  const command = 'grep -n "a\tb" x\r\nsecond\u0085line' + String.fromCharCode(0x2028) + 'end'
  await onToolStart($, { tool: 'Bash', command, tool_use_id: 'c1' })
  await onToolEnd($, { tool: 'Bash', command, tool_use_id: 'c1' }, { result: { stdout: 'a\tb\u009bc\n', stderr: '' } })
  await onFile($, '/w/odd\tname.ts', 'read')
  await toggleList($, 'sec:cmds')
  await toggleList($, 'sec:files')
  await toggleList($, 'cmd:c1')
  const link = (p: any) => ({ type: 'Link', props: p, children: p.children || p.label })
  const text = [listsTree(el('Box'), el('Text'), el('Button'), snapshot(NOW), link)].map(flatNode).join('')
  const bad = [...text].filter((ch) => { const n = ch.codePointAt(0)!; return n < 32 || (n >= 127 && n <= 159) || n === 0x2028 || n === 0x2029 })
  expect(bad).toEqual([])
  expect(text).toContain('grep -n "a b" x')
})

test('every Text of the pane is built through one gate that leaves no control character, whatever the source', () => {
  const odd = 'a' + String.fromCharCode(9) + 'b' + String.fromCharCode(10) + 'c' + String.fromCharCode(0x85) + 'd' + String.fromCharCode(0x2028) + 'e'
  const bad = (s: string) => [...s].filter((ch) => { const n = ch.codePointAt(0)!; return n < 32 || (n >= 127 && n <= 159) || n === 0x2028 || n === 0x2029 })
  const Text = safeElement(el('Text'))!
  const Link = safeElement(el('Link'))!
  expect(bad(flatNode(Text({ children: [odd, [odd]] })))).toEqual([])
  expect(flatNode(Text({ children: [odd] }))).toBe('a b c d e')
  expect(bad(Link({ href: 'file:///x', label: odd }).props.label)).toEqual([])
  expect(safeElement(undefined)).toBeUndefined() // a surface with no Link stays without one
  // the text version and the digest rows go through it too
  const v = { ...demoState(14), docs: [{ name: odd, path: odd, type: 'doc', kind: 'read', count: 1 }] }
  const rows = [...textRows({ Box: el('Box'), Text }, v, 14000), ...digestRows({ Box: el('Box'), Text }, v)]
  expect(bad(rows.map(flatNode).join(''))).toEqual([])
})

test('files and scripts are two tiles side by side in the picture, both there at once, and stacked when the pane is narrow', () => {
  const differs = (a: Uint8Array, b: Uint8Array) => a.length !== b.length || a.some((x, i) => x !== b[i])
  const v = demoState(20)
  const noCmds = { ...v, cmdLog: { ...v.cmdLog, total: 0, failed: 0, items: [] } }
  const noDocs = { ...v, docs: [], docsTotals: { read: 0, write: 0 } }
  const full = drawDeckImage(v, 20000, 64, 48, {})
  expect(differs(full.img.data, drawDeckImage(noCmds, 20000, 64, 48, {}).img.data)).toBe(true)
  expect(differs(full.img.data, drawDeckImage(noDocs, 20000, 64, 48, {}).img.data)).toBe(true)
  // emptying a tile changes what is in it, never the size of the picture
  expect(drawDeckImage(noCmds, 20000, 64, 48, {}).rows).toBe(full.rows)
  expect(drawDeckImage(noDocs, 20000, 64, 48, {}).rows).toBe(full.rows)
})

test('the log names a file with its folder, keeps the name whole when it is long, and a search by what it looks for', async () => {
  resetDeck()
  const $ = fake$()
  const read = async (path: string, id: string) => {
    await onToolStart($, { tool: 'Read', file_path: path, tool_use_id: id })
    await onToolEnd($, { tool: 'Read', file_path: path, tool_use_id: id }, { result: 'x' })
  }
  await read('/w/very-long-component-directory-name-here/UserAuthenticationServiceImpl.test.ts', 'r1')
  await read('/w/a/b/c.ts', 'r2')
  await onToolStart($, { tool: 'Grep', path: '/w/src/', pattern: 'foo', tool_use_id: 'g1' })
  expect(snapshot(NOW).tools.running[0].detail).toBe('foo') // while it runs, what it looks for, not where
  const texts = snapshot(NOW).log.map((l: any) => l.text)
  expect(texts).toEqual(['Read …-directory-name-here/UserAuthenticationServiceImpl.test.ts', 'Read b/c.ts'])
})

test('the log under the picture tells what the main loop read and ran, a read as a link to its folder', async () => {
  resetDeck()
  const $ = fake$()
  await onToolStart($, { tool: 'Read', file_path: '/w/src/a.ts', tool_use_id: 'r' })
  await onToolEnd($, { tool: 'Read', file_path: '/w/src/a.ts', tool_use_id: 'r' }, { result: 'x' })
  await onToolStart($, { tool: 'Bash', command: 'npm test', tool_use_id: 'b' })
  await onToolEnd($, { tool: 'Bash', command: 'npm test', tool_use_id: 'b' }, { result: { stdout: '' } })
  await onToolEnd($, { tool: 'Read', file_path: '/w/sub.ts', tool_use_id: 's', agentId: 'x' }, { result: 'x' })
  const log = snapshot(NOW).log
  expect(log.map((l: any) => [l.who, l.text, l.path || null])).toEqual([
    ['main', 'Read src/a.ts', '/w/src/a.ts'],
    ['main', 'Bash npm test  done', null],
  ])
})

test('in the log a background command is not called done, and the latest error stays in view past later reads', async () => {
  resetDeck()
  const $ = fake$()
  await onToolEnd($, { tool: 'Bash', command: 'npm run dev', tool_use_id: 'a' }, { result: { backgroundTaskId: 'bg', backgroundOutputPath: '/tmp/o' } })
  await onToolEnd($, { tool: 'Bash', command: 'sleep 9', tool_use_id: 'b' }, { result: { interrupted: true } })
  for (let i = 0; i < 6; i++) await onToolEnd($, { tool: 'Read', file_path: '/w/f' + i, tool_use_id: 'r' + i }, { result: 'x' })
  const log = snapshot(NOW).log
  expect(log[0].text).toContain('in background')
  const shown = pickLog(log, 3)
  expect(shown.map((l: any) => l.text)).toEqual(['Bash sleep 9  interrupted', 'Read w/f4', 'Read w/f5'])
  expect(pickLog(log, 0)).toEqual([])
})

test('a narrow pane stacks the two cards and still draws both', () => {
  const differs = (a: Uint8Array, b: Uint8Array) => a.length !== b.length || a.some((x, i) => x !== b[i])
  const v = demoState(20)
  const full = drawDeckImage(v, 20000, 50, 52, {})
  const noCmds = { ...v, cmdLog: { ...v.cmdLog, total: 0, failed: 0, items: [] } }
  expect(differs(full.img.data, drawDeckImage(noCmds, 20000, 50, 52, {}).img.data)).toBe(true)
})

test('a link in the files list encodes each folder, so a # or a space does not end the path', async () => {
  resetDeck()
  const $ = fake$()
  await onFile($, '/w/proj#2/my notes/a.ts', 'read')
  await toggleList($, 'sec:files')
  await toggleList($, 'file:/w/proj#2/my notes/a.ts')
  const hrefs: string[] = []
  listsTree(el('Box'), el('Text'), el('Button'), snapshot(NOW), (p: any) => (hrefs.push(p.href), { type: 'Link', props: p, children: p.label }))
  expect(hrefs).toEqual(['file:///w/proj%232/my%20notes'])
})

test('a line joins the main card to what it is calling, only while it calls: idle, nothing runs between the cards', () => {
  const differs = (a: Uint8Array, b: Uint8Array) => a.length !== b.length || a.some((x, i) => x !== b[i])
  const base = demoState(8)
  const idle = { ...base, main: { status: 'idle', task: 'waiting for a task', doneAt: 0 }, agents: [], advisor: { ...base.advisor, status: 'idle' }, attention: null, calls: {}, tools: { ...base.tools, running: [] } } // (a running tool has its own spinner)
  // (few drawings: each takes a good part of a second in the test host)
  const draw = (v: any, t: number) => drawDeckImage(v, t, 64, 37, {})
  const rest = draw(idle, 8000)
  expect(differs(rest.img.data, draw(idle, 8400).img.data)).toBe(false)
  const calling = { ...idle, calls: { files: true, scripts: true } }
  const lit = draw(calling, 8000)
  expect(differs(lit.img.data, rest.img.data)).toBe(true) // the lines and the lit cards
  expect(lit.rows).toBe(rest.rows) // nothing moves
  expect(differs(lit.img.data, draw(calling, 8400).img.data)).toBe(true) // light running along them
})

test('a read stays lit for a moment after it ends, long enough to be seen, then goes', async () => {
  resetDeck()
  const $ = fake$()
  await onToolStart($, { tool: 'Read', file_path: '/w/a.ts', tool_use_id: 'r' })
  await onToolEnd($, { tool: 'Read', file_path: '/w/a.ts', tool_use_id: 'r' }, { result: 'x' })
  expect(snapshot(1000 + 900).calls).toEqual({ files: true, scripts: false })
  expect(snapshot(1000 + 2000).calls).toEqual({ files: false, scripts: false })
  // a subagent's own reads are not the main card's calls
  await onToolStart($, { tool: 'Bash', command: 'ls', tool_use_id: 'b', agentId: 'x' })
  expect(snapshot(1000 + 100).calls.scripts).toBe(false)
})

test('the picture is given as many terminal rows as it really takes, by the cell ratio, so no blank band is left round it', async ($, on) => {
  mock.clock(on)
  resetDeck()
  const ui = await $.ui.mount({ ...DECK, surface: 'terminal' })
  const image: any = await ui.find({ type: 'Image' })
  const png = Uint8Array.from(atob(image.props.source.png), (c) => c.charCodeAt(0))
  const view = new DataView(png.buffer)
  const [w, h] = [view.getUint32(16), view.getUint32(20)]
  // the box in cells, each 2.55 times as tall as wide, has the picture's own shape to within half a cell
  const cellW = w / image.props.columns
  const spare = image.props.rows * cellW * 2.55 - h
  expect(spare).toBeGreaterThanOrEqual(-1) // never shorter than the picture's shape
  expect(spare).toBeLessThanOrEqual(cellW * 2.55)
  await ui.unmount()
})

test('cell_ratio is kept between 1.8 and 3, and anything else falls back to 2.55', () => {
  const got = [1, 5, 2.2, NaN, undefined].map((cell_ratio) => (applyOptions({ cell_ratio } as any), settings.cellRatio))
  expect(got).toEqual([1.8, 3, 2.2, 2.55, 2.55])
  applyOptions({})
})

test('one margin: the header and every card start one column in from the left and end one column before the right', () => {
  // at rest: a working card's glow and a call's line are meant to reach into the margin
  const base = demoState(8)
  const idle = { ...base, main: { status: 'idle', task: 'waiting for a task', doneAt: 0 }, agents: [], advisor: { ...base.advisor, status: 'idle' }, attention: null, calls: {}, tools: { ...base.tools, running: [] } }
  const { img } = drawDeckImage(idle, 8000, 62, 38, {})
  // the first and last columns of pixels that carry anything, over the whole picture
  let first = img.w
  let last = 0
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < img.w; x++) {
      if (img.data[(y * img.w + x) * 4 + 3] > 40) {
        if (x < first) first = x
        if (x > last) last = x
      }
    }
  }
  // within a pixel of antialiasing, and the same on both sides
  expect(Math.abs(first - 10)).toBeLessThanOrEqual(1)
  expect(Math.abs(img.w - 1 - last - 10)).toBeLessThanOrEqual(1)
})

test('a mid-height pane keeps both tiles', () => {
  const v = demoState(8)
  const noCmds = { ...v, cmdLog: { ...v.cmdLog, total: 0, failed: 0, items: [] } }
  const a = drawDeckImage(v, 8000, 62, 24, {}).img.data
  const b = drawDeckImage(noCmds, 8000, 62, 24, {}).img.data
  expect(a.length !== b.length || a.some((x: number, i: number) => x !== b[i])).toBe(true) // the scripts tile is there to differ
})

test('under a session name the header starts one gap down, so the two do not sit on each other', () => {
  const firstRow = (v: any) => {
    const { img } = drawDeckImage(v, 8000, 62, 38, {})
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] > 40) return y
    return -1
  }
  const base = { ...demoState(8), sessionName: '' }
  expect(firstRow({ ...base, sessionName: 'a session' }) - firstRow(base)).toBe(12)
  // the short strip still reports whole rows
  expect(Number.isInteger(drawDeckImage({ ...base, sessionName: 'a session' }, 8000, 62, 12, {}).rows)).toBe(true)
})

test('usage reads as one table: context, what fills it, then each limit on a row of its own; no trend lines unless asked', () => {
  const rows = hudPlan(demoState(14), 14000, 600, ['usage'], 30).find((c: any) => c.group === 'usage')!.rows
  expect(rows.map((r: any) => r.h)).toEqual([1, 1, 1, 1])
  applyOptions({})
  expect(settings.features.trends).toBe(false)
  applyOptions({ show_trends: true })
  expect(settings.features.trends).toBe(true)
  applyOptions({})
})

test('an agent that is waiting says so, and every running agent says since when', async () => {
  resetDeck()
  const started = new Date(2026, 11, 8, 10, 45).getTime()
  let list: any[] = [{ id: 'f1', kind: 'local_agent', status: 'waiting', type: 'code-review', description: '/code-review', label: 'waiting on 1 shell', model: 'claude-sonnet-5-5', startTime: started, tokenCount: 1 }]
  const $ = fake$({ agent: { list: async () => list } })
  await refreshAgents($)
  const a = snapshot(NOW).agents[0]
  expect([a.status, a.waiting, sinceText(a.startedAt)]).toEqual(['running', true, 'since 10:45'])
  const text = agentRows(el('Box'), el('Text'), snapshot(NOW).agents).map(flatNode).join('\n')
  for (const part of ['code-review', 'waiting', '/code-review', 'waiting on 1 shell', 'since 10:45']) expect(text).toContain(part)
  // back at work: no longer waiting
  list = [{ ...list[0], status: 'running', label: 'Reading a file' }]
  await refreshAgents($)
  expect(snapshot(NOW).agents[0].waiting).toBe(false)
  expect(sinceText(500)).toBe('') // not a real date: nothing claimed
})

test('the pane draws the picture in three, and while a call runs only the two strips are repainted', async ($, on) => {
  const clock = mock.clock(on)
  resetDeck()
  const blits: string[] = []
  const deckSources: string[] = []
  on('ui.blit', ($: any, e: any) => (blits.push(e.key), e.key === 'deck' && deckSources.push(e.source.png), { value: {} }))
  on('tool.call', () => ({ result: 'x' }))
  // a narrow pane: the one-column layout, whose calls run in the margins
  const ui = await $.ui.mount({ ...DECK, props: { ...DECK.props, bodyColumns: 64 }, surface: 'terminal' })
  for (const key of ['beam-l', 'deck', 'beam-r']) expect(await ui.find({ key })).toBeDefined()
  await $.tool.call({ tool: 'Read', file_path: '/w/a.ts', tool_use_id: 'r1' })
  await ui.find({ key: 'deck' }) // the redraw the call asked for, which notes its line
  await clock.advance(400)
  expect(blits).toContain('beam-l')
  expect(new Set(deckSources).size).toBeLessThanOrEqual(1) // only the probe, with the picture already shown
  await ui.unmount()
})

test('while a call stays under way the middle picture is not redrawn on a clock', async ($, on) => {
  const clock = mock.clock(on)
  resetDeck()
  const blits: string[] = []
  const deckSources: string[] = []
  on('ui.blit', ($: any, e: any) => (blits.push(e.key), e.key === 'deck' && deckSources.push(e.source.png), { value: {} }))
  let end = (_: unknown) => {}
  on('tool.call', () => new Promise((resolve) => (end = resolve)) as any)
  const ui = await $.ui.mount({ ...DECK, props: { ...DECK.props, bodyColumns: 64 }, surface: 'terminal' })
  const call = $.tool.call({ tool: 'Bash', command: 'sleep 20', tool_use_id: 'b1' })
  await ui.find({ key: 'deck' })
  await clock.advance(10000)
  expect(blits).toContain('beam-r')
  expect(blits).not.toContain('beam-l') // a command's line runs on the right only
  expect(new Set(deckSources).size).toBeLessThanOrEqual(1) // only the probe, with the picture already shown
  end({ result: 'x' })
  await call
  await ui.unmount()
})

test('a thin line is not lost when the picture is brought down to smaller cells', () => {
  const img = { w: 10, h: 10, data: new Uint8Array(400) }
  // one row of pixels, at every height it may fall
  for (let row = 0; row < 10; row++) {
    img.data.fill(0)
    for (let x = 0; x < 10; x++) img.data.set([200, 100, 50, 255], (row * 10 + x) * 4)
    const small = resample(img, 8, 8)
    const alpha = [...Array(8).keys()].reduce((s, y) => s + small.data[y * 8 * 4 + 3], 0)
    expect(Math.abs(alpha - 255 * 0.8)).toBeLessThan(3) // all of it is still there, spread over what covers it
    const lit = [...Array(8).keys()].find((y) => small.data[y * 8 * 4 + 3] > 0)!
    expect([...small.data.slice(lit * 32, lit * 32 + 3)]).toEqual([200, 100, 50]) // its colour is its own
  }
})

test('the cell size is taken only when it can be one; commands lose their cd, file names their middle', () => {
  expect(parseCell('8 20\n')).toEqual({ w: 8, h: 20 })
  for (const bad of ['', '0 0', 'x', '8', '900 20']) expect(parseCell(bad)).toBe(null)
  expect(withoutCd('cd ~/a/b && git add x')).toBe('git add x')
  expect(withoutCd('cd "/a b"; cd c && ls')).toBe('ls')
  expect(withoutCd('cd /only')).toBe('cd /only')
  expect(withoutCd('cd\nmake && make install')).toBe('cd\nmake && make install')
  expect(withoutCd('echo cd x && ls')).toBe('echo cd x && ls')
  expect(fitMiddle('tools-github-profile-card.md', 20 * CW)).toBe('tools-git…le-card.md')
  expect(fitMiddle('log.md', 20 * CW)).toBe('log.md')
})

test('a terminal that will not draw the picture gets the text version, and /deck asks again', async ($, on) => {
  const clock = mock.clock(on)
  resetDeck()
  on('ui.blit', () => ({ value: { deny: 'the Image draws its alt there' } }))
  const ui = await $.ui.mount({ ...DECK, props: { ...DECK.props, bodyColumns: 64 }, surface: 'terminal' })
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  await clock.advance(1000) // the probe goes out
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  await ui.unmount()
})

test('where the cells are small the three pictures are made to their size', async ($, on) => {
  const clock = mock.clock(on)
  resetDeck()
  on('process.run', () => ({ value: { exitCode: 0, stdout: '8 20\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const ui = await $.ui.mount({ ...DECK, props: { ...DECK.props, bodyColumns: 64 }, surface: 'terminal' })
  await clock.advance(30000) // the pane asks the terminal again every half minute
  for (const key of ['beam-l', 'deck', 'beam-r']) {
    const image: any = await ui.find({ key })
    const bytes = fromBase64(image.props.source.png)
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([image.props.columns * 8, image.props.rows * 20])
  }
  await ui.unmount()
})

test('a call\'s line starts at the middle of the main card\'s side and ends at the middle of the card it uses', () => {
  const base = demoState(8)
  const idle = { ...base, main: { status: 'driving', task: 'x', doneAt: 0 }, agents: [], advisor: { ...base.advisor, status: 'idle' }, attention: null, calls: { files: true, scripts: false } }
  const split = drawDeckImage(idle, 8000, 62, 38, { split: true })
  expect(split.beams).toHaveLength(1)
  const [from, to] = [split.beams[0].pts[0], split.beams[0].pts[split.beams[0].pts.length - 1]]
  expect([from[0], to[0]]).toEqual([7, 7]) // both just off the cards' left edge, inside the margin
  // the strip carries the line; the same moment drawn in one picture has it too
  const strip = beamStrip({ w: 10, h: split.img.h, data: new Uint8Array(10 * split.img.h * 4) }, split.beams, 'left', 0, 8000)
  expect(strip.data.some((x: number) => x !== 0)).toBe(true)
  const other = beamStrip({ w: 10, h: split.img.h, data: new Uint8Array(10 * split.img.h * 4) }, split.beams, 'right', 610, 8000)
  expect(other.data.every((x: number) => x === 0)).toBe(true)
})
