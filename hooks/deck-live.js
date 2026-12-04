// The live agent dashboard: keeps the session's state, updates it from real events, turns it into
// the plain "view" the picture draws (the demo builds the same view), and builds the pane.
// Every function that takes `$` only reads or draws; none changes what a tool, turn or agent does.
import { drawDeckImage } from './deck-img.js'
import { textRows } from './deck-text.js'
import { COLORS, settings, hex } from './settings.js'
import { demoState, DEMO_SECONDS } from './deck-demo.js'
import { encodePng } from './png.js'
import { CW } from './px.js'
import { toBase64 } from './b64.js'

export const DECK_PANE = 'deck'
const MAX_LOG = 40
const MAX_DOCS = 24
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const SWITCH_SHOWN_MS = 40000
const LIMIT_LABEL = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }

let state = freshState()
let demoStart = null
let timer = null
let view = { cols: 0, rasterRows: 0, avail: 0 }
let lastEventAt = 0
let busy = false
let slowTimer = null
let lastLayout = null
const IDLE_STOP_MS = 600000

function freshState() {
  return {
    model: '',
    effort: '',
    mode: '',
    project: '',
    branch: '',
    dirty: false,
    startedAt: null,
    sessionName: '',
    switches: [],
    env: null,
    ctx: { pct: 0, tokens: 0, window: 0 },
    cost: null,
    limits: [],
    tools: { counts: new Map(), running: new Map() },
    todos: null,
    docs: [],
    docsTotals: { read: 0, write: 0 },
    main: { status: 'idle', task: 'waiting for a task', doneAt: 0 },
    advisor: {
      label: 'Advisor',
      status: 'idle',
      consults: 0,
      open: new Set(),
      chips: [
        { key: 'plan', label: 'before a plan locks', hint: '', lit: false, done: false },
        { key: 'error', label: 'error repeats twice', hint: '', lit: false, done: false },
        { key: 'done', label: 'before calling done', hint: '', lit: false, done: false },
      ],
    },
    agents: [],
    log: [],
    prompt: '',
    turn: { edits: 0, errors: 0, errorStreak: 0, calls: 0 },
  }
}

// ---------------------------------------------------------------- helpers

