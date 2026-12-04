// Background shells and the permission mode, read from the session's transcript.
//
// Claude Code gives a mod no list of background tasks and no permission mode, but the transcript has
// all that is needed, and claude-hud reads it the same way. It is a file format, not an official API,
// so every function here takes what it is given and returns nothing rather than throwing: when a
// format changes, this part goes quiet and the rest of the dashboard is unaffected.
//
// What the transcript holds (checked against real sessions):
//   a launch   a Bash tool_result whose toolUseResult has `backgroundTaskId` (and `backgroundOutputPath`),
//              its text "Command running in background with ID: X. Output is being written to: PATH."
//   an end     a notice carrying <task-id> and <status> (completed, killed, stopped), as a
//              queue-operation enqueue, a queued_command attachment, or a user turn whose origin is
//              task-notification. The same notice ends background agents too, so only ids that a Bash
//              call launched are ever looked up.
//   the mode   {"type":"permission-mode","permissionMode":"auto"}

// Terminal colour and cursor sequences, which a build log is full of
export function stripAnsi(text) {
  return String(text).replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '').replace(/\r/g, '')
}

// The last `n` non-empty lines of a chunk, each at most `width` characters
export function tailLines(text, n, width) {
  const lines = stripAnsi(text)
    .split('\n')
    .map((l) => l.replace(/[\u0000-\u001f\u007f]+/g, ' ').trimEnd())
    .filter((l) => l.trim() !== '')
  return lines.slice(-n).map((l) => (l.length > width ? l.slice(0, width - 1) + '…' : l))
}

// How a notice's <status> reads: done, failed (a non-zero exit), stopped, or ended (not known)
export function shellStatus(status, summary) {
  const s = String(status || '').toLowerCase()
  const exit = /exit code (-?\d+)/i.exec(String(summary || ''))
  const code = exit ? Number(exit[1]) : null
  if (s === 'completed') return { status: code !== null && code !== 0 ? 'failed' : 'done', exit: code }
  if (s === 'killed' || s === 'stopped') return { status: 'stopped', exit: code }
  if (s === 'failed' || s === 'error') return { status: 'failed', exit: code }
  return { status: 'ended', exit: code }
}

const tagOf = (text, tag) => {
  const m = new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(text)
  return m ? m[1].trim() : null
}

const textOf = (content) => {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((b) => (b && typeof b.text === 'string' ? b.text : '')).join('')
  return ''
}

// Read a chunk of transcript lines. `partial` is true when the chunk starts mid-file, so its first line
// may be cut and is skipped. Returns { notices: Map id -> { status, exit }, launches: [...], mode }.
export function parseTranscript(chunk, partial) {
  const out = { notices: new Map(), launches: [], mode: null }
  const lines = String(chunk || '').split('\n')
  if (partial) lines.shift()
  const commandOf = new Map() // tool_use id -> the Bash command
  for (const line of lines) {
    if (line.charCodeAt(0) !== 123) continue // not a JSON object
    const interesting = line.includes('<task-id>') || line.includes('backgroundTaskId') || line.includes('running in background') || line.includes('"permission-mode"') || line.includes('"name":"Bash"')
    if (!interesting) continue
    let e
    try {
      e = JSON.parse(line)
    } catch (err) {
      continue
    }
    if (!e || typeof e !== 'object') continue
    if (e.type === 'permission-mode' && typeof e.permissionMode === 'string') out.mode = e.permissionMode
    // an end
    const notice =
      e.type === 'queue-operation' && e.operation === 'enqueue' && typeof e.content === 'string' ? e.content
      : e.type === 'attachment' && e.attachment && e.attachment.type === 'queued_command' && typeof e.attachment.prompt === 'string' ? e.attachment.prompt
      : e.type === 'user' && e.origin && e.origin.kind === 'task-notification' ? textOf(e.message && e.message.content)
      : null
    if (notice) {
      const id = tagOf(notice, 'task-id')
      if (id && !out.notices.has(id)) out.notices.set(id, shellStatus(tagOf(notice, 'status'), tagOf(notice, 'summary')))
    }
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : []
    for (const b of content) {
      if (!b || typeof b !== 'object') continue
      if (b.type === 'tool_use' && b.name === 'Bash' && b.id && b.input && typeof b.input.command === 'string') commandOf.set(b.id, b.input.command)
      // a launch
      if (b.type === 'tool_result' && b.tool_use_id) {
        const r = e.toolUseResult
        const text = textOf(b.content)
        let id = r && typeof r === 'object' && typeof r.backgroundTaskId === 'string' ? r.backgroundTaskId : null
        let path = r && typeof r === 'object' && typeof r.backgroundOutputPath === 'string' ? r.backgroundOutputPath : null
        // the wording alone proves nothing (a Read of a log can quote it): it counts only on a result of a Bash call
        if (!id && commandOf.has(b.tool_use_id)) {
          const m = /Command running in background with ID: ([A-Za-z0-9_-]+)/.exec(text)
          if (m) id = m[1]
        }
        if (id && !path) {
          const m = /Output is being written to: (\S+?\.output)/.exec(text)
          if (m) path = m[1]
        }
        if (id) out.launches.push({ id, path, command: commandOf.get(b.tool_use_id) || '', at: Date.parse(e.timestamp) || null })
      }
    }
  }
  return out
}
