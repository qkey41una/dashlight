// Renders the pictures for the README from the built-in demo: a still, or the frames of the animation.
// What a terminal shows is the transparent picture over its own background, so that is what is drawn here.
//
//   node tools/render-media.mjs still  <out.png>  <theme> <terminalBg> [second]
//   node tools/render-media.mjs frames <out-dir>  <theme> <terminalBg> [fps]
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
const { applyOptions } = await import(HOOKS + 'settings.js')

const [mode, out, theme = 'dark', bgHex = '1a1b26', arg] = process.argv.slice(2)
if (!mode || !out) {
  console.error('usage: render-media.mjs still|frames <out> [theme] [terminalBg] [second|fps]')
  process.exit(1)
}
const bg = parseInt(bgHex, 16)
const COLS = 64
const ROWS = 50
const MARGIN = 14 // the terminal's own background around the pane

applyOptions({ theme, background: 'transparent' })

function frame(second) {
  const { img } = drawDeckImage(demoState(second), second * 1000, COLS, ROWS, {})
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
