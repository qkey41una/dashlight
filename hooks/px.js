// Pixel drawing for the dashboard: anti-aliased rounded boxes with a soft glow, dots,
// dashed lines, bars and bitmap text, on an RGBA buffer. Colours are 0xRRGGBB.
import { FONTLG_W, FONTLG_H, FONTLG_B64 } from './font-lg.js'
import { FONTLGB_B64 } from './font-lg-bold.js'
import { COLORS as PALETTE } from './settings.js'
import { fromBase64 } from './b64.js'

export const CW = FONTLG_W // pixels per terminal column
export const CH = FONTLG_H // pixels per terminal row

let regular = null
let bold = null

// A new picture. `bgAlpha` 0 (the default) is fully transparent, so the terminal's own background
// shows through; 1 is solid `bg`.
export function createImage(w, h, bg, bgAlpha) {
  const data = new Uint8Array(w * h * 4)
  const alpha = bgAlpha === undefined ? 0 : bgAlpha
  if (alpha > 0) {
    // One 32-bit write per pixel, little-endian: 0xAABBGGRR
    const word = (Math.round(alpha * 255) << 24) | ((bg & 255) << 16) | (((bg >> 8) & 255) << 8) | ((bg >> 16) & 255)
    new Uint32Array(data.buffer).fill(word >>> 0)
  }
  return { w, h, data }
}

export function mixColor(a, b, t) {
  const k = Math.max(0, Math.min(1, t))
  return (
    (Math.round(((a >> 16) & 255) * (1 - k) + ((b >> 16) & 255) * k) << 16) |
    (Math.round(((a >> 8) & 255) * (1 - k) + ((b >> 8) & 255) * k) << 8) |
    Math.round((a & 255) * (1 - k) + (b & 255) * k)
  )
}

// Paint `color` at opacity `a` over whatever is there, honouring the picture's own transparency:
// a straight-alpha "over", so a glow on a transparent background stays a soft coloured haze
export function blend(img, x, y, color, a) {
  // A fractional index into a typed array is dropped, or lands on the wrong pixel: always whole
  x = Math.floor(x)
  y = Math.floor(y)
  if (a <= 0 || x < 0 || y < 0 || x >= img.w || y >= img.h) return
  const d = img.data
  const o = (y * img.w + x) * 4
  const sa = a > 1 ? 1 : a
  const da = d[o + 3] / 255
  const cr = (color >> 16) & 255
  const cg = (color >> 8) & 255
  const cb = color & 255
  if (da === 0) {
    d[o] = cr
    d[o + 1] = cg
    d[o + 2] = cb
    d[o + 3] = sa * 255 + 0.5
    return
  }
  const oa = sa + da * (1 - sa)
  const f = sa / oa
  d[o] += (cr - d[o]) * f + 0.5
  d[o + 1] += (cg - d[o + 1]) * f + 0.5
  d[o + 2] += (cb - d[o + 2]) * f + 0.5
  d[o + 3] = oa * 255 + 0.5
}

export function fillRect(img, x, y, w, h, color, a) {
  for (let yy = Math.max(0, y); yy < Math.min(img.h, y + h); yy++) for (let xx = Math.max(0, x); xx < Math.min(img.w, x + w); xx++) blend(img, xx, yy, color, a === undefined ? 1 : a)
}

