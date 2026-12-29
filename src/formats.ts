// Opening and saving files: images, SVG, PSD (layers), the native .meepic file, and flat exports (PNG, JPEG, WebP, BMP, ICO, SVG, PDF, PSD).
import { Doc, uid, type Layer, type Kind, type Blend } from './doc'
import { mk, ctxOf, imgData, clone, type Cnv } from './raster'
import { applyAdjust, applyFilter } from './pixels'

export const isTouch = () => matchMedia('(pointer: coarse)').matches
export const maxSide = () => (isTouch() ? 3200 : 8000)
const toBlob = (c: Cnv, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('This browser cannot save ' + type))), type, q))
export const pngBlob = (c: Cnv) => toBlob(c, 'image/png')

// ---------- decode ----------
export async function decodeImage(file: Blob): Promise<Cnv> {
  let bmp: ImageBitmap | HTMLImageElement
  try { bmp = await createImageBitmap(file) } catch {
    const url = URL.createObjectURL(file)
    try { bmp = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This file could not be read as a picture.')); i.src = url }) } finally { setTimeout(() => URL.revokeObjectURL(url), 5000) }
  }
  const w = (bmp as ImageBitmap).width || (bmp as HTMLImageElement).naturalWidth, h = (bmp as ImageBitmap).height || (bmp as HTMLImageElement).naturalHeight
  const k = Math.min(1, maxSide() / Math.max(w, h)), c = mk(w * k, h * k), g = ctxOf(c); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height); if ('close' in bmp) bmp.close(); return c
}
export async function decodeSvg(file: Blob): Promise<Cnv> {
  const text = await file.text(), url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This SVG could not be drawn.')); i.src = url })
    let w = img.naturalWidth || 1024, h = img.naturalHeight || 1024; const k = Math.min(4, 2048 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k)
    const c = mk(w, h); ctxOf(c).drawImage(img, 0, 0, w, h); return c
  } finally { URL.revokeObjectURL(url) }
}
export async function openAny(file: File): Promise<{ doc?: Doc; image?: Cnv; note?: string }> {
  const name = file.name.replace(/\.[^.]+$/, ''), ext = (file.name.split('.').pop() ?? '').toLowerCase(), head = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const is = (s: string) => s.split('').every((ch, i) => head[i] === ch.charCodeAt(0))
  if (is('MEEPIC1') || ext === 'meepic') return { doc: await readMeePic(await file.arrayBuffer()) }
  if (is('8BPS') || ext === 'psd') { const d = await readPsd(await file.arrayBuffer()); d.doc.name = name; return d }
  if (ext === 'svg' || file.type === 'image/svg+xml') return { image: await decodeSvg(file), note: name }
  if (ext === 'heic' || ext === 'heif' || file.type === 'image/heic') { try { return { image: await decodeImage(file) } } catch { throw new Error('HEIC photos open on iPhone, iPad and Mac browsers. On this device, convert the photo to JPEG first, or open it from Photos.') } }
  if (ext === 'tif' || ext === 'tiff') { try { return { image: await decodeImage(file) } } catch { /* browsers rarely decode TIFF, so use the built-in reader */ } try { const U = (await import('utif')).default, buf = await file.arrayBuffer(), ifds = U.decode(buf); if (!ifds.length) throw new Error('empty'); U.decodeImage(buf, ifds[0]!); const rgba = U.toRGBA8(ifds[0]!), w = ifds[0]!.width, h = ifds[0]!.height, c = mk(w, h); ctxOf(c).putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.length), w, h), 0, 0); return { image: c } } catch { throw new Error('This TIFF could not be read (CMYK, 16-bit and compressed variants are not supported). Save it as PNG or JPEG first.') } }
  return { image: await decodeImage(file) }
}
export function docFromImage(c: Cnv, name = 'Photo'): Doc { const d = new Doc(c.width, c.height); d.name = name; d.addRaster('Background', c, 0, 0); d.commit('Open'); return d }