// Mask anything that looks like a credential before it is drawn or logged
export function redact(text) {
  const NAME = '[A-Za-z0-9_]*(?:api[_-]?key|token|secret|password|passwd|authorization|credential)[A-Za-z0-9_]*'
  return (
    text
      .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, (m) => m.split(/\s+/)[0] + ' ***')
      .replace(/\b(sk|pk|rk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{12,}/g, '$1-***')
      // NAME=value, NAME: value, including quoted values and a Bearer/Basic prefix already masked. A
      // count such as max_tokens=4096 is not a secret; a number after any other name still is.
      .replace(new RegExp('(' + NAME + ')["\']?\\s*[=:]\\s*(?:"[^"]*"|\'[^\']*\'|(?:(?:Bearer|Basic)\\s+)?\\S+)', 'gi'), (m, name) => (/tokens$/i.test(name) && /[=:]\s*["']?\d+["']?$/.test(m) ? m : name + '=***'))
      // mysql -pSECRET: the password follows -p with no space
      .replace(/(\bmysql(?:dump)?\b[^\n]*?\s)-p(\S+)/g, '$1-p***')
      // user:password@host in a URL, and curl -u user:password
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+):[^\s/@]+@/gi, '$1:***@')
      .replace(/(\s-u\s+)[^\s:]+:\S+/g, '$1***')
      // --token X, --password X, --api-key=X
      .replace(/(--[A-Za-z-]*(?:token|password|passwd|secret|api-?key)[A-Za-z-]*)(?:=|\s+)(?:"[^"]*"|'[^']*'|\S+)/gi, '$1 ***')
  )
}

function clean(text, max) {
  const one = redact(String(text || '')).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  return one.length > max ? one.slice(0, max - 1) + '…' : one
}

// 'claude-sonnet-5-5' -> 'Sonnet 5.5'
export function prettyModel(id) {
  const text = String(id || '')
  // 'claude-sonnet-5-5', 'claude-opus-4-20250514', and the older 'claude-3-5-sonnet-20241022'
  let m = /(opus|sonnet|haiku|fable)[-_ ]?(\d{1,2})(?!\d)(?:[-_.](\d{1,2})(?!\d))?/i.exec(text)
  let family
  let major
  let minor
  if (m) {
    family = m[1]
    major = m[2]
    minor = m[3]
  } else {
    m = /(\d{1,2})[-_.](\d{1,2})[-_ ](opus|sonnet|haiku|fable)/i.exec(text)
    if (m) {
      family = m[3]
      major = m[1]
      minor = m[2]
    } else {
      // 'claude-3-sonnet-20240229': a version and a family, no minor
      m = /(\d{1,2})[-_ ](opus|sonnet|haiku|fable)/i.exec(text)
      if (!m) return text ? clean(text, 14) : ''
      family = m[2]
      major = m[1]
    }
  }
  return family[0].toUpperCase() + family.slice(1).toLowerCase() + ' ' + major + (minor ? '.' + minor : '')
}

function kindOf(model, type) {
  const s = (model + ' ' + type).toLowerCase()
  if (s.includes('haiku')) return 'swarm'
  if (s.includes('sonnet')) return 'checker'
  return 'other'
}

function roleOf(kind, type) {
  if (kind === 'swarm') return 'swarm'
  if (kind === 'checker') return 'checker'
  return clean(String(type).split(':').pop(), 12)
}

function baseName(path) {
  const i = String(path).lastIndexOf('/')
  return i < 0 ? String(path) : String(path).slice(i + 1)
}

// The target a tool call is aimed at, short: a file's name, a search pattern, the start of a command
function targetOf(e) {
  for (const key of ['file_path', 'path', 'notebook_path']) if (typeof e[key] === 'string' && e[key] !== '') return clean(baseName(e[key]), 28)
  for (const key of ['pattern', 'command', 'url', 'query']) if (typeof e[key] === 'string' && e[key] !== '') return clean(e[key], 28)
  return ''
}

// 'mcp__linear__create_issue' -> 'linear:create_issue'
function toolLabel(name) {
  const s = String(name)
  if (s.startsWith('mcp__')) {
    const parts = s.split('__')
    return parts.length >= 3 ? parts[1] + ':' + parts.slice(2).join('_') : s
  }
  return s
}

function describe(e) {
  const target = targetOf(e)
  return toolLabel(e.tool) + (target ? ' ' + target : '')
}

// A tool result that refuses the call: `deny` set to something other than undefined, null or false
export function isDenied(result) {
  return Boolean(result) && result.deny !== undefined && result.deny !== null && result.deny !== false
}

function say(now, who, text, kind) {
  state.log.push({ at: now, who, text: clean(text, 200), kind: kind || 'info' })
  if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG)
}

function cardOf(id) {
  return state.agents.find((a) => a.id === id)
}

function lightChip(key) {
  const c = state.advisor.chips.find((x) => x.key === key)
  if (c) c.lit = true
  return c
}

// Wall-clock milliseconds, for working out how long until a rate limit resets
function wallNow() {
  try {
    return Date.now()
  } catch (err) {
    return null
  }
}

// ---------------------------------------------------------------- session facts

export async function setSession($, cwd) {
  // When the session truly began (a resumed session counts from its first launch), in the same
  // milliseconds as $.clock.now(); this module's own start only if the engine does not say
  state.startedAt = await $.clock.now()
  try {
    const usage = await $.session.usage()
    if (usage && Number.isFinite(usage.startedAt) && usage.startedAt > 0) state.startedAt = usage.startedAt
  } catch (err) {
    // keep the fallback
  }
  const parts = String(cwd).split('/').filter((p) => p !== '')
  state.project = parts.length > 0 ? parts[parts.length - 1] : ''
}

export function setEnv(env) {
  state.env = env
}

// The git branch, and whether the tree has changes. Not a repository: both stay empty.
export async function refreshGit($, cwd) {
  try {
    const branch = await $.process.run(['git', 'branch', '--show-current'], { cwd, timeoutMs: 4000 })
    if (branch.exitCode !== 0) {
      state.branch = ''
      state.dirty = false
    } else {
      let name = String(branch.stdout).trim()
      if (name === '') {
        const head = await $.process.run(['git', 'rev-parse', '--short', 'HEAD'], { cwd, timeoutMs: 4000 })
        name = head.exitCode === 0 ? String(head.stdout).trim() : ''
      }
      const status = await $.process.run(['git', 'status', '--porcelain'], { cwd, timeoutMs: 4000 })
      state.branch = name
      state.dirty = status.exitCode === 0 && String(status.stdout).trim() !== ''
    }
  } catch (err) {
    state.branch = ''
    state.dirty = false
  }
  try {
    await touch($)
  } catch (err) {
    // display only
  }
}

// The session's name, as Claude Code keeps it in the transcript: a name set with /rename or --name
// ("custom-title") beats the title it generated ("ai-title"). Newest entry of each kind wins.
// Returns { name, custom }: `custom` says which kind the name is.
export function findTitleKind(text) {
  let generated = ''
  const lines = String(text).split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    const isCustom = line.includes('"type":"custom-title"')
    if (!isCustom && !(generated === '' && line.includes('"type":"ai-title"'))) continue
    try {
      const o = JSON.parse(line)
      if (isCustom && typeof o.customTitle === 'string' && o.customTitle.trim() !== '') return { name: clean(o.customTitle, 80), custom: true }
      if (!isCustom && typeof o.aiTitle === 'string' && o.aiTitle.trim() !== '') generated = clean(o.aiTitle, 80)
    } catch (err) {
      // a line cut in half at the edge of what was read
    }
  }
  return { name: generated, custom: false }
}

