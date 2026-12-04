// A small PNG encoder with no dependencies. Rows are filtered with "Up", so flat areas
// become runs of zero bytes, and the data is deflated with fixed Huffman codes and
// run-length matches (distance 1). A mostly flat 1000x800 frame comes out around 100 KB,
// where raw RGBA would be 3 MB.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(bytes, start, end) {
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function adler32(bytes) {
  let a = 1
  let b = 0
  const n = bytes.length
  for (let i = 0; i < n; ) {
    const end = Math.min(n, i + 5552)
    for (; i < end; i++) {
      a += bytes[i]
      b += a
    }
    a %= 65521
    b %= 65521
  }
  return ((b << 16) | a) >>> 0
}

// ---- deflate, fixed Huffman ----
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]

function createBits(capacity) {
  return { buf: new Uint8Array(capacity), pos: 0, acc: 0, n: 0 }
}

function putBits(w, value, count) {
  // Deflate packs bits least significant first
  w.acc |= value << w.n
  w.n += count
  while (w.n >= 8) {
    if (w.pos >= w.buf.length) {
      const bigger = new Uint8Array(w.buf.length * 2)
      bigger.set(w.buf)
      w.buf = bigger
    }
    w.buf[w.pos++] = w.acc & 255
    w.acc >>>= 8
    w.n -= 8
  }
}

// Huffman codes are written most significant bit first
function putCode(w, code, count) {
  let rev = 0
  for (let i = 0; i < count; i++) rev |= ((code >> i) & 1) << (count - 1 - i)
  putBits(w, rev, count)
}

function putLiteral(w, v) {
  if (v < 144) putCode(w, 0x30 + v, 8)
  else if (v < 256) putCode(w, 0x190 + (v - 144), 9)
  else if (v < 280) putCode(w, v - 256, 7)
  else putCode(w, 0xc0 + (v - 280), 8)
}

function deflate(data) {
  const w = createBits(Math.max(1024, data.length >> 4))
  putBits(w, 1, 1) // final block
  putBits(w, 1, 2) // fixed Huffman
  const n = data.length
  let i = 0
  while (i < n) {
    // A run: this byte repeats the one before it
    if (i > 0 && data[i] === data[i - 1]) {
      let run = 1
      const max = Math.min(258, n - i)
      while (run < max && data[i + run] === data[i - 1]) run++
      if (run >= 4) {
        let li = 28
        while (LEN_BASE[li] > run) li--
        putLiteral(w, 257 + li)
        if (LEN_EXTRA[li] > 0) putBits(w, run - LEN_BASE[li], LEN_EXTRA[li])
        putCode(w, 0, 5) // distance code 0 = distance 1
        i += run
        continue
      }
    }
    putLiteral(w, data[i])
    i++
  }
  putLiteral(w, 256)
  if (w.n > 0) putBits(w, 0, 8 - w.n)
  return w.buf.subarray(0, w.pos)
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length))
  return out
}

// rgba: Uint8Array of width*height*4 (opaque is fine). Returns the PNG file's bytes.
export function encodePng(rgba, width, height) {
  const stride = width * 4
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1)
    raw[o] = 2 // filter: Up
    const row = y * stride
    if (y === 0) {
      for (let x = 0; x < stride; x++) raw[o + 1 + x] = rgba[row + x]
    } else {
      const prev = row - stride
      for (let x = 0; x < stride; x++) raw[o + 1 + x] = (rgba[row + x] - rgba[prev + x]) & 255
    }
  }
  const z = deflate(raw)
  const adler = adler32(raw)
  const zlib = new Uint8Array(2 + z.length + 4)
  zlib[0] = 0x78
  zlib[1] = 0x01
  zlib.set(z, 2)
  new DataView(zlib.buffer).setUint32(2 + z.length, adler)

  const ihdr = new Uint8Array(13)
  const hv = new DataView(ihdr.buffer)
  hv.setUint32(0, width)
  hv.setUint32(4, height)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib), chunk('IEND', new Uint8Array(0))]
  const total = parts.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