// Signed distance to a rounded rectangle centred on the origin: negative inside
function sdRound(px, py, hw, hh, r) {
  const qx = Math.abs(px) - (hw - r)
  const qy = Math.abs(py) - (hh - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

// opts: { fill, fillAlpha, stroke, strokeAlpha, strokeW, glow, glowAlpha, glowR }
export function roundRect(img, x, y, w, h, r, opts) {
  const o = opts || {}
  const glowR = o.glow !== undefined ? o.glowR || 14 : 0
  const x0 = Math.max(0, Math.floor(x - glowR))
  const x1 = Math.min(img.w - 1, Math.ceil(x + w + glowR))
  const y0 = Math.max(0, Math.floor(y - glowR))
  const y1 = Math.min(img.h - 1, Math.ceil(y + h + glowR))
  const cx = x + w / 2
  const cy = y + h / 2
  const hw = w / 2
  const hh = h / 2
  const rr = Math.min(r, hw, hh)
  const sw = o.strokeW || 1
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const d = sdRound(px + 0.5 - cx, py + 0.5 - cy, hw, hh, rr)
      if (d > 0 && o.glow !== undefined) {
        if (d < glowR) {
          const f = Math.exp((-d * 3) / glowR)
          blend(img, px, py, o.glow, (o.glowAlpha === undefined ? 0.25 : o.glowAlpha) * f * (1 - d / glowR))
        }
      }
      if (o.fill !== undefined) {
        const cov = Math.max(0, Math.min(1, 0.5 - d))
        if (cov > 0) blend(img, px, py, o.fill, cov * (o.fillAlpha === undefined ? 1 : o.fillAlpha))
      }
      if (o.stroke !== undefined) {
        const cov = Math.max(0, Math.min(1, sw / 2 + 0.5 - Math.abs(d + sw / 2)))
        if (cov > 0) blend(img, px, py, o.stroke, cov * (o.strokeAlpha === undefined ? 1 : o.strokeAlpha))
      }
    }
  }
}

// A round dot with a soft edge, and an optional halo
export function disc(img, cx, cy, radius, color, alpha, halo, haloAlpha) {
  const reach = radius + (halo || 0) + 1
  const x0 = Math.max(0, Math.floor(cx - reach))
  const x1 = Math.min(img.w - 1, Math.ceil(cx + reach))
  const y0 = Math.max(0, Math.floor(cy - reach))
  const y1 = Math.min(img.h - 1, Math.ceil(cy + reach))
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      if (halo && d > radius && d < radius + halo) {
        const f = 1 - (d - radius) / halo
        blend(img, x, y, color, (haloAlpha === undefined ? 0.3 : haloAlpha) * f * f)
      }
      const cov = Math.max(0, Math.min(1, radius + 0.5 - d))
      if (cov > 0) blend(img, x, y, color, cov * (alpha === undefined ? 1 : alpha))
    }
  }
}

// A polyline's total length and the point at distance d along it
export function pathInfo(pts) {
  const lens = [0]
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  return {
    total: lens[lens.length - 1],
    at(d) {
      const dd = Math.max(0, Math.min(lens[lens.length - 1], d))
      let i = 1
      while (i < pts.length - 1 && lens[i] < dd) i++
      const t = (dd - lens[i - 1]) / Math.max(1e-6, lens[i] - lens[i - 1])
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]
    },
  }
}

// A one pixel dashed line along a polyline
export function dashed(img, pts, color, alpha, dash, gap) {
  const p = pathInfo(pts)
  for (let d = 0; d < p.total; d += 1) {
    if (d % (dash + gap) >= dash) continue
    const [x, y] = p.at(d)
    blend(img, Math.floor(x), Math.floor(y), color, alpha)
  }
}

// A bar with round ends: a track and the filled part
export function bar(img, x, y, w, h, frac, color, track) {
  roundRect(img, x, y, w, h, h / 2, { fill: track === undefined ? PALETTE.track : track })
  const fw = Math.round(w * Math.max(0, Math.min(1, frac)))
  if (fw >= h) roundRect(img, x, y, fw, h, h / 2, { fill: color })
  else if (fw > 0) roundRect(img, x, y, Math.max(fw, 2), h, Math.min(h / 2, fw / 2), { fill: color })
}

// A line segment with soft edges
export function strokeLine(img, x0, y0, x1, y1, color, alpha, width) {
  const w = width || 1.4
  const bx0 = Math.max(0, Math.floor(Math.min(x0, x1) - w - 1))
  const bx1 = Math.min(img.w - 1, Math.ceil(Math.max(x0, x1) + w + 1))
  const by0 = Math.max(0, Math.floor(Math.min(y0, y1) - w - 1))
  const by1 = Math.min(img.h - 1, Math.ceil(Math.max(y0, y1) + w + 1))
  const dx = x1 - x0
  const dy = y1 - y0
  const len2 = dx * dx + dy * dy || 1
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const t = Math.max(0, Math.min(1, ((x + 0.5 - x0) * dx + (y + 0.5 - y0) * dy) / len2))
      const d = Math.hypot(x + 0.5 - (x0 + dx * t), y + 0.5 - (y0 + dy * t))
      const cov = Math.max(0, Math.min(1, w / 2 + 0.5 - d))
      if (cov > 0) blend(img, x, y, color, cov * (alpha === undefined ? 1 : alpha))
    }
  }
}