export function findTitle(text) {
  return findTitleKind(text).name
}

// Read the title from the end of the transcript, then from its start. The generated title is
// written early and repeated, but a name set with --name or /rename may lie outside the last chunk,
// so a title that is not a custom one never ends the search. A long transcript is never read whole.
export async function refreshTitle($) {
  try {
    const info = await $.session.info()
    const path = info && info.transcriptPath
    if (!path) return
    const size = (await $.fs.stat(path)).size
    const CHUNK = 1048576
    let found = findTitleKind(await $.fs.read(path, { offset: Math.max(0, size - CHUNK), length: Math.min(size, CHUNK) }))
    if (!found.custom && size > CHUNK) {
      const head = findTitleKind(await $.fs.read(path, { offset: 0, length: CHUNK }))
      if (head.custom || found.name === '') found = head
    }
    if (found.name !== '' && found.name !== state.sessionName) {
      state.sessionName = found.name
      await touch($)
    }
  } catch (err) {
    // no name is shown; nothing else is affected
  }
}

// ---------------------------------------------------------------- events

export async function onTurnStart($, e) {
  if (e.agentId !== undefined) return
  const now = await $.clock.now()
  state.main = { status: 'planning', task: 'new task received · planning', doneAt: 0 }
  state.turn = { edits: 0, errors: 0, errorStreak: 0, calls: 0 }
  state.advisor.chips.forEach((c) => {
    c.lit = false
    c.done = false
  })
  if (typeof e.text === 'string' && e.text !== '') {
    state.prompt = clean(e.text, 200)
    say(now, 'you', e.text)
  }
  await touch($)
}

export async function onTurnStep($, e) {
  if (e.agentId !== undefined) return
  const now = await $.clock.now()
  const model = prettyModel(e.model)
  if (model !== '' && state.model !== '' && model !== state.model) {
    state.switches.push({ from: state.model, to: model, at: now })
    if (state.switches.length > 20) state.switches.shift()
    say(now, 'model', 'switched ' + state.model + ' > ' + model)
  }
  if (model !== '') state.model = model
  if (e.effort !== undefined) state.effort = String(e.effort)
  await touch($)
}

