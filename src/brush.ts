// Painting engines: the brush stroke (soft tips, spacing, scatter, pressure) and the retouch dabs (blur, sharpen, smudge, dodge, burn, sponge, clone, heal, liquify).
import { mk, ctxOf, clone, imgData, type Cnv } from './raster'
import { gaussian, hex2rgb, type Px } from './pixels'
import type { Layer } from './doc'

export interface Target { l: Layer; c: Cnv; mask: boolean }
export interface BrushOpts { tipId?: string; size: number; hardness: number; opacity: number; flow: number; spacing: number; roundness: number; angle: number; scatter: number; jitter: number; pressureSize: boolean; pressureOpacity: boolean; color: string; erase: boolean; lockAlpha: boolean; smoothing: number; noise: number }
export const PRESETS: Record<string, Partial<BrushOpts> & { label: string }> = {
  soft: { label: 'Soft round', hardness: 0.1, spacing: 0.12, flow: 1, roundness: 1, angle: 0, scatter: 0, jitter: 0, noise: 0 },
  hard: { label: 'Hard round', hardness: 1, spacing: 0.1, flow: 1, roundness: 1, angle: 0, scatter: 0, jitter: 0, noise: 0 },
  air: { label: 'Airbrush', hardness: 0, spacing: 0.05, flow: 0.12, roundness: 1, angle: 0, scatter: 0, jitter: 0, noise: 0 },
  chalk: { label: 'Chalk', hardness: 0.9, spacing: 0.06, flow: 0.8, roundness: 1, angle: 0, scatter: 0.05, jitter: 0.1, noise: 0.7 },
  marker: { label: 'Marker', hardness: 0.95, spacing: 0.05, flow: 1, roundness: 0.4, angle: -35, scatter: 0, jitter: 0, noise: 0 },
  callig: { label: 'Calligraphy', hardness: 1, spacing: 0.04, flow: 1, roundness: 0.18, angle: 40, scatter: 0, jitter: 0, noise: 0 },
  spray: { label: 'Spray', hardness: 0.4, spacing: 0.3, flow: 0.5, roundness: 1, angle: 0, scatter: 1.6, jitter: 0.5, noise: 0 },
  water: { label: 'Watercolour', hardness: 0.25, spacing: 0.08, flow: 0.18, roundness: 1, angle: 0, scatter: 0.1, jitter: 0.15, noise: 0.25 },
  ink: { label: 'Ink (pen pressure)', hardness: 1, spacing: 0.03, flow: 1, roundness: 1, angle: 0, scatter: 0, jitter: 0, noise: 0, pressureSize: true },
}
const tips = new Map<string, Cnv>()
/** Imported brush tips (.abr): white shape in the alpha channel, full size. */
export const TIPS = new Map<string, Cnv>()
function tip(size: number, hardness: number, color: string, roundness: number, tipId = ''): Cnv {
  const s = Math.max(1, Math.round(size)), key = `${tipId}|${s}|${hardness.toFixed(2)}|${color}|${roundness.toFixed(2)}`; const hit = tips.get(key); if (hit) return hit
  const img = tipId ? TIPS.get(tipId) : undefined
  if (img) { const k = s / Math.max(img.width, img.height), tw = Math.max(1, Math.round(img.width * k)), th = Math.max(1, Math.round(img.height * k * roundness)), c = mk(Math.max(tw, th) + 2, Math.max(tw, th) + 2), g = ctxOf(c); g.drawImage(img, (c.width - tw) / 2, (c.height - th) / 2, tw, th); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); if (tips.size > 40) tips.clear(); tips.set(key, c); return c }
  const c = mk(s + 2, s + 2), g = ctxOf(c), r = s / 2, [R, G, B] = hex2rgb(color), cx = (s + 2) / 2
  g.translate(cx, cx); g.scale(1, roundness); const gr = g.createRadialGradient(0, 0, 0, 0, 0, r), h = Math.min(0.99, hardness)
  gr.addColorStop(0, `rgba(${R},${G},${B},1)`); gr.addColorStop(h, `rgba(${R},${G},${B},1)`); gr.addColorStop(1, `rgba(${R},${G},${B},0)`)
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill()
  if (tips.size > 40) tips.clear(); tips.set(key, c); return c
}
let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }

