// The plugin's settings in one place: which parts of the dashboard show, the colours, whether the
// background is transparent, and how to draw. `applyOptions` reads the plugin's /config values and
// updates the shared `settings` and `COLORS` objects in place, so every module sees the change.
// Nothing here touches Claude Code; it only turns option values into numbers and flags.

// Two palettes. Text colours are chosen to read on a dark or a light terminal background.
export const PALETTES = {
  dark: {
    bg: 0x0a0a0e,
    panel: 0x16161e,
    track: 0x2c2c38,
    line: 0x4a4a5c,
    dim: 0x7c7c90,
    soft: 0xaaaabc,
    text: 0xe6e6ee,
    orange: 0xd97757,
    purple: 0x9d8cff,
    blue: 0x4ea1ff,
    green: 0x3fe08a,
    red: 0xff5c5c,
    amber: 0xffc24b,
  },
  light: {
    bg: 0xe1e2e7,
    panel: 0xf4f5f9,
    track: 0xc6cadc,
    line: 0x9ea4c0,
    dim: 0x6b7090,
    soft: 0x4a5078,
    text: 0x1f2335,
    orange: 0xb4582c,
    purple: 0x6b4bd6,
    blue: 0x2257c9,
    green: 0x167f43,
    red: 0xc42a3b,
    amber: 0x98600a,
  },
}

// The colours every drawing module reads. Changed in place by applyOptions.
export const COLORS = { ...PALETTES.dark }

// Which option names change which colour
const COLOR_OPTIONS = {
  color_main: 'orange',
  color_advisor: 'purple',
  color_checker: 'blue',
  color_swarm: 'green',
  color_error: 'red',
  color_warn: 'amber',
}

// Switches for each part of the dashboard. All on unless an option turns one off.
export const FEATURE_OPTIONS = {
  show_band: 'band',
  show_cache: 'cache',
  show_forecast: 'forecast',
  show_trends: 'trends',
  show_receipt: 'receipt',
  show_cost: 'cost',
  show_breakdown: 'breakdown',
  show_gate: 'gate',
  show_changes: 'changes',
  show_session_name: 'session',
  show_banner: 'banner',
  show_limits: 'limits',
  show_config_counts: 'env',
  show_tools: 'tools',
  show_todos: 'todos',
  show_git: 'git',
  show_advisor: 'advisor',
  show_agents: 'agents',
  show_docs: 'docs',
  show_log: 'log',
}

export const settings = {
  theme: 'dark', // the palette in use: dark or light
  background: 'transparent', // transparent, or solid in the palette's background colour
  panelAlpha: 0.55, // how solid the cards are over a transparent background
  renderer: 'auto', // auto, image or text
  detected: 'image', // what auto resolved to for this terminal
  fps: 10,
  paneColumns: 64, // how wide the dashboard asks the side pane to be
  alerts: { context: 85, limit: 90 }, // a toast when a figure crosses this percent; 0 turns it off
  features: { breakdown: true, cost: true, receipt: true, gate: true, changes: true, band: true, cache: true, forecast: true, trends: true, session: true, banner: true, limits: true, env: true, tools: true, todos: true, git: true, advisor: true, agents: true, docs: true, log: true },
}

// "#d97757" or "d97757" to a number, or null when it is not six hex digits
export function parseHex(value) {
  if (typeof value !== 'string') return null
  const m = /^\s*#?([0-9a-fA-F]{6})\s*$/.exec(value)
  return m ? parseInt(m[1], 16) : null
}

// Pick the palette: an explicit choice wins; "auto" follows Claude Code's own theme when it says
// light, and is dark otherwise.
export function pickTheme(choice, claudeTheme) {
  if (choice === 'light' || choice === 'dark') return choice
  return typeof claudeTheme === 'string' && /light/i.test(claudeTheme) ? 'light' : 'dark'
}

export function applyOptions(options, claudeTheme) {
  const o = options || {}
  settings.theme = pickTheme(o.theme, claudeTheme)
  settings.background = o.background === 'solid' ? 'solid' : 'transparent'
  settings.panelAlpha = settings.background === 'solid' ? 1 : 0.55
  settings.renderer = o.renderer === 'image' || o.renderer === 'text' ? o.renderer : 'auto'
  // Anything not given goes back to its default, so applying options twice gives the same result
  settings.fps = typeof o.fps === 'number' ? Math.max(1, Math.min(30, o.fps)) : 10
  settings.alerts.context = typeof o.alert_context === 'number' ? Math.max(0, Math.min(100, Math.round(o.alert_context))) : 85
  settings.alerts.limit = typeof o.alert_limit === 'number' ? Math.max(0, Math.min(100, Math.round(o.alert_limit))) : 90
  settings.paneColumns = typeof o.pane_columns === 'number' ? Math.max(40, Math.min(120, Math.round(o.pane_columns))) : 64

  Object.assign(COLORS, PALETTES[settings.theme])
  for (const [option, slot] of Object.entries(COLOR_OPTIONS)) {
    const hex = parseHex(o[option])
    if (hex !== null) COLORS[slot] = hex
  }
  for (const [option, feature] of Object.entries(FEATURE_OPTIONS)) settings.features[feature] = o[option] !== false
  return settings
}

// Which renderer to use: what the user chose, or what the terminal can show. Terminals that draw
// images (Ghostty, kitty, WezTerm) get the picture; anything else, and tmux or ssh where images
// do not pass through, gets text.
export function resolveRenderer(choice, env) {
  if (choice === 'image' || choice === 'text') return choice
  const e = env || {}
  if (e.TMUX || e.SSH_CONNECTION) return 'text'
  const program = String(e.TERM_PROGRAM || '').toLowerCase()
  if (program === 'ghostty' || program === 'wezterm') return 'image'
  if (e.GHOSTTY_RESOURCES_DIR || e.KITTY_WINDOW_ID || /kitty/i.test(String(e.TERM || ''))) return 'image'
  return 'text'
}

// The colour as a "#rrggbb" string, for Text elements
export function hex(n) {
  return '#' + n.toString(16).padStart(6, '0')
}