export async function onStepDone($, e, result) {
  if (!result || !result.usage) return
  const tokens = (result.usage.input_tokens || 0) + (result.usage.output_tokens || 0)
  if (e.agentId === undefined) return
  const card = cardOf(e.agentId)
  if (card) {
    card.steps += 1
    card.tokens += tokens
    await touch($)
  }
}

// A tool call is starting: show it as running. Only the main loop's calls are counted, as claude-hud
// does; a subagent's calls show on its own card.
export async function onToolStart($, e) {
  const now = await $.clock.now()
  if (e.agentId === undefined) {
    state.tools.running.set(e.tool_use_id || String(now), { name: toolLabel(e.tool), detail: targetOf(e), at: now })
    state.turn.calls += 1
    state.main.status = state.main.status === 'planning' && state.turn.calls < 2 ? 'planning' : 'driving'
    state.main.task = describe(e)
  } else {
    const card = cardOf(e.agentId)
    if (card) card.detail = describe(e)
  }
  await touch($)
}

// The call finished (or threw: `result` is undefined then)
export async function onToolEnd($, e, result) {
  const now = await $.clock.now()
  const denied = isDenied(result)
  const failed = result === undefined || (!denied && result && result.isError === true)
  const text = describe(e)
  const edit = !denied && !failed && EDIT_TOOLS.has(e.tool)
  if (e.agentId === undefined) {
    if (e.tool_use_id) state.tools.running.delete(e.tool_use_id)
    else state.tools.running.clear()
    const name = toolLabel(e.tool)
    const tally = state.tools.counts.get(name) || { ok: 0, fail: 0, at: 0 }
    if (denied || failed) tally.fail += 1
    else tally.ok += 1
    tally.at = now
    state.tools.counts.set(name, tally)
    if (edit) state.turn.edits += 1
    state.turn.errorStreak = failed ? state.turn.errorStreak + 1 : 0
    if (failed) state.turn.errors += 1
    // The todo list: progress comes from the input of the call
    if (e.tool === 'TodoWrite' && !denied && !failed && Array.isArray(e.todos)) {
      const done = e.todos.filter((t) => t && t.status === 'completed').length
      const active = e.todos.find((t) => t && t.status === 'in_progress')
      state.todos = { done, total: e.todos.length, current: clean(active ? active.activeForm || active.content : '', 80) }
    }
  }
  const who = e.agentId === undefined ? 'main' : (cardOf(e.agentId) && cardOf(e.agentId).kind) || 'agent'
  if (denied) say(now, who, text + '  denied', 'error')
  else if (failed) say(now, who, text + '  failed', 'error')
  else if (edit) say(now, 'update', text, 'edit')
  await touch($)
}

function docType(path) {
  const name = baseName(path)
  if (path.includes('/.claude/projects/') && path.includes('/memory/')) return 'memory'
  if (name === 'SKILL.md' || path.includes('/skills/')) return 'skill'
  if (path.includes('/rules/')) return 'rule'
  if (/^(CLAUDE|AGENTS|MEMORY)(\.local)?\.md$/i.test(name)) return 'claude'
  return 'doc'
}

// A short name for the list: the skill's folder, the rule's file, otherwise the last two segments
function docName(path, type) {
  const parts = path.split('/').filter((p) => p !== '')
  if (type === 'skill' && baseName(path) === 'SKILL.md' && parts.length >= 2) return parts[parts.length - 2] + '/SKILL.md'
  if (type === 'rule') return 'rules/' + baseName(path)
  if (type === 'claude' || type === 'memory') return baseName(path)
  return parts.slice(-2).join('/')
}

