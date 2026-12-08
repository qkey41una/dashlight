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

// Presets: whole palettes from well-known editor themes, picked by name in the `theme` option. The
// colour values are those themes' own published palettes; the text colours among them are then lightened or
// darkened as far as the contrast rule below needs, and no further.
const mk = (bg, panel, track, line, dim, soft, text, orange, purple, blue, green, red, amber) => ({ bg, panel, track, line, dim, soft, text, orange, purple, blue, green, red, amber })
PALETTES['tokyo-night'] = mk(0x16161e, 0x1f2335, 0x2f334d, 0x414868, 0x6b739c, 0xa9b1d6, 0xc0caf5, 0xff9e64, 0xbb9af7, 0x7aa2f7, 0x9ece6a, 0xf7768e, 0xe0af68)
PALETTES['catppuccin-mocha'] = mk(0x11111b, 0x1e1e2e, 0x313244, 0x45475a, 0x7f849c, 0xa6adc8, 0xcdd6f4, 0xfab387, 0xcba6f7, 0x89b4fa, 0xa6e3a1, 0xf38ba8, 0xf9e2af)
PALETTES['gruvbox-dark'] = mk(0x1d2021, 0x282828, 0x3c3836, 0x504945, 0x928374, 0xbdae93, 0xebdbb2, 0xfe8019, 0xd3869b, 0x83a598, 0xb8bb26, 0xfb4934, 0xfabd2f)
PALETTES.nord = mk(0x242933, 0x2e3440, 0x3b4252, 0x4c566a, 0x7b88a1, 0xd8dee9, 0xeceff4, 0xd08770, 0xb48ead, 0x88c0d0, 0xa3be8c, 0xbf616a, 0xebcb8b)
PALETTES.dracula = mk(0x191a21, 0x282a36, 0x44475a, 0x5a5f7a, 0x7d8bbd, 0xc0c4dc, 0xf8f8f2, 0xffb86c, 0xbd93f9, 0x8be9fd, 0x50fa7b, 0xff5555, 0xf1fa8c)
PALETTES['catppuccin-latte'] = mk(0xdce0e8, 0xeff1f5, 0xccd0da, 0xacb0be, 0x6c6f85, 0x5c5f77, 0x4c4f69, 0xc2410c, 0x8839ef, 0x1e66f5, 0x2f7f1f, 0xd20f39, 0x9a5b00)
PALETTES['solarized-light'] = mk(0xeee8d5, 0xfdf6e3, 0xe3dcc3, 0xa7b1b1, 0x657b83, 0x586e75, 0x073642, 0xcb4b16, 0x6c71c4, 0x268bd2, 0x5f6e00, 0xdc322f, 0x946800)

// HIG's contrast table (accessibility page): text up to 17 pt needs 4.5:1, whatever its weight. Every
// colour that is drawn as text must reach it against the card: the palette's panel at 55% over the palette's
// own background, or the opaque panel with a solid background. With a transparent background the real backdrop
// is the user's terminal colour, which a mod cannot read: the figure holds for a terminal that matches the
// palette (what a theme preset is for), and for `background: solid` in any terminal. A
// colour that falls short is lightened (on a dark palette) or darkened (on a light one) just far enough, so
// the presets keep the look of the theme they come from and no more than needed is changed. Colours the user
// sets by hand are theirs and are not touched.
const lum = (c) => {
  const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
  return 0.2126 * f((c >> 16) & 255) + 0.7152 * f((c >> 8) & 255) + 0.0722 * f(c & 255)
}
export const contrastRatio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
const mixHex = (a, b, t) => {
  const ch = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t)
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}
export const TEXT_COLOURS = ['text', 'soft', 'dim', 'orange', 'purple', 'blue', 'green', 'red', 'amber']
export const MIN_TEXT_CONTRAST = 4.5
export function behindCard(p) {
  return mixHex(p.bg, p.panel, 0.55)
}
function fitContrast(p) {
  const toward = lum(p.bg) < 0.4 ? 0xffffff : 0x000000
  const behind = behindCard(p)
  for (const role of TEXT_COLOURS) {
    const base = p[role]
    let best = base
    let bestRatio = 0
    for (let t = 0; t <= 1; t += 0.02) {
      const c = mixHex(base, toward, t)
      const r = Math.min(contrastRatio(c, behind), contrastRatio(c, p.panel))
      if (r >= MIN_TEXT_CONTRAST) {
        best = c
        break
      }
      // never reaching it (a palette whose panel is mid-grey): keep the nearest it got
      if (r > bestRatio) {
        best = c
        bestRatio = r
      }
    }
    p[role] = best
  }
}
for (const p of Object.values(PALETTES)) fitContrast(p)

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
  show_shells: 'shells',
  show_attention: 'attention',
  show_agent_usage: 'agentUsage',
  show_files: 'files',
  show_mode: 'mode',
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
  cellRatio: 2.55, // a terminal cell's height over its width: the picture is laid out for it
  alerts: { context: 85, limit: 90 }, // a toast when a figure crosses this percent; 0 turns it off
  features: { attention: true, agentUsage: true, files: true, shells: true, mode: true, breakdown: true, cost: true, receipt: true, gate: true, changes: true, band: true, cache: true, forecast: true, trends: false, session: true, banner: true, limits: true, env: true, tools: true, todos: true, git: true, advisor: true, agents: true, docs: true, log: true },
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
  if (typeof choice === 'string' && Object.prototype.hasOwnProperty.call(PALETTES, choice)) return choice
  return typeof claudeTheme === 'string' && /light/i.test(claudeTheme) ? 'light' : 'dark'
}

export function applyOptions(options, claudeTheme) {
  const o = options || {}
  settings.theme = pickTheme(o.theme, claudeTheme)
  settings.background = o.background === 'solid' ? 'solid' : 'transparent'
  settings.panelAlpha = settings.background === 'solid' ? 1 : 0.55
  settings.renderer = o.renderer === 'image' || o.renderer === 'text' ? o.renderer : 'auto'
  // Anything not given goes back to its default, so applying options twice gives the same result
  settings.fps = Number.isFinite(o.fps) ? Math.max(1, Math.min(30, o.fps)) : 10
  settings.alerts.context = Number.isFinite(o.alert_context) ? Math.max(0, Math.min(100, Math.round(o.alert_context))) : 85
  settings.alerts.limit = Number.isFinite(o.alert_limit) ? Math.max(0, Math.min(100, Math.round(o.alert_limit))) : 90
  settings.paneColumns = Number.isFinite(o.pane_columns) ? Math.max(40, Math.min(120, Math.round(o.pane_columns))) : 64
  settings.cellRatio = Number.isFinite(o.cell_ratio) ? Math.max(1.8, Math.min(3, o.cell_ratio)) : 2.55

  Object.assign(COLORS, PALETTES[settings.theme])
  for (const [option, slot] of Object.entries(COLOR_OPTIONS)) {
    const hex = parseHex(o[option])
    if (hex !== null) COLORS[slot] = hex
  }
  for (const [option, feature] of Object.entries(FEATURE_OPTIONS)) settings.features[feature] = o[option] !== false
  settings.features.trends = o.show_trends === true // the trend lines are off unless asked for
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
