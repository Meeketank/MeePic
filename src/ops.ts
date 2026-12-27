// Whole-layer image operations used by menus and tools: resample, transform bake, inpaint, trim, gradients, flood fill, heal.
import { mk, ctxOf, imgData, clone, type Cnv, hex2rgb } from './raster'
import { gaussian, rgb2hsl, hsl2rgb } from './pixels'

export function resample(c: Cnv, w: number, h: number): Cnv {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); let cur = c
  while (cur.width / 2 >= w && cur.height / 2 >= h) { const n = mk(Math.ceil(cur.width / 2), Math.ceil(cur.height / 2)), g = ctxOf(n); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, n.width, n.height); cur = n }
  const o = mk(w, h), g = ctxOf(o); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, w, h); return o
}
export interface Affine { sx: number; sy: number; rot: number; skx: number; sky: number; flipX: boolean; flipY: boolean }
/** Bake an affine transform about the canvas centre into a new canvas. Returns the canvas and how far its top-left moved. */
export function bake(c: Cnv, t: Affine): { canvas: Cnv; dx: number; dy: number } {
  const w = c.width, h = c.height, a = t.rot * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a)
  const m = [t.sx * (t.flipX ? -1 : 1), 0, 0, t.sy * (t.flipY ? -1 : 1)] as number[]
  // M = R * Sk * S
  const sk = [1, Math.tan(t.skx * Math.PI / 180), Math.tan(t.sky * Math.PI / 180), 1]
  const mul = (A: number[], B: number[]) => [A[0]! * B[0]! + A[1]! * B[2]!, A[0]! * B[1]! + A[1]! * B[3]!, A[2]! * B[0]! + A[3]! * B[2]!, A[2]! * B[1]! + A[3]! * B[3]!]
  const M = mul([cs, -sn, sn, cs], mul(sk, m)), pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [M[0]! * x! + M[1]! * y!, M[2]! * x! + M[3]! * y!])
  const minX = Math.min(...pts.map((p) => p[0]!)), maxX = Math.max(...pts.map((p) => p[0]!)), minY = Math.min(...pts.map((p) => p[1]!)), maxY = Math.max(...pts.map((p) => p[1]!))
  const W = Math.max(1, Math.ceil(maxX - minX)), H = Math.max(1, Math.ceil(maxY - minY)), o = mk(W, H), g = ctxOf(o); g.imageSmoothingQuality = 'high'
  g.setTransform(M[0]!, M[2]!, M[1]!, M[3]!, W / 2, H / 2); g.drawImage(c, -w / 2, -h / 2)
  return { canvas: o, dx: -(W - w) / 2, dy: -(H - h) / 2 }
}
export function trimTransparent(c: Cnv): { canvas: Cnv; x: number; y: number } | null {
  const { data, width: w, height: h } = imgData(c); let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]! > 2) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 < 0) return null; const o = mk(x1 - x0 + 1, y1 - y0 + 1); ctxOf(o).drawImage(c, -x0, -y0); return { canvas: o, x: x0, y: y0 }
}
/** Fill the holes of `hole` (alpha>0) from the surrounding pixels by repeated down and up sampling (push-pull), plus gentle grain. */
export function inpaint(src: Cnv, hole: Cnv): Cnv {
  const w = src.width, h = src.height, si = imgData(src), hi = imgData(hole).data
  const known = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) known[i] = hi[i * 4 + 3]! > 100 ? 0 : 1
  // pyramid of (premultiplied colour, weight)
  type Lvl = { w: number; h: number; c: Float32Array; k: Float32Array }
  let lv: Lvl = { w, h, c: new Float32Array(w * h * 3), k: new Float32Array(w * h) }
  for (let i = 0; i < w * h; i++) if (known[i]) { lv.k[i] = 1; lv.c[i * 3] = si.data[i * 4]!; lv.c[i * 3 + 1] = si.data[i * 4 + 1]!; lv.c[i * 3 + 2] = si.data[i * 4 + 2]! }
  const pyr: Lvl[] = [lv]
  while (lv.w > 2 && lv.h > 2) {
    const nw = Math.ceil(lv.w / 2), nh = Math.ceil(lv.h / 2), n: Lvl = { w: nw, h: nh, c: new Float32Array(nw * nh * 3), k: new Float32Array(nw * nh) }
    for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) { const i = y * lv.w + x, j = (y >> 1) * nw + (x >> 1), k = lv.k[i]!; if (k > 0) { n.c[j * 3] += lv.c[i * 3]! * k; n.c[j * 3 + 1] += lv.c[i * 3 + 1]! * k; n.c[j * 3 + 2] += lv.c[i * 3 + 2]! * k; n.k[j] += k } }
    for (let j = 0; j < nw * nh; j++) if (n.k[j]! > 0) { n.c[j * 3] /= n.k[j]!; n.c[j * 3 + 1] /= n.k[j]!; n.c[j * 3 + 2] /= n.k[j]!; n.k[j] = Math.min(1, n.k[j]! / 2) }
    pyr.push(n); lv = n
  }
  for (let l = pyr.length - 2; l >= 0; l--) {
    const f = pyr[l]!, c = pyr[l + 1]!
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) { const i = y * f.w + x; if (f.k[i]! >= 1) continue; const j = Math.min(c.h - 1, y >> 1) * c.w + Math.min(c.w - 1, x >> 1), ck = c.k[j]!; if (ck <= 0) continue; const a = f.k[i]!; for (let q = 0; q < 3; q++) f.c[i * 3 + q] = f.c[i * 3 + q]! * a + c.c[j * 3 + q]! * (1 - a); f.k[i] = Math.max(a, Math.min(1, ck)) }
  }
  const base = pyr[0]!, out = imgData(src), tmp = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }
  for (let i = 0; i < w * h; i++) if (!known[i]) { tmp.data[i * 4] = base.c[i * 3]!; tmp.data[i * 4 + 1] = base.c[i * 3 + 1]!; tmp.data[i * 4 + 2] = base.c[i * 3 + 2]!; tmp.data[i * 4 + 3] = 255 } else { tmp.data[i * 4] = si.data[i * 4]!; tmp.data[i * 4 + 1] = si.data[i * 4 + 1]!; tmp.data[i * 4 + 2] = si.data[i * 4 + 2]!; tmp.data[i * 4 + 3] = 255 }
  gaussian(tmp, 1.2)
  let s = 7; const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 - 0.5 }
  for (let i = 0; i < w * h; i++) if (!known[i]) { const n = rnd() * 6; out.data[i * 4] = tmp.data[i * 4]! + n; out.data[i * 4 + 1] = tmp.data[i * 4 + 1]! + n; out.data[i * 4 + 2] = tmp.data[i * 4 + 2]! + n; out.data[i * 4 + 3] = 255 }
  const o = mk(w, h); ctxOf(o).putImageData(out, 0, 0); return o
}
/** Find a likely subject: the pixels that differ from the picture's border colour, joined into the biggest blob. Works well on plain backgrounds. */
export function guessSubject(src: Cnv): Cnv {
  const sc = Math.min(1, 480 / Math.max(src.width, src.height)), sm = resample(src, src.width * sc, src.height * sc), { data, width: w, height: h } = imgData(sm)
  const bs: number[][] = []; for (let x = 0; x < w; x++) { bs.push([x, 0], [x, h - 1]) } for (let y = 0; y < h; y++) { bs.push([0, y], [w - 1, y]) }
  const cols = bs.map(([x, y]) => { const i = (y! * w + x!) * 4; return [data[i]!, data[i + 1]!, data[i + 2]!] }); const med = [0, 1, 2].map((c) => cols.map((v) => v[c]!).sort((a, b) => a - b)[cols.length >> 1]!)
  const dist = cols.map((v) => Math.hypot(v[0]! - med[0]!, v[1]! - med[1]!, v[2]! - med[2]!)).sort((a, b) => a - b), tol = Math.max(28, dist[Math.floor(dist.length * 0.9)]! * 1.4)
  const bg = new Uint8Array(w * h), st: number[] = [], isBg = (p: number) => Math.hypot(data[p * 4]! - med[0]!, data[p * 4 + 1]! - med[1]!, data[p * 4 + 2]! - med[2]!) < tol
  for (const [x, y] of bs) { const p = y! * w + x!; if (!bg[p] && isBg(p)) { bg[p] = 1; st.push(p) } }
  while (st.length) { const p = st.pop()!, x = p % w, y = (p / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const q = ny * w + nx; if (!bg[q] && isBg(q)) { bg[q] = 1; st.push(q) } } }
  const m = mk(w, h), im = new ImageData(w, h); for (let i = 0; i < w * h; i++) { const v = bg[i] ? 0 : 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = v }; ctxOf(m).putImageData(im, 0, 0)
  const o = mk(src.width, src.height), g = ctxOf(o); g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, 0, o.width, o.height)
  const r = imgData(o); for (let i = 3; i < r.data.length; i += 4) r.data[i] = r.data[i]! > 127 ? 255 : 0; g.putImageData(r, 0, 0); return o
}
export type GradKind = 'linear' | 'radial' | 'angular' | 'reflected' | 'diamond'
export function drawGradient(g: CanvasRenderingContext2D, w: number, h: number, kind: GradKind, a: [number, number], b: [number, number], stops: [number, string][]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1
  if (kind === 'linear') { const gr = g.createLinearGradient(a[0], a[1], b[0], b[1]); for (const [o, c] of stops) gr.addColorStop(o, c); g.fillStyle = gr; g.fillRect(0, 0, w, h); return }
  if (kind === 'radial') { const gr = g.createRadialGradient(a[0], a[1], 0, a[0], a[1], len); for (const [o, c] of stops) gr.addColorStop(o, c); g.fillStyle = gr; g.fillRect(0, 0, w, h); return }
  if (kind === 'angular' && 'createConicGradient' in g) { const gr = g.createConicGradient(Math.atan2(dy, dx), a[0], a[1]); for (const [o, c] of stops) gr.addColorStop(o, c); g.fillStyle = gr; g.fillRect(0, 0, w, h); return }
  const lut = mk(256, 1), lg = ctxOf(lut), gr0 = lg.createLinearGradient(0, 0, 256, 0); for (const [o, c] of stops) gr0.addColorStop(o, c); lg.fillStyle = gr0; lg.fillRect(0, 0, 256, 1); const lt = lg.getImageData(0, 0, 256, 1).data
  const im = g.createImageData(w, h), ux = dx / len, uy = dy / len
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const px = x - a[0], py = y - a[1]; let t = kind === 'reflected' ? Math.abs(px * ux + py * uy) / len : kind === 'diamond' ? (Math.abs(px * ux + py * uy) + Math.abs(-px * uy + py * ux)) / len : (Math.atan2(py, px) / (Math.PI * 2) + 0.5); t = Math.min(1, Math.max(0, t)); const k = Math.round(t * 255) * 4, q = (y * w + x) * 4; im.data[q] = lt[k]!; im.data[q + 1] = lt[k + 1]!; im.data[q + 2] = lt[k + 2]!; im.data[q + 3] = lt[k + 3]! }
  g.putImageData(im, 0, 0)
}
export function floodFill(c: Cnv, x: number, y: number, color: string, tol: number, sel: Cnv | null, contiguous = true) {
  const im = imgData(c), { data: d, width: w, height: h } = im, [r, g, b] = hex2rgb(color), i0 = (y * w + x) * 4, r0 = d[i0]!, g0 = d[i0 + 1]!, b0 = d[i0 + 2]!, a0 = d[i0 + 3]!, t2 = tol * tol * 3
  const s = sel ? imgData(sel).data : null, ok = (i: number) => (d[i]! - r0) ** 2 + (d[i + 1]! - g0) ** 2 + (d[i + 2]! - b0) ** 2 + (d[i + 3]! - a0) ** 2 * 0.5 <= t2, seen = new Uint8Array(w * h), st = [y * w + x]; seen[st[0]!] = 1
  const put = (p: number) => { const a = s ? s[p * 4 + 3]! / 255 : 1; const q = p * 4; d[q] = d[q]! * (1 - a) + r * a; d[q + 1] = d[q + 1]! * (1 - a) + g * a; d[q + 2] = d[q + 2]! * (1 - a) + b * a; d[q + 3] = d[q + 3]! * (1 - a) + 255 * a }
  if (!contiguous) { const mark: number[] = []; for (let p = 0; p < w * h; p++) if (ok(p * 4)) mark.push(p); for (const p of mark) put(p) }
  else { const out: number[] = []; while (st.length) { const p = st.pop()!; if (!ok(p * 4)) continue; out.push(p); const px = p % w, py = (p / w) | 0; if (px > 0 && !seen[p - 1]) { seen[p - 1] = 1; st.push(p - 1) } if (px < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; st.push(p + 1) } if (py > 0 && !seen[p - w]) { seen[p - w] = 1; st.push(p - w) } if (py < h - 1 && !seen[p + w]) { seen[p + w] = 1; st.push(p + w) } } for (const p of out) put(p) }
  ctxOf(c).putImageData(im, 0, 0)
}
/** Red eye: pull red down where it dominates, inside the given rectangle. */
export function redEye(c: Cnv, x: number, y: number, w: number, h: number) {
  const im = ctxOf(c).getImageData(x, y, w, h), d = im.data
  for (let i = 0; i < d.length; i += 4) { const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!; if (r > 60 && r > (g + b) * 0.75) { const t = Math.min(1, (r - (g + b) / 2) / 120), v = (g + b) / 2 * (1 - 0.3 * t); d[i] = d[i]! * (1 - t) + v * t } }
  ctxOf(c).putImageData(im, x, y)
}
export function hueShiftLum(c: Cnv, f: (h: number, s: number, l: number) => [number, number, number]) { const im = imgData(c), d = im.data; for (let i = 0; i < d.length; i += 4) { const [h, s, l] = rgb2hsl(d[i]!, d[i + 1]!, d[i + 2]!); const o = hsl2rgb(...f(h, s, l)); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2] } ctxOf(c).putImageData(im, 0, 0) }
export { clone }