// A markdown file was read or written, anywhere: rules, skills, CLAUDE.md, memory and the rest
export async function onDoc($, path, kind) {
  const now = await $.clock.now()
  const type = docType(path)
  const known = state.docs.find((d) => d.path === path)
  if (known) {
    known.count += 1
    known.kind = kind
    known.at = now
  } else {
    state.docs.push({ path, name: docName(path, type), type, kind, count: 1, at: now })
    if (state.docs.length > MAX_DOCS) {
      state.docs.sort((a, b) => b.at - a.at)
      state.docs.length = MAX_DOCS
    }
  }
  if (kind === 'write') state.docsTotals.write += 1
  else state.docsTotals.read += 1
  await touch($)
}

export async function onAgentSpawn($, e, started) {
  if (!started || isDenied(started) || !started.agentId) return
  const now = await $.clock.now()
  const model = prettyModel(started.model || e.model || '')
  const kind = kindOf(started.model || '', e.subagentType || '')
  const type = String(e.subagentType || 'agent')
  state.agents.push({
    id: started.agentId,
    kind,
    label: model || clean(type, 12),
    role: roleOf(kind, type),
    status: 'running',
    task: clean(e.description || type, 60),
    detail: 'starting',
    chips: [],
    steps: 0,
    tokens: 0,
    startedAt: now,
  })
  // Keep six cards: drop the oldest finished one first, and a running one only if all are running
  while (state.agents.length > 6) {
    const at = state.agents.findIndex((a) => a.status !== 'running')
    state.agents.splice(at < 0 ? 0 : at, 1)
  }
  say(now, kind === 'other' ? 'agent' : kind, 'spawned · ' + roleOf(kind, type))
  await touch($)
}

export async function onTurnComplete($, e) {
  const now = await $.clock.now()
  if (e.agentId === undefined) {
    // Nothing the advisor was asked can still be open when the turn is over
    state.advisor.open.clear()
    state.advisor.status = 'idle'
    state.advisor.chips.forEach((c) => (c.lit = false))
    state.tools.running.clear()
    // A turn cut short leaves no result to come: its agents are not still running. After a normal
    // answer a background agent may carry on, so those keep their state.
    if (e.reason !== 'answer') {
      for (const a of state.agents) {
        if (a.status === 'running') {
          a.status = 'stopped'
          a.detail = 'stopped'
        }
      }
    }
    state.main = { status: 'done', task: e.reason === 'answer' ? 'finished · ' + Math.round((e.durationMs || 0) / 1000) + 's' : String(e.reason), doneAt: now }
    await touch($)
    // Settle to idle after the card's 6 seconds even if nothing else happens
    $.clock.after(6100, () => $.ui.invalidate('ui.render'))
    return
  }
  const card = cardOf(e.agentId)
  if (card) {
    card.status = e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'stopped' : 'failed'
    card.detail = card.status === 'done' ? 'done · ' + Math.round((e.durationMs || 0) / 1000) + 's' : card.status
    say(now, card.kind === 'other' ? 'agent' : card.kind, card.detail, card.status === 'done' ? 'done' : 'error')
    await touch($)
  }
}

export async function onMeasure($, e) {
  state.ctx = {
    pct: Math.round(Number(e.context.percent) || 0),
    tokens: e.context.tokens ?? 0,
    window: e.context.window ?? 0,
  }
  if (e.cost) state.cost = Number(e.cost.usd) || 0
  // Every window the plan reports (5 hour, 7 day, spend), kept with its reset time
  state.limits = (e.rateLimits || []).slice(0, 3).map((l) => ({
    label: LIMIT_LABEL[l.kind] || String(l.kind).replace(/_/g, ' ').slice(0, 6),
    pct: Math.round(Number(l.percentUsed) || 0),
    resetsAt: typeof l.resetsAt === 'string' ? l.resetsAt : null,
  }))
  await touch($)
}

