// The live agent dashboard: keeps the session's state, updates it from real events, turns it into
// the plain "view" the picture draws (the demo builds the same view), and builds the pane.
// Every function that takes `$` only reads or draws; none changes what a tool, turn or agent does.
import { drawDeckImage, beamStrip, withoutCd, STRIP_ROWS, cachePill, shortSpan, modeText, modeColor, sinceText } from './deck-img.js'
import { readCell } from './cell.js'
import { textRows, digestRows } from './deck-text.js'
import { COLORS, settings, hex } from './settings.js'
import { demoState, DEMO_SECONDS } from './deck-demo.js'
import { encodePng } from './png.js'
import { resample, CW, CH } from './px.js'
import { toBase64 } from './b64.js'
import { parseTranscript, tailLines, stripAnsi } from './shells.js'
import { replayTranscript } from './replay.js'

export const DECK_PANE = 'deck'
const MAX_LOG = 40
const MAX_DOCS = 24
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const SWITCH_SHOWN_MS = 40000
const LIMIT_LABEL = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }

let state = freshState()
let demoStart = null
let timer = null
let view = { cols: 0, rasterRows: 0, avail: 0, fullAt: 0, key: '', strips: null }
let lastEventAt = 0
let busy = false
let slowTimer = null
let toolSeq = 0
let breakdownQueued = false
let shellTimer = null
let agentTimer = null
let cell = null // the terminal's cell in pixels, when it can be told

// A call that may return a promise: one that rejects must not go unhandled
function quiet(p) {
  return p && typeof p.catch === 'function' ? p.catch(() => {}) : p
}
let lastLayout = null
const IDLE_STOP_MS = 600000

function freshTurn() {
  return { edits: 0, errors: 0, errorStreak: 0, calls: 0, startedAt: null, costAtStart: null, spawns: 0, added: 0, removed: 0, denied: 0 }
}

function freshState() {
  return {
    model: '',
    effort: '',
    mode: '',
    modeLive: false,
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
    cache: null,
    cacheStats: { read: 0, creation: 0, input: 0 },
    forecast: new Map(),
    alertArmed: new Map(),
    trends: { ctx: [], limit5: [] },
    changes: { added: 0, removed: 0, files: new Map() },
    attention: null,
    git: null,
    gitChanges: null,
    breakdown: null,
    breakdownAt: 0,
    shells: new Map(),
    shellOpen: new Set(),
    shellsSeeded: false,
    cmds: [],
    evicted: new Set(),
    called: { files: -Infinity, scripts: -Infinity },
    fileTotals: { read: 0, write: 0 },
    fileLog: new Map(),
    listOpen: new Set(),
    replayed: false,
    replayPartial: false,
    compactions: [],
    gate: [],
    receipt: null,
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
    turn: freshTurn(),
  }
}

// ---------------------------------------------------------------- helpers

// Mask anything that looks like a credential before it is drawn or logged
export function redact(text) {
  // The part before the keyword is bounded: an open-ended prefix makes a long run of letters cost time
  // in proportion to its square, and a command can carry a very long run (a base64 blob, a hash)
  const NAME = '[A-Za-z0-9_]{0,40}(?:api[_-]?key|token|secret|password|passwd|authorization|credential)[A-Za-z0-9_]{0,40}'
  return (
    text
      .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi, (m) => m.split(/\s+/)[0] + ' ***')
      .replace(/\b(sk|pk|rk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{12,}/g, '$1-***')
      // other well-known shapes: GitHub fine-grained tokens, AWS access key ids, JSON web tokens
      .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}/g, 'github_pat_***')
      .replace(/\bAKIA[0-9A-Z]{16}\b/g, 'AKIA***')
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, 'eyJ***')
      // NAME=value, NAME: value, including quoted values and a Bearer/Basic prefix already masked. A
      // count such as max_tokens=4096 is not a secret; a number after any other name still is.
      .replace(new RegExp('(' + NAME + ')(["\']?)\\s*[=:]\\s*(?:"[^"]*"|\'[^\']*\'|(?:(?:Bearer|Basic)\\s+)?[^\\s"\']+)', 'gi'), (m, name, q) => (/tokens$/i.test(name) && /[=:]\s*["']?\d+["']?$/.test(m) ? m : q ? name + q + ': ***' : name + '=***'))
      // mysql -pSECRET (and its kin): the password follows -p with no space
      .replace(/(\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump|mycli)\b[^\n]*?\s)-p(\S+)/g, '$1-p***')
      // user:password@host in a URL, and curl -u user:password
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+):[^\s/]+@/gi, '$1:***@')
      .replace(/(\bcurl\b[^\n]*?\s-u\s+)[^\s:]+:\S+/g, '$1***')
      // --token X, --password X, --api-key=X
      .replace(/(--[A-Za-z-]{0,40}(?:token|password|passwd|secret|api-?key)[A-Za-z-]{0,40})(?:=|\s+)(?:"[^"]*"|'[^']*'|\S+)/gi, '$1 ***')
  )
}

// The engine refuses a tree whose Text holds a control character (a tab in a command is enough), and a refused tree
// leaves the pane on its last frame, where the buttons seem dead. This one keeps line breaks, for commands that are
// split into lines afterwards; safeElement below is what guarantees none reaches the screen.
export function printable(text) {
  return String(text).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
}

