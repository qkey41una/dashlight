// A scripted run for trying the dashboard without a real session. It is a pure
// function of time, so the same second always draws the same picture.
export const DEMO_SECONDS = 34

const clamp01 = (x) => Math.max(0, Math.min(1, x))
const between = (t, a, b) => t >= a && t < b

// What fills the window as the conversation grows: the fixed parts stay, the messages take the rest
function demoBreakdown(ctx) {
  const max = 200000
  const used = Math.round(ctx * max)
  const system = 14000
  const mcp = 9000
  const memory = 6000
  const messages = Math.max(1000, used - system - mcp - memory)
  const mk = (id, tokens) => ({ id, tokens, frac: tokens / max })
  return { segs: [mk('system', system), mk('mcp', mcp), mk('memory', memory), mk('messages', messages), mk('buffer', 33000)], max }
}

// Two background shells: a dev server that keeps running, and a test run that ends. The server's line is
// open from 22s on, to show the output under it.
function demoShells(t) {
  if (t < 4) return null
  const testDone = t >= 19
  const items = [
    { id: 'demo1', command: 'npm run dev', status: 'running', exit: null, sinceMs: Math.round((t - 4 + 192) * 1000), quietMs: null, open: t >= 22, tail: ['VITE v5.4  ready in 312 ms', '  Local:   http://localhost:5173/', '  press h + enter to show help', '[hmr] updated /src/auth/session.ts'], tailNote: '' },
    { id: 'demo2', command: 'npm test -- --watch=false', status: testDone ? 'done' : 'running', exit: testDone ? 0 : null, sinceMs: Math.round(Math.max(0, t - 8) * 1000), quietMs: null, open: false, tail: [], tailNote: '' },
  ]
  return { items, more: 0, running: testDone ? 1 : 2 }
}

// The files the two edits touched, in the order they came
function demoFiles(t) {
  const list = [['src/auth/session.ts', 42, 7, 9], ['src/auth/cache.ts', 9, 3, 18]]
  return list.filter((f) => t >= f[3]).map(([path, added, removed]) => ({ path: '/work/my-project/' + path, added, removed }))
}

// What the demo's turn has done by second t: the turn starts at 1s, the run ends at 28s
const TURN_START = 1
const TURN_END = 28
// two edits, at 9s (+42 -7) and 18s (+9 -3): the same two lines the log shows
const edits = (t) => [t >= 9 ? [42, 7] : null, t >= 18 ? [9, 3] : null].filter(Boolean)

function demoChanges(t) {
  // the session total is the sum of the files listed on the changes card, so the two always agree
  const files = demoFiles(t)
  if (files.length === 0) return null
  return { added: files.reduce((s, f) => s + f.added, 0), removed: files.reduce((s, f) => s + f.removed, 0), files: files.length }
}

// One permission check about every 0.7s while the turn runs: mostly allowed by a rule, a few asked
// (blue once answered, amber while waiting), one denied at the test failure
function demoGate(t) {
  if (t < TURN_START) return null
  const n = Math.min(38, Math.floor((Math.min(t, TURN_END) - TURN_START) / 0.7) + 1)
  const cells = []
  for (let i = 0; i < n; i++) {
    const born = TURN_START + i * 0.7
    const asks = i % 9 === 4
    const status = i === 15 ? 'denied' : asks ? (t - born < 1.4 && t < TURN_END ? 'pending' : 'approved') : 'allowed'
    cells.push({ status, sub: i % 5 === 3 })
  }
  const counts = { allowed: 0, approved: 0, pending: 0, denied: 0 }
  for (const c of cells) counts[c.status] += 1
  return { cells: cells.slice(-40), counts }
}

function demoReceipt(t, cost) {
  if (t < TURN_START) return null
  const live = t < TURN_END
  const e = edits(t)
  const upto = Math.min(t, TURN_END)
  return {
    live,
    durationMs: Math.round((upto - TURN_START) * 1000),
    calls: Math.floor((upto - TURN_START) * 0.9),
    edits: e.length,
    errors: t >= 10.5 ? 1 : 0,
    spawns: (t >= 6 ? 1 : 0) + (t >= 6.5 ? 1 : 0),
    added: e.reduce((s, x) => s + x[0], 0),
    removed: e.reduce((s, x) => s + x[1], 0),
    denied: t >= 11 ? 1 : 0,
    cost: Math.max(0, cost - 0.02),
  }
}

// The files read and saved so far, newest first, in the shape the activity list reads
function demoFileLog(t) {
  const files = [
    ['/Users/dev/my-project/docs/architecture.md', 'read', 2],
    ['/Users/dev/my-project/src/auth/session.ts', t > 9 ? 'write' : 'read', 2],
    ['/Users/dev/my-project/rules/coding-style.md', 'read', 1],
    ['/Users/dev/my-project/CLAUDE.md', 'read', 1],
    ['/Users/dev/.claude/skills/kb-ingest/SKILL.md', 'read', 1],
  ].slice(0, 1 + Math.min(4, Math.floor(t / 3)))
  const items = files.map(([path, kind, count], i) => ({ key: 'file:' + path, path, kind, count, at: 1000 * (files.length - i), open: false }))
  const write = items.filter((f) => f.kind === 'write').length
  return { total: items.length, read: items.length - write, write, open: false, items: items.slice(0, 6), more: 0 }
}

