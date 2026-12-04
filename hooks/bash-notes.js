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
// flags of sudo and env that take a value of their own: `sudo -u root cat x.md` runs cat, not root
const VALUE_FLAGS = new Set(['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U'])

// The command word: skip VAR=value assignments, sudo/env and their flags
function commandWord(seg) {
  // a group or subshell opens with ( or {, and its last segment closes with )
  const tokens = seg.replace(/^[\s({]+/, '').replace(/[\s)}]+$/, '').split(/\s+/)
  let i = 0
  // Once a sudo/env/... is met, every flag after it is its own (and a few take a value): `sudo -n -u root
  // cat x.md` runs cat. `inPrefix` stays true until the first word that is not part of the chain.
  let inPrefix = false
  while (i < tokens.length) {
    const t = tokens[i]
    if (PREFIXES.has(t)) {
      inPrefix = true
      i++
    } else if (inPrefix && t.startsWith('-')) {
      const takesValue = VALUE_FLAGS.has(t) && (tokens.slice(0, i).includes('sudo') || tokens.slice(0, i).includes('env'))
      i += takesValue ? 2 : 1
    } else if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      i++
    } else break
  }
  let cmd = (tokens[i] || '').replace(/^.*\//, '')
  let args = tokens.slice(i + 1)
  // git's own options come before the subcommand: `git -C dir rm x.md`, `git -c k=v mv a b`
  if (cmd === 'git') {
    let k = 0
    while (k < args.length && args[k].startsWith('-')) k += args[k] === '-C' || args[k] === '-c' ? 2 : 1
    // git mv and git rm are mv and rm
    if (args[k] === 'mv' || args[k] === 'rm') {
      const gitArgs = args
      cmd = args[k]
      args = args.slice(k + 1)
      // the -C directory still applies: keep it findable for the caller
      args.gitOptions = gitArgs.slice(0, k)
    }
  }
  return { cmd, args }
}

// Parentheses a segment closes that it did not open itself (a `)` for a subshell begun earlier), and
// whether its own leading `(` was closed inside it. Quotes and $( ) command substitutions are not subshells.
function parens(seg) {
  let quote = null
  let depth = 0
  let unmatched = 0
  const lead = /^\s*\(/.test(seg)
  let leadClosed = false
  const stack = []
  let first = lead
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i]
    if (quote !== null) {
      if (c === quote && seg[i - 1] !== '\\') quote = null
      continue
    }
    if (c === "'" || c === '"') quote = c
    else if (c === '(') {
      stack.push(first)
      first = false
      depth++
    } else if (c === ')') {
      if (stack.length > 0) {
        if (stack.pop()) leadClosed = true
        depth--
      } else unmatched++
    }
  }
  return { lead, leadClosed, unmatched }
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