export class Stroke {
  before: Cnv; buf: Cnv; last: [number, number, number] | null = null; carry = 0; sel: ImageData | null; ox: number; oy: number; dirty = false
  constructor(public t: Target, public o: BrushOpts, sel: Cnv | null) {
    this.before = clone(t.c); this.buf = mk(t.c.width, t.c.height); this.ox = t.l.x; this.oy = t.l.y
    this.sel = sel ? ctxOf(sel).getImageData(0, 0, sel.width, sel.height) : null
  }
  /** Add a point (document coordinates). */
  to(x: number, y: number, pr: number) {
    const lx = x - this.ox, ly = y - this.oy, o = this.o
    if (!this.last) { this.dab(lx, ly, pr); this.last = [lx, ly, pr]; return }
    const [px, py, pp] = this.last, d = Math.hypot(lx - px, ly - py), step = Math.max(1, o.size * o.spacing)
    let at = step - this.carry
    while (at <= d) { const t = at / d; this.dab(px + (lx - px) * t, py + (ly - py) * t, pp + (pr - pp) * t); at += step }
    this.carry = d - (at - step); this.last = [lx, ly, pr]
  }
  private dab(x: number, y: number, pr: number) {
    const o = this.o, ps = o.pressureSize ? 0.15 + 0.85 * pr : 1, size = Math.max(1, o.size * ps * (1 - o.jitter * 0.6 * rnd())), g = ctxOf(this.buf)
    let a = o.flow * (o.pressureOpacity ? 0.2 + 0.8 * pr : 1); if (o.noise) a *= 1 - o.noise * rnd() * 0.9
    const count = o.scatter > 1 ? 3 : 1
    for (let i = 0; i < count; i++) {
      const sx = o.scatter ? (rnd() - 0.5) * 2 * o.scatter * o.size : 0, sy = o.scatter ? (rnd() - 0.5) * 2 * o.scatter * o.size : 0, ts = count > 1 ? size * 0.35 : size, t = tip(ts, o.hardness, o.erase || this.t.mask ? '#000000' : o.color, o.roundness, o.tipId)
      g.save(); g.globalAlpha = Math.min(1, Math.max(0, a)); g.translate(x + sx, y + sy); if (o.angle || o.roundness < 1) g.rotate(o.angle * Math.PI / 180); g.drawImage(t, -t.width / 2, -t.height / 2); g.restore()
    }
    this.dirty = true
  }
  /** Rebuild the layer from the saved copy plus the stroke buffer, so opacity caps the whole stroke and selections clip it. */
  flush() {
    const c = this.t.c, g = ctxOf(c), o = this.o, mask = this.t.mask
    g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(this.before, 0, 0); g.restore()
    let b = this.buf
    if (this.sel) { b = mk(this.buf.width, this.buf.height); const bg = ctxOf(b); bg.drawImage(this.buf, 0, 0); bg.globalCompositeOperation = 'destination-in'; const sc = mk(c.width, c.height), sg = ctxOf(sc); const si = this.sel; const tmp = mk(si.width, si.height); ctxOf(tmp).putImageData(si, 0, 0); sg.drawImage(tmp, -this.ox, -this.oy); bg.drawImage(sc, 0, 0) }
    g.save(); g.globalAlpha = o.opacity
    // masks: painting white reveals, erasing hides. Layers: erase removes pixels.
    const lum = (() => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(o.color); return m ? (0.3 * parseInt(m[1]!, 16) + 0.59 * parseInt(m[2]!, 16) + 0.11 * parseInt(m[3]!, 16)) / 255 : 1 })(), reveal = mask ? !o.erase && lum > 0.5 : false // light colour reveals, dark hides, like a Photoshop mask
    g.globalCompositeOperation = mask ? (reveal ? 'source-over' : 'destination-out') : o.erase ? 'destination-out' : o.lockAlpha ? 'source-atop' : 'source-over'
    if (mask && reveal) { const w = mk(b.width, b.height), wg = ctxOf(w); wg.drawImage(b, 0, 0); wg.globalCompositeOperation = 'source-in'; wg.fillStyle = '#fff'; wg.fillRect(0, 0, w.width, w.height); g.drawImage(w, 0, 0) } else g.drawImage(b, 0, 0)
    g.restore()
  }
}