// ---------- .meepic ----------
// "MEEPIC1\n" + u32 json length + json + for each canvas: u32 length + PNG bytes. Layers refer to canvases by index.
export async function writeMeePic(d: Doc): Promise<Blob> {
  const blobs: Blob[] = [], put = async (c: Cnv | null) => { if (!c) return -1; blobs.push(await pngBlob(c)); return blobs.length - 1 }
  const layers = []
  for (const l of d.layers) layers.push({ ...l, canvas: await put(l.canvas), mask: await put(l.mask), smart: l.smart ? { t: l.smart.t, src: await put(l.smart.src) } : undefined, adjust: l.adjust && { type: l.adjust.type, params: JSON.parse(JSON.stringify(l.adjust.params, (_k, v) => (v instanceof Float32Array ? { __f32: Array.from(v) } : v))) } })
  const sel = await put(d.sel)
  const meta = JSON.stringify({ v: 1, w: d.w, h: d.h, name: d.name, active: d.active, layers, sel, guides: d.guides }), enc = new TextEncoder().encode(meta), parts: BlobPart[] = [new TextEncoder().encode('MEEPIC1\n'), u32(enc.length), enc]
  for (const b of blobs) { parts.push(u32(b.size), b) }
  return new Blob(parts, { type: 'application/x-meepic' })
}
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b }
export async function readMeePic(buf: ArrayBuffer): Promise<Doc> {
  const u = new Uint8Array(buf), dv = new DataView(buf); if (new TextDecoder().decode(u.subarray(0, 7)) !== 'MEEPIC1') throw new Error('This is not a MeePic file.')
  const jl = dv.getUint32(8), meta = JSON.parse(new TextDecoder().decode(u.subarray(12, 12 + jl))); let p = 12 + jl; const cs: Cnv[] = []
  while (p + 4 <= u.length) { const n = dv.getUint32(p); p += 4; cs.push(await decodeImage(new Blob([u.slice(p, p + n)], { type: 'image/png' }))); p += n }
  const d = new Doc(meta.w, meta.h); d.name = meta.name ?? 'Untitled'
  d.layers = meta.layers.map((l: any) => { const adj = l.adjust && { type: l.adjust.type, params: JSON.parse(JSON.stringify(l.adjust.params), (_k, v) => (v && v.__f32 ? Float32Array.from(v.__f32) : v)) }; return { ...l, canvas: l.canvas >= 0 ? cs[l.canvas]! : mk(1, 1), mask: l.mask >= 0 ? cs[l.mask]! : null, adjust: adj, smart: l.smart && l.smart.src >= 0 ? { t: l.smart.t, src: cs[l.smart.src]! } : undefined, ver: 0 } as Layer })
  d.active = meta.active || d.layers[d.layers.length - 1]?.id || ''; d.sel = meta.sel >= 0 ? cs[meta.sel]! : null; d.guides = meta.guides ?? []; d.commit('Open'); d.dirty = false; return d
}