// Characters the bitmap font does not have, drawn as shapes in the cell at (x, y)
const SPECIAL = new Set([183, 215, 0x2713, 0x2717, 0x25b8, 0x2026, 0x2192])
function drawSpecial(img, code, x, y, color, a) {
  const cx = x + CW / 2
  const cy = y + CH / 2 + 1
  if (code === 183) disc(img, cx, cy, 1.5, color, a)
  else if (code === 0x2026) {
    // three dots on the baseline
    for (let k = -1; k <= 1; k++) disc(img, cx + k * 3.2, y + 15.5, 1.1, color, a)
  } else if (code === 0x2192) {
    strokeLine(img, cx - 4, cy, cx + 4, cy, color, a, 1.4)
    strokeLine(img, cx + 1, cy - 3, cx + 4, cy, color, a, 1.4)
    strokeLine(img, cx + 1, cy + 3, cx + 4, cy, color, a, 1.4)
  }
  else if (code === 215 || code === 0x2717) {
    const s = code === 215 ? 3 : 3.6
    strokeLine(img, cx - s, cy - s, cx + s, cy + s, color, a, 1.5)
    strokeLine(img, cx - s, cy + s, cx + s, cy - s, color, a, 1.5)
  } else if (code === 0x2713) {
    strokeLine(img, cx - 4, cy + 0.5, cx - 1.2, cy + 3.6, color, a, 1.7)
    strokeLine(img, cx - 1.2, cy + 3.6, cx + 4.6, cy - 3.8, color, a, 1.7)
  } else if (code === 0x25b8) {
    // A filled triangle pointing right
    for (let py = Math.floor(cy - 5); py <= Math.ceil(cy + 5); py++) {
      for (let px = Math.floor(cx - 3); px <= Math.ceil(cx + 4); px++) {
        const u = (px + 0.5 - (cx - 2.5)) / 6.5
        if (u < 0 || u > 1) continue
        const half = 4.5 * (1 - u)
        const cov = Math.max(0, Math.min(1, half + 0.5 - Math.abs(py + 0.5 - cy)))
        if (cov > 0) blend(img, px, py, color, cov * a)
      }
    }
  }
}

// ASCII text from the bitmap font, plus a few drawn symbols; anything else shows as '?'
export function text(img, str, x0, y0, color, alpha, isBold) {
  const x = Math.round(x0)
  const y = Math.round(y0)
  if (regular === null) {
    regular = fromBase64(FONTLG_B64)
    bold = fromBase64(FONTLGB_B64)
  }
  const data = isBold ? bold : regular
  const a0 = alpha === undefined ? 1 : alpha
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i)
    const gx0 = x + i * CW
    if (gx0 + CW < 0 || gx0 >= img.w) continue
    if (SPECIAL.has(code)) {
      drawSpecial(img, code, gx0, y, color, a0)
      continue
    }
    if (code < 32 || code > 126) code = 63
    const base = (code - 32) * CW * CH
    for (let gy = 0; gy < CH; gy++) {
      for (let gx = 0; gx < CW; gx++) {
        const cov = data[base + gy * CW + gx]
        if (cov > 0) blend(img, gx0 + gx, y + gy, color, (cov / 255) * a0)
      }
    }
  }
}

export function textWidth(str) {
  return str.length * CW
}

// Keep what the font can draw: a run of other characters (CJK file names, say) becomes one "~"
export function asciiOnly(str) {
  let s = ''
  let prevOther = false
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    const ok = (c >= 32 && c <= 126) || SPECIAL.has(c)
    if (ok) {
      s += str[i]
      prevOther = false
    } else if (!prevOther) {
      s += '~'
      prevOther = true
    }
  }
  return s
}

