// Base64 for bytes. Claude Code's runtime has Uint8Array#toBase64 and Uint8Array.fromBase64; these
// use them when present and fall back to a small routine, so the same code runs on older engines.

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function toBase64Manual(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    out += CHARS[a >> 2] + CHARS[((a & 3) << 4) | (b >> 4)]
    out += i + 1 < bytes.length ? CHARS[((b & 15) << 2) | (c >> 6)] : '='
    out += i + 2 < bytes.length ? CHARS[c & 63] : '='
  }
  return out
}

export function fromBase64Manual(text) {
  const clean = String(text).replace(/[^A-Za-z0-9+/]/g, '')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let o = 0
  for (let i = 0; i < clean.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (i + k < clean.length ? CHARS.indexOf(clean[i + k]) : 0))
    const triple = (n[0] << 18) | (n[1] << 12) | (n[2] << 6) | n[3]
    if (o < out.length) out[o++] = (triple >> 16) & 255
    if (o < out.length) out[o++] = (triple >> 8) & 255
    if (o < out.length) out[o++] = triple & 255
  }
  return out
}

export function toBase64(bytes) {
  return typeof bytes.toBase64 === 'function' ? bytes.toBase64() : toBase64Manual(bytes)
}

export function fromBase64(text) {
  return typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(text) : fromBase64Manual(text)
}