// The commands run so far, newest first
function demoCmdLog(t) {
  const all = [
    { key: 'cmd:1', command: 'git status --short', status: 'done' },
    { key: 'cmd:2', command: 'npm run build', status: 'done' },
    { key: 'cmd:3', command: 'npm test -- auth', status: t >= 10.5 ? 'failed' : 'done' },
    { key: 'cmd:4', command: 'npm test', status: t < 14 ? 'running' : 'done' },
  ].slice(0, Math.max(1, Math.min(4, Math.floor(t / 4) + 1)))
  const items = all.reverse().map((c) => ({ ...c, ranMs: 1200, open: false, out: [] }))
  return { total: items.length + 20, failed: items.filter((c) => c.status === 'failed').length, open: false, items, more: 0 }
}

export function demoState(t) {
  const ctx = 0.08 + 0.38 * clamp01(t / 28)
  const cost = 0.02 + 0.39 * clamp01(t / 28)
  const consultPlan = between(t, 2, 5)
  const consultErr = between(t, 14, 17)
  const consultDone = between(t, 22, 25)
  const driving = t >= 5 && t < 25
  const swarmDone = clamp01((t - 6) / 7)
  const checkerFail = between(t, 10, 14)
  const checkerPass = t >= 18

  const state = {
    demo: true,
    model: 'Opus 5.5',
    effort: 'high',
    ctx: { pct: Math.round(ctx * 100), tokens: Math.round(ctx * 200000), window: 200000 },
    cost,
    project: 'my-project',
    branch: 'main',
    dirty: t > 9,
    elapsedMs: (12 * 60 + t) * 1000,
    switched: between(t, 20, 27) ? { from: 'Sonnet 5.5', to: 'Opus 5.5' } : null,
    limits: [
      { label: '5h', pct: 23 + Math.round(t / 4), resetsInMs: (3 * 60 + 12) * 60000 - t * 1000, outInMs: t > 8 ? (58 - t) * 60000 : null },
      { label: '7d', pct: 41, resetsInMs: 3 * 24 * 3600000 },
    ],
    // a climb with a compaction in the middle, so the line has something to show
    trends: [
      { label: 'ctx', kind: 'ctx', marks: [13.5 / 23], values: Array.from({ length: 24 }, (_, i) => Math.round(i < 14 ? 20 + i * 3.2 : 14 + (i - 14) * 2.6)) },
      { label: '5h', kind: 'limit', values: Array.from({ length: 24 }, (_, i) => Math.round(10 + 14 * (i / 23) + Math.sin(i / 2) * 1.5)) },
    ],
    changes: demoChanges(t),
    gate: demoGate(t),
    receipt: demoReceipt(t, cost),
    mode: 'auto',
    // the run stops for a permission at 11.6s, just when the failing test is denied one
    attention: between(t, 11.6, 13.6) ? { label: 'permission', sinceMs: Math.round((t - 11.6) * 1000) } : null,
    git: { files: 2 + edits(t).length, ahead: 2, behind: 0 },
    files: demoFiles(t),
    shells: demoShells(t),
    breakdown: demoBreakdown(ctx),
    compact: t > 13.5 ? { count: 1, agoMs: Math.round((t - 13.5) * 60000), trigger: 'auto', before: 160000, after: 34000 } : null,
    cache: { ratio: 94, warm: true, leftMs: (4 * 60 - (t % 30) * 8) * 1000 },
    env: { claudeMd: 2, rules: 3, mcp: 4, hooks: 16, unreadable: false },
    tools: {
      counts: [
        { name: 'Bash', ok: 9 + Math.floor(t * 0.5), fail: 0, at: 9 },
        { name: 'Bash', ok: 0, fail: t >= 10.5 ? 1 : 0, at: 1 },
        { name: 'Read', ok: 3 + Math.floor(t / 3), fail: 0, at: 8 },
        { name: 'Edit', ok: t > 9 ? 2 : 0, fail: 0, at: 7 },
        { name: 'Skill', ok: 1, fail: 0, at: 6 },
      ].filter((c) => c.ok + c.fail > 0),
      running: driving && Math.floor(t) % 4 < 3 ? [{ name: 'Edit', detail: 'auth/session.ts' }] : [],
    },
    todos: { done: Math.min(4, Math.floor(t / 6)), total: 5, current: 'Port the auth module to Rust' },
    docs: [
      { name: 'docs/architecture.md', type: 'doc', kind: 'read', count: 2 },
      { name: 'rules/coding-style.md', type: 'rule', kind: 'read', count: 1 },
      { name: 'kb-ingest/SKILL.md', type: 'skill', kind: 'read', count: 1 },
      { name: 'CLAUDE.md', type: 'claude', kind: 'read', count: 1 },
      { name: 'MEMORY.md', type: 'memory', kind: t > 22 ? 'write' : 'read', count: 3 },
    ].slice(0, 1 + Math.min(4, Math.floor(t / 3))),
    docsTotals: { read: 4 + Math.floor(t / 4), write: t > 22 ? 1 : 0 },
    // the same lists a real session has, so the demo shows the activity list the pane draws for them
    fileLog: demoFileLog(t),
    cmdLog: demoCmdLog(t),
    // a read, then a command, as the run goes: what the lines from the main card show
    // (none while the run is stopped for a permission)
    calls: { files: t > 5 && t < 26 && !between(t, 11.6, 13.6) && t % 6 < 2, scripts: t > 5 && t < 26 && !between(t, 11.6, 13.6) && t % 6 >= 3 && t % 6 < 5 },
    main: {
      status: t < 2 ? 'idle' : t < 5 ? 'planning' : t < 25 ? 'driving' : t < 28 ? 'verifying' : 'done',
      task: t < 2 ? 'waiting for a task' : t < 5 ? 'new task received · planning' : t < 25 ? 'drives the build · writes diffs · runs tests' : t < 28 ? 'verify · all checks passed' : 'shipped · all checks passed',
    },
    advisor: {
      label: 'Fable 5.2',
      status: consultPlan || consultErr || consultDone ? 'consulting' : 'idle',
      consults: (t > 5 ? 1 : 0) + (t > 17 ? 1 : 0) + (t > 25 ? 1 : 0),
      chips: [
        { key: 'plan', label: 'before a plan locks', hint: 'what did the plan miss?', lit: consultPlan, done: t >= 5 },
        { key: 'error', label: 'error repeats twice', hint: 'root cause or rabbit hole?', lit: consultErr, done: t >= 17 },
        { key: 'done', label: 'before calling done', hint: 'did the diff break anything?', lit: consultDone, done: t >= 25 },
      ],
    },
    agents: [],
    log: [],
  }

  if (t >= 6) {
    const chips = ['grep', 'files', 'tags', 'docs', 'specs', 'summary']
    const n = Math.round(swarmDone * chips.length)
    state.agents.push({
      id: 'a1',
      kind: 'swarm',
      label: 'Haiku 5.5',
      role: 'swarm ×6',
      status: swarmDone >= 1 ? 'done' : 'running',
      cost: 0.02 + 0.05 * clamp01((t - 6) / 7),
      ctxPct: Math.round(8 + 24 * clamp01((t - 6) / 7)),
      task: 'bulk work',
      detail: 'medium',
      chips: chips.map((c, i) => ({ label: c, state: i < n ? 'done' : i === n && swarmDone < 1 ? 'running' : 'wait' })),
    })
    state.agents.push({
      id: 'a2',
      kind: 'checker',
      cost: 0.03 + 0.12 * clamp01((t - 8) / 14),
      ctxPct: Math.round(12 + 52 * clamp01((t - 8) / 14)),
      label: 'Sonnet 5.5',
      role: 'checker',
      status: t < 9 ? 'waiting' : checkerPass ? (t >= 22 ? 'done' : 'running') : checkerFail ? 'failed' : 'running',
      task: 'tries to break it',
      detail: t < 9 ? 'changes nothing' : checkerFail ? '12/14 failed again' : checkerPass ? '14/14 tests passed' : 'npm test',
      chips: [],
    })
  }

  const log = []
  const add = (at, who, text, kind) => {
    if (t >= at) log.push({ at, who, text, kind: kind || 'info' })
  }
  add(20, 'model', 'switched Sonnet 5.5 > Opus 5.5')
  add(2.5, 'advisor', 'plan check · what did the plan miss?')
  add(5, 'advisor', 'reviewed · plan holds')
  add(6, 'haiku', 'spawned · swarm ×6')
  add(6.5, 'sonnet', 'spawned · checker')
  add(7, 'main', 'Read architecture.md')
  add(9, 'update', 'src/auth/session.ts  +42 -7', 'edit')
  add(9.5, 'main', 'Bash npm test -- auth  done')
  add(10.5, 'sonnet', 'npm test  2 failed', 'error')
  add(13, 'haiku', 'scanned 214 files · pulled auth docs', 'done')
  add(14.5, 'advisor', 'root cause: stale session cache')
  add(17, 'advisor', 'reviewed')
  add(17.5, 'main', 'Read cache.ts')
  add(18, 'update', 'src/auth/cache.ts  +9 -3', 'edit')
  add(19, 'main', 'Bash npm test  done')
  add(20, 'sonnet', 'npm test  14 passed', 'done')
  add(22.5, 'advisor', 'before done: diff verified clean')
  add(25, 'main', 'shipped · verified', 'done')
  state.log = log.slice(-8)
  return state
}
