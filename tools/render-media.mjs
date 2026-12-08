// Renders the pictures for the README from the built-in demo: a still, or the frames of the animation.
// What a terminal shows is the transparent picture over its own background, so that is what is drawn here.
//
//   node tools/render-media.mjs still  <out.png>  <theme> <terminalBg> [second]
//   node tools/render-media.mjs frames <out-dir>  <theme> <terminalBg> [fps]
//   node tools/render-media.mjs scene  <out.png>   a terminal window with a conversation and the pane
//   node tools/render-media.mjs panes  <out-dir> [fps]  the pane alone, transparent, every frame of the demo (for the video)
//
// `tools/make-media.sh` runs both and encodes the frames with ffmpeg. Not part of the plugin.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

if (!Uint8Array.fromBase64) Uint8Array.fromBase64 = (s) => new Uint8Array(Buffer.from(s, 'base64'))
const HOOKS = join(dirname(fileURLToPath(import.meta.url)), '..', 'hooks') + '/'
const { drawDeckImage } = await import(HOOKS + 'deck-img.js')
const { demoState, DEMO_SECONDS } = await import(HOOKS + 'deck-demo.js')
const { encodePng } = await import(HOOKS + 'png.js')
const { applyOptions, COLORS } = await import(HOOKS + 'settings.js')
const px = await import(HOOKS + 'px.js')
const { bandPieces, fitPieces } = await import(HOOKS + 'deck-live.js')

const [mode, out, theme = 'dark', bgHex = '050505', arg] = process.argv.slice(2)
if (!mode || !out) {
  console.error('usage: render-media.mjs still|frames <out> [theme] [terminalBg] [second|fps]')
  process.exit(1)
}
const bg = parseInt(bgHex, 16)
const COLS = 64
const ROWS = 53 // the picture and, under it, the log lines the pane writes
const MARGIN = 14 // the terminal's own background around the pane

applyOptions({ theme, background: 'transparent' })

function frame(second) {
  const { img } = drawDeckImage(demoState(second), second * 1000, COLS, ROWS, { log: true })
  const w = img.w + 2 * MARGIN
  const h = img.h + 2 * MARGIN
  const px = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = (bg >> 16) & 255
    px[i * 4 + 1] = (bg >> 8) & 255
    px[i * 4 + 2] = bg & 255
    px[i * 4 + 3] = 255
  }
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < img.w; x++) {
      const s = (y * img.w + x) * 4
      const d = ((y + MARGIN) * w + x + MARGIN) * 4
      const a = img.data[s + 3] / 255
      for (let c = 0; c < 3; c++) px[d + c] = Math.round(img.data[s + c] * a + px[d + c] * (1 - a))
    }
  }
  return encodePng(px, w, h)
}

if (mode === 'still') {
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, frame(Number(arg ?? 22)))
  console.log('wrote', out)
} else if (mode === 'frames') {
  const fps = Number(arg ?? 6)
  const total = Math.round(DEMO_SECONDS * fps)
  mkdirSync(out, { recursive: true })
  for (let i = 0; i < total; i++) writeFileSync(join(out, 'f-' + String(i).padStart(4, '0') + '.png'), frame(i / fps))
  console.log('wrote', total, 'frames at', fps, 'fps to', out)
}