// A server-side advisor consult shows only in the assistant's rows: its text is
// encrypted, so the dashboard counts and times it but cannot show what it said.
export async function onAppend($, e) {
  if (e.agentId !== undefined || !e.message || e.message.type !== 'assistant') return
  const now = await $.clock.now()
  for (const block of e.message.content || []) {
    if (block.type === 'server_tool_use' && /advisor|architect/i.test(String(block.name || '')) && block.id) {
      if (state.advisor.open.has(block.id)) continue
      state.advisor.open.add(block.id)
      state.advisor.status = 'consulting'
      state.advisor.consults += 1
      // Which moment: before any edit is a plan, repeated errors, or after edits is "before done"
      const key = state.turn.errorStreak >= 2 ? 'error' : state.turn.edits > 0 ? 'done' : 'plan'
      lightChip(key)
      say(now, 'advisor', 'consult · ' + key + ' (inferred)')
    } else if (typeof block.type === 'string' && block.type.endsWith('_tool_result') && block.tool_use_id && state.advisor.open.has(block.tool_use_id)) {
      state.advisor.open.delete(block.tool_use_id)
      if (state.advisor.open.size === 0) {
        state.advisor.status = 'idle'
        state.advisor.chips.forEach((c) => {
          if (c.lit) {
            c.lit = false
            c.done = true
          }
        })
      }
      say(now, 'advisor', 'reviewed')
    }
  }
  await touch($)
}

// ---------------------------------------------------------------- the view

// The plain structure the picture draws. The demo's state is already in this shape.
export function viewOf(st, now) {
  const wall = wallNow()
  const last = st.switches.length > 0 ? st.switches[st.switches.length - 1] : null
  const switched = last && now - last.at < SWITCH_SHOWN_MS ? { from: last.from, to: last.to } : null
  const counts = []
  for (const [name, t] of st.tools.counts) {
    if (t.ok > 0) counts.push({ name, ok: t.ok, fail: 0, at: t.at })
    if (t.fail > 0) counts.push({ name, ok: 0, fail: t.fail, at: t.at })
  }
  counts.sort((a, b) => b.ok + b.fail - (a.ok + a.fail) || b.at - a.at)
  const main = st.main.status === 'done' && st.main.doneAt > 0 && now - st.main.doneAt > 6000 ? { status: 'idle', task: 'waiting for a task', doneAt: 0 } : st.main
  return {
    demo: false,
    model: st.model,
    effort: st.effort,
    project: st.project,
    branch: st.branch,
    dirty: st.dirty,
    sessionName: st.sessionName,
    elapsedMs: st.startedAt === null ? null : now - st.startedAt,
    switched,
    ctx: st.ctx,
    cost: st.cost,
    limits: st.limits.map((l) => ({
      label: l.label,
      pct: l.pct,
      resetsInMs: l.resetsAt !== null && wall !== null && Number.isFinite(Date.parse(l.resetsAt)) ? Date.parse(l.resetsAt) - wall : null,
    })),
    env: st.env,
    tools: { counts, running: Array.from(st.tools.running.values()).sort((a, b) => a.at - b.at) },
    todos: st.todos,
    docs: st.docs.slice().sort((a, b) => b.at - a.at),
    docsTotals: st.docsTotals,
    main,
    advisor: st.advisor,
    agents: st.agents,
    log: st.log,
    prompt: st.prompt,
  }
}

// ---------------------------------------------------------------- drawing

function currentView(now) {
  if (demoStart !== null) return demoState(((now - demoStart) / 1000) % DEMO_SECONDS)
  return viewOf(state, now)
}

function needsAnimation(v, now) {
  if (demoStart !== null) return true
  // A tool that is running is always real work, however long it takes; anything else that looks
  // busy is given up on after ten quiet minutes, so a lost event cannot keep the timer alive
  if (v.tools.running.length > 0) return true
  if (now !== undefined && now - lastEventAt > IDLE_STOP_MS) return false
  return (
    v.agents.some((a) => a.status === 'running') ||
    v.advisor.status === 'consulting' ||
    (v.main.status !== 'idle' && v.main.status !== 'done')
  )
}

