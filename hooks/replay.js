// What a session has already done, read back from its transcript.
//
// The dashboard is built from events, and a mod hears an event only while it is loaded. A session that is
// reopened, resumed, cleared or reloaded starts the dashboard with nothing in it, although the transcript holds
// everything the session has done. This reads that back: which tools ran (and how many failed), the last todo
// list, the markdown files touched, the edits (for the lines changed), and the compactions.
//
// It is a file format, not an official API (the same bargain as shells.js): every function takes what it is
// given and returns nothing rather than throwing, so a format that changes makes this part go quiet and nothing
// else. Subagents' own steps are left out (`isSidechain`), as the live handlers leave them out.
import { bashNotes } from './bash-notes.js'

// "/a/b/../c" -> "/a/c"
function normalize(path) {
  const out = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return '/' + out.join('/')
}

// A word from a shell command, as an absolute path: relative to the command's own folder if a `cd` moved it,
// else to where the session ran. null when it cannot be told (a ~ with no home known).
function resolvePath(word, dir, cwd, home) {
  let w = word.replace(/^\$\{?HOME\}?(?=\/|$)/, home || '$')
  // a variable we cannot expand ($S/notes.md) names no file we can point to
  if (w.includes('$')) return null
  if (w.startsWith('~/') || w === '~') {
    if (!home) return null
    w = home + w.slice(1)
  }
  if (w.startsWith('/')) return normalize(w)
  let base = (dir || cwd || '').replace(/^\$\{?HOME\}?(?=\/|$)/, home || '$')
  if (!base) return null
  if (base.startsWith('~')) {
    if (!home) return null
    base = home + base.slice(1)
  }
  // the folder of a `cd $WORK` is as unknown as a variable in the file name
  if (base.includes('$')) return null
  if (!base.startsWith('/')) base = (cwd || '') + '/' + base
  return normalize(base + '/' + w)
}

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const isMd = (p) => typeof p === 'string' && /\.md$/i.test(p)

// Read a chunk of transcript lines. `partial` is true when the chunk starts mid-file, so its first line may be
// cut and is skipped. Returns { tools: Map name -> { ok, fail, at }, todos, docs: [{ path, kind, at }],
// files: [{ path, kind, at }] (every file a tool named, md or not), cmds: [{ id, command, failed, at, out }],
// edits: [{ tool, out }], compactions: [{ at }] }.
export function replayTranscript(chunk, partial, cwd, home) {
  const out = { tools: new Map(), todos: null, docs: [], files: [], cmds: [], edits: [], compactions: [] }
  const lines = String(chunk || '').split('\n')
  if (partial) lines.shift()
  const pending = new Map() // tool_use id -> the call
  for (const line of lines) {
    if (line.charCodeAt(0) !== 123) continue // not a JSON object
    // a cheap look before the expensive parse: most lines are neither a call, a result nor a compaction
    if (!(line.includes('"tool_use"') || line.includes('"tool_result"') || line.includes('compact_boundary'))) continue
    let e
    try {
      e = JSON.parse(line)
    } catch (err) {
      continue
    }
    if (!e || typeof e !== 'object' || e.isSidechain === true) continue
    const at = Date.parse(e.timestamp) || null
    if (e.type === 'system' && e.subtype === 'compact_boundary') {
      out.compactions.push({ at })
      continue
    }
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : []
    for (const b of content) {
      if (!b || typeof b !== 'object') continue
      if (b.type === 'tool_use' && e.type === 'assistant' && b.id && typeof b.name === 'string') {
        pending.set(b.id, { name: b.name, input: b.input && typeof b.input === 'object' ? b.input : {}, cwd: typeof e.cwd === 'string' && e.cwd !== '' ? e.cwd : cwd })
      } else if (b.type === 'tool_result' && e.type === 'user' && b.tool_use_id && pending.has(b.tool_use_id)) {
        const call = pending.get(b.tool_use_id)
        pending.delete(b.tool_use_id)
        finish(out, call, b.is_error === true, e.toolUseResult, at, home, b.tool_use_id)
      }
    }
  }
  for (const d of out.docs) out.files.push({ path: d.path, kind: d.kind, at: d.at })
  out.files.sort((a, b) => (a.at || 0) - (b.at || 0))
  return out
}

function finish(out, call, failed, result, at, home, id) {
  const tally = out.tools.get(call.name) || { ok: 0, fail: 0, at: 0 }
  if (failed) tally.fail += 1
  else tally.ok += 1
  if (at) tally.at = at
  out.tools.set(call.name, tally)
  const input = call.input
  if (call.name === 'Bash' && typeof input.command === 'string' && !(result && typeof result === 'object' && typeof result.backgroundTaskId === 'string')) {
    const text = result && typeof result === 'object' ? [result.stdout, result.stderr].filter((t) => typeof t === 'string' && t !== '').join('\n') : ''
    out.cmds.push({ id, command: input.command, failed, at, out: text.slice(-65536) })
  }
  if (failed) return
  if (call.name === 'TodoWrite' && Array.isArray(input.todos)) out.todos = input.todos
  // any tool that names a markdown file: a write for the writing tools, a read for the rest (a Grep's `path`
  // too), exactly as the live handler counts them
  const kind = WRITE_TOOLS.has(call.name) ? 'write' : 'read'
  // a relative path means the folder the call ran in, as it does for the live handler
  for (const key of ['file_path', 'path', 'notebook_path']) if (isMd(input[key])) out.docs.push({ path: resolvePath(input[key], null, call.cwd, home) || input[key], kind, at })
  // the file lists take every file a tool names (not a Grep's folder), whatever its extension
  for (const key of ['file_path', 'notebook_path']) if (typeof input[key] === 'string' && !isMd(input[key])) {
      const path = resolvePath(input[key], null, call.cwd, home)
      if (path) out.files.push({ path, kind, at })
    }
  if (call.name === 'Bash' && typeof input.command === 'string') {
    for (const [word, kind, dir] of bashNotes(input.command)) {
      const path = resolvePath(word, dir, call.cwd, home)
      if (path) out.docs.push({ path, kind, at })
    }
  }
  if ((call.name === 'Edit' || call.name === 'Write') && result && typeof result === 'object') out.edits.push({ tool: call.name, out: result })
}
