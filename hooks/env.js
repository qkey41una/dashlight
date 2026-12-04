// What the user has configured: CLAUDE.md files, rules, MCP servers and hooks. This follows the
// same files and the same rules as claude-hud's countConfigs, so the two show the same numbers:
//  - the project is the session's folder itself, not the git root
//  - MCP servers come from user settings.json and ~/.claude.json (minus disabledMcpServers), plus
//    the project's settings.json, settings.local.json and .mcp.json (minus disabledMcpjsonServers)
//  - hooks count the event names under "hooks" in the user, project and local settings files
//  - rules are the .md files under the user's and the project's rules folders, recursively
// Only key names are read from JSON files; no value is kept or logged.

const MAX_RULE_ENTRIES = 10000
const MAX_RULE_DIRS = 1000
const MAX_DEPTH = 12

async function exists($, path) {
  try {
    return await $.fs.exists(path)
  } catch (err) {
    return false
  }
}

// null when the file is missing or is not a JSON object; `unreadable` is true when it exists but cannot be read
async function readJson($, path) {
  try {
    const value = JSON.parse(await $.fs.read(path))
    return { value: value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null, unreadable: false }
  } catch (err) {
    return { value: null, unreadable: (await exists($, path)) === true }
  }
}

const keysOf = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : [])
const stringsOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])

async function countRules($, dir, state, depth) {
  if (depth > MAX_DEPTH || state.dirs >= MAX_RULE_DIRS || state.seen.has(dir)) return 0
  state.seen.add(dir)
  state.dirs += 1
  let entries = []
  try {
    entries = await $.fs.list(dir)
  } catch (err) {
    return 0
  }
  let count = 0
  for (const en of entries) {
    state.entries += 1
    if (state.entries > MAX_RULE_ENTRIES) break
    const child = dir + '/' + en.name
    if (en.kind === 'dir' || en.isLink === true) {
      // A link may be a folder or a file: try it as a folder first
      const sub = await countRules($, child, state, depth + 1)
      if (sub > 0) count += sub
      else if (en.isLink === true && en.name.endsWith('.md') && (await exists($, child))) count += 1
    } else if (en.kind === 'file' && en.name.endsWith('.md')) {
      count += 1
    }
  }
  return count
}

export async function scanEnv($, home, cwd, configDir) {
  const userSettings = await readJson($, configDir + '/settings.json')
  // Claude Code keeps its global state in ~/.claude.json, or inside the config folder when that is moved
  const claudeJson = await readJson($, configDir === home + '/.claude' ? home + '/.claude.json' : configDir + '/.claude.json')
  const userMcp = new Set([...keysOf(userSettings.value && userSettings.value.mcpServers), ...keysOf(claudeJson.value && claudeJson.value.mcpServers)])
  for (const name of stringsOf(claudeJson.value && claudeJson.value.disabledMcpServers)) userMcp.delete(name)

  let claudeMd = (await exists($, configDir + '/CLAUDE.md')) ? 1 : 0
  let rules = await countRules($, configDir + '/rules', { seen: new Set(), dirs: 0, entries: 0 }, 0)
  let hooks = keysOf(userSettings.value && userSettings.value.hooks).length
  const projectMcp = new Set()
  let unreadable = claudeJson.unreadable || userSettings.unreadable

  if (cwd !== '') {
    const dir = cwd + '/.claude'
    // Counted the way claude-hud does it (its collector.mjs): when the project's .claude folder is the
    // user's config folder, its CLAUDE.md and rules and settings.json count once, as the user's; the
    // two .local files are read in either case
    const own = dir !== configDir
    for (const p of [cwd + '/CLAUDE.md', cwd + '/CLAUDE.local.md', own ? dir + '/CLAUDE.md' : null, dir + '/CLAUDE.local.md']) {
      if (p !== null && (await exists($, p))) claudeMd += 1
    }
    if (own) rules += await countRules($, dir + '/rules', { seen: new Set(), dirs: 0, entries: 0 }, 0)

    const projectSettings = own ? await readJson($, dir + '/settings.json') : { value: null, unreadable: false }
    for (const name of keysOf(projectSettings.value && projectSettings.value.mcpServers)) projectMcp.add(name)
    hooks += keysOf(projectSettings.value && projectSettings.value.hooks).length

    const local = await readJson($, dir + '/settings.local.json')
    for (const name of keysOf(local.value && local.value.mcpServers)) projectMcp.add(name)
    hooks += keysOf(local.value && local.value.hooks).length

    const disabled = new Set(stringsOf(local.value && local.value.disabledMcpjsonServers))
    const mcpJson = await readJson($, cwd + '/.mcp.json')
    for (const name of keysOf(mcpJson.value && mcpJson.value.mcpServers)) if (!disabled.has(name)) projectMcp.add(name)
    unreadable = unreadable || projectSettings.unreadable || local.unreadable || mcpJson.unreadable
  }

  // A server named in both scopes counts twice: they are separate configs
  return { claudeMd, rules, mcp: userMcp.size + projectMcp.size, hooks, unreadable }
}