// ---------- PSD ----------
const KEYS: [Blend, string][] = [['normal', 'norm'], ['multiply', 'mul '], ['screen', 'scrn'], ['overlay', 'over'], ['darken', 'dark'], ['lighten', 'lite'], ['color-dodge', 'div '], ['color-burn', 'idiv'], ['hard-light', 'hLit'], ['soft-light', 'sLit'], ['difference', 'diff'], ['exclusion', 'smud'], ['hue', 'hue '], ['saturation', 'sat '], ['color', 'colr'], ['luminosity', 'lum '], ['add', 'lddg'], ['linear-burn', 'lbrn'], ['vivid-light', 'vLit'], ['linear-light', 'lLit'], ['pin-light', 'pLit'], ['hard-mix', 'hMix'], ['subtract', 'fsub'], ['divide', 'fdiv'], ['darker-color', 'dkCl'], ['lighter-color', 'lgCl']]
export function writePsd(d: Doc): Blob {
  const parts: BlobPart[] = [], out: number[] = []
  const w16 = (n: number) => out.push((n >> 8) & 255, n & 255), w32 = (n: number) => out.push((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255), ws = (s: string) => { for (const c of s) out.push(c.charCodeAt(0) & 255) }
  const flush = () => { parts.push(new Uint8Array(out)); out.length = 0 }
  ws('8BPS'); w16(1); for (let i = 0; i < 6; i++) out.push(0); w16(4); w32(d.h); w32(d.w); w16(8); w16(3); w32(0); w32(0); flush()
  const pix = d.layers.filter((l) => l.kind !== 'group' && l.kind !== 'adjust'), recs: number[] = [], chans: Uint8Array[] = []
  const rec = (n: number) => recs.push((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255)
  const r16 = (n: number) => recs.push((n >> 8) & 255, n & 255)
  // PSD adjustment layers would need Photoshop's own records, so bake each visible one into the pixel layers beneath it.
  const orig = new Map<typeof pix[number], Cnv>()
  d.layers.forEach((a, ia) => { if (a.kind !== 'adjust' || !a.visible || !a.adjust) return; for (const l of pix.filter((q) => d.layers.indexOf(q) < ia && (!a.parent || q.parent === a.parent))) { const src = orig.get(l) ?? l.canvas; if (!orig.has(l)) orig.set(l, src); const c = clone(l.canvas), g = ctxOf(c), im = g.getImageData(0, 0, c.width, c.height); (a.adjust.type.startsWith('f:') ? applyFilter(im, a.adjust.type.slice(2), a.adjust.params) : applyAdjust(im, a.adjust.type, a.adjust.params)); g.putImageData(im, 0, 0); l.canvas = c } })
  try {
  for (const l of pix) {
    const b = l.mask && l.maskOn ? maskedCanvas(l) : l.canvas, w = b.width, h = b.height, im = imgData(b).data, planes = [0, 1, 2, 3].map((c) => { const p = new Uint8Array(w * h + 2); p[0] = 0; p[1] = 0; for (let i = 0; i < w * h; i++) p[i + 2] = im[i * 4 + c]!; return p })
    rec(l.y); rec(l.x); rec(l.y + h); rec(l.x + w); r16(4); const ids = [0, 1, 2, -1]; ids.forEach((id, i) => { r16(id & 0xffff); rec(planes[i]!.length) }); chans.push(...planes)
    for (const c of '8BIM') recs.push(c.charCodeAt(0)); const key = KEYS.find((k) => k[0] === l.blend)?.[1] ?? 'norm'; for (const c of key) recs.push(c.charCodeAt(0))
    recs.push(Math.round(l.opacity * 255), l.clip ? 1 : 0, l.visible ? 0 : 2, 0)
    const nm = Array.from(l.name.slice(0, 31)).map((c) => c.charCodeAt(0) & 255), padN = (4 - ((nm.length + 1) % 4)) % 4; rec(4 + 4 + nm.length + 1 + padN); rec(0); rec(0); recs.push(nm.length, ...nm, ...new Array(padN).fill(0))
  }
  } finally { orig.forEach((c, l) => { l.canvas = c }) }
  const layerBytes = recs.length + chans.reduce((s, c) => s + c.length, 0) + 2; const infoLen = layerBytes + (layerBytes % 2)
  const merged = imgData(d.render(1)).data, plane = (c: number) => { const p = new Uint8Array(d.w * d.h); for (let i = 0; i < d.w * d.h; i++) p[i] = merged[i * 4 + c]!; return p }
  w32(infoLen + 4 + 4); w32(infoLen); w16(-pix.length & 0xffff); flush(); parts.push(new Uint8Array(recs)); for (const c of chans) parts.push(c as BlobPart); if (layerBytes % 2) parts.push(new Uint8Array(1)); w32(0); flush()
  w16(0); flush(); for (const c of [0, 1, 2, 3]) parts.push(plane(c))
  return new Blob(parts, { type: 'image/vnd.adobe.photoshop' })
}
function maskedCanvas(l: Layer): Cnv { const c = mk(l.canvas.width, l.canvas.height), g = ctxOf(c); g.drawImage(l.canvas, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(l.mask!, 0, 0); return c }
export async function readPsd(buf: ArrayBuffer): Promise<{ doc: Doc; note?: string }> {
  const dv = new DataView(buf), u = new Uint8Array(buf); let p = 0
  const s4 = () => { const s = String.fromCharCode(...u.subarray(p, p + 4)); p += 4; return s }, i32 = () => { const v = dv.getInt32(p); p += 4; return v }, u32r = () => { const v = dv.getUint32(p); p += 4; return v }, i16 = () => { const v = dv.getInt16(p); p += 2; return v }, u16 = () => { const v = dv.getUint16(p); p += 2; return v }
  if (s4() !== '8BPS') throw new Error('This is not a Photoshop file.'); const ver = u16(); if (ver !== 1) throw new Error('Large PSB files are not supported. Save as PSD.'); p += 6
  const nch = u16(), H = u32r(), W = u32r(), depth = u16(), mode = u16()
  if (depth !== 8 || (mode !== 3 && mode !== 1)) throw new Error('Only 8-bit RGB and grayscale PSD files can be opened. Convert the file in Photoshop first.')
  { const n1 = u32r(); p += n1; const n2 = u32r(); p += n2 }
  const lmLen = u32r(), lmEnd = p + lmLen, doc = new Doc(W, H); let layerCount = 0
  const unpack = (rows: number, wd: number, comp: number, start: number): { data: Uint8Array; end: number } => {
    const out = new Uint8Array(rows * wd)
    if (comp === 0) { out.set(u.subarray(start, start + rows * wd)); return { data: out, end: start + rows * wd } }
    let q = start + rows * 2; const counts: number[] = []; for (let r = 0; r < rows; r++) counts.push(dv.getUint16(start + r * 2))
    for (let r = 0; r < rows; r++) { let o = r * wd; const e = q + counts[r]!; while (q < e) { const n = dv.getInt8(q++); if (n >= 0) { for (let k = 0; k <= n; k++) out[o++] = u[q++]!; } else if (n !== -128) { const v = u[q++]!; for (let k = 0; k < 1 - n; k++) out[o++] = v } } q = e }
    return { data: out, end: q }
  }
  if (lmLen > 0) {
    const infoLen = u32r(); if (infoLen > 0) {
      layerCount = Math.abs(i16()); const recs: { t: number; l: number; b: number; r: number; ch: { id: number; len: number }[]; blend: string; op: number; clip: number; flags: number; name: string }[] = []
      for (let i = 0; i < layerCount; i++) {
        const t = i32(), l = i32(), b = i32(), r = i32(), n = u16(), ch: { id: number; len: number }[] = []; for (let k = 0; k < n; k++) ch.push({ id: i16(), len: u32r() }); p += 4; const blend = s4(), op = u[p++]!, clip = u[p++]!, flags = u[p++]!; p++
        const ex = u32r(), exEnd = p + ex; const ml = u32r(); p += ml; const bl = u32r(); p += bl; const nl = u[p]!; const name = String.fromCharCode(...u.subarray(p + 1, p + 1 + nl)); p = exEnd; recs.push({ t, l, b, r, ch, blend, op, clip, flags, name })
      }
      for (const r of recs) {
        const w = r.r - r.l, h = r.b - r.t, planes: Record<number, Uint8Array> = {}
        for (const c of r.ch) { const start = p, comp = u16(); if (w > 0 && h > 0 && c.len > 2) planes[c.id] = unpack(h, w, comp, p).data; p = start + c.len }
        if (w <= 0 || h <= 0) continue
        const cv = mk(w, h), im = new ImageData(w, h)
        for (let i = 0; i < w * h; i++) { const rr = planes[0]?.[i] ?? planes[1]?.[i] ?? 0; im.data[i * 4] = rr; im.data[i * 4 + 1] = planes[1]?.[i] ?? rr; im.data[i * 4 + 2] = planes[2]?.[i] ?? rr; im.data[i * 4 + 3] = planes[-1] ? planes[-1][i]! : 255 }
        ctxOf(cv).putImageData(im, 0, 0)
        const blend = (KEYS.find((k) => k[1] === r.blend)?.[0] ?? 'normal') as Blend, kind: Kind = 'raster'
        doc.layers.push({ id: uid(), name: r.name || 'Layer', kind, visible: !(r.flags & 2), opacity: r.op / 255, fill: 1, blend, locked: false, x: r.l, y: r.t, canvas: cv, mask: null, maskOn: true, clip: !!r.clip, styles: [], ver: 0 })
      }
    }
  }
  p = lmEnd
  if (!doc.layers.length) {
    const comp = u16(), planes: Uint8Array[] = []; let q = p
    if (comp === 1) { const rows = H * nch; const counts: number[] = []; for (let r = 0; r < rows; r++) counts.push(dv.getUint16(q + r * 2)); q += rows * 2; for (let c = 0; c < nch; c++) { const pl = new Uint8Array(W * H); for (let r = 0; r < H; r++) { let o = r * W; const e = q + counts[c * H + r]!; while (q < e) { const n = dv.getInt8(q++); if (n >= 0) { for (let k = 0; k <= n; k++) pl[o++] = u[q++]! } else if (n !== -128) { const v = u[q++]!; for (let k = 0; k < 1 - n; k++) pl[o++] = v } } q = e } planes.push(pl) } }
    else for (let c = 0; c < nch; c++) { planes.push(u.subarray(q, q + W * H)); q += W * H }
    const cv = mk(W, H), im = new ImageData(W, H); for (let i = 0; i < W * H; i++) { im.data[i * 4] = planes[0]![i]!; im.data[i * 4 + 1] = (planes[1] ?? planes[0])![i]!; im.data[i * 4 + 2] = (planes[2] ?? planes[0])![i]!; im.data[i * 4 + 3] = planes[3] ? planes[3][i]! : 255 }
    ctxOf(cv).putImageData(im, 0, 0); doc.layers.push({ id: uid(), name: 'Background', kind: 'raster', visible: true, opacity: 1, fill: 1, blend: 'normal', locked: false, x: 0, y: 0, canvas: cv, mask: null, maskOn: true, clip: false, styles: [], ver: 0 })
  }
  doc.active = doc.layers[doc.layers.length - 1]!.id; doc.commit('Open'); doc.dirty = false
  return { doc, note: layerCount ? `${layerCount} layers opened. Layer effects, text and adjustment layers in the PSD arrive as plain pixels.` : 'Opened the flattened picture.' }
}

// ---------- flat exports ----------
export interface ExportOpts { format: 'png' | 'jpeg' | 'webp' | 'bmp' | 'ico' | 'svg' | 'pdf' | 'psd' | 'meepic'; quality: number; scale: number; bg: string | null }
export const EXT: Record<ExportOpts['format'], string> = { png: 'png', jpeg: 'jpg', webp: 'webp', bmp: 'bmp', ico: 'ico', svg: 'svg', pdf: 'pdf', psd: 'psd', meepic: 'meepic' }
export function flat(d: Doc, o: ExportOpts): Cnv {
  const src = d.render(o.scale), c = mk(src.width, src.height), g = ctxOf(c)
  if (o.bg || o.format === 'jpeg' || o.format === 'bmp' && !o.bg) { g.fillStyle = o.bg || '#ffffff'; g.fillRect(0, 0, c.width, c.height) }
  g.drawImage(src, 0, 0); return c
}
export async function encode(d: Doc, o: ExportOpts): Promise<Blob> {
  if (o.format === 'meepic') return writeMeePic(d)
  if (o.format === 'psd') return writePsd(d)
  const c = flat(d, o)
  switch (o.format) {
    case 'png': return toBlob(c, 'image/png')
    case 'jpeg': return toBlob(c, 'image/jpeg', o.quality)
    case 'webp': return toBlob(c, 'image/webp', o.quality)
    case 'bmp': return bmp(c)
    case 'ico': return ico(c)
    case 'svg': { const png = await toBlob(c, 'image/png'), b64 = await toB64(png); return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${c.width}" height="${c.height}" viewBox="0 0 ${c.width} ${c.height}"><image width="${c.width}" height="${c.height}" xlink:href="data:image/png;base64,${b64}"/></svg>`], { type: 'image/svg+xml' }) }
    case 'pdf': { const jpg = new Uint8Array(await (await toBlob(c, 'image/jpeg', Math.max(o.quality, 0.85))).arrayBuffer()); return pdf(jpg, c.width, c.height) }
  }
}
async function toB64(b: Blob) { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
function bmp(c: Cnv): Blob {
  const w = c.width, h = c.height, im = imgData(c).data, size = 54 + w * h * 4, b = new DataView(new ArrayBuffer(size))
  b.setUint8(0, 66); b.setUint8(1, 77); b.setUint32(2, size, true); b.setUint32(10, 54, true); b.setUint32(14, 40, true); b.setInt32(18, w, true); b.setInt32(22, h, true); b.setUint16(26, 1, true); b.setUint16(28, 32, true); b.setUint32(34, w * h * 4, true); b.setInt32(38, 2835, true); b.setInt32(42, 2835, true)
  let o = 54; for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; b.setUint8(o++, im[i + 2]!); b.setUint8(o++, im[i + 1]!); b.setUint8(o++, im[i]!); b.setUint8(o++, im[i + 3]!) }
  return new Blob([b.buffer], { type: 'image/bmp' })
}
async function ico(c: Cnv): Promise<Blob> {
  const sizes = [256, 128, 64, 48, 32, 16], pngs: Uint8Array[] = []
  for (const s of sizes) { const t = mk(s, s), g = ctxOf(t), k = Math.min(s / c.width, s / c.height); g.imageSmoothingQuality = 'high'; g.drawImage(c, (s - c.width * k) / 2, (s - c.height * k) / 2, c.width * k, c.height * k); pngs.push(new Uint8Array(await (await toBlob(t, 'image/png')).arrayBuffer())) }
  const head = new DataView(new ArrayBuffer(6 + 16 * sizes.length)); head.setUint16(2, 1, true); head.setUint16(4, sizes.length, true); let off = 6 + 16 * sizes.length
  sizes.forEach((s, i) => { const o = 6 + i * 16; head.setUint8(o, s === 256 ? 0 : s); head.setUint8(o + 1, s === 256 ? 0 : s); head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true); head.setUint32(o + 8, pngs[i]!.length, true); head.setUint32(o + 12, off, true); off += pngs[i]!.length })
  return new Blob([head.buffer, ...(pngs as BlobPart[])], { type: 'image/x-icon' })
}
function pdf(jpg: Uint8Array, w: number, h: number): Blob {
  const pw = w * 0.75, ph = h * 0.75, enc = new TextEncoder(), chunks: BlobPart[] = [], offs: number[] = []; let pos = 0
  const add = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b as BlobPart); pos += b.length }
  add('%PDF-1.4\n'); const obj = (n: number, body: string | (() => void)) => { offs[n] = pos; add(`${n} 0 obj\n`); typeof body === 'string' ? add(body) : body(); add('\nendobj\n') }
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)
  obj(4, () => { add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); add(jpg); add('\nendstream') })
  const content = `q ${pw.toFixed(2)} 0 0 ${ph.toFixed(2)} 0 0 cm /Im0 Do Q`; obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  const xref = pos; add(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((i) => String(offs[i]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
  return new Blob(chunks, { type: 'application/pdf' })
}
