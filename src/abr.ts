// Photoshop brush files (.abr): sampled tips from versions 1, 2 and 6 or later. Computed (round, soft) brushes are skipped.
export interface AbrTip { name: string; w: number; h: number; alpha: Uint8Array; spacing: number }

function unpack(v: DataView, p: number, w: number, h: number): { data: Uint8Array; end: number } {
  const out = new Uint8Array(w * h), lens: number[] = []; for (let y = 0; y < h; y++) { lens.push(v.getUint16(p, false)); p += 2 }
  for (let y = 0; y < h; y++) { const end = p + lens[y]!; let x = 0; while (p < end && x < w) { const n = v.getInt8(p++); if (n >= 0) { for (let i = 0; i <= n && x < w; i++) out[y * w + x++] = v.getUint8(p++) } else if (n !== -128) { const b = v.getUint8(p++); for (let i = 0; i < 1 - n && x < w; i++) out[y * w + x++] = b } } p = end }
  return { data: out, end: p }
}
function image(v: DataView, p: number, w: number, h: number, depth: number, compress: number): Uint8Array | null {
  if (w < 1 || h < 1 || w > 4000 || h > 4000) return null
  if (compress === 1) { try { return unpack(v, p, w, h).data } catch { return null } }
  if (compress !== 0 || p + w * h * depth > v.byteLength) return null
  const out = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) out[i] = v.getUint8(p + i * depth); return out
}
export function parseAbr(buf: ArrayBuffer): AbrTip[] {
  const v = new DataView(buf), ver = v.getUint16(0), tips: AbrTip[] = []
  if (ver === 1 || ver === 2) {
    const count = v.getUint16(2); let p = 4
    for (let i = 0; i < count && p + 6 <= buf.byteLength; i++) {
      const type = v.getUint16(p), size = v.getUint32(p + 2); p += 6; const next = p + size
      if (type === 2) {
        let q = p + 4; const spacing = v.getUint16(q); q += 2; let name = 'Brush ' + (i + 1)
        if (ver === 2) { const n = v.getUint32(q); q += 4; name = ''; for (let k = 0; k < n; k++) name += String.fromCharCode(v.getUint16(q + k * 2)); q += n * 2; name = name.replace(/\0/g, '') || 'Brush ' + (i + 1) }
        q += 1 + 8; const top = v.getUint32(q), left = v.getUint32(q + 4), bottom = v.getUint32(q + 8), right = v.getUint32(q + 12); q += 16
        const depth = v.getUint16(q) >> 3; q += 2; const compress = v.getUint8(q); q += 1; const w = right - left, h = bottom - top
        const a = image(v, q, w, h, depth || 1, compress); if (a) tips.push({ name, w, h, alpha: a, spacing })
      }
      p = next
    }
    return tips
  }
  // version 6 and later: 8BIM sections, the sample section is "samp"
  let p = 4
  while (p + 12 <= buf.byteLength && v.getUint32(p) === 0x3842494d) {
    const key = String.fromCharCode(v.getUint8(p + 4), v.getUint8(p + 5), v.getUint8(p + 6), v.getUint8(p + 7)), len = v.getUint32(p + 8); p += 12
    if (key !== 'samp') { p += len; continue }
    const end = p + len; let n = 0
    while (p + 4 < end) {
      const size = v.getUint32(p); p += 4; const brushEnd = p + size, next = p + size + ((4 - (size % 4)) % 4); n++
      for (const skip of [301, 47]) { // 301 for most files, 47 for single-brush files; take the one that gives a sane bitmap
        const q = p + skip; if (q + 19 > brushEnd) continue
        const top = v.getInt32(q), left = v.getInt32(q + 4), bottom = v.getInt32(q + 8), right = v.getInt32(q + 12), depth = v.getUint16(q + 16) >> 3, compress = v.getUint8(q + 18), w = right - left, h = bottom - top
        if (w < 1 || h < 1 || depth < 1 || depth > 2) continue
        const a = image(v, q + 19, w, h, depth, compress); if (a) { tips.push({ name: 'Brush ' + n, w, h, alpha: a, spacing: 25 }); break }
      }
      p = next
    }
    break
  }
  return tips
}
