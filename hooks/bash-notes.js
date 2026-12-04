// Which .md files a shell command touches, and whether it reads or writes each one.
// A small, honest parser, not a shell: it understands quotes, the usual separators (; | && newline),
// leading VAR=value and sudo/env, and the handful of commands that write files.

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Split at ; | && and newlines, but not inside quotes
function segments(command) {
  const out = []
  let cur = ''
  let quote = null
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    const next = command[i + 1]
    if (quote !== null) {
      cur += c
      if (c === quote && command[i - 1] !== '\\') quote = null
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      cur += c
      continue
    }
    if (c === ';' || c === '\n' || c === '|' || (c === '&' && next === '&')) {
      out.push(cur)
      cur = ''
      if ((c === '|' || c === '&') && next === c) i++
      continue
    }
    cur += c
  }
  out.push(cur)
  return out
}

const PREFIXES = new Set(['sudo', 'env', 'command', 'nohup', 'time', 'exec'])

// The command word: skip VAR=value assignments, sudo/env and their flags
function commandWord(seg) {
  const tokens = seg.trim().split(/\s+/)
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i]
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t) || PREFIXES.has(t) || (t.startsWith('-') && i > 0 && PREFIXES.has(tokens[i - 1]))) i++
    else break
  }
  let cmd = (tokens[i] || '').replace(/^.*\//, '')
  let args = tokens.slice(i + 1)
  // git mv and git rm are mv and rm
  if (cmd === 'git' && (args[0] === 'mv' || args[0] === 'rm')) {
    cmd = args[0]
    args = args.slice(1)
  }
  return { cmd, args }
}

// Redirect operators and their targets are not arguments: `cp a.md b.md > /dev/null`
function withoutRedirects(args) {
  const out = []
  for (let i = 0; i < args.length; i++) {
    // A bare > or >> or 2> takes the next word as its target; 2>&1 and >file are complete in themselves
    if (/^\d*>>?$/.test(args[i])) {
      i++
      continue
    }
    if (/^\d*>>?/.test(args[i])) continue
    out.push(args[i])
  }
  return out
}

// A heredoc's body is text, not commands: keep the line that opens it (it may redirect to a file)
function stripHeredocs(command) {
  return command.replace(/(?<!<)<<(?!<)-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, (m) => m.slice(0, m.indexOf('\n')))
}

// The value of a flag such as `-C dir`
function flagValue(args, flag) {
  const i = args.indexOf(flag)
  return i >= 0 && i + 1 < args.length ? args[i + 1].replace(/^['"]|['"]$/g, '') : null
}

// Returns [word, 'read' | 'write'], or [word, kind, dir] when an earlier `cd` (or `git -C dir`) means
// the word is relative to that folder, not to the session's.
export function bashNotes(commandText) {
  const out = []
  const command = stripHeredocs(commandText)
  let base = null
  for (const seg of segments(command)) {
    const { cmd, args } = commandWord(seg)
    if (cmd === 'cd') {
      const arg = (args[0] || '').replace(/^['"]|['"]$/g, '')
      if (arg === '' || arg === '-') base = null
      else if (arg.startsWith('/') || arg.startsWith('~') || arg.startsWith('$')) base = arg
      else base = base ? base + '/' + arg : arg
      continue
    }
    const where = (cmd === 'git' ? flagValue(args, '-C') : null) || base
    // Text that is only being printed or recorded is not a file: a commit message, an echo
    // (a message flag, alone as -m or combined as -am, or --message, --body, --title)
    let scan = seg.replace(/(?:^|\s)(?:-[A-Za-z]*m|--message|--body|--title|--notes|--description)(?:\s+|=)(["'])(?:(?!\1)[^\\]|\\.)*\1/g, ' ')
    if (cmd === 'echo' || cmd === 'printf') scan = scan.replace(/(["'])(?:(?!\1)[^\\]|\\.)*\1/g, (m, q, off) => (/>>?\s*$/.test(scan.slice(0, off)) ? m : ' '))
    // A quoted path may hold spaces: take it whole, then look for the plain words in what is left
    const quoted = []
    scan = scan.replace(/(["'])([^"']*?\.md)\1/gi, (m, q, path) => {
      quoted.push(path)
      return ' '
    })
    // A glob such as *.md or {a,b}.md names no one file; ${HOME} is a variable, not a glob
    const isGlob = (w) => {
      const bare = w.replace(/\$\{[^}]*\}/g, '')
      return /[*?[\]]/.test(bare) || /\{[^}]*,[^}]*\}/.test(bare)
    }
    const words = [...quoted, ...(scan.match(/[^\s'"`;|&()<>=]+\.md(?![A-Za-z0-9_.-])/gi) || [])].filter((w) => !isGlob(w))
    if (words.length === 0) continue
    // rm takes the file away: nothing was read or saved, so it lights nothing
    if (cmd === 'rm') continue
    const writesAll = cmd === 'tee' || cmd === 'touch' || (cmd === 'sed' && /(^|\s)(-[A-Za-z]*i\S*|--in-place\S*)(\s|$)/.test(seg))
    // For cp, install and mv the destination is the last argument that is not a flag or a redirect
    const plain = withoutRedirects(args).filter((t) => !t.startsWith('-')).map((t) => t.replace(/^['"]|['"]$/g, ''))
    const target = (cmd === 'cp' || cmd === 'install' || cmd === 'mv') && plain.length >= 2 ? plain[plain.length - 1] : null
    for (const w of words) {
      const redirected = new RegExp('>>?\\s*[\'"]?' + escapeRe(w)).test(seg)
      // mv's sources are gone afterwards: only its destination is a save
      if (cmd === 'mv' && w !== target) continue
      const kind = redirected || writesAll || (target !== null && w === target) ? 'write' : 'read'
      out.push(where && !w.startsWith('/') ? [w, kind, where] : [w, kind])
    }
  }
  return out
}