// ---------- retouch ----------
export type RetouchKind = 'blur' | 'sharpen' | 'smudge' | 'dodge' | 'burn' | 'sponge' | 'clone' | 'heal' | 'spot' | 'liquify'
export interface RetouchOpts { size: number; hardness: number; strength: number; spacing: number; range: 'shadows' | 'mid' | 'highlights'; sponge: 'saturate' | 'desaturate'; liq: 'push' | 'bloat' | 'pucker' | 'twirl'; srcX: number; srcY: number }
export class Retouch {
  last: [number, number] | null = null; carry = 0; cg: Uint8ClampedArray | null = null; before: Cnv; sel: ImageData | null; ox: number; oy: number; off: [number, number] | null = null
  constructor(public t: Target, public kind: RetouchKind, public o: RetouchOpts, sel: Cnv | null, public cloneOff: [number, number] | null) {
    this.before = clone(t.c); this.ox = t.l.x; this.oy = t.l.y; this.off = cloneOff
    this.sel = sel ? ctxOf(sel).getImageData(0, 0, sel.width, sel.height) : null
  }
  to(x: number, y: number) {
    const lx = x - this.ox, ly = y - this.oy, o = this.o
    if (!this.last) { this.dab(lx, ly, 0, 0); this.last = [lx, ly]; return }
    const [px, py] = this.last, d = Math.hypot(lx - px, ly - py), step = Math.max(1, o.size * o.spacing)
    if (this.kind === 'liquify') { if (d > 0) this.dab(lx, ly, lx - px, ly - py); this.last = [lx, ly]; return }
    let at = step - this.carry
    while (at <= d) { const t = at / d; this.dab(px + (lx - px) * t, py + (ly - py) * t, lx - px, ly - py); at += step }
    this.carry = d - (at - step); this.last = [lx, ly]
  }
  private falloff(d: number, r: number) { const t = d / r; if (t >= 1) return 0; const h = this.o.hardness; return t < h ? 1 : Math.pow(1 - (t - h) / (1 - h + 1e-6), 1.4) }
  private dab(cx: number, cy: number, dx: number, dy: number) {
    const c = this.t.c, r = Math.max(2, this.o.size / 2), x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r)), x1 = Math.min(c.width, Math.ceil(cx + r)), y1 = Math.min(c.height, Math.ceil(cy + r)), w = x1 - x0, h = y1 - y0
    if (w <= 0 || h <= 0) return
    const g = ctxOf(c), cur = g.getImageData(x0, y0, w, h), old = new Uint8ClampedArray(cur.data), d = cur.data, k = this.o.strength
    const wgt = (i: number) => this.falloff(Math.hypot(x0 + (i % w) + 0.5 - cx, y0 + ((i / w) | 0) + 0.5 - cy), r)
    const kind = this.kind
    if (kind === 'blur' || kind === 'sharpen') {
      const b: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; gaussian(b, kind === 'blur' ? Math.max(1, r / 5) : 1.2)
      for (let i = 0; i < w * h; i++) { const a = wgt(i) * k; if (a <= 0) continue; for (let q = 0; q < 3; q++) { const v = d[i * 4 + q]!, bl = b.data[i * 4 + q]!; d[i * 4 + q] = kind === 'blur' ? v + (bl - v) * Math.min(1, a * 1.5) : v + (v - bl) * a * 2.2 } }
    } else if (kind === 'smudge') {
      if (!this.cg) this.cg = new Uint8ClampedArray(d)
      const cg = this.cg, W = cg.length / 4 / h | 0
      if (W === w) for (let i = 0; i < w * h; i++) { const a = wgt(i) * Math.min(1, k * 1.1); if (a <= 0) continue; for (let q = 0; q < 4; q++) { const v = d[i * 4 + q]!; d[i * 4 + q] = v + (cg[i * 4 + q]! - v) * a } }
      const nc = new Uint8ClampedArray(old); for (let i = 0; i < nc.length; i++) nc[i] = old[i]! * (1 - k * 0.5) + (cg[i] ?? old[i]!) * k * 0.5; this.cg = nc.length === cg.length ? nc : null
    } else if (kind === 'dodge' || kind === 'burn' || kind === 'sponge') {
      const rng = this.o.range, sat = this.o.sponge === 'saturate'
      for (let i = 0; i < w * h; i++) {
        let a = wgt(i) * k * 0.5; if (a <= 0) continue; const R = d[i * 4]!, G = d[i * 4 + 1]!, B = d[i * 4 + 2]!, L = (0.299 * R + 0.587 * G + 0.114 * B) / 255
        if (kind !== 'sponge') { a *= rng === 'shadows' ? (1 - L) ** 1.5 * 1.6 : rng === 'highlights' ? L ** 1.5 * 1.6 : 1 - Math.abs(2 * L - 1) * 0.6; for (let q = 0; q < 3; q++) { const v = d[i * 4 + q]!; d[i * 4 + q] = kind === 'dodge' ? v + (255 - v) * a : v * (1 - a) } }
        else { const y = L * 255; for (let q = 0; q < 3; q++) { const v = d[i * 4 + q]!; d[i * 4 + q] = sat ? v + (v - y) * a * 1.2 : v + (y - v) * a * 1.5 } }
      }
    } else if (kind === 'clone' || kind === 'heal' || kind === 'spot') {
      let ox = 0, oy = 0
      if (kind === 'spot') { const cands = [[2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4], [1.7, 1.7], [-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7]]; let best = 1e18; const bd = imgData(this.before); const at = (X: number, Y: number) => { X = Math.min(c.width - 1, Math.max(0, Math.round(X))); Y = Math.min(c.height - 1, Math.max(0, Math.round(Y))); const q = (Y * c.width + X) * 4; return [bd.data[q]!, bd.data[q + 1]!, bd.data[q + 2]!] }
        for (const [ax, ay] of cands) { let s = 0; for (let n = 0; n < 16; n++) { const an = n / 16 * Math.PI * 2, rx = Math.cos(an) * r * 1.15, ry = Math.sin(an) * r * 1.15, a1 = at(cx + rx, cy + ry), a2 = at(cx + rx + ax! * r, cy + ry + ay! * r); s += (a1[0]! - a2[0]!) ** 2 + (a1[1]! - a2[1]!) ** 2 + (a1[2]! - a2[2]!) ** 2 } if (s < best) { best = s; ox = ax! * r; oy = ay! * r } } }
      else if (this.off) { ox = this.off[0]; oy = this.off[1] } else return
      const sx0 = Math.round(x0 + ox), sy0 = Math.round(y0 + oy), src = ctxOf(this.before).getImageData(Math.max(0, Math.min(c.width - w, sx0)), Math.max(0, Math.min(c.height - h, sy0)), w, h)
      if (kind === 'clone') { for (let i = 0; i < w * h; i++) { const a = wgt(i) * k; if (a <= 0) continue; for (let q = 0; q < 4; q++) d[i * 4 + q] = d[i * 4 + q]! + (src.data[i * 4 + q]! - d[i * 4 + q]!) * a } }
      else {
        const ls: Px = { data: new Uint8ClampedArray(src.data), width: w, height: h }, ld: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; gaussian(ls, Math.max(1.5, r / 3)); gaussian(ld, Math.max(1.5, r / 3))
        for (let i = 0; i < w * h; i++) { const a = wgt(i) * (kind === 'spot' ? 1 : k); if (a <= 0) continue; for (let q = 0; q < 3; q++) { const nv = ld.data[i * 4 + q]! + (src.data[i * 4 + q]! - ls.data[i * 4 + q]!); d[i * 4 + q] = d[i * 4 + q]! + (nv - d[i * 4 + q]!) * Math.min(1, a) } }
      }
    } else if (kind === 'liquify') {
      const mode = this.o.liq, src = new Uint8ClampedArray(d)
      for (let i = 0; i < w * h; i++) {
        const px = x0 + (i % w) + 0.5, py = y0 + ((i / w) | 0) + 0.5, a = wgt(i) * k; if (a <= 0) continue; let sx = px, sy = py
        if (mode === 'push') { sx = px - dx * a * 1.4; sy = py - dy * a * 1.4 } else if (mode === 'bloat') { sx = px - (px - cx) * a * 0.12; sy = py - (py - cy) * a * 0.12 } else if (mode === 'pucker') { sx = px + (px - cx) * a * 0.12; sy = py + (py - cy) * a * 0.12 } else { const ang = a * 0.12, cs = Math.cos(ang), sn = Math.sin(ang), vx = px - cx, vy = py - cy; sx = cx + vx * cs - vy * sn; sy = cy + vx * sn + vy * cs }
        const fx = Math.min(w - 1.001, Math.max(0, sx - x0 - 0.5)), fy = Math.min(h - 1.001, Math.max(0, sy - y0 - 0.5)), ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, q0 = (iy * w + ix) * 4, q1 = q0 + 4, q2 = q0 + w * 4, q3 = q2 + 4
        for (let q = 0; q < 4; q++) d[i * 4 + q] = (src[q0 + q]! * (1 - tx) + src[q1 + q]! * tx) * (1 - ty) + (src[q2 + q]! * (1 - tx) + src[q3 + q]! * tx) * ty
      }
    }
    if (this.sel) { const s = this.sel; for (let i = 0; i < w * h; i++) { const X = x0 + (i % w) + this.ox, Y = y0 + ((i / w) | 0) + this.oy; const a = X >= 0 && Y >= 0 && X < s.width && Y < s.height ? s.data[(Y * s.width + X) * 4 + 3]! / 255 : 0; for (let q = 0; q < 4; q++) d[i * 4 + q] = old[i * 4 + q]! + (d[i * 4 + q]! - old[i * 4 + q]!) * a } }
    g.putImageData(cur, x0, y0)
  }
}
