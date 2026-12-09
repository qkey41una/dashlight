// The agent dashboard for Claude Code: a live panel with the model, context, plan limits, tools,
// todos, agents and the markdown files Claude reads. Every hook here only watches: it lets the
// event through first and records it afterwards, and a failure in the display is swallowed, so it
// can never change what a tool, turn or agent does.
import { scanEnv } from './env.js'
import { bashNotes } from './bash-notes.js'
import { settings, applyOptions, resolveRenderer } from './settings.js'
import {
  refreshCell,
  resetImageProbe,
  DECK_PANE,
  startDemo,
  stopDemo,
  paneTree,
  onTurnStart,
  onTurnStep,
  onStepDone,
  onAgentSpawn,
  onTurnComplete,
  onMeasure,
  onAppend,
  isDenied,
  onToolStart,
  onToolEnd,
  onToolCheck,
  onCompact,
  onSessionState,
  onShellPress,
  onModeSet,
  refreshTranscript,
  primeUsage,
  replayHistory,
  onDoc,
  onFile,
  setSession,
  setEnv,
  resetDeck,
  refreshGit,
  layoutInfo,
  refreshTitle,
  bandTree,
  setInlineOpen,
} from './deck-live.js'

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

let homeDir = ''
let workDir = ''
let configDir = ''

// Collapse `//`, `.` and `..` in an absolute path
function normalizePath(path) {
  const out = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return '/' + out.join('/')
}

// ~ and $HOME at the start of a path
function expandHome(path) {
  const s = path.startsWith('~/') || path === '~' ? homeDir + path.slice(1) : path
  return s.replace(/^\$\{?HOME\}?(?=\/|$)/, homeDir)
}