function stopTimer() {
  if (timer !== null) {
    timer.cancel()
    timer = null
  }
}

function frameSource(v, now, cols, avail) {
  const { img, rows } = drawDeckImage(v, now, cols, avail)
  const png = encodePng(img.data, img.w, img.h)
  return { source: { png: toBase64(png) }, rows, columns: Math.round(img.w / CW) }
}

function startTimer($) {
  if (timer !== null) return
  // The picture repaints at the configured rate; the text version only redraws once a second
  const text = rendererNow() === 'text'
  timer = $.clock.every(text ? 1000 : Math.round(1000 / settings.fps), async () => {
    // A slow frame must not stack up behind itself
    if (busy) return
    busy = true
    try {
      const now = await $.clock.now()
      const v = currentView(now)
      if (text) {
        $.ui.invalidate('ui.render')
        if (!needsAnimation(v, now)) stopTimer()
        return
      }
      // The pane has not been drawn yet: nothing to paint. It starts the timer again when it is.
      if (view.cols === 0) {
        stopTimer()
        return
      }
      const frame = frameSource(v, now, view.cols, view.avail)
      if (frame.rows !== view.rasterRows) {
        // The picture changed height: a full redraw, not a repaint
        $.ui.invalidate('ui.render')
        return
      }
      const res = await $.ui.blit({ requestId: DECK_PANE, key: 'deck', source: frame.source })
      if (res && res.deny) {
        stopTimer()
        return
      }
      if (!needsAnimation(v, now)) stopTimer()
    } catch (err) {
      // A display failure never reaches the session: stop repainting rather than fail every tick
      stopTimer()
    } finally {
      busy = false
    }
  })
}

// Once a pane is up, redraw every 30 seconds so elapsed time and reset countdowns stay current
function keepFresh($) {
  if (slowTimer === null) slowTimer = $.clock.every(30000, () => $.ui.invalidate('ui.render'))
}

async function touch($) {
  $.ui.invalidate('ui.render')
  lastEventAt = await $.clock.now()
  if (needsAnimation(viewOf(state, lastEventAt), lastEventAt)) startTimer($)
}

export async function startDemo($) {
  demoStart = await $.clock.now()
  startTimer($)
  $.ui.invalidate('ui.render')
}

export function stopDemo($) {
  demoStart = null
  $.ui.invalidate('ui.render')
}

// The current view, for tests
export function snapshot(now) {
  return viewOf(state, now)
}

// What a brand-new session shows, for previews and tests
export function emptyView(now) {
  const st = freshState()
  st.project = 'my-project'
  st.env = { claudeMd: 1, rules: 1, mcp: 1, hooks: 16, unreadable: false }
  st.startedAt = 0
  return viewOf(st, now)
}

export function resetDeck() {
  state = freshState()
  demoStart = null
}

const whoColor = (who) =>
  ({ you: COLORS.text, advisor: COLORS.purple, sonnet: COLORS.blue, checker: COLORS.blue, haiku: COLORS.green, swarm: COLORS.green, update: COLORS.amber, main: COLORS.orange, agent: COLORS.amber, model: COLORS.amber }[who] || COLORS.soft)

// Which way to draw: what the user chose, or what the terminal can show
function rendererNow() {
  return settings.renderer === 'auto' ? settings.detected : settings.renderer
}

// The event log rows and the last prompt, as text. Used under the picture, and in text mode.
function logLines(Box, Text, lines) {
  return lines.map((l, i) =>
    Box({
      key: 'log-' + i,
      flexDirection: 'row',
      columnGap: 1,
      children: [
        Text({ color: hex(whoColor(l.who)), children: [('● ' + l.who).padEnd(10).slice(0, 10)] }),
        Text({ wrap: 'truncate-end', color: l.kind === 'error' ? hex(COLORS.red) : l.kind === 'done' ? hex(COLORS.green) : l.kind === 'edit' ? hex(COLORS.amber) : undefined, dimColor: l.kind === 'info', children: [l.text] }),
      ],
    }),
  )
}