// git's own -C dir: only among the options before the subcommand (`git diff -C a.md` is copy detection)
function gitDir(args) {
  let i = 0
  while (i < args.length && args[i].startsWith('-')) {
    if (args[i] === '-C') return args[i + 1] ? args[i + 1].replace(/^['"]|['"]$/g, '') : null
    i += args[i] === '-c' ? 2 : 1
  }
  return null
}

// Commands whose quoted argument may be a path with spaces; for any other a quoted phrase is just text
// (grep "see notes.md" names no file)
const FILE_CMDS = new Set(['cat', 'cp', 'mv', 'install', 'tee', 'touch', 'sed', 'less', 'more', 'head', 'tail', 'bat', 'open', 'code', 'vim', 'vi', 'nano', 'wc', 'diff', 'cmp', 'rm', 'ls', 'stat', 'file', 'git'])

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
  // a ( opens a subshell: a cd inside it does not outlive it, so the base is put back at its ) 
  const saved = []
  for (const seg of segments(command)) {
    const p = parens(seg)
    if (p.lead) saved.push(base)
    const restore = () => {
      // a ) that closes a subshell begun in an earlier segment, or the one this segment opened itself
      const pops = p.unmatched + (p.lead && p.leadClosed ? 1 : 0)
      for (let k = 0; k < pops && saved.length > 0; k++) base = saved.pop()
    }
    const { cmd, args } = commandWord(seg)
    if (cmd === 'cd') {
      // the target as written: a quoted one may hold spaces (cd "my dir")
      const quotedCd = /^\s*(?:[({]\s*)?cd\s+(?:"([^"]*)"|'([^']*)')/.exec(seg)
      const arg = quotedCd ? quotedCd[1] ?? quotedCd[2] : (args[0] || '').replace(/^['"]|['"]$/g, '')
      if (arg === '' || arg === '-') base = null
      else if (arg.startsWith('/') || arg.startsWith('~') || arg.startsWith('$')) base = arg
      else base = base ? base + '/' + arg : arg
      restore()
      continue
    }
    // git -C dir is relative to where a cd left us, unless it is absolute
    const dashC = cmd === 'git' ? gitDir(args) : args.gitOptions ? gitDir(args.gitOptions) : null
    const where = dashC ? (base && !/^[/~$]/.test(dashC) ? base + '/' + dashC : dashC) : base
    // Text that is only being printed or recorded is not a file: a commit message, an echo
    // (a message flag, alone as -m or combined as -am, or --message, --body, --title)
    let scan = seg.replace(/(?:^|\s)(?:-[A-Za-z]*m|--message|--body|--title|--notes|--description)(?:\s+|=)(["'])(?:(?!\1)[^\\]|\\.)*\1/g, ' ')
    if (cmd === 'echo' || cmd === 'printf') scan = scan.replace(/(["'])(?:(?!\1)[^\\]|\\.)*\1/g, (m, q, off) => (/>>?\s*$/.test(scan.slice(0, off)) ? m : ' '))
    // A quoted path may hold spaces: take it whole, then look for the plain words in what is left
    const quoted = []
    scan = scan.replace(/(["'])([^"']*?\.md)\1/gi, (m, q, path) => {
      if (/\s/.test(path) && !FILE_CMDS.has(cmd)) return ' '
      quoted.push(path)
      return ' '
    })
    // A glob such as *.md or {a,b}.md names no one file; ${HOME} is a variable, not a glob
    const isGlob = (w) => {
      const bare = w.replace(/\$\{[^}]*\}/g, '')
      return /[*?[\]]/.test(bare) || /\{[^}]*,[^}]*\}/.test(bare)
    }
    // a URL is not a file on this machine
    const isUrl = (w) => /^[a-z][a-z0-9+.-]*:\/\//i.test(w)
    // `git show HEAD:README.md` names README.md, not a file called HEAD:README.md
    const unrev = (w) => (cmd === 'git' ? w.replace(/^[\w.~^@{}-]+:(?!\/)/, '') : w)
    const words = [...quoted, ...(scan.match(/[^\s'"`;|&()<>=]+\.md(?![A-Za-z0-9_.-])/gi) || [])].map(unrev).filter((w) => !isGlob(w) && !isUrl(w))
    if (words.length === 0) {
      restore()
      continue
    }
    // rm takes the file away: nothing was read or saved, so it lights nothing
    if (cmd === 'rm') {
      restore()
      continue
    }
    const writesAll = cmd === 'tee' || cmd === 'touch' || (cmd === 'sed' && /(^|\s)(-[A-Za-z]*i\S*|--in-place\S*)(\s|$)/.test(seg))
    // For cp, install and mv the destination is the last argument that is not a flag or a redirect
    const plain = withoutRedirects(args).filter((t) => !t.startsWith('-')).map((t) => t.replace(/^['"]|['"]$/g, ''))
    // curl -o FILE, curl --output FILE and wget -O FILE save what they fetch
    const fetched = cmd === 'curl' ? flagValue(args, '-o') || flagValue(args, '--output') : cmd === 'wget' ? flagValue(args, '-O') || flagValue(args, '--output-document') : null
    let target = (cmd === 'cp' || cmd === 'install' || cmd === 'mv') && plain.length >= 2 ? plain[plain.length - 1] : fetched
    // A quoted destination with spaces ("my backup.md") is one word in `words` but several in `plain`: the
    // word the segment ends with is the destination
    if ((cmd === 'cp' || cmd === 'install' || cmd === 'mv') && plain.length >= 2) {
      // the word must start a token (not be the tail of another path: a.md is not backup/a.md)
      const last = words.find((w) => new RegExp('(?:^|[\\s\'"])' + escapeRe(w) + '[\'"]?\\s*(?:\\d*>&\\d+)?\\s*$').test(seg))
      if (last) target = last
    }
    for (const w of words) {
      // `> a.md` writes a.md, but not `> a.md.bak`; `< in.md` only reads it
      const redirected = new RegExp('>>?\\s*[\'"]?' + escapeRe(w) + '(?![A-Za-z0-9_.-])').test(seg)
      const fromInput = new RegExp('(?<![<])<(?![<(])\\s*[\'"]?' + escapeRe(w) + '(?![A-Za-z0-9_.-])').test(seg)
      // mv's sources are gone afterwards: only its destination is a save
      if (cmd === 'mv' && w !== target) continue
      const kind = !fromInput && (redirected || writesAll || (target !== null && w === target)) ? 'write' : 'read'
      out.push(where && !w.startsWith('/') ? [w, kind, where] : [w, kind])
    }
    restore()
  }
  return out
}