/** Draw `c` into the quad `q` (corners TL, TR, BR, BL in the layer's own pixels; may leave the layer). True perspective, drawn as a fine mesh of small triangles. */
export function warpQuad(c: Cnv, q: [number, number][]): { canvas: Cnv; dx: number; dy: number } {
  const w = c.width, h = c.height, xs = q.map((p) => p[0]!), ys = q.map((p) => p[1]!)
  const minX = Math.floor(Math.min(...xs)), minY = Math.floor(Math.min(...ys)), W = Math.max(1, Math.ceil(Math.max(...xs)) - minX), H = Math.max(1, Math.ceil(Math.max(...ys)) - minY)
  const o = mk(W, H), g = ctxOf(o); g.imageSmoothingQuality = 'high'
  // homography unit square -> quad (Heckbert)
  const [x0, y0] = q[0]! as [number, number], [x1, y1] = q[1]! as [number, number], [x2, y2] = q[2]! as [number, number], [x3, y3] = q[3]! as [number, number]
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9, gg = (sx * dy2 - dx2 * sy) / den, hh = (dx1 * sy - sx * dy1) / den
  const A = x1 - x0 + gg * x1, B = x3 - x0 + hh * x3, C = x0, D = y1 - y0 + gg * y1, E = y3 - y0 + hh * y3, F = y0
  const map = (u: number, v: number): [number, number] => { const z = gg * u + hh * v + 1; return [(A * u + B * v + C) / z - minX, (D * u + E * v + F) / z - minY] }
  const N = 28
  const tri = (s: number[][], d: number[][]) => {
    const [[sx0, sy0], [sx1, sy1], [sx2, sy2]] = s as [number[], number[], number[]], [[tx0, ty0], [tx1, ty1], [tx2, ty2]] = d as [number[], number[], number[]]
    const det = (sx0! - sx2!) * (sy1! - sy2!) - (sx1! - sx2!) * (sy0! - sy2!); if (Math.abs(det) < 1e-9) return
    const a = ((tx0! - tx2!) * (sy1! - sy2!) - (tx1! - tx2!) * (sy0! - sy2!)) / det, b = ((tx1! - tx2!) * (sx0! - sx2!) - (tx0! - tx2!) * (sx1! - sx2!)) / det
    const cc = ((ty0! - ty2!) * (sy1! - sy2!) - (ty1! - ty2!) * (sy0! - sy2!)) / det, dd = ((ty1! - ty2!) * (sx0! - sx2!) - (ty0! - ty2!) * (sx1! - sx2!)) / det
    const e = tx2! - a * sx2! - b * sy2!, f = ty2! - cc * sx2! - dd * sy2!
    const mx = (tx0! + tx1! + tx2!) / 3, my = (ty0! + ty1! + ty2!) / 3, grow = (px: number, py: number) => { const l = Math.hypot(px - mx, py - my) || 1; return [px + (px - mx) / l * 0.7, py + (py - my) / l * 0.7] }
    g.save(); g.beginPath(); const p0 = grow(tx0!, ty0!), p1 = grow(tx1!, ty1!), p2 = grow(tx2!, ty2!); g.moveTo(p0[0]!, p0[1]!); g.lineTo(p1[0]!, p1[1]!); g.lineTo(p2[0]!, p2[1]!); g.closePath(); g.clip()
    g.setTransform(a, cc, b, dd, e, f); g.drawImage(c, 0, 0); g.restore()
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u0 = i / N, u1 = (i + 1) / N, v0 = j / N, v1 = (j + 1) / N
    const S = [[u0 * w, v0 * h], [u1 * w, v0 * h], [u1 * w, v1 * h], [u0 * w, v1 * h]], Dm = [map(u0, v0), map(u1, v0), map(u1, v1), map(u0, v1)]
    tri([S[0]!, S[1]!, S[2]!], [Dm[0]!, Dm[1]!, Dm[2]!]); tri([S[0]!, S[2]!, S[3]!], [Dm[0]!, Dm[2]!, Dm[3]!])
  }
  return { canvas: o, dx: minX, dy: minY }
}