// The session's name, above the picture: plain text, so Chinese and other scripts show
function titleRow(Box, Text, v) {
  if (!settings.features.session || !v.sessionName) return []
  return [Box({ key: 'title', flexDirection: 'row', columnGap: 1, children: [Text({ color: hex(COLORS.orange), children: ['\u25cf'] }), Text({ wrap: 'truncate-end', bold: true, children: [v.sessionName] })] })]
}

function promptLine(Box, Text, v) {
  if (v.prompt === '') return []
  return [Box({ key: 'prompt', flexDirection: 'row', children: [Text({ dimColor: true, children: ['> '] }), Text({ wrap: 'truncate-end', children: [v.prompt] })] })]
}

export async function paneTree($, e) {
  const { Box, Text, Image } = $.ui.resolve(e)
  // Two columns narrower than the pane body, so the right edge is never clipped
  const cols = Math.max(40, Math.min(200, e.props.bodyColumns - 2))
  const bodyRows = Math.max(6, e.props.scroll.bodyRows)
  const now = await $.clock.now()
  const v = currentView(now)
  keepFresh($)
  lastLayout = {
    bodyColumns: e.props.bodyColumns,
    bodyRows: e.props.scroll.bodyRows,
    placement: e.props.placement,
    viewport: e.viewport ? e.viewport.columns + 'x' + e.viewport.rows : 'unknown',
    renderer: rendererNow(),
  }

  if (rendererNow() === 'text') {
    // No picture: plain text rows, redrawn whenever something changes
    if (needsAnimation(v, now)) startTimer($)
    const rows = textRows({ Box, Text }, v, now)
    const room = Math.max(0, Math.min(8, bodyRows - rows.length - 2))
    const lines = settings.features.log && room > 0 ? v.log.slice(-room) : []
    return Box({ flexDirection: 'column', children: [...titleRow(Box, Text, v), ...rows, ...logLines(Box, Text, lines), ...promptLine(Box, Text, v)] })
  }

  const textRowsWanted = settings.features.log ? Math.max(3, Math.min(9, Math.floor(bodyRows * 0.22))) : 1
  const avail = Math.max(5, Math.min(250, bodyRows - textRowsWanted - 1 - (settings.features.session && v.sessionName ? 1 : 0)))
  const frame = frameSource(v, now, cols, avail)
  const rasterRows = Math.max(1, frame.rows)
  view = { cols, rasterRows, avail }
  lastLayout.pictureColumns = frame.columns
  lastLayout.pictureRows = rasterRows
  if (needsAnimation(v, now)) startTimer($)

  const room = settings.features.log ? Math.max(0, Math.min(textRowsWanted, bodyRows - rasterRows - 2)) : 0
  const lines = room > 0 ? v.log.slice(-room) : []
  return Box({
    flexDirection: 'column',
    children: [...titleRow(Box, Text, v), Image({ key: 'deck', source: frame.source, columns: frame.columns, rows: rasterRows, alt: 'agent dashboard' }), ...logLines(Box, Text, lines), ...promptLine(Box, Text, v)],
  })
}

// What the pane gave the dashboard the last time it drew: for working out why it looks too wide
export function layoutInfo() {
  if (lastLayout === null) return 'The dashboard has not been drawn yet. Open it with /deck first.'
  const i = lastLayout
  const lines = [
    'dashlight pane: ' + i.bodyColumns + ' columns x ' + i.bodyRows + ' rows, seated ' + i.placement + ', terminal ' + i.viewport,
    'drawn with the ' + i.renderer + ' renderer' + (i.pictureColumns ? ': picture ' + i.pictureColumns + ' columns x ' + i.pictureRows + ' rows' : ''),
    'asked for ' + settings.paneColumns + ' columns (pane_columns); the pane may give less',
  ]
  return lines.join('\n')
}