// The one gate every Text and Link of the pane and the band is built through, so that no source (a file name, a task, a
// log line, a session name) can slip a control character in: line breaks too, as each is one line by then.
const oneLine = (c) => (typeof c === 'string' ? c.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ') : Array.isArray(c) ? c.map(oneLine) : c)
export const safeElement = (Element) =>
  Element && ((props) => Element({ ...props, ...(props.children !== undefined ? { children: oneLine(props.children) } : {}), ...(typeof props.label === 'string' ? { label: oneLine(props.label) } : {}) }))

function clean(text, max) {
  // Only the start can be shown, so only the start is read: a pasted megabyte costs no more than a line
  const one = redact(String(text || '').slice(0, Math.max(2000, max * 8))).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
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

// What an agent is, in a word, for the head of its card. A forked skill is stored as `general-purpose`: what it is shows
// in the command that started it (`/code-review ...`) and in its name. A type that does say something is used as it is
const PLAIN_TYPES = new Set(['', 'agent', 'claude', 'fork', 'general-purpose'])
function agentTitle(type, name, description) {
  const command = /^\/([\w:-]+)(\s|$)/.exec(String(description || ''))
  const plain = PLAIN_TYPES.has(String(type || ''))
  const title = !plain ? type : command ? command[1] : name || type || 'agent'
  return clean(String(title).split(':').pop(), 14)
}

function baseName(path) {
  const i = String(path).lastIndexOf('/')
  return i < 0 ? String(path) : String(path).slice(i + 1)
}

// The file and the folder it is in, `auth/session.ts`: the log has the room, and two files of one name are told apart.
// Too long, the folder gives way: the file's name is what the line is for
function folderAndName(path, max = 60) {
  const parts = String(path).split('/').filter((s) => s !== '')
  const name = parts[parts.length - 1] || ''
  const whole = parts.slice(-2).join('/')
  if (whole.length <= max) return whole
  const room = max - name.length - 2 // the folder, its end kept, then `…/`
  return room >= 3 ? '…' + parts[parts.length - 2].slice(-(room - 1)) + '/' + name : name
}

// The target a tool call is aimed at, short: a file's name (with its folder, in the log), a search pattern, the start of a command
function targetOf(e, withFolder) {
  if (e.tool === 'Skill' && typeof e.skill === 'string' && e.skill !== '') return clean(e.skill, 28)
  // a search says what it looks for before where
  if ((e.tool === 'Grep' || e.tool === 'Glob') && typeof e.pattern === 'string' && e.pattern !== '') return clean(e.pattern, 28)
  for (const key of ['file_path', 'path', 'notebook_path']) if (typeof e[key] === 'string' && e[key] !== '') return withFolder ? folderAndName(e[key]) : clean(baseName(e[key]), 28)
  for (const key of ['pattern', 'command', 'url', 'query']) if (typeof e[key] === 'string' && e[key] !== '') return clean(key === 'command' ? withoutCd(e[key]) : e[key], 28)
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

function describe(e, withFolder) {
  const target = targetOf(e, withFolder)
  return toolLabel(e.tool) + (target ? ' ' + target : '')
}

// A tool result that refuses the call: `deny` set to something other than undefined, null or false
export function isDenied(result) {
  return Boolean(result) && result.deny !== undefined && result.deny !== null && result.deny !== false
}

function say(now, who, text, kind, path) {
  // a path that holds something to mask is not made a link: the address would print it
  state.log.push({ at: now, who, text: clean(text, 200), kind: kind || 'info', ...(path && redact(path) === path ? { path } : {}) })
  if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG)
}

// Keep six cards: drop the oldest finished one first, and a running one only if all are running; never the newest
function trimAgents() {
  while (state.agents.length > 6) {
    const at = state.agents.findIndex((a, i) => i < state.agents.length - 1 && a.status !== 'running')
    const gone = state.agents.splice(at < 0 ? 0 : at, 1)[0]
    state.listOpen.delete('agent:' + gone.id)
    state.evicted.add(gone.id) // not to be adopted again from the list
    if (state.evicted.size > 100) state.evicted.clear()
  }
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

// where the session runs and the user's home, for reading paths back out of the transcript
let sessionCwd = ''
let sessionHome = ''
// a path with the home folder written as ~
export function homePath(path) {
  const h = sessionHome.replace(/\/+$/, '')
  return h !== '' && (path === h || path.startsWith(h + '/')) ? '~' + path.slice(h.length) : path
}

export async function setSession($, cwd, home) {
  sessionCwd = String(cwd || '')
  sessionHome = String(home || '')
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

// The permission mode changed (shift+tab, a command, a plan accepted): the engine says so at once, so the mode on
// the dashboard follows, and does not wait for the next read of the transcript
export async function onModeSet($, value) {
  // only the names the engine's modes go by; anything else is not a mode this knows how to write
  if (typeof value !== 'string' || !['default', 'plan', 'acceptEdits', 'bypassPermissions', 'dontAsk', 'auto'].includes(value)) return
  state.modeLive = true // from the first word the engine gives, its word is the newer one
  if (value === state.mode) return
  state.mode = value // the engine's word is newer than anything the transcript says
  await touch($)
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
      state.git = null
      state.gitChanges = null
    } else {
      let name = String(branch.stdout).trim()
      if (name === '') {
        const head = await $.process.run(['git', 'rev-parse', '--short', 'HEAD'], { cwd, timeoutMs: 4000 })
        name = head.exitCode === 0 ? String(head.stdout).trim() : ''
      }
      // --no-optional-locks: a plain `git status` may refresh and rewrite the index, and would then
      // collide with the user's own git command or an IDE running at the same moment
      const status = await $.process.run(['git', '--no-optional-locks', 'status', '--porcelain'], { cwd, timeoutMs: 4000 })
      state.branch = name
      const porcelain = status.exitCode === 0 ? String(status.stdout).split('\n').filter((l) => l.trim() !== '') : []
      state.dirty = porcelain.length > 0
      // how far this branch is from its upstream; none without one
      let ahead = null
      let behind = null
      try {
        const lr = await $.process.run(['git', 'rev-list', '--left-right', '--count', '@{upstream}...HEAD'], { cwd, timeoutMs: 4000 })
        const m = lr.exitCode === 0 ? /^(\d+)\s+(\d+)/.exec(String(lr.stdout).trim()) : null
        if (m) {
          behind = Number(m[1])
          ahead = Number(m[2])
        }
      } catch (err) {
        // no upstream: nothing to say
      }
      state.git = { files: porcelain.length, ahead, behind }
      // (asked only when the card that shows it is on)
      state.gitChanges = settings.features.files ? await readNumstat($, cwd, porcelain) : null
    }
  } catch (err) {
    state.branch = ''
    state.dirty = false
    state.git = null
    state.gitChanges = null
  }
  try {
    await touch($)
  } catch (err) {
    // display only
  }
}

// What the working tree has changed, from git itself: lines added and removed per file, and the new files with no lines to
// count. The tool results only tell of what Edit and Write did, and miss a change made by a command (sed, a script, a
// formatter) or before this mod was loaded; git has all of it. Not asked for while a tool's own edits are what is shown.
function unquoteGit(p) {
  if (!p.startsWith('"') || !p.endsWith('"')) return p
  // C-style quoting: \n, \", \\ and octal bytes (a name with non-ASCII letters), the bytes read back as UTF-8
  const bytes = []
  const body = p.slice(1, -1)
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\\') {
      for (const b of new TextEncoder().encode(body[i])) bytes.push(b)
      continue
    }
    const oct = /^[0-7]{3}/.exec(body.slice(i + 1))
    if (oct) {
      bytes.push(parseInt(oct[0], 8))
      i += 3
    } else {
      const c = body[i + 1]
      bytes.push(({ n: 10, t: 9, '"': 34, '\\': 92 })[c] ?? c.charCodeAt(0))
      i += 1
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

async function readNumstat($, cwd, porcelain) {
  try {
    // no renames and no quoting of names: one line per file, the path as it is
    const ns = await $.process.run(['git', '--no-optional-locks', '-c', 'core.quotePath=false', 'diff', '--numstat', '--no-renames', 'HEAD'], { cwd, timeoutMs: 4000 })
    const files = []
    if (ns.exitCode === 0) {
      for (const line of String(ns.stdout).split('\n')) {
        const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line)
        if (m) files.push({ path: unquoteGit(m[3]), added: m[1] === '-' ? 0 : Number(m[1]), removed: m[2] === '-' ? 0 : Number(m[2]) })
      }
    }
    for (const l of porcelain) if (l.startsWith('?? ')) files.push({ path: unquoteGit(l.slice(3)), added: 0, removed: 0 })
    return { added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0), files }
  } catch (err) {
    return null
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
// ---------------------------------------------------------------- a session that is already under way

// The dashboard hears events, and a mod hears an event only while it is loaded: a session that is reopened,
// resumed, cleared or reloaded would show nothing until something happens. Two things fill it at once.
//
// 1. The engine's own answer, `$.session.usage()` (context, plan limits, cost, prompt cache) and the model.
//    Official interface, and exactly what a measure event carries, so it goes through the same handler.
export async function primeUsage($) {
  try {
    const u = await $.session.usage()
    if (u && u.context) {
      const c = u.context
      const percent = Number.isFinite(c.percent) ? c.percent : c.window > 0 && Number.isFinite(c.tokens) ? (c.tokens / c.window) * 100 : 0
      await onMeasure($, { context: { percent, tokens: c.tokens ?? 0, window: c.window ?? 0 }, rateLimits: Array.isArray(u.rateLimits) ? u.rateLimits : undefined, cost: u.cost, promptCache: u.promptCache })
    }
  } catch (err) {
    // the figures arrive with the first measure instead
  }
  try {
    const id = await $.session.model()
    if (id && state.model === '') {
      state.model = prettyModel(id)
      await touch($)
    }
  } catch (err) {
    // the model arrives with the first turn instead
  }
}

// 2. The transcript: which tools ran, the last todo list, the markdown files touched, the edits and the
//    compactions. Read once per load, only when nothing live has been heard yet, from the last 16 MiB at most
//    (a longer session is counted from there, and `replayPartial` says so). The transcript is a file format, not
//    an official API: if it cannot be read or understood, the dashboard simply starts empty as it always did.
const REPLAY_SIZES = [16, 4, 1].map((m) => m * 1048576)
export async function replayHistory($) {
  if (state.replayed) return
  try {
    const info = await $.session.info()
    const path = info && info.transcriptPath
    if (!path) return // not there yet: the next opening of the dashboard tries again
    const size = (await $.fs.stat(path)).size
    let text = null
    let start = 0
    for (const bytes of REPLAY_SIZES) {
      start = Math.max(0, size - bytes)
      try {
        text = await $.fs.read(path, { offset: start, length: size - start })
        break
      } catch (err) {
        text = null // too much for one read: try less
      }
    }
    if (text === null) return
    state.replayed = true
    const now = await $.clock.now()
    const r = replayTranscript(text, start > 0, sessionCwd, sessionHome)
    // Each part only where nothing live has filled it in the meantime: an event heard while this was reading is
    // already counted, and must not be counted again, but it says nothing about the todo list or the compactions.
    if (state.tools.counts.size === 0) for (const [name, t] of r.tools) state.tools.counts.set(toolLabel(name), { ok: t.ok, fail: t.fail, at: t.at || now })
    if (state.docs.length === 0) for (const d of r.docs) addDoc(d.path, d.kind, d.at || now)
    if (state.fileLog.size === 0) for (const f of r.files) addFile(f.path, f.kind, f.at || now)
    // the replayed commands and the live ones are merged by time and trimmed once, so history never pushes out what just ran
    {
      const live = state.cmds
      state.cmds = []
      for (const c of r.cmds.slice(-MAX_CMDS)) addCmd(c.id, c.command, c.at || now, c.failed ? 'failed' : 'done', outputTail({ stdout: c.out }))
      const have = new Set(state.cmds.map((c) => c.id))
      state.cmds = [...state.cmds, ...live.filter((c) => !have.has(c.id))].sort((a, b) => a.at - b.at)
      while (state.cmds.length > MAX_CMDS) state.listOpen.delete('cmd:' + state.cmds.shift().id)
    }
    // the log under the picture, from the same reads and commands, so a reload does not leave it empty
    if (state.log.length === 0) {
      const past = [
        ...r.files.map((f) => ({ at: f.at || now, text: (f.kind === 'write' ? 'Edit ' : 'Read ') + folderAndName(f.path), kind: f.kind === 'write' ? 'edit' : 'info', who: f.kind === 'write' ? 'update' : 'main', path: f.path })),
        ...r.cmds.map((c) => ({ at: c.at || now, text: 'Bash ' + clean(withoutCd(c.command).replace(/\s+/g, ' '), 28) + (c.failed ? '  failed' : '  done'), kind: c.failed ? 'error' : 'info', who: 'main' })),
      ].sort((a, b) => a.at - b.at)
      for (const l of past.slice(-12)) say(l.at, l.who, l.text, l.kind, l.path)
    }
    if (state.changes.files.size === 0) {
      for (const ed of r.edits) {
        const lines = patchLines(ed.tool, ed.out)
        if (!lines || lines.added + lines.removed === 0) continue
        state.changes.added += lines.added
        state.changes.removed += lines.removed
        if (lines.file) {
          const f = state.changes.files.get(lines.file) || { added: 0, removed: 0 }
          f.added += lines.added
          f.removed += lines.removed
          state.changes.files.set(lines.file, f)
        }
      }
    }
    if (r.todos && state.todos === null) {
      const done = r.todos.filter((t) => t && t.status === 'completed').length
      const active = r.todos.find((t) => t && t.status === 'in_progress')
      state.todos = { done, total: r.todos.length, current: clean(active ? active.activeForm || active.content : '', 80) }
    }
    if (state.compactions.length === 0) state.compactions = r.compactions.slice(-20).map((c) => ({ at: c.at || now, trigger: 'earlier', before: null, after: null }))
    state.replayPartial = start > 0
    await touch($)
  } catch (err) {
    // the dashboard starts empty, as it did before this existed
  }
}

// ---------------------------------------------------------------- background shells

const QUIET_AFTER_MS = 15 * 60000 // a running shell whose output has not moved this long is only "quiet"
const MAX_SHELLS = 12
const TAIL_BYTES = 4096
const TAIL_LINES = 6

function addShell(id, info) {
  if (!id || state.shells.has(id)) return
  state.shells.set(id, {
    id,
    command: String(info.command || ''),
    path: typeof info.path === 'string' ? info.path : null,
    startedAt: info.at ?? null,
    endedAt: null,
    status: 'running',
    exit: null,
    tail: [],
    tailNote: '',
    quietSince: null,
  })
  // keep the newest; a finished one goes first
  while (state.shells.size > MAX_SHELLS) {
    const old = [...state.shells.values()].find((s) => s.status !== 'running') || [...state.shells.values()][0]
    state.shells.delete(old.id)
    state.shellOpen.delete(old.id)
  }
}

function endShell(sh, how, now) {
  sh.status = how.status
  sh.exit = how.exit
  sh.endedAt = now
}

// Read the transcript for what the engine will not tell a mod: the end of each background shell, the
// shells this mod missed starting (a reload empties it), and the permission mode.
export async function refreshTranscript($) {
  try {
    const info = await $.session.info()
    const path = info && info.transcriptPath
    if (!path) return
    const now = await $.clock.now()
    const size = (await $.fs.stat(path)).size
    const CHUNK = 524288
    const start = Math.max(0, size - CHUNK)
    const parsed = parseTranscript(await $.fs.read(path, { offset: start, length: Math.min(size, CHUNK) }), start > 0)
    // The mode: the last switch the transcript records, else the one the settings start every session in
    // (a session that never switched has no entry). Only the `permissions` key is read, and only its
    // defaultMode kept.
    let mode = parsed.mode
    // The tail is only the last 512 KB: a switch made earlier in a long session is not in it, so what is
    // already known stands, and the settings' default fills in only when nothing is known
    if (mode === null && state.mode === '') {
      try {
        const perm = await $.settings.read({ key: 'permissions' })
        mode = perm && typeof perm.defaultMode === 'string' ? perm.defaultMode : null
      } catch (err) {
        mode = null
      }
    }
    if (mode !== null && mode !== state.mode && !state.modeLive) state.mode = mode
    // after a reload, take on the shells still running: launched, no end notice, output still being written
    if (!state.shellsSeeded) {
      state.shellsSeeded = true
      for (const l of parsed.launches) {
        if (parsed.notices.has(l.id) || state.shells.has(l.id) || !l.path) continue
        try {
          const st = await $.fs.stat(l.path)
          if (now - st.mtimeMs <= QUIET_AFTER_MS) addShell(l.id, { command: l.command, path: l.path, at: l.at })
        } catch (err) {
          // the output file is gone: it is not running
        }
      }
    }
    for (const sh of state.shells.values()) {
      const n = parsed.notices.get(sh.id)
      if (n && (sh.status === 'running' || sh.status === 'quiet')) endShell(sh, n, now)
    }
    await refreshShellFiles($, now)
    ensureShellTimer($)
    await touch($)
  } catch (err) {
    // the dashboard shows no shells and no mode; nothing else is affected
  }
}

// For each running shell: is its output still being written? For each open one: its last lines.
// Both can be refused (the output sits outside the project); then the line shows its status alone.
export async function refreshShellFiles($, now) {
  for (const sh of state.shells.values()) {
    const live = sh.status === 'running' || sh.status === 'quiet'
    if (!sh.path || (!live && !state.shellOpen.has(sh.id))) continue
    try {
      const st = await $.fs.stat(sh.path)
      if (live) {
        const idle = now - st.mtimeMs > QUIET_AFTER_MS
        sh.status = idle ? 'quiet' : 'running'
        sh.quietSince = idle ? st.mtimeMs : null
      }
      if (state.shellOpen.has(sh.id)) {
        const len = Math.min(st.size, TAIL_BYTES)
        const raw = len > 0 ? await $.fs.read(sh.path, { offset: st.size - len, length: len }) : ''
        // a build log carries tokens and keys: the same masking as everywhere else, and no colour codes
        // masked on the whole line and cut afterwards: a key cut in two would no longer look like one
        sh.tail = tailLines(stripAnsi(raw).split('\n').map((l) => redact(l)).join('\n'), TAIL_LINES, 60)
        sh.tailNote = sh.tail.length === 0 ? 'no output yet' : ''
      }
    } catch (err) {
      if (state.shellOpen.has(sh.id)) {
        sh.tail = []
        sh.tailNote = 'output not readable'
      }
    }
  }
}

// While a shell is running or its output is open: look again every 15 seconds, and stop when none is
function ensureShellTimer($) {
  const needed = [...state.shells.values()].some((s) => s.status === 'running' || s.status === 'quiet')
  if (needed && shellTimer === null) {
    shellTimer = $.clock.every(15000, () => quiet(refreshTranscript($)))
  } else if (!needed && shellTimer !== null) {
    shellTimer.cancel()
    shellTimer = null
  }
}

// A press on a shell's line: open its output, or fold it
export async function toggleShell($, id) {
  if (!state.shells.has(id)) return
  if (state.shellOpen.has(id)) state.shellOpen.delete(id)
  else state.shellOpen.add(id)
  await refreshShellFiles($, await $.clock.now())
  await touch($)
}

// The shells for the view: running first, then the newest; a few lines each. `more` counts the rest.
const SHELLS_SHOWN = 4
function shellsView(st, now) {
  const all = [...st.shells.values()].sort((a, b) => (b.status === 'running') - (a.status === 'running') || (b.startedAt ?? 0) - (a.startedAt ?? 0))
  if (all.length === 0) return null
  const items = all.slice(0, SHELLS_SHOWN).map((s) => ({
    id: s.id,
    command: clean(s.command.replace(/\s+/g, ' '), 48) || 'background command',
    status: s.status,
    exit: s.exit,
    sinceMs: s.startedAt !== null ? now - s.startedAt : null,
    quietMs: s.status === 'quiet' && s.quietSince !== null ? now - s.quietSince : null,
    open: st.shellOpen.has(s.id),
    tail: s.tail,
    tailNote: s.tailNote,
  }))
  return { items, more: Math.max(0, all.length - items.length), running: all.filter((s) => s.status === 'running').length }
}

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
  state.turn = freshTurn()
  state.turn.startedAt = now
  state.turn.costAtStart = state.cost
  state.receipt = null
  state.advisor.chips.forEach((c) => {
    c.lit = false
    c.done = false
  })
  await touch($)
}

export async function onTurnStep($, e) {
  if (e.agentId !== undefined) return
  const now = await $.clock.now()
  const model = prettyModel(e.model)
  if (model !== '' && state.model !== '' && model !== state.model) {
    state.switches.push({ from: state.model, to: model, at: now })
    if (state.switches.length > 20) state.switches.shift()
    say(now, 'model', 'switched ' + state.model + ' → ' + model)
  }
  if (model !== '') state.model = model
  if (e.effort !== undefined) state.effort = String(e.effort)
  await touch($)
}

export async function onStepDone($, e, result) {
  if (!result || !result.usage) return
  const tokens = (result.usage.input_tokens || 0) + (result.usage.output_tokens || 0)
  if (e.agentId === undefined) {
    // The main loop's cache use: of all the input, how much the cache served
    const u = result.usage
    state.cacheStats.read += u.cache_read_input_tokens || 0
    state.cacheStats.creation += u.cache_creation_input_tokens || 0
    state.cacheStats.input += u.input_tokens || 0
    await touch($)
    return
  }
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
  noteCall(e, now)
  // a skill that forks starts an agent no agent.spawn announces: look at the agent list shortly after, and again
  if (e.tool === 'Skill') {
    $.clock.after(600, () => quiet(refreshAgents($)))
    $.clock.after(3000, () => quiet(refreshAgents($)))
  }
  if (e.agentId !== undefined) noteAgentCall(e)
  // the main loop's scripts only: a subagent's commands belong on its own card
  if (e.tool === 'Bash' && e.agentId === undefined) addCmd(e.tool_use_id, e.command, now, null)
  if (e.agentId === undefined) {
    state.tools.running.set(e.tool_use_id || 'anon-' + ++toolSeq, { name: toolLabel(e.tool), detail: targetOf(e), at: now })
    state.turn.calls += 1
    state.main.status = state.main.status === 'planning' && state.turn.calls < 2 ? 'planning' : 'driving'
    state.main.task = describe(e)
  } else {
    const card = cardOf(e.agentId)
    if (card) card.detail = describe(e)
  }
  await touch($)
}

// Lines added and removed by an Edit or a Write, read from the patch the tool reports. Nothing for a
// call that was held back (`staged`: the file is unchanged), and nothing for tools that report no patch.
export function patchLines(tool, out) {
  if ((tool !== 'Edit' && tool !== 'Write') || !out || typeof out !== 'object' || out.staged === true) return null
  let added = 0
  let removed = 0
  for (const hunk of Array.isArray(out.structuredPatch) ? out.structuredPatch : []) {
    for (const line of Array.isArray(hunk.lines) ? hunk.lines : []) {
      if (line.startsWith('+')) added += 1
      else if (line.startsWith('-')) removed += 1
    }
  }
  // A new file may report no patch: every line of it is an addition
  if (added === 0 && removed === 0 && tool === 'Write' && out.type === 'create' && typeof out.content === 'string' && out.content !== '') added = out.content.replace(/\n$/, '').split('\n').length
  return { added, removed, file: typeof out.filePath === 'string' ? out.filePath : null }
}

// The call finished (or threw: `result` is undefined then)
export async function onToolEnd($, e, result) {
  const now = await $.clock.now()
  noteCall(e, now)
  const denied = isDenied(result)
  const failed = result === undefined || (!denied && result && result.isError === true)
  const text = describe(e, true) // for the log; the pills and the card keep the short form
  const edit = !denied && !failed && EDIT_TOOLS.has(e.tool)
  // Code changed, by anyone in the session: files change whichever agent edited them
  if (!denied && !failed) {
    const lines = patchLines(e.tool, result && result.result)
    if (lines && (lines.added > 0 || lines.removed > 0)) {
      state.changes.added += lines.added
      state.changes.removed += lines.removed
      if (lines.file) {
        const f = state.changes.files.get(lines.file) || { added: 0, removed: 0 }
        f.added += lines.added
        f.removed += lines.removed
        state.changes.files.set(lines.file, f)
      }
      state.turn.added += lines.added
      state.turn.removed += lines.removed
    }
  }
  if (e.agentId !== undefined) endAgentCall(e, denied || failed)
  if (e.tool === 'Bash' && e.agentId === undefined) finishCmd(e.tool_use_id, denied || failed ? 'failed' : 'done', result && result.result, now)
  // A Bash call that went to the background: its result names the task and where its output goes
  if (!denied && !failed && e.tool === 'Bash') {
    const r = result && result.result
    if (r && typeof r.backgroundTaskId === 'string') {
      addShell(r.backgroundTaskId, { command: e.command, path: r.backgroundOutputPath, at: now })
      // watch it from now on: a shell started mid-turn can end long before the turn does
      ensureShellTimer($)
    }
  }
  // TaskStop ends one by hand
  if (!denied && !failed && e.tool === 'TaskStop') {
    const sh = state.shells.get(e.task_id || e.shell_id)
    if (sh && (sh.status === 'running' || sh.status === 'quiet')) endShell(sh, { status: 'stopped', exit: null }, now)
  }
  // A permission check that put the call to someone is settled now: it ran, or it did not
  const cell = state.gate.find((c) => c.id === e.tool_use_id)
  if (cell && cell.status === 'pending') {
    cell.status = denied ? 'refused' : 'approved'
    if (denied) state.turn.denied += 1
  }
  if (e.agentId === undefined) {
    if (e.tool_use_id) state.tools.running.delete(e.tool_use_id)
    else {
      // No id to match: the oldest running call of the same tool is the one that finished
      const name = toolLabel(e.tool)
      for (const [key, t] of state.tools.running) {
        if (t.name === name) {
          state.tools.running.delete(key)
          break
        }
      }
    }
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
  else if (edit) say(now, 'update', text, 'edit', filePathOf(e))
  // what the main loop read and ran is told here too, the files as links to their folders
  else if (e.agentId === undefined && e.tool === 'Read') say(now, 'main', text, 'info', filePathOf(e))
  else if (e.agentId === undefined && e.tool === 'Bash') {
    // one that went to the background has not ended, and an interrupted one did not finish
    const r = (result && result.result) || {}
    if (typeof r.backgroundTaskId === 'string') say(now, 'main', text + '  in background', 'info')
    else if (r.interrupted === true) say(now, 'main', text + '  interrupted', 'error')
    else say(now, 'main', text + '  done', 'info')
  }
  await touch($)
}

// ---------------------------------------------------------------- scripts and files, as pressable lists

const MAX_CMDS = 30
const MAX_FILES = 60
const LIST_SHOWN = 6
const CMD_CHARS = 1500

// Output of a finished command: the last lines, masked and without colour codes
function outputTail(r) {
  if (!r || typeof r !== 'object') return []
  const text = [typeof r.stdout === 'string' ? r.stdout : '', typeof r.stderr === 'string' ? r.stderr : ''].filter((t) => t !== '').join('\n')
  if (text === '') return []
  // masked over the whole text before it is split into lines, so a secret that spans lines is seen whole
  return tailLines(redact(stripAnsi(text.slice(-65536))), TAIL_LINES, 70)
}

// A foreground Bash call is starting (or, from a replay, already over: `status` says how it ended)
function addCmd(id, command, at, status, out) {
  // no id, no way to match its end: not tracked
  if (typeof command !== 'string' || command.trim() === '' || !id) return
  const key = id
  if (state.cmds.some((c) => c.id === key)) return
  // masked before it is cut: a key cut in two would no longer look like one
  state.cmds.push({ id: key, command: redact(command.slice(0, 20000)).slice(0, CMD_CHARS), at, endedAt: status ? at : null, status: status || 'running', out: out || [], timed: !status })
  while (state.cmds.length > MAX_CMDS) {
    const gone = state.cmds.shift()
    state.listOpen.delete('cmd:' + gone.id)
  }
}

function finishCmd(id, status, r, now) {
  const c = state.cmds.find((x) => x.id === id)
  if (!c) return
  // one that went to the background is a shell now: its line lives with the shells
  if (r && typeof r.backgroundTaskId === 'string') {
    state.cmds = state.cmds.filter((x) => x !== c)
    state.listOpen.delete('cmd:' + id)
    return
  }
  c.status = status === 'done' && r && r.interrupted === true ? 'failed' : status
  c.endedAt = now
  c.out = outputTail(r)
}

function addFile(path, kind, now) {
  // the .md files are counted by addDoc; every other kind of file is counted here, so the docs card can total both
  if (!/\.md$/i.test(path)) state.fileTotals[kind === 'write' ? 'write' : 'read'] += 1
  const known = state.fileLog.get(path)
  if (known) {
    known.count += 1
    known.kind = known.kind === 'write' ? 'write' : kind // saved once stays saved
    known.at = now
  } else {
    state.fileLog.set(path, { path, kind, count: 1, at: now })
    if (state.fileLog.size > MAX_FILES) {
      const oldest = [...state.fileLog.values()].sort((a, b) => a.at - b.at)[0]
      state.fileLog.delete(oldest.path)
      state.listOpen.delete('file:' + oldest.path)
    }
  }
}

// A file was read or written: any kind of file, by any tool
export async function onFile($, path, kind) {
  addFile(path, kind, await $.clock.now())
  await touch($)
}

// A press on a section header, a script or a file: open it, or fold it
export async function toggleList($, key) {
  if (state.listOpen.has(key)) state.listOpen.delete(key)
  else state.listOpen.add(key)
  await touch($)
}

// What a subagent ran and read, kept on its card for the list: its last few commands and files
const CARD_KEEP = 8
function noteAgentCall(e) {
  const card = cardOf(e.agentId)
  if (!card) return
  if (e.tool === 'Bash' && typeof e.command === 'string' && e.command.trim() !== '' && e.tool_use_id) {
    card.cmds = card.cmds || []
    card.cmds.push({ id: e.tool_use_id, command: redact(e.command.slice(0, 20000)).slice(0, 300), status: 'running', seq: ++toolSeq })
    if (card.cmds.length > CARD_KEEP) card.cmds.shift()
  }
  for (const key of ['file_path', 'notebook_path']) {
    if (typeof e[key] === 'string' && e[key] !== '') {
      card.files = card.files || []
      const at = card.files.findIndex((f) => f.path === redact(e[key]).slice(0, 300))
      // saved once stays saved, as in the main lists
      const wasWrite = at >= 0 && card.files[at].kind === 'write'
      if (at >= 0) card.files.splice(at, 1)
      card.files.push({ path: redact(e[key]).slice(0, 300), kind: wasWrite || WRITE_TOOL_NAMES.has(e.tool) ? 'write' : 'read', seq: ++toolSeq })
      if (card.files.length > CARD_KEEP) card.files.shift()
    }
  }
}

function endAgentCall(e, bad) {
  const card = cardOf(e.agentId)
  const c = card && card.cmds ? card.cmds.find((x) => x.id === e.tool_use_id) : null
  if (c) c.status = bad ? 'failed' : 'done'
}
const WRITE_TOOL_NAMES = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

function agentLogView(st) {
  if (st.agents.length === 0) return { total: 0, running: 0, open: st.listOpen.has('sec:agents'), items: [] }
  const items = st.agents.slice().reverse().map((a) => ({
    key: 'agent:' + a.id,
    label: a.role && a.role !== a.label ? a.label + ' ' + a.role : a.label,
    task: a.task,
    status: a.status,
    steps: a.steps,
    open: st.listOpen.has('agent:' + a.id),
    cmds: (a.cmds || []).slice().reverse().slice(0, 5).map((c) => ({ ...c, command: printable(c.command), status: c.status === 'running' && a.status !== 'running' ? 'failed' : c.status })),
    files: (a.files || []).slice().reverse().slice(0, 5).map((f) => ({ ...f, path: printable(f.path) })),
  }))
  return { total: items.length, running: items.filter((i) => i.status === 'running').length, open: st.listOpen.has('sec:agents'), items }
}

function cmdsView(st, now) {
  const newest = st.cmds.slice().reverse()
  const items = newest.slice(0, LIST_SHOWN).map((c) => ({
    key: 'cmd:' + c.id,
    command: printable(c.command),
    status: c.status,
    ranMs: c.timed && c.endedAt !== null ? Math.max(0, c.endedAt - c.at) : null, // a replayed one has no true duration
    open: st.listOpen.has('cmd:' + c.id),
    out: c.out.map(printable),
  }))
  return { total: st.cmds.length, failed: st.cmds.filter((c) => c.status === 'failed').length, open: st.listOpen.has('sec:cmds'), items, more: Math.max(0, st.cmds.length - items.length) }
}

function fileLogView(st) {
  const newest = [...st.fileLog.values()].sort((a, b) => b.at - a.at)
  let read = 0
  let write = 0
  for (const f of newest) {
    if (f.kind === 'write') write += 1
    else read += 1
  }
  const items = newest.slice(0, LIST_SHOWN).map((f) => ({ key: 'file:' + f.path, path: f.path, kind: f.kind, count: f.count, at: f.at, open: st.listOpen.has('file:' + f.path) }))
  return { total: newest.length, read, write, open: st.listOpen.has('sec:files'), items, more: Math.max(0, newest.length - items.length) }
}

// What the main loop is using right now: the files (read, searched, written) or a command. Kept lit a moment after it
// ends, since a read is over before a frame could show it
const CALL_LINGER_MS = 2000
const CALL_KIND = { Read: 'files', Grep: 'files', Glob: 'files', Edit: 'files', Write: 'files', MultiEdit: 'files', NotebookEdit: 'files', Bash: 'scripts' }
function noteCall(e, now) {
  if (e.agentId === undefined && CALL_KIND[e.tool]) state.called[CALL_KIND[e.tool]] = now
}
function callsView(st, now) {
  const running = [...st.tools.running.values()]
  const lit = (kind) => now - st.called[kind] < CALL_LINGER_MS || running.some((t) => CALL_KIND[t.name] === kind)
  return { files: lit('files'), scripts: lit('scripts') }
}

// The file a call names, when it names it in full
function filePathOf(e) {
  const p = e.file_path || e.notebook_path
  return typeof p === 'string' && p.startsWith('/') ? p : null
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
  addDoc(path, kind, await $.clock.now())
  await touch($)
}

function addDoc(path, kind, now) {
  const type = docType(path)
  const known = state.docs.find((d) => d.path === path)
  if (known) {
    known.count += 1
    known.kind = known.kind === 'write' ? 'write' : kind // saved once stays saved, as in the files list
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
}

export async function onAgentSpawn($, e, started) {
  if (!started || isDenied(started) || !started.agentId) return
  const now = await $.clock.now()
  const model = prettyModel(started.model || e.model || '')
  const kind = kindOf(started.model || '', e.subagentType || '')
  const type = String(e.subagentType || 'agent')
  state.turn.spawns += 1
  // the agent list may have shown it first: that card is the real one now
  const adopted = state.agents.find((a) => a.id === started.agentId)
  state.agents = state.agents.filter((a) => a.id !== started.agentId)
  // the list may have known its name where the spawn does not
  const title = adopted && PLAIN_TYPES.has(type) && !e.name ? adopted.label : agentTitle(type, e.name, e.description)
  state.agents.push({
    cmds: adopted ? adopted.cmds : undefined,
    files: adopted ? adopted.files : undefined,
    id: started.agentId,
    kind,
    label: title,
    role: model,
    status: 'running',
    task: clean(e.description || type, 60),
    detail: 'starting',
    chips: [],
    steps: 0,
    tokens: 0,
    startedAt: now,
  })
  // Keep six cards: drop the oldest finished one first, and a running one only if all are running
  trimAgents()
  say(now, kind === 'other' ? 'agent' : kind, 'spawned · ' + title)
  $.clock.after(400, () => quiet(refreshAgents($)))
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
    // a command whose end never came (interrupted, cut off) is not still running once the turn is over
    for (const c of state.cmds) if (c.status === 'running') c.status = 'failed'
    // A turn cut short leaves no result to come: its agents are not still running. After a normal
    // answer a background agent may carry on, so those keep their state.
    if (e.reason !== undefined && e.reason !== 'answer') {
      for (const a of state.agents) {
        if (a.status === 'running') {
          a.status = 'stopped'
          a.detail = 'stopped'
        }
      }
    }
    // The receipt for the turn that just ended; its cost is worked out when drawn, since the
    // session's figure often arrives after the turn is complete
    // An ask the person turned down, or one cut off by an interrupt, never reaches tool.call to be
    // settled there: the turn is over, so it is settled here as refused
    for (const cell of state.gate) {
      // a background agent's ask is still its own to settle: it may yet be approved
      if (cell.status === 'pending' && !cell.sub) {
        cell.status = 'refused'
        state.turn.denied += 1
      }
    }
    if (state.turn.startedAt !== null) state.receipt = { ...state.turn, durationMs: Number.isFinite(e.durationMs) ? e.durationMs : now - state.turn.startedAt }
    state.main = { status: 'done', task: e.reason === 'answer' ? 'finished · ' + Math.round((e.durationMs || 0) / 1000) + 's' : e.reason ? String(e.reason) : 'stopped', doneAt: now }
    await touch($)
    // Settle to idle after the card's 6 seconds even if nothing else happens
    $.clock.after(6100, () => quiet($.ui.invalidate('ui.render')))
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

// When a window will run out at the pace of the last half hour. Only when it has been watched for
// at least five minutes and has risen by at least two points: at one decimal of resolution, two
// close readings would give absurd numbers. Only when that beats the reset, else it says nothing new.
export function forecastOut(samples, resetsInMs) {
  if (samples.length < 2 || resetsInMs === null || resetsInMs === undefined) return null
  const last = samples[samples.length - 1]
  const recent = samples.filter((s) => last.t - s.t <= 30 * 60000)
  const first = recent[0]
  const span = last.t - first.t
  const rise = last.pct - first.pct
  if (span < 5 * 60000 || rise < 2) return null
  const eta = (100 - last.pct) / (rise / span)
  if (!(eta > 0) || eta >= resetsInMs) return null
  return eta
}

// Remember each window's readings, starting over when the window resets (or its figure drops)
function noteSamples(now, limit) {
  let entry = state.forecast.get(limit.label)
  const last = entry && entry.samples[entry.samples.length - 1]
  if (!entry || entry.resetsAt !== limit.resetsAt || (last && limit.raw < last.pct - 0.01)) {
    entry = { resetsAt: limit.resetsAt, samples: [] }
    state.forecast.set(limit.label, entry)
  }
  const prev = entry.samples[entry.samples.length - 1]
  if (!prev || now - prev.t >= 20000 || limit.raw !== prev.pct) entry.samples.push({ t: now, pct: limit.raw })
  if (entry.samples.length > 60) entry.samples.shift()
}

// Keep a figure's history for the trend lines: a point every 20 seconds, or at once when it jumps by
// five points (a compaction drops the context in one step, and that is worth seeing). The last hour,
// at most 180 points.
const TREND_KEEP_MS = 60 * 60000
function noteTrend(list, now, value) {
  const last = list[list.length - 1]
  if (!last || now - last.t >= 20000 || Math.abs(value - last.v) >= 5) list.push({ t: now, v: value })
  while (list.length > 0 && now - list[0].t > TREND_KEEP_MS) list.shift()
  if (list.length > 180) list.splice(0, list.length - 180)
}

// A history as at most 24 evenly spaced values, 0 to 100, for a small line. Nothing until it has been
// watched for two minutes and holds three points, so a new session does not show a flat stub.
export function resampleTrend(list, now) {
  if (list.length < 3 || list[list.length - 1].t - list[0].t < 2 * 60000) return null
  const from = list[0].t
  const span = Math.max(1, now - from)
  const N = 24
  const out = []
  let i = 0
  let held = list[0].v
  for (let b = 0; b < N; b++) {
    const until = from + (span * (b + 1)) / N
    while (i < list.length && list[i].t <= until) held = list[i++].v
    out.push(Math.max(0, Math.min(100, held)))
  }
  return out
}

// A message on the notification bar, one line per figure so a new one replaces the old
function alertToast($, text, key) {
  try {
    quiet($.ui.toast(text, { place: 'bar', key: 'dashlight-' + key, timeoutMs: 10000 }))
  } catch (err) {
    // display only
  }
}

// Say it once when a figure crosses its threshold; say it again only after the figure has dropped
// five points below, so a value that hovers at the line does not repeat itself. A session that
// starts already past the line says it once.
function crossing(key, value, threshold) {
  if (threshold <= 0) return false
  const armed = state.alertArmed.get(key) !== false
  if (value >= threshold && armed) {
    state.alertArmed.set(key, false)
    return true
  }
  if (value <= threshold - 5) state.alertArmed.set(key, true)
  return false
}

function checkAlerts($) {
  const a = settings.alerts
  if (crossing('ctx', state.ctx.pct, a.context)) alertToast($, 'Context is ' + state.ctx.pct + '% full', 'ctx')
  for (const l of state.limits) {
    if (crossing('limit-' + l.label, l.pct, a.limit)) alertToast($, l.label + ' limit is ' + l.pct + '% used', 'limit-' + l.label)
  }
}

// A compaction of the main conversation that really ran. `precompute` computes a summary ahead of time
// and installs nothing; a skipped one changed nothing; a subagent's own compaction is not the session's.
export async function onCompact($, e, result) {
  if (!e || e.trigger === 'precompute' || e.agentId !== undefined) return
  if (!result || result.skip !== undefined || !Array.isArray(result.messages)) return
  const now = await $.clock.now()
  state.compactions.push({ at: now, trigger: e.trigger, before: result.tokensBefore ?? null, after: result.tokensAfter ?? null })
  if (state.compactions.length > 20) state.compactions.shift()
  await touch($)
}

// How many times, and the last one: when, why, and the size before and after
function compactView(st, now) {
  const list = st.compactions
  if (list.length === 0) return null
  const last = list[list.length - 1]
  return { count: list.length, agoMs: now - last.at, trigger: last.trigger, before: last.before, after: last.after }
}

// What /context lists, as five groups for the picture. The groups, not the engine's own rows, so a row
// this build does not know still lands somewhere sensible.
const MIX_GROUPS = ['system', 'mcp', 'memory', 'messages', 'buffer']
function mixGroup(cat) {
  const id = cat.id || ''
  const name = String(cat.name || '').toLowerCase()
  if (cat.kind === 'free' || id === 'free_space') return null
  if (cat.kind === 'buffer' || /buffer/.test(id) || /buffer/.test(name)) return 'buffer'
  if (/^mcp/.test(id) || /mcp/.test(name)) return 'mcp'
  if (id === 'memory_files' || /memory/.test(name)) return 'memory'
  if (id === 'messages' || /message/.test(name)) return 'messages'
  return 'system' // system prompt, built-in tools, skills, custom agents
}

// Read the breakdown at most every 20 seconds. "summary" estimates locally, with no API call; the
// engine's `full` counts through the token API and costs a request, so it is never asked for.
export async function refreshBreakdown($, now) {
  if (!settings.features.breakdown) return
  if (state.breakdownAt && now - state.breakdownAt < 20000) return
  state.breakdownAt = now
  try {
    const usage = await $.session.usage({ breakdown: 'summary' })
    const b = usage && usage.context && usage.context.breakdown
    if (!b || !Array.isArray(b.categories) || !(b.rawMaxTokens > 0 || b.maxTokens > 0)) return
    const groups = {}
    for (const c of b.categories) {
      if (c.isDeferred || c.kind === 'deferred') continue // loaded on demand, not in the window yet
      const g = mixGroup(c)
      if (g) groups[g] = (groups[g] || 0) + Math.max(0, Number(c.tokens) || 0)
    }
    state.breakdown = { groups, max: b.rawMaxTokens || b.maxTokens, at: now }
    await touch($)
  } catch (err) {
    // display only: keep the last reading
  }
}

// The groups in a fixed order, each with its share of the window; null with nothing read yet
function breakdownView(st) {
  const b = st.breakdown
  if (!b) return null
  const segs = MIX_GROUPS.filter((g) => b.groups[g] > 0).map((g) => ({ id: g, tokens: b.groups[g], frac: b.groups[g] / b.max }))
  return segs.length ? { segs, max: b.max } : null
}

export async function onMeasure($, e) {
  const now = await $.clock.now()
  if (e.context) {
    state.ctx = {
      pct: Math.round(Number(e.context.percent) || 0),
      tokens: e.context.tokens ?? 0,
      window: e.context.window ?? 0,
    }
  }
  // a cost with no usable figure is no ledger: it leaves the cost as it was, not at zero
  const usd = e.cost && typeof e.cost.usd === 'number' ? e.cost.usd : NaN // Number(null) is 0, so the type is checked
  if (Number.isFinite(usd)) state.cost = usd
  // A turn that began before any cost was known takes the first figure as its baseline
  if (Number.isFinite(usd) && state.turn.startedAt !== null && state.turn.costAtStart === null) state.turn.costAtStart = state.cost
  // The prompt cache: whether it is warm and when it goes cold
  if (e.promptCache) state.cache = { isWarm: e.promptCache.isWarm === true, expiresAt: e.promptCache.expiresAt, ttl: e.promptCache.ttl }
  // Every window the plan reports (5 hour, 7 day, spend), kept with its reset time
  if (Array.isArray(e.rateLimits)) state.limits = e.rateLimits.slice(0, 3).map((l) => ({
    label: LIMIT_LABEL[l.kind] || String(l.kind).replace(/_/g, ' ').slice(0, 6),
    pct: Math.round(Number(l.percentUsed) || 0),
    raw: Number(l.percentUsed) || 0,
    resetsAt: typeof l.resetsAt === 'string' ? l.resetsAt : null,
  }))
  for (const l of state.limits) noteSamples(now, l)
  noteTrend(state.trends.ctx, now, state.ctx.pct)
  const five = state.limits.find((x) => x.label === '5h')
  if (five) noteTrend(state.trends.limit5, now, five.raw)
  checkAlerts($)
  // Read the breakdown a moment later, outside this event: asking the session for its usage from inside
  // its own measure event could re-enter it
  if (settings.features.breakdown && !breakdownQueued && (!state.breakdownAt || now - state.breakdownAt >= 20000)) {
    breakdownQueued = true
    $.clock.after(30, () => quiet(refreshBreakdown($, now).finally(() => (breakdownQueued = false))))
  }
  await touch($)
}

// ---------------------------------------------------------------- waiting for the person

const WAIT_LABEL = { 'permission prompt': 'permission', 'input needed': 'your answer', 'dialog open': 'a dialog', 'goal proposal': 'a goal', 'sandbox request': 'sandbox access', 'worker request': 'a worker' }

// The session stopped to ask the person something: say so where they will see it, and once as a message,
// because this is the moment someone has switched to another window. Observed only.
export async function onSessionState($, e) {
  const now = await $.clock.now()
  if (e && e.status === 'waiting') {
    const label = WAIT_LABEL[e.waitingFor] || 'you'
    if (state.attention === null) {
      state.attention = { label, since: now }
      if (settings.features.attention) alertToast($, 'Claude is waiting for ' + label, 'waiting')
    } else state.attention.label = label
  } else {
    state.attention = null
  }
  await touch($)
}

function attentionView(st, now) {
  return st.attention && settings.features.attention ? { label: st.attention.label, sinceMs: now - st.attention.since } : null
}

// ---------------------------------------------------------------- what each subagent costs

// Cost estimate and how full each subagent's context is, from the engine's own list of its agents. Kept
// only for the agents this dashboard already draws; an agent the list does not know stays as it was.
export async function refreshAgents($) {
  if (!settings.features.agentUsage) return
  try {
    const list = await $.agent.list()
    if (!Array.isArray(list)) return
    // Agents the engine tracks without an agent.spawn (a skill that forks, such as /code-review run by Claude itself)
    // get a card here, as they do in claude-hud; they end when the list says so or drops them
    const now = await $.clock.now()
    for (const info of list) {
      if (!state.agents.some((x) => x.id === info.id) && !state.evicted.has(info.id) && (info.status === 'running' || info.status === 'waiting') && info.kind === 'local_agent') {
        const kind = kindOf(info.model || '', info.type || '')
        // named for what it is (code-review), as claude-hud does
        state.agents.push({ id: info.id, kind, label: agentTitle(info.type, info.name, info.description), role: prettyModel(info.model || ''), status: 'running', task: clean(info.description || info.name || info.type || 'agent', 60), detail: 'running', chips: [], steps: 0, tokens: 0, startedAt: Number.isFinite(info.startTime) ? info.startTime : now, adopted: true })
        trimAgents()
      }
    }
    for (const a of state.agents) {
      if (!a.adopted || a.status !== 'running') continue
      const info = list.find((x) => x.id === a.id)
      // a list that merely lacks it once is not an end: twice in a row is
      if (info) a.missedAt = null
      else if (a.missedAt == null) a.missedAt = now
      // missing from the list for a few seconds, not for one look: refreshes also come in quick bursts
      if (info ? info.status !== 'running' && info.status !== 'waiting' : now - a.missedAt >= 5000) {
        a.status = info && (info.status === 'failed' || info.status === 'killed') ? 'failed' : 'done'
        a.detail = a.status
      }
    }
    for (const info of list) {
      const a = state.agents.find((x) => x.id === info.id)
      if (!a) continue
      // waiting on something of its own (a shell it started, an answer): still under way, and said so
      a.waiting = info.status === 'waiting'
      if (Number.isFinite(info.startTime) && info.startTime > 0) a.startedAt = info.startTime
      if (a.adopted && a.status === 'running' && Number.isFinite(info.tokenCount)) a.tokens = info.tokenCount
      // what it is doing now: the engine's latest progress line for it, as claude-hud shows it
      if (a.adopted && a.status === 'running' && typeof info.label === 'string' && info.label.trim() !== '') a.detail = clean(info.label.replace(/\s+/g, ' '), 80)
      a.cost = info.cost && Number.isFinite(info.cost.usd) ? info.cost.usd : null
      a.ctxPct = Number.isFinite(info.tokenCount) && info.contextWindowSize > 0 ? Math.min(100, Math.round((info.tokenCount / info.contextWindowSize) * 100)) : null
    }
    // look again every 10 seconds while an agent runs
    const running = state.agents.some((a) => a.status === 'running')
    if (running && agentTimer === null) agentTimer = $.clock.every(10000, () => quiet(refreshAgents($)))
    else if (!running && agentTimer !== null) {
      agentTimer.cancel()
      agentTimer = null
    }
    await touch($)
  } catch (err) {
    // the cards simply show no figures
  }
}

// The files Claude changed, in the order it first touched them, the newest three: the order never reshuffles
function filesView(st) {
  // git's own order (by path), so the rows keep their places as the numbers change
  if (usingGit(st)) return st.gitChanges.files.slice(0, 3).map((f) => ({ path: f.path, added: f.added, removed: f.removed }))
  return [...st.changes.files.entries()].slice(-3).map(([path, f]) => ({ path, added: f.added, removed: f.removed }))
}

// A permission check on one of the model's own calls: allowed by a rule, put to someone (an `ask`,
// settled when the call finishes), or refused. Checks that plugins raise themselves, and queries with
// no call behind them, are not the model's calls and are left out.
export async function onToolCheck($, e, verdict, origin) {
  if (!e.tool_use_id || !verdict || !verdict.decision) return
  if (origin && origin.plugin !== 'engine') return
  const status = { allow: 'allowed', ask: 'pending', deny: 'denied' }[verdict.decision]
  if (!status) return // a decision this build does not know is not guessed at
  state.gate.push({ id: e.tool_use_id, tool: e.tool, decision: verdict.decision, status, sub: e.agentId !== undefined })
  if (state.gate.length > 60) state.gate.shift()
  if (status === 'denied') state.turn.denied += 1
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

// The session's code changes so far: lines added and removed, and how many files
// Whether the changes are what git says: in a repository the working tree is the truth, whoever changed it (a tool, a
// command, an editor), and one base does not give way to another as the first tool edit arrives. Outside one, the tools'.
function usingGit(st) {
  return st.gitChanges !== null && st.gitChanges.files.length > 0
}

function changesView(st) {
  const c = st.changes
  if (!usingGit(st)) return c.added + c.removed > 0 ? { added: c.added, removed: c.removed, files: c.files.size } : null
  const g = st.gitChanges
  return { added: g.added, removed: g.removed, files: g.files.length, fromGit: true }
}

// The last permission checks as cells, with a count of each kind
function gateView(st) {
  if (st.gate.length === 0) return null
  const counts = { allowed: 0, approved: 0, pending: 0, denied: 0 }
  for (const c of st.gate) counts[c.status === 'refused' ? 'denied' : c.status] += 1
  return { cells: st.gate.slice(-40).map((c) => ({ status: c.status === 'refused' ? 'denied' : c.status, sub: c.sub })), counts }
}

// The turn: live while it runs, the receipt once it has ended, until the next one starts. Its cost is
// what the session's figure has risen by since the turn began, and nothing at all with no ledger.
function receiptView(st, now) {
  const t = st.receipt || st.turn
  if (t.startedAt === null) return null
  const live = st.receipt === null
  const cost = st.cost !== null && t.costAtStart !== null ? Math.max(0, st.cost - t.costAtStart) : null
  return {
    live,
    durationMs: live ? now - t.startedAt : t.durationMs,
    calls: t.calls,
    edits: t.edits,
    errors: t.errors,
    spawns: t.spawns,
    added: t.added,
    removed: t.removed,
    denied: t.denied,
    cost,
  }
}

// The small lines: context and the 5 hour window over the last hour
function trendsView(st, now) {
  const out = []
  const ctx = resampleTrend(st.trends.ctx, now)
  if (ctx) {
    // where the compactions fall along the line, 0 at its start and 1 at now
    const from = st.trends.ctx[0].t
    const span = Math.max(1, now - from)
    const marks = st.compactions.map((c) => (c.at - from) / span).filter((m) => m >= 0 && m <= 1)
    out.push({ label: 'ctx', values: ctx, kind: 'ctx', marks })
  }
  const five = resampleTrend(st.trends.limit5, now)
  if (five) out.push({ label: '5h', values: five, kind: 'limit' })
  return out
}

// The prompt cache: its hit rate over the main loop's responses, and how long it stays warm
function cacheView(st, now) {
  const s = st.cacheStats
  const total = s.read + s.creation + s.input
  const ratio = total > 0 ? Math.round((s.read / total) * 100) : null
  if (!st.cache && ratio === null) return null
  const left = st.cache && st.cache.isWarm && Number.isFinite(st.cache.expiresAt) ? st.cache.expiresAt - now : null
  return { ratio, warm: left !== null && left > 0, leftMs: left !== null && left > 0 ? left : null }
}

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
    limits: st.limits.map((l) => {
      const resetsInMs = l.resetsAt !== null && wall !== null && Number.isFinite(Date.parse(l.resetsAt)) ? Date.parse(l.resetsAt) - wall : null
      const entry = st.forecast.get(l.label)
      // Only the 5 hour window gets a forecast: one session's pace says little about a week
      const outInMs = l.label === '5h' && entry ? forecastOut(entry.samples, resetsInMs) : null
      return { label: l.label, pct: l.pct, resetsInMs, outInMs }
    }),
    cache: cacheView(st, now),
    trends: trendsView(st, now),
    breakdown: breakdownView(st),
    shells: shellsView(st, now),
    cmdLog: cmdsView(st, now),
    calls: callsView(st, now),
    fileLog: fileLogView(st),
    agentLog: agentLogView(st),
    mode: st.mode,
    compact: compactView(st, now),
    changes: changesView(st),
    gate: gateView(st),
    receipt: receiptView(st, now),
    env: st.env,
    tools: { counts, running: Array.from(st.tools.running.values()).sort((a, b) => a.at - b.at) },
    todos: st.todos,
    // the files card: the markdown files (named by what they are) and every other file, newest first
    docs: [...st.docs, ...[...st.fileLog.values()].filter((f) => !/\.md$/i.test(f.path)).map((f) => ({ path: f.path, name: f.path.split('/').filter((s) => s !== '').slice(-2).join('/'), type: 'file', kind: f.kind, count: f.count, at: f.at }))].sort((a, b) => b.at - a.at).slice(0, MAX_DOCS).map((d) => ({ ...d, shown: homePath(d.path) })),
    docsTotals: { read: st.docsTotals.read + st.fileTotals.read, write: st.docsTotals.write + st.fileTotals.write },
    main,
    advisor: st.advisor,
    agents: st.agents,
    attention: attentionView(st, now),
    git: st.git,
    files: filesView(st),
    log: st.log,
  }
}

// ---------------------------------------------------------------- drawing

function currentView(now) {
  // The demo plays two passes and ends, so closing its pane never leaves it running
  if (demoStart !== null && now - demoStart > 2 * DEMO_SECONDS * 1000) demoStart = null
  if (demoStart !== null) return demoState(((now - demoStart) / 1000) % DEMO_SECONDS)
  return viewOf(state, now)
}

function needsAnimation(v, now) {
  if (demoStart !== null) return true
  if (v.attention) return true // waiting for the person: the card pulses until they answer
  if (v.calls && (v.calls.files || v.calls.scripts)) return true // until the line of a call has been taken away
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

// `avail` and the answer's `rows` are terminal rows. The picture is laid out in rows of its own (2.2 times as tall as a
// column is wide); where a terminal's cell is taller than that, a terminal row holds more than one of them, and giving
// the picture box the same count as the picture would leave a blank band above and below it
const cellFactor = () => settings.cellRatio / (CH / CW)

// The columns [x0, x0 + w) of a picture, as a picture of their own
function slice(img, x0, w) {
  const data = new Uint8Array(w * img.h * 4)
  for (let y = 0; y < img.h; y++) data.set(img.data.subarray((y * img.w + x0) * 4, (y * img.w + x0 + w) * 4), y * w * 4)
  return { w, h: img.h, data }
}
const pngOf = (img) => ({ png: toBase64(encodePng(img.data, img.w, img.h)) })
// Where the terminal's cells are smaller than the picture's, it is brought to their size here, so the terminal shows it
// pixel for pixel: left to the terminal, thin strokes drop out. `size` is the box in cells
const fitted = (img, size) => (size && cell && (cell.w < CW || size.rows * cell.h < img.h) ? resample(img, size.columns * cell.w, size.rows * cell.h) : img)

export async function refreshCell($) {
  if (rendererNow() === 'text') return // no picture to size
  const found = await readCell($)
  const changed = JSON.stringify(found) !== JSON.stringify(cell)
  cell = found
  if (changed) quiet($.ui.invalidate('ui.render'))
}

// The picture in three: the cards in the middle, and a column on each side where the lines of the calls run. Drawing the
// whole picture takes about half a second where a mod runs; a strip a column wide takes a few milliseconds, so the
// light in it can move smoothly while the middle is drawn only when what it shows has changed (drawing it holds the
// light still for as long as it takes)
function frameSource(v, now, cols, avail) {
  const k = cellFactor()
  const { img, rows, agentsShown, beams } = drawDeckImage(v, now, cols, Math.floor(avail * k), { split: true })
  const total = Math.round(img.w / CW)
  // rounded up: a box shorter than the picture's shape would shrink each of the three sideways and open gaps between
  // them (it never passes `avail`, the picture having been drawn from floor(avail * k) rows)
  const boxRows = Math.max(1, Math.min(avail, Math.ceil(rows / k)))
  const strips = { left: slice(img, 0, CW), right: slice(img, img.w - CW, CW), rightX: img.w - CW, lines: beams, rows: boxRows }
  return {
    source: pngOf(fitted(slice(img, CW, img.w - 2 * CW), { columns: total - 2, rows: boxRows })),
    ...stripSources(strips, now),
    strips,
    rows: boxRows,
    columns: total - 2,
    total,
    agentsShown,
  }
}
const stripSource = (s, side, now) => pngOf(fitted(beamStrip(s[side], s.lines, side, side === 'left' ? 0 : s.rightX, now), { columns: 1, rows: s.rows }))
const stripSources = (s, now) => ({ left: stripSource(s, 'left', now), right: stripSource(s, 'right', now) })

// What is being used just now: when this changes, the middle picture has to be drawn again
const callsKey = (v) => JSON.stringify([v.calls, v.advisor.status, v.agents.filter((a) => a.status === 'running').map((a) => a.id)])
const WAIT_REDRAW_MS = 3000
const STILL_REDRAW_MS = 1000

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
        quiet($.ui.invalidate('ui.render'))
        if (!needsAnimation(v, now)) stopTimer()
        return
      }
      // The pane has not been drawn yet: nothing to paint. It starts the timer again when it is.
      if (view.cols === 0) {
        stopTimer()
        return
      }
      // The demo changes with the clock, so it is drawn whole each time. A session with a line lit is drawn whole only on an
      // event, when what is in use changes, and by the 30 second refresh (the spans): in between only the strips are painted
      let res = null
      const key = callsKey(v)
      // With no line in the strips what moves is in the picture itself (the two-column layout's links, the pulse of a status dot): that
      // is drawn every second. A wait pulses its card, so it is drawn every few seconds even with a line lit
      const lit = view.strips && view.strips.lines.length > 0
      const every = !lit ? STILL_REDRAW_MS : v.attention ? WAIT_REDRAW_MS : Infinity
      if (demoStart !== null || now - view.fullAt >= every) {
        const frame = frameSource(v, now, view.cols, view.avail)
        if (frame.rows !== view.rasterRows) {
          // The picture changed height: a full redraw, not a repaint
          quiet($.ui.invalidate('ui.render'))
          return
        }
        view.strips = frame.strips
        view.fullAt = now
        shown = frame.source
        view.key = key
        res = await $.ui.blit({ requestId: DECK_PANE, key: 'deck', source: frame.source })
        if (!res || !res.deny) {
          await $.ui.blit({ requestId: DECK_PANE, key: 'beam-l', source: frame.left })
          await $.ui.blit({ requestId: DECK_PANE, key: 'beam-r', source: frame.right })
        }
      } else if (key !== view.key) {
        view.key = key
        view.strips = null // the lines it holds are of calls that are over
        quiet($.ui.invalidate('ui.render'))
      } else if (view.strips && view.strips.lines.length > 0) {
        // a side with no line stands still: it is not sent again
        for (const [key, side] of [['beam-l', 'left'], ['beam-r', 'right']]) {
          if (!view.strips.lines.some((l) => l.side === side)) continue
          res = await $.ui.blit({ requestId: DECK_PANE, key, source: stripSource(view.strips, side, now) })
          if (res && res.deny) break
        }
      }
      if (res && res.deny) {
        // The pane is gone: nothing to paint, and a demo has nobody to play to
        demoStart = null
        stopTimer()
        if (slowTimer !== null) {
          slowTimer.cancel()
          slowTimer = null
        }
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
  // (the window may have moved to a screen with other cells since)
  if (slowTimer === null) {
    slowTimer = $.clock.every(30000, () => {
      quiet(refreshCell($))
      quiet($.ui.invalidate('ui.render'))
    })
  }
}

async function touch($) {
  quiet($.ui.invalidate('ui.render'))
  lastEventAt = await $.clock.now()
  if (needsAnimation(viewOf(state, lastEventAt), lastEventAt)) startTimer($)
}

export async function startDemo($) {
  demoStart = await $.clock.now()
  startTimer($)
  quiet($.ui.invalidate('ui.render'))
}

export function stopDemo($) {
  demoStart = null
  quiet($.ui.invalidate('ui.render'))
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

// Whether the scripted demo is still playing, for tests
export function demoActive(now) {
  currentView(now)
  return demoStart !== null
}

export function resetDeck() {
  cell = null
  resetImageProbe()
  inlineOpen = false
  state = freshState()
  demoStart = null
  // The last session's repaint timer has nothing to paint any more; a new event starts it again
  stopTimer()
  if (slowTimer !== null) {
    slowTimer.cancel()
    slowTimer = null
  }
  if (shellTimer !== null) {
    shellTimer.cancel()
    shellTimer = null
  }
  if (agentTimer !== null) {
    agentTimer.cancel()
    agentTimer = null
  }
  busy = false
}

const whoColor = (who) =>
  ({ advisor: COLORS.purple, sonnet: COLORS.blue, checker: COLORS.blue, haiku: COLORS.green, swarm: COLORS.green, update: COLORS.amber, main: COLORS.orange, agent: COLORS.amber, model: COLORS.amber }[who] || COLORS.soft)

// Which way to draw: what the user chose, or what the terminal can show
function rendererNow() {
  // an Image the terminal will not draw shows only its words: with the choice left to `auto`, text is shown instead
  if (settings.renderer === 'auto' && imageState === 'refused') return 'text'
  return settings.renderer === 'auto' ? settings.detected : settings.renderer
}

// Whether the terminal draws the picture. A blit is refused, with a reason, when the Image draws only its words. The
// frame sent is the one the terminal already shows (`shown`), so nothing is drawn over a newer one, and a terminal that
// takes a source equal to the last sends nothing. `imageState` is 'unknown' until a probe is answered; 'refused' stays
// until the pane is opened again (in text there is no picture left to ask about)
let imageState = 'unknown'
let imageRefused = null
let lastDeny = null
let shown = null
const PROBE_EVERY_MS = 10000
let probeAt = -PROBE_EVERY_MS // the first is not held back by the clock's own start

export function resetImageProbe() {
  imageState = 'unknown'
  imageRefused = null
  lastDeny = null
  shown = null
  probeAt = -PROBE_EVERY_MS
}

function probeImage($, now) {
  if (shown === null || now - probeAt < PROBE_EVERY_MS) return
  probeAt = now
  $.clock.after(250, async () => {
    if (rendererNow() === 'text' || shown === null) return
    try {
      const res = await $.ui.blit({ requestId: DECK_PANE, key: 'deck', source: shown })
      lastDeny = res && res.deny ? String(res.deny) : null
      if (lastDeny === null) imageState = 'taken'
      else if (res.fix || /\balt\b/i.test(lastDeny)) {
        imageState = 'refused'
        imageRefused = lastDeny
        quiet($.ui.invalidate('ui.render'))
      }
    } catch (err) {
      // nothing is learnt from it: the state stays as it was
    }
  })
}

// The event log rows, as text. Used under the picture, and in text mode. What the user typed is not in them.
// The latest `room` lines. Reads and commands come in numbers, so the latest error among the recent lines is kept in
// place of the oldest one shown, rather than being pushed out by them
export function pickLog(log, room) {
  if (room <= 0) return []
  const lines = log.slice(-room)
  if (room < 2 || lines.some((l) => l.kind === 'error')) return lines
  const err = log.slice(-20).reverse().find((l) => l.kind === 'error')
  return err ? [err, ...lines.slice(1)] : lines
}

function logLines(Box, Text, lines, Link) {
  return lines.map((l, i) =>
    Box({
      key: 'log-' + i,
      flexDirection: 'row',
      columnGap: 1,
      children: [
        Text({ color: hex(whoColor(l.who)), children: [('● ' + l.who).padEnd(10).slice(0, 10)] }),
        Text({ wrap: 'truncate-end', color: l.kind === 'error' ? hex(COLORS.red) : l.kind === 'done' ? hex(COLORS.green) : l.kind === 'edit' ? hex(COLORS.amber) : l.kind === 'info' ? hex(COLORS.dim) : undefined, children: [l.path && Link ? Link({ href: folderHref(l.path), label: l.text }) : l.text] }),
      ],
    }),
  )
}

// The session's name, above the picture: plain text, so Chinese and other scripts show
function titleRow(Box, Text, v) {
  if (!settings.features.session || !v.sessionName) return []
  return [Box({ key: 'title', flexDirection: 'row', columnGap: 1, children: [Text({ color: hex(COLORS.orange), children: ['\u25cf'] }), Text({ wrap: 'truncate-end', bold: true, children: [v.sessionName] })] })]
}

// The shell lines: one pressable line each (a press opens or folds its output), and under an opened one
// its last lines, always TAIL_LINES rows so the height does not move as the output changes
const noop = () => {}
function shellStatusText(it) {
  if (it.status === 'running') return 'running' + (it.sinceMs !== null ? ' ' + shortSpan(it.sinceMs) : '')
  if (it.status === 'quiet') return 'quiet' + (it.quietMs !== null ? ' ' + shortSpan(it.quietMs) : '') + ', may have ended'
  if (it.status === 'failed') return 'exit ' + (it.exit ?? '?')
  return it.status
}

export function shellsTree(Box, Text, Button, v) {
  if (!settings.features.shells || !v.shells) return []
  const C = COLORS
  const out = []
  for (const it of v.shells.items) {
    const color = it.status === 'running' ? C.orange : it.status === 'done' ? C.green : it.status === 'failed' ? C.red : it.status === 'quiet' ? C.amber : C.dim
    const mark = it.status === 'running' ? '\u25b8' : it.status === 'done' ? '\u2713' : it.status === 'failed' ? '\u2717' : '\u25cb'
    out.push(
      Button({
        plain: true,
        key: 'dashlight-shell:' + it.id,
        onPress: noop,
        children: [
          Text({ color: hex(C.dim), children: [it.open ? '\u25be ' : '\u25b8 '] }),
          Text({ color: hex(color), children: [mark + ' '] }),
          Text({ wrap: 'truncate-end', children: [withoutCd(it.command)] }),
          Text({ color: hex(color), children: ['  ' + shellStatusText(it)] }),
        ],
      }),
    )
    if (it.open) {
      const lines = it.tail.length > 0 ? it.tail : [it.tailNote || '']
      for (let i = 0; i < TAIL_LINES; i++) out.push(Text({ key: 'sh-' + it.id + '-' + i, wrap: 'truncate-end', color: hex(COLORS.dim), children: ['    ' + (lines[i - (TAIL_LINES - lines.length)] ?? '')] }))
    }
  }
  if (v.shells.more > 0) out.push(Text({ key: 'sh-more', color: hex(COLORS.dim), children: ['  +' + v.shells.more + ' more'] }))
  return out
}

// The scripts and files lists: a header line each (always there, so the pane's height does not follow the data),
// and under an opened header the latest few, each one pressable for its details
function clock(at) {
  const d = new Date(at)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

export function listsTree(Box, Text, Button, v, Link) {
  const C = COLORS
  const out = []
  const header = (key, open, parts) => Button({ plain: true, key: 'dashlight-list:' + key, onPress: noop, children: [Text({ color: hex(C.dim), children: [open ? '\u25be ' : '\u25b8 '] }), ...parts] })
  const cl = settings.features.shells ? v.cmdLog : null
  if (cl) {
    const parts = [Text({ color: hex(C.soft), bold: true, children: ['scripts '] }), Text({ color: hex(cl.total > 0 ? C.soft : C.dim), children: [cl.total > 0 ? cl.total + ' run' + (cl.failed > 0 ? ' \u00b7 ' + cl.failed + ' failed' : '') : 'none yet'] })]
    out.push(header('sec:cmds', cl.open, parts))
    if (cl.open) {
      for (const it of cl.items) {
        const color = it.status === 'running' ? C.orange : it.status === 'failed' ? C.red : C.green
        const mark = it.status === 'running' ? '\u25b8' : it.status === 'failed' ? '\u2717' : '\u2713'
        out.push(
          Button({
            plain: true,
            key: 'dashlight-list:' + it.key,
            onPress: noop,
            children: [
              Text({ color: hex(C.dim), children: ['  ' + (it.open ? '\u25be ' : '\u25b8 ')] }),
              Text({ color: hex(color), children: [mark + ' '] }),
              Text({ wrap: 'truncate-end', children: [withoutCd(it.command).split('\n')[0]] }),
            ],
          }),
        )
        if (it.open) {
          it.command.split('\n').slice(0, 8).forEach((l, i) => out.push(Text({ key: 'cmd-' + it.key + '-c' + i, wrap: 'truncate-end', children: ['      ' + l] })))
          out.push(Text({ key: 'cmd-' + it.key + '-s', color: hex(color), children: ['      ' + (it.status === 'running' ? 'running' : it.status === 'failed' ? 'failed' : 'done') + (it.status !== 'running' && it.ranMs !== null ? ' in ' + (it.ranMs < 1000 ? '<1s' : Math.round(it.ranMs / 1000) + 's') : '')] }))
          if (it.out.length > 0) it.out.forEach((l, i) => out.push(Text({ key: 'cmd-' + it.key + '-o' + i, wrap: 'truncate-end', color: hex(C.dim), children: ['      ' + l] })))
          else if (it.status !== 'running') out.push(Text({ key: 'cmd-' + it.key + '-o', color: hex(C.dim), children: ['      no output'] }))
        }
      }
      if (cl.more > 0) out.push(Text({ key: 'cmd-more', color: hex(C.dim), children: ['  +' + cl.more + ' earlier'] }))
    }
  }
  const al = settings.features.agents && v.agentLog && v.agentLog.total > 0 ? v.agentLog : null
  if (al) {
    out.push(header('sec:agents', al.open, [Text({ color: hex(C.soft), bold: true, children: ['agents '] }), Text({ color: hex(al.total > 0 ? C.soft : C.dim), children: [al.running + ' running \u00b7 ' + al.total + ' total'] })]))
    if (al.open) {
      for (const it of al.items) {
        const color = it.status === 'running' ? C.orange : it.status === 'done' ? C.green : it.status === 'failed' ? C.red : C.dim
        out.push(
          Button({
            plain: true,
            key: 'dashlight-list:' + it.key,
            onPress: noop,
            children: [
              Text({ color: hex(C.dim), children: ['  ' + (it.open ? '\u25be ' : '\u25b8 ')] }),
              Text({ color: hex(color), children: [it.status + ' '] }),
              Text({ bold: true, children: [it.label + ' '] }),
              Text({ wrap: 'truncate-end', color: hex(C.dim), children: [it.task] }),
            ],
          }),
        )
        if (it.open) {
          out.push(Text({ key: 'ag-' + it.key + '-t', wrap: 'truncate-end', children: ['      ' + it.steps + (it.steps === 1 ? ' step' : ' steps')] }))
          if (it.cmds.length === 0 && it.files.length === 0) out.push(Text({ key: 'ag-' + it.key + '-n', color: hex(C.dim), children: ['      no commands or files yet'] }))
          it.cmds.forEach((c, i) => out.push(Text({ key: 'ag-' + it.key + '-c' + i, wrap: 'truncate-end', color: hex(c.status === 'failed' ? C.red : c.status === 'running' ? C.orange : C.dim), children: ['      $ ' + withoutCd(c.command).split('\n')[0]] })))
          it.files.forEach((f, i) => out.push(Text({ key: 'ag-' + it.key + '-f' + i, wrap: 'truncate-start', color: hex(C.dim), children: ['      ' + (f.kind === 'write' ? 'saved ' : 'read  ') + f.path] })))
        }
      }
    }
  }
  const fl = settings.features.docs ? v.fileLog : null
  if (fl) {
    const parts = [Text({ color: hex(C.soft), bold: true, children: ['files '] }), Text({ color: hex(fl.total > 0 ? C.soft : C.dim), children: [fl.total > 0 ? fl.read + ' read \u00b7 ' + fl.write + ' saved' : 'none yet'] })]
    out.push(header('sec:files', fl.open, parts))
    if (fl.open) {
      for (const it of fl.items) {
        const w = it.kind === 'write'
        out.push(
          Button({
            plain: true,
            key: 'dashlight-list:' + it.key,
            onPress: noop,
            children: [
              Text({ color: hex(C.dim), children: ['  ' + (it.open ? '\u25be ' : '\u25b8 ')] }),
              Text({ color: hex(w ? C.green : C.dim), children: [(w ? 'saved ' : 'read  ')] }),
              Text({ wrap: 'truncate-start', children: [printable(it.path)] }),
              Text({ color: hex(C.dim), children: [it.count > 1 ? '  ×' + it.count : ''] }),
            ],
          }),
        )
        if (it.open) {
          const tail = '  \u00b7  last ' + clock(it.at) + ' \u00b7 ' + it.count + (it.count === 1 ? ' time' : ' times')
          // the path opens its folder on Cmd+click, where the terminal supports links
          out.push(Text({ key: 'file-' + it.key, color: hex(C.dim), children: Link ? ['      ', Link({ href: folderHref(it.path), label: printable(homePath(it.path)) }), tail] : ['      ' + printable(it.path) + tail] }))
        }
      }
      if (fl.more > 0) out.push(Text({ key: 'file-more', color: hex(C.dim), children: ['  +' + fl.more + ' earlier'] }))
    }
  }
  return out
}

// file:// address of a folder, each segment encoded (a # or ? in a folder name must not end the path)
function folderHref(path) {
  const dir = path.replace(/\/[^/]*$/, '') || '/'
  return 'file://' + dir.split('/').map(encodeURIComponent).join('/')
}

// A press on one of the shell lines, or on the scripts and files lists
export async function onShellPress($, element) {
  if (typeof element !== 'string') return false
  if (element.startsWith('dashlight-list:')) {
    await toggleList($, element.slice('dashlight-list:'.length))
    return true
  }
  if (!element.startsWith('dashlight-shell:')) return false
  await toggleShell($, element.slice('dashlight-shell:'.length))
  return true
}

// What the box above the prompt says besides the band's line: what is configured, the permission mode, main, the
// agents that are running or just ended, and the todo's current step: a line each
// The permission mode as Claude Code's own line under the prompt writes it (read from the 2.1.337 build): a pause
// sign for manual and plan, a double play sign for the modes that act on their own; nothing when the mode is not known
export function modeLine(mode) {
  const C = COLORS
  const table = {
    default: { symbol: '\u23f8', text: 'manual mode', color: C.dim },
    plan: { symbol: '\u23f8', text: 'plan mode', color: C.green },
    acceptEdits: { symbol: '\u23f5\u23f5', text: 'accept edits', color: C.purple },
    bypassPermissions: { symbol: '\u23f5\u23f5', text: 'bypass permissions', color: C.red },
    dontAsk: { symbol: '\u23f5\u23f5', text: "don't ask", color: C.red },
    auto: { symbol: '\u23f5\u23f5', text: 'auto mode', color: C.amber },
  }
  const row = table[mode]
  return row || null
}

// One line per agent, like claude-hud's: a dot, its name, and what it is doing now (what it did, once it has ended)
export function agentRows(Box, Text, agents) {
  const C = COLORS
  return agents.map((a) => {
    const run = a.status === 'running'
    const held = run && a.waiting === true
    const color = held ? C.amber : run ? C.orange : a.status === 'done' ? C.green : a.status === 'failed' ? C.red : C.dim
    const since = run ? sinceText(a.startedAt) : ''
    const name = a.role && a.role !== a.label ? a.label + ' ' + a.role : a.label
    // the name, what it was asked (its command or task), and what it is doing now: as claude-hud writes it
    const asked = a.task && a.task !== a.label && a.task !== name ? a.task : ''
    let doing = run ? (a.detail && a.detail !== a.task ? a.detail : '') : a.status
    // never a bare name: when the two de-duplicate away, say what is left
    if (!asked && !doing) doing = a.detail || a.task || ''
    return Box({
      key: 'cm-' + a.id,
      flexDirection: 'row',
      columnGap: 1,
      children: [
        Text({ color: hex(color), children: [run ? '\u25cf' : '\u25cb'] }),
        Text({ bold: true, children: [name] }),
        ...(held ? [Text({ color: hex(C.amber), children: ['waiting'] })] : []),
        ...(asked ? [Text({ wrap: 'truncate-end', color: hex(C.dim), children: [asked] })] : []),
        ...(doing ? [Text({ wrap: 'truncate-end', color: hex(run ? C.text : C.dim), children: [doing] })] : []),
        ...(since ? [Text({ color: hex(C.dim), children: [since] })] : []),
      ],
    })
  })
}

export function compactRows(Box, Text, v, cols) {
  const C = COLORS
  const out = []
  // what claude-hud's lines say besides the band: what is configured, and the permission mode
  if (settings.features.env && v.env) {
    const n = (count, label) => [[String(count), C.text, true], [' ' + label, C.dim]]
    const sep = [' \u2502 ', C.dim]
    // fitted to the width like the band line, so a narrow box drops the last items rather than wrapping
    const pieces = [...n(v.env.claudeMd, 'CLAUDE.md'), sep, ...n(v.env.rules, 'rules'), sep, ...n(v.env.unreadable && v.env.mcp === 0 ? '?' : v.env.mcp, 'MCPs'), sep, ...n(v.env.hooks, 'hooks')]
    out.push(Box({ key: 'cm-env', flexDirection: 'row', children: fitPieces(pieces, cols || 200).map(([t, color, bold], i) => Text({ key: 'ev' + i, color: hex(color), bold: bold === true, children: [t] })) }))
  }
  const m = settings.features.mode ? modeLine(v.mode) : null
  if (m) {
    out.push(Box({ key: 'cm-mode', flexDirection: 'row', children: [Text({ color: hex(m.color), bold: true, children: [m.symbol + ' ' + m.text + ' on'] }), Text({ color: hex(C.dim), children: [' (shift+tab to cycle)'] })] }))
  }
  const live = v.main.status === 'planning' || v.main.status === 'driving' || v.main.status === 'waiting'
  const row = (key, mark, markColor, name, text, textColor) =>
    Box({ key, flexDirection: 'row', columnGap: 1, children: [Text({ color: hex(markColor), children: [mark] }), Text({ bold: true, children: [name] }), Text({ wrap: 'truncate-end', color: hex(textColor), children: [text] })] })
  out.push(row('cm-main', live ? '\u25cf' : '\u25cb', live ? C.orange : C.dim, 'main', v.main.task || '', live ? C.text : C.dim))
  // running first, then the finished ones newest first (the cards are kept oldest first)
  const agents = (v.agents || []).slice().reverse().sort((a, b) => (b.status === 'running') - (a.status === 'running'))
  out.push(...agentRows(Box, Text, agents.slice(0, 4)))
  if (settings.features.todos && v.todos && v.todos.total > 0) out.push(row('cm-todo', '\u25b8', C.orange, 'todo', (v.todos.current || '') + '  (' + v.todos.done + '/' + v.todos.total + ')', C.text))
  return out
}

export async function paneTree($, e) {
  const ui = $.ui.resolve(e)
  const { Box, Image, Button } = ui
  const Text = safeElement(ui.Text)
  const Link = safeElement(ui.Link)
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

  // The framed box above the prompt: only what is moving. The band under the prompt already says the model,
  // context, limits, tool counts and cache, so the box does not say them again, and draws no picture
  const inline = e.props.placement === 'inline'
  setInlineOpen($, inline)
  if (inline) {
    if (needsAnimation(v, now)) startTimer($)
    // the band's line moves into the box while the box is open, as claude-hud keeps everything in one place
    const band = settings.features.band ? [Box({ key: 'in-band', flexDirection: 'row', children: fitPieces(bandPieces({ ...v, mode: '' }), cols).map(([t, color, bold], i) => Text({ key: 'ib' + i, color: hex(color), bold: bold === true, children: [t] })) })] : []
    // when the box is short the clickable rows are kept, and the plain ones above them give way
    const clickable = [...shellsTree(Box, Text, Button, v), ...listsTree(Box, Text, Button, v, Link)].slice(0, bodyRows)
    const plain = [...titleRow(Box, Text, v), ...band, ...compactRows(Box, Text, v, cols)].slice(0, Math.max(1, bodyRows - clickable.length))
    return Box({ flexDirection: 'column', children: [...plain, ...clickable] })
  }

  if (rendererNow() === 'text') {
    // No picture: plain text rows, redrawn whenever something changes
    if (needsAnimation(v, now)) startTimer($)
    const rows = textRows({ Box, Text }, v, now)
    const shellLines = [...shellsTree(Box, Text, Button, v), ...listsTree(Box, Text, Button, v, Link)]
    const room = Math.max(0, Math.min(8, bodyRows - rows.length - shellLines.length - 2))
    const lines = settings.features.log && room > 0 ? v.log.slice(-room) : []
    return Box({ flexDirection: 'column', children: [...rows, ...shellLines, ...logLines(Box, Text, lines, Link)] })
  }

  // the event lines are few now (errors, edits, models): a small share of the pane, the rest is the picture's
  const textRowsWanted = settings.features.log ? Math.max(3, Math.min(6, Math.floor(bodyRows * 0.12))) : 0
  // the picture has a card for the files, the scripts and each agent: only the background shells stay as pressable lines
  const shellLines = shellsTree(Box, Text, Button, v)
  // the log's rows are kept back: it is where what was read and run is told, under the picture
  const availBase = bodyRows - textRowsWanted - 1 - shellLines.length - (settings.features.session && v.sessionName ? 1 : 0)
  // A short pane's picture is only the header, the gauges and the cast: what it has no room for goes under it as a
  // digest, whose rows come out of the picture's height, so the whole still fits the pane
  // (counted in the picture's own rows, as the picture decides it)
  const digest = Math.floor(availBase * cellFactor()) < STRIP_ROWS ? digestRows({ Box, Text }, v) : []
  // the lines under the picture come out of its height, so the whole still fits the pane: the agents it had no card
  // for are only known once it is drawn (a second drawing, one row shorter each)
  const runningNoCard = (shown) => (settings.features.agents ? (v.agents || []).filter((a) => a.status === 'running' && !shown.includes(a.id)).slice(0, 3) : [])
  const avail0 = Math.max(5, Math.min(250, availBase - digest.length))
  let avail = avail0
  let frame = frameSource(v, now, cols, avail)
  // a shorter picture may carry fewer cards: draw again until the rows reserved cover the agents it left out
  let reserved = 0
  for (let pass = 0; pass < 3; pass++) {
    const need = runningNoCard(frame.agentsShown).length
    if (need <= reserved) break
    reserved = need
    avail = Math.max(5, avail0 - reserved)
    frame = frameSource(v, now, cols, avail)
  }
  const rasterRows = Math.max(1, frame.rows)
  view = { cols, rasterRows, avail, fullAt: now, key: callsKey(v), strips: frame.strips }
  lastLayout.pictureColumns = frame.total
  lastLayout.pictureRows = rasterRows
  shown = frame.source
  probeImage($, now)
  if (needsAnimation(v, now)) startTimer($)

  // an agent the picture had no card for is written under it, so a running one is never out of sight
  const agentLines = agentRows(Box, Text, runningNoCard(frame.agentsShown).slice(0, reserved))
  const room = settings.features.log ? Math.max(0, Math.min(textRowsWanted, bodyRows - rasterRows - digest.length - agentLines.length - 2)) : 0
  const lines = pickLog(v.log, room)
  // The picture sits one column in and keeps a margin of one column inside it, so its cards start two columns in and end
  // two columns before the edge: the text above and under it is set on the same two lines
  // (as wide as the picture, not the pane: a pane dragged wider than the picture grows would leave the two apart)
  const inset = (key, children) => (children.length > 0 ? [Box({ key, flexDirection: 'column', width: frame.total + 2, paddingLeft: 2, paddingRight: 2, children })] : [])
  const strip = (key, source) => Image({ key, source, columns: 1, rows: rasterRows, alt: ' ' })
  const picture = Box({
    key: 'picture',
    flexDirection: 'row',
    paddingLeft: 1,
    children: [strip('beam-l', frame.left), Image({ key: 'deck', source: frame.source, columns: frame.columns, rows: rasterRows, alt: 'agent dashboard' }), strip('beam-r', frame.right)],
  })
  return Box({
    flexDirection: 'column',
    children: [...inset('above', titleRow(Box, Text, v)), picture, ...inset('below', [...digest, ...agentLines, ...shellLines, ...logLines(Box, Text, lines, Link)])],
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
    'cell height / width taken as ' + settings.cellRatio + ' (cell_ratio)',
    imageState === 'refused' ? 'the terminal does not draw the picture (' + imageRefused + '): text is shown' : lastDeny !== null ? 'the last picture update was refused: ' + lastDeny : imageState === 'taken' ? 'the terminal has taken the picture' : 'the terminal has not been asked about the picture yet',
  ]
  return lines.join('\n')
}

// ---------------------------------------------------------------- the band above the prompt

// What the one-line band says, most important first: [text, colour, bold] pieces. Always built from
// the live session, so a demo running in the pane never puts made-up numbers in the band.
export function bandPieces(v) {
  const C = COLORS
  const pieces = []
  const f = settings.features
  const sep = () => pieces.push([' \u2502 ', C.dim])
  if (v.attention && f.attention) {
    pieces.push(['waiting for ' + v.attention.label, C.amber, true])
    sep()
  }
  pieces.push([v.model || 'model -', v.model ? C.orange : C.dim, true])
  if (v.effort) pieces.push([' ' + v.effort, C.dim])
  const mode = modeText(v.mode)
  if (mode) pieces.push([' ' + mode, modeColor(v.mode)])
  sep()
  const ctxColor = v.ctx.pct > 80 ? C.red : v.ctx.pct > 60 ? C.amber : C.green
  pieces.push(['ctx ', C.dim, false, true], [v.ctx.pct + '%', ctxColor, true])
  if (f.limits) {
    for (const l of v.limits || []) {
      sep()
      const out = f.forecast && l.outInMs ? shortSpan(l.outInMs) : ''
      const reset = shortSpan(l.resetsInMs)
      pieces.push([l.label + ' ', C.dim, false, true], [l.pct + '%', l.pct > 80 ? C.red : l.pct > 60 ? C.amber : C.blue, true])
      if (out) pieces.push([' out ' + out, C.amber, true])
      else if (reset) pieces.push([' ' + reset, C.dim])
    }
  }
  if (f.tools && v.tools) {
    const running = v.tools.running[0]
    const shown = v.tools.counts.slice(0, 3)
    if (running || shown.length > 0) sep()
    if (running) pieces.push(['\u25b8 ' + running.name + ' ', C.orange])
    for (const t of shown) pieces.push([(t.fail > 0 && t.ok === 0 ? '\u2717' : '\u2713') + t.name + '\u00d7' + (t.ok + t.fail) + ' ', t.fail > 0 && t.ok === 0 ? C.red : C.green])
  }
  const cache = f.cache ? cachePill(v.cache) : null
  if (cache) {
    sep()
    pieces.push(['cache ', C.dim, false, true], [cache.n, cache.tone === 'ok' ? C.green : cache.tone === 'warn' ? C.amber : C.dim, true])
  }
  if (f.changes && v.changes) {
    sep()
    pieces.push(['+' + v.changes.added, C.green, true], [' -' + v.changes.removed, C.red, true])
  }
  if (v.elapsedMs !== null && v.elapsedMs !== undefined) {
    sep()
    pieces.push([shortSpan(v.elapsedMs), C.soft])
  }
  return pieces
}

// Keep whole pieces from the start until the next one would pass the width
export function fitPieces(pieces, cols) {
  const out = []
  let used = 0
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]
    // a label ("ctx ", "5h ") is marked as one, and goes with the piece after it: both or neither
    const need = p[3] === true && i + 1 < pieces.length ? p[0].length + pieces[i + 1][0].length : p[0].length
    if (used + need > cols) break
    out.push(p)
    used += p[0].length
  }
  // Do not end on a separator
  while (out.length > 0 && out[out.length - 1][0] === ' \u2502 ') out.pop()
  return out
}

// The band: one row above the prompt, or nothing (null) when it is switched off, a question is
// being asked there, or there is no room
// Whether the framed box above the prompt is showing now: the band under it steps aside, its line is in the box
let inlineOpen = false
let inlineFlips = []
export function setInlineOpen($, open) {
  if (inlineOpen === open) return
  inlineOpen = open
  // every change is repainted, but a run of more than five in a second is two renders disagreeing: stop it there
  const t = Date.now()
  inlineFlips = inlineFlips.filter((x) => t - x < 1000)
  if (inlineFlips.length >= 5) return
  inlineFlips.push(t)
  quiet($.ui.invalidate('ui.render'))
}

export async function bandTree($, e) {
  if (!settings.features.band || e.props.hasSurvey || e.props.maxRows < 1 || inlineOpen) return null
  const ui = $.ui.resolve(e)
  const { Box, Button } = ui
  const Text = safeElement(ui.Text)
  const now = await $.clock.now()
  const cols = Math.max(20, e.props.bodyColumns - 1)
  const v = viewOf(state, now)
  // A running shell gets a button at the end that opens the dashboard, where its line opens its output.
  // It is the first thing to go when the band is narrow.
  const running = settings.features.shells && v.shells ? v.shells.running : 0
  const label = running > 0 ? 'shell \u00d7' + running : ''
  const room = label ? cols - (label.length + 6) : cols
  const pieces = fitPieces(bandPieces(v), Math.max(20, room))
  const used = pieces.reduce((n, p) => n + p[0].length, 0)
  const children = pieces.map(([t, color, bold], i) => Text({ key: 'b' + i, color: hex(color), bold: bold === true, children: [t] }))
  if (label && used + label.length + 6 <= cols) children.push(Text({ key: 'bs', children: ['  '] }), Button({ key: 'dashlight-shells-band', onPress: noop, children: [Text({ color: hex(COLORS.orange), children: [label] })] }))
  return Box({ key: 'dashlight-band', flexDirection: 'row', children })
}