// Fit text to a pixel width, ending in "…" when cut
export function fit(str, widthPx) {
  const max = Math.max(0, Math.floor(widthPx / CW))
  const s = asciiOnly(String(str))
  if (max === 0) return ''
  return s.length > max ? s.slice(0, Math.max(0, max - 1)) + '…' : s
}
// Fit a file's name to a pixel width, cutting its middle: the start tells which file, the end what kind
export function fitMiddle(str, widthPx) {
  const max = Math.max(0, Math.floor(widthPx / CW))
  const s = asciiOnly(String(str))
  if (s.length <= max) return s
  if (max < 5) return fit(s, widthPx)
  const tail = Math.min(Math.ceil((max - 1) / 2), 12)
  return s.slice(0, max - 1 - tail) + '…' + s.slice(s.length - tail)
}

// The picture at another size, each new pixel the average of the area it covers (colour weighted by opacity), so a line
// one pixel thin grows fainter and is never lost
export function resample(img, w, h) {
  const spans = (from, to) => {
    const out = []
    for (let i = 0; i < to; i++) {
      const a = (i * from) / to
      const b = ((i + 1) * from) / to
      const list = []
      for (let k = Math.floor(a); k < b && k < from; k++) list.push(k, (Math.min(b, k + 1) - Math.max(a, k)) / (b - a))
      out.push(list)
    }
    return out
  }
  const xs = spans(img.w, w)
  const ys = spans(img.h, h)
  const src = img.data
  // across first, premultiplied; then down
  const mid = new Float32Array(w * img.h * 4)
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < w; x++) {
      const list = xs[x]
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let i = 0; i < list.length; i += 2) {
        const o = (y * img.w + list[i]) * 4
        const al = src[o + 3] * list[i + 1]
        if (al === 0) continue
        r += src[o] * al
        g += src[o + 1] * al
        b += src[o + 2] * al
        a += al
      }
      const d = (y * w + x) * 4
      mid[d] = r
      mid[d + 1] = g
      mid[d + 2] = b
      mid[d + 3] = a
    }
  }
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    const list = ys[y]
    for (let x = 0; x < w; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let i = 0; i < list.length; i += 2) {
        const o = (list[i] * w + x) * 4
        const wt = list[i + 1]
        r += mid[o] * wt
        g += mid[o + 1] * wt
        b += mid[o + 2] * wt
        a += mid[o + 3] * wt
      }
      if (a === 0) continue
      const d = (y * w + x) * 4
      data[d] = r / a + 0.5
      data[d + 1] = g / a + 0.5
      data[d + 2] = b / a + 0.5
      data[d + 3] = a + 0.5
    }
  }
  return { w, h, data }
}

// Fit a path to a pixel width, keeping its end (the file name is the part that says what it is): "…" when cut
export function fitStart(str, widthPx) {
  const max = Math.max(0, Math.floor(widthPx / CW))
  const s = asciiOnly(String(str))
  if (max === 0) return ''
  if (s.length <= max) return s
  return max < 2 ? s.slice(s.length - max) : '…' + s.slice(s.length - (max - 1))
}
// A small rounded label. opts: { color, fill, fillAlpha, stroke, strokeAlpha, bold, textColor }.
// Returns its width in pixels. `content` may mix text and the drawn symbols.
export function pill(img, x, y, content, opts) {
  const o = opts || {}
  const w = textWidth(content) + 16
  const h = CH - 2
  roundRect(img, x, y, w, h, h / 2, {
    fill: o.fill,
    fillAlpha: o.fillAlpha === undefined ? 0.16 : o.fillAlpha,
    stroke: o.stroke === undefined ? o.color : o.stroke,
    strokeAlpha: o.strokeAlpha === undefined ? 0.75 : o.strokeAlpha,
  })
  text(img, content, x + 8, y - 1, o.textColor === undefined ? o.color : o.textColor, 1, o.bold)
  return w
}