// ---------------------------------------------------------------------------------------------
// scene: dashlight docked beside a conversation, in a terminal window. An illustration composed from
// the demo render; the conversation is made up. Drawn with the same bitmap font as the pane.
function scene() {
  const { CW, CH, createImage, roundRect, disc, strokeLine, text, textWidth, blend } = px
  // The colours of Ghostty's dark theme "X": near-black, with a warm white for the text
  const WIN = 0x050505 // the terminal's background
  const FG = 0xf7f1ff
  const DIM = 0x8c8a99
  const GREEN = 0x7bd88f
  const RED = 0xfc618d
  const ORANGE = 0xfd9353
  const PURPLE = 0x948ae3
  const EDGE = 0x2e2e34 // the window's edge, and the line between the conversation and the pane
  const WELL = 0x151518 // the filled box behind what the user typed
  applyOptions({ theme: 'dark', background: 'transparent' })

  // second 29 of the demo: the run is over, so it matches the conversation, which ends in passing tests
  const SECOND = 29
  const pane = drawDeckImage(demoState(SECOND), SECOND * 1000, COLS, ROWS, { log: true }).img
  const LEFT_COLS = 62
  const PAD = 20
  const TITLE = 42
  const SHADOW = 44
  const winW = PAD + LEFT_COLS * CW + 14 + pane.w + 6
  const winH = TITLE + pane.h + 18
  const W = winW + 2 * SHADOW
  const H = winH + 2 * SHADOW - 14
  const img = createImage(W, H, 0, 0)
  const wx = SHADOW
  const wy = SHADOW - 14

  // the window: a soft shadow, the body, a faint edge
  roundRect(img, wx, wy, winW, winH, 14, { fill: WIN, glow: 0x000000, glowAlpha: 0.55, glowR: 40, stroke: EDGE, strokeAlpha: 1 })

  // the title bar: three lights and a centred title
  for (const [i, c] of [0xff5f57, 0xfebc2e, 0x28c840].entries()) disc(img, wx + 24 + i * 22, wy + TITLE / 2, 6.5, c, 1)
  const title = 'claude - ~/projects/api'
  text(img, title, wx + Math.round((winW - textWidth(title)) / 2), wy + Math.round((TITLE - CH) / 2), DIM, 1, false)

  // the conversation, on the left
  const x0 = wx + PAD
  let y = wy + TITLE + 6
  const bullet = (cx, cy, c) => disc(img, cx, cy, 4.2, c, 1)
  const row = () => (y += CH)
  const say = (s, c = FG, bold = false) => (text(img, s, x0 + 2 * CW, y, c, 1, bold), row())
  const para = (lines) => {
    bullet(x0 + 4, y + CH / 2 - 1, FG)
    for (const l of lines) say(l)
  }
  const tool = (name, args, ok = true) => {
    bullet(x0 + 4, y + CH / 2 - 1, ok ? GREEN : RED)
    text(img, name, x0 + 2 * CW, y, FG, 1, true)
    text(img, '(' + args + ')', x0 + (2 + name.length) * CW, y, DIM, 1, false)
    row()
  }
  const out = (s, c = DIM) => {
    // the elbow of a tool result, drawn
    strokeLine(img, x0 + 2 * CW + 4, y + 2, x0 + 2 * CW + 4, y + CH / 2, DIM, 0.9, 1.2)
    strokeLine(img, x0 + 2 * CW + 4, y + CH / 2, x0 + 3 * CW, y + CH / 2, DIM, 0.9, 1.2)
    text(img, s, x0 + 4 * CW, y, c, 1, false)
    row()
  }
  // the prompt the user typed
  roundRect(img, x0 - 6, y - 3, LEFT_COLS * CW - 4, 2 * CH + 2, 8, { fill: WELL, fillAlpha: 1 })
  text(img, '>', x0 + 2, y + 1, FG, 1, true)
  text(img, 'Move the API to Rust. Done means: every test', x0 + 2 * CW, y + 1, FG, 1, false)
  text(img, 'passes.', x0 + 2 * CW, y + CH + 1, FG, 1, false)
  y += 2 * CH + 14

  para(['I will read the architecture notes first, then plan the', 'port before touching any code.'])
  y += 6
  tool('Read', 'docs/architecture.md')
  out('Read 214 lines')
  y += 6
  para(['The advisor reviewed the plan: the session cache is the', 'risky part. I will port auth first and keep tests green.'])
  y += 6
  tool('Update', 'src/auth/session.ts')
  out('Updated with 42 additions and 7 removals')
  y += 6
  tool('Bash', 'npm test', false)
  out('12 of 14 failed: stale session cache', RED)
  y += 6
  para(['A stale entry survives a token refresh. Invalidating the', 'cache on refresh should fix both failures.'])
  y += 6
  tool('Update', 'src/auth/cache.ts')
  out('Updated with 9 additions and 3 removals')
  y += 6
  tool('Bash', 'npm test')
  out('14 passed', GREEN)
  y += 6
  para(['All 14 tests pass. The auth module now runs on Rust.'])

  // the bottom of the column: the band above the prompt, the prompt box, the mode line
  const bottom = wy + TITLE + pane.h
  const footY = bottom - CH
  const boxY = footY - 2 * CH - 4
  const bandY = boxY - CH - 6
  // the band: what dashlight draws above the prompt, from the demo's own figures
  let bx = x0
  // the same fitting dashlight does: whole pieces while they fit, never ending on a separator
  for (const [s, color, bold] of fitPieces(bandPieces(demoState(SECOND)), LEFT_COLS - 2)) {
    if (s.trim() === '\u2502') {
      bx += CW
      strokeLine(img, bx + CW / 2, bandY + 3, bx + CW / 2, bandY + CH - 3, DIM, 0.8, 1.2)
      bx += 2 * CW
      continue
    }
    const clean = s.replace(/\u25d0/g, '*')
    text(img, clean, bx, bandY, color, 1, bold === true)
    bx += textWidth(clean)
  }
  roundRect(img, x0 - 6, boxY, LEFT_COLS * CW - 4, 2 * CH, 8, { stroke: EDGE, strokeAlpha: 1 })
  text(img, '>', x0 + 2, boxY + Math.round(CH / 2), FG, 1, true)
  text(img, 'Add a test for the session cache', x0 + 2 * CW, boxY + Math.round(CH / 2), DIM, 1, false)
  text(img, '>> auto mode on (shift+tab to cycle)', x0 + 2, footY, PURPLE, 1, false)

  // the pane: its picture over the terminal's own background, after a thin dividing line
  const px0 = wx + PAD + LEFT_COLS * CW + 14
  const py0 = wy + TITLE
  strokeLine(img, px0 - 8, py0 + 2, px0 - 8, py0 + pane.h - 2, EDGE, 1, 1.2)
  for (let yy = 0; yy < pane.h; yy++) {
    for (let xx = 0; xx < pane.w; xx++) {
      const s = (yy * pane.w + xx) * 4
      const a = pane.data[s + 3] / 255
      if (a > 0) blend(img, px0 + xx, py0 + yy, (pane.data[s] << 16) | (pane.data[s + 1] << 8) | pane.data[s + 2], a)
    }
  }
  return encodePng(img.data, img.w, img.h)
}

if (mode === 'scene') {
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, scene())
  console.log('wrote', out)
}

// panes: every frame of the demo as a transparent picture of the pane alone, for tools/make-video.py
if (mode === 'panes') {
  const fps = Number(process.argv[5] ?? 30)
  const rows = Number(process.env.PANE_ROWS ?? 44)
  applyOptions({ theme: 'dark', background: 'transparent' })
  mkdirSync(out, { recursive: true })
  const total = Math.round(DEMO_SECONDS * fps)
  let size = ''
  for (let i = 0; i < total; i++) {
    const s = i / fps
    const { img } = drawDeckImage(demoState(s), s * 1000, COLS, rows, { log: true })
    size = img.w + 'x' + img.h
    writeFileSync(join(out, 'p-' + String(i).padStart(4, '0') + '.png'), encodePng(img.data, img.w, img.h))
  }
  console.log('wrote', total, 'pane frames', size, 'to', out)
}