// The absolute path a touched file means. A relative path is from the session's folder, or from the
// folder a `cd` (or `git -C`) in the same command moved to, which `dir` carries.
function absPathOf(raw, dir) {
  const s = expandHome(raw.replace(/^['"`]+|['"`,;:)]+$/g, ''))
  if (s.startsWith('/')) return normalizePath(s)
  const from = dir ? expandHome(dir) : workDir
  return normalizePath((from.startsWith('/') ? from : workDir + '/' + from) + '/' + s)
}

// The markdown files an event touches, and whether it read or wrote them
function touched(e) {
  const out = []
  const kind = WRITE_TOOLS.has(e.tool) ? 'write' : 'read'
  for (const key of ['file_path', 'path', 'notebook_path']) {
    if (typeof e[key] === 'string' && e[key].toLowerCase().endsWith('.md')) out.push([e[key], kind])
  }
  if (e.tool === 'Bash' && typeof e.command === 'string') {
    for (const [word, k, dir] of bashNotes(e.command)) out.push([word, k, dir])
  }
  return out
}

// What the user has configured, counted as claude-hud counts it, plus the git branch
async function loadEnv($) {
  try {
    setEnv(await scanEnv($, homeDir, workDir, configDir))
  } catch (err) {
    setEnv(null)
  }
  await refreshGit($, workDir)
}

// What a freshly opened dashboard re-reads, however it was opened: the config counts, the session name and
// what the transcript holds (shells, the permission mode)
function refreshOnOpen($) {
  resetImageProbe() // a pane opened again asks the terminal again
  $.clock.after(20, () => loadEnv($).catch(() => {}))
  $.clock.after(40, () => refreshTitle($).catch(() => {}))
  $.clock.after(60, () => refreshTranscript($).catch(() => {}))
  $.clock.after(80, () => primeUsage($).catch(() => {}))
  $.clock.after(120, () => replayHistory($).catch(() => {}))
}

// Once per process: a pane the person closed does not come back after /clear or a resume
let autoOpened = false
// Top-level so `$` may be passed to it (see the static checks in the wiki)
async function openAtStart($) {
  if (autoOpened) return
  autoOpened = true
  refreshOnOpen($)
  // a refused open is tried again at the next start
  try {
    await $.ui.open({ id: DECK_PANE, title: 'Dashboard', rows: 46, columns: settings.paneColumns, ...(settings.background === 'transparent' ? { backgroundColor: 'transparent' } : {}) })
  } catch (err) {
    autoOpened = false
  }
}

export function register(on, options) {
  // Colours, switches and the background. The theme is refined at session start, when Claude Code's
  // own theme can be read; until then "auto" is dark.
  applyOptions(options)

  on('session.start', async ($, e, next) => {
    // Set-up is for the display only: whatever goes wrong here, the session still starts
    try {
      // A fresh session (a start, /clear, a resume) must not show the last one's tools, todos and name
      resetDeck()
      // Each command is registered on its own, so one that is refused cannot stop the others
      const commands = [
        { name: 'deck', description: 'Open the live agent dashboard' },
        { name: 'deck-full', description: 'Open the agent dashboard across the whole window' },
        { name: 'deck-demo', description: 'Play a scripted run on the agent dashboard' },
        { name: 'deck-info', description: 'Show how wide the dashboard pane is and what it was drawn with' },
      ]
      for (const spec of commands) {
        try {
          await $.command.register(spec)
        } catch (err) {
          // the note about it is best effort too: it must not stop the set-up that follows
          try {
            await $.ui.log('dashlight: could not register /' + spec.name + ': ' + String((err && err.message) || err).slice(0, 160))
          } catch (logErr) {
            // nothing more to do
          }
        }
      }
      const home = (await $.env.get('HOME')) || ''
      homeDir = home.replace(/\/+$/, '')
      configDir = ((await $.env.get('CLAUDE_CONFIG_DIR')) || homeDir + '/.claude').replace(/\/+$/, '')
      // The session's own folder, from the event; PWD only if the event has none
      workDir = (typeof e.cwd === 'string' && e.cwd !== '' ? e.cwd : (await $.env.get('PWD')) || homeDir).replace(/\/+$/, '')
      // "auto" theme follows Claude Code's own light or dark theme
      try {
        const rowsList = await $.config.list()
        const themeRow = rowsList.find((row) => row.key === 'theme')
        applyOptions(options, themeRow ? String(themeRow.value) : undefined)
      } catch (err) {
        // keep the dark default
      }
      // What the terminal can draw: pictures for Ghostty, kitty and WezTerm, text elsewhere
      settings.detected = resolveRenderer('auto', {
        TERM_PROGRAM: await $.env.get('TERM_PROGRAM'),
        TERM: await $.env.get('TERM'),
        KITTY_WINDOW_ID: await $.env.get('KITTY_WINDOW_ID'),
        GHOSTTY_RESOURCES_DIR: await $.env.get('GHOSTTY_RESOURCES_DIR'),
        TMUX: await $.env.get('TMUX'),
        SSH_CONNECTION: await $.env.get('SSH_CONNECTION'),
      })
      await setSession($, workDir, homeDir)
      // Delayed work must not leave an unhandled rejection behind
      $.clock.after(100, () => refreshCell($).catch(() => {}))
      $.clock.after(150, () => loadEnv($).catch(() => {}))
      $.clock.after(400, () => refreshTitle($).catch(() => {}))
      $.clock.after(450, () => refreshTranscript($).catch(() => {}))
      // a session already under way (reopened, resumed, reloaded) starts with its figures, not with nothing
      $.clock.after(250, () => primeUsage($).catch(() => {}))
      $.clock.after(600, () => replayHistory($).catch(() => {}))
      // Open the dashboard beside the chat without asking for focus. Opened by the mod itself, the engine shows it
      // only in a wide terminal (144 columns, 110 once the person has opened it themselves); /deck always works.
      $.clock.after(700, () => openAtStart($).catch(() => {}))
    } catch (err) {
      // display only
    }
    return next(e)
  })

  // The pane's own background follows the dashboard's: transparent lets the terminal show through
  const paneOptions = () => (settings.background === 'transparent' ? { backgroundColor: 'transparent' } : {})

  on('command.run', { command: 'deck' }, async ($) => {
    stopDemo($)
    refreshOnOpen($)
    await $.ui.open({ id: DECK_PANE, title: 'Dashboard', focus: true, closeOnEscape: true, rows: 46, columns: settings.paneColumns, ...paneOptions() })
    return {}
  })

  on('command.run', { command: 'deck-full' }, async ($) => {
    stopDemo($)
    refreshOnOpen($)
    await $.ui.open({ id: DECK_PANE, title: 'Dashboard', focus: true, closeOnEscape: true, placement: 'full', ...paneOptions() })
    return {}
  })

  on('command.run', { command: 'deck-demo' }, async ($) => {
    await $.ui.open({ id: DECK_PANE, title: 'Dashboard', focus: true, closeOnEscape: true, rows: 46, columns: settings.paneColumns, ...paneOptions() })
    await startDemo($)
    return {}
  })

  on('command.run', { command: 'deck-info' }, async () => ({ text: layoutInfo() }))

  // Observe only: show the call as running, let it run, then record what it touched
  on('tool.call', async ($, e, next) => {
    try {
      await onToolStart($, e)
    } catch (err) {
      // display only
    }
    let result
    try {
      result = await next(e)
    } finally {
      // Runs when the tool throws too (result is undefined then), so a call never stays "running"
      try {
        if (result !== undefined && !isDenied(result) && result.isError !== true) {
          for (const [raw, kind, dir] of touched(e)) {
            const abs = absPathOf(raw, dir)
            // a path with a variable we could not expand ($S/notes.md) is not a file
            if (!abs.includes('$')) {
              await onDoc($, abs, kind)
              if (e.agentId === undefined) await onFile($, abs, kind) // the main loop's files; a subagent's are on its card
            }
          }
          // every other file a tool names (a Grep's `path` is a folder, so only these two keys)
          const kind = WRITE_TOOLS.has(e.tool) ? 'write' : 'read'
          for (const key of ['file_path', 'notebook_path']) {
            if (typeof e[key] === 'string' && !e[key].toLowerCase().endsWith('.md')) {
              // a tool's own file_path is a path, not shell text: no stripping of trailing punctuation
              const own = expandHome(e[key])
              const abs = normalizePath(own.startsWith('/') ? own : workDir + '/' + own)
              if (!abs.includes('$') && e.agentId === undefined) await onFile($, abs, kind)
            }
          }
        }
      } catch (err) {
        // Never let the display break a tool call
      }
      try {
        await onToolEnd($, e, result)
      } catch (err) {
        // display only
      }
    }
    return result
  })

  // The permission verdict on each call, watched and passed on unchanged. Never a guard: an error
  // here is swallowed, so the engine's own verdict always stands.
  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    try {
      await onToolCheck($, e, verdict, next.origin)
    } catch (err) {
      // display only
    }
    return verdict
  })

  // A press on one of dashlight's buttons: a shell's line opens or folds its output, and the band's
  // button opens the dashboard. Every other press goes through untouched.
  on('ui.press', async ($, e, next) => {
    const result = await next(e)
    try {
      if (e.element === 'dashlight-shells-band') {
        stopDemo($)
        refreshOnOpen($)
        await $.ui.open({ id: DECK_PANE, title: 'Dashboard', focus: true, closeOnEscape: true, rows: 46, columns: settings.paneColumns, ...paneOptions() })
      } else {
        await onShellPress($, e.element)
      }
    } catch (err) {
      // display only
    }
    return result
  })

  // The permission mode, the moment it changes. Watched only, and passed on unchanged.
  on('state.set', { plugin: 'engine', key: 'mode' }, async ($, e, next) => {
    const result = await next(e)
    try {
      await onModeSet($, e.value)
    } catch (err) {
      // display only
    }
    return result
  })

  // The session waiting on the person, watched and passed on unchanged
  on('session.state', async ($, e, next) => {
    const result = await next(e)
    try {
      await onSessionState($, e)
    } catch (err) {
      // display only
    }
    return result
  })

  // Compactions of the conversation, watched and passed on unchanged
  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    try {
      await onCompact($, e, result)
    } catch (err) {
      // display only
    }
    return result
  })

  on('turn.start', async ($, e, next) => {
    const result = await next(e)
    try {
      await onTurnStart($, e)
      // the permission mode may have changed since the last turn; the main loop's turns only
      if (e.agentId === undefined) $.clock.after(120, () => refreshTranscript($).catch(() => {}))
    } catch (err) {
      // display only
    }
    return result
  })

  on('turn.step', async function* ($, e, next) {
    try {
      await onTurnStep($, e)
    } catch (err) {
      // display only
    }
    const result = yield* next(e)
    try {
      await onStepDone($, e, result)
    } catch (err) {
      // display only
    }
    return result
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    try {
      await onAgentSpawn($, e, started)
    } catch (err) {
      // display only
    }
    return started
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    try {
      await onTurnComplete($, e)
      if (e.agentId === undefined) {
        $.clock.after(50, () => refreshGit($, workDir).catch(() => {}))
        // The generated title appears after the first prompt, and /rename can change it any time
        $.clock.after(80, () => refreshTitle($).catch(() => {}))
        $.clock.after(90, () => refreshTranscript($).catch(() => {}))
      }
    } catch (err) {
      // display only
    }
    return done
  })

  on('session.measure', async ($, e, next) => {
    const done = await next(e)
    try {
      await onMeasure($, e)
    } catch (err) {
      // display only
    }
    return done
  })

  on('session.append', { door: 'response' }, async ($, e, next) => {
    try {
      await onAppend($, e)
    } catch (err) {
      // display only
    }
    return next(e)
  })

  // The one-line band above the prompt: model, context, limits, tools, cache. A display only: when it
  // is off, or a question is being asked there, the event passes through untouched.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    try {
      const tree = await bandTree($, e)
      if (tree !== null) return tree
    } catch (err) {
      // display only
    }
    return next(e)
  })

  // The box above the prompt closed: the band comes back
  on('ui.close', async ($, e, next) => {
    const result = await next(e)
    try {
      if (e.id === DECK_PANE) setInlineOpen($, false)
    } catch (err) {
      // display only
    }
    return result
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== DECK_PANE) return next(e)
    try {
      return await paneTree($, e)
    } catch (err) {
      return next(e)
    }
  })
}
