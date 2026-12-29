// The document: layers, selection, history and the compositor.
import { applyAdjust, applyFilter, scaleParams, hex2rgb, rgb2hsl, hsl2rgb, type Params } from './pixels'
import { mk, ctxOf, clone, applyStyles, renderText, renderShape, defaultText, defaultShape, type Cnv, type TextSpec, type ShapeSpec, type LayerStyle } from './raster'

export type Blend = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity' | 'add' | 'linear-burn' | 'vivid-light' | 'linear-light' | 'pin-light' | 'hard-mix' | 'subtract' | 'divide' | 'darker-color' | 'lighter-color'
export const BLENDS: [Blend, string][] = [['normal', 'Normal'], ['darken', 'Darken'], ['multiply', 'Multiply'], ['color-burn', 'Color Burn'], ['linear-burn', 'Linear Burn'], ['darker-color', 'Darker Color'], ['lighten', 'Lighten'], ['screen', 'Screen'], ['color-dodge', 'Color Dodge'], ['add', 'Linear Dodge (Add)'], ['lighter-color', 'Lighter Color'], ['overlay', 'Overlay'], ['soft-light', 'Soft Light'], ['hard-light', 'Hard Light'], ['vivid-light', 'Vivid Light'], ['linear-light', 'Linear Light'], ['pin-light', 'Pin Light'], ['hard-mix', 'Hard Mix'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['subtract', 'Subtract'], ['divide', 'Divide'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']]
const NATIVE: Partial<Record<Blend, GlobalCompositeOperation>> = { normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', 'color-dodge': 'color-dodge', 'color-burn': 'color-burn', 'hard-light': 'hard-light', 'soft-light': 'soft-light', difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity', add: 'lighter' }

export interface Override { id: string; canvas: Cnv; x: number; y: number; w?: number; h?: number }
export type Kind = 'raster' | 'text' | 'shape' | 'adjust' | 'group'
export interface Layer {
  id: string; name: string; kind: Kind; visible: boolean; opacity: number; fill: number; blend: Blend; locked: boolean
  x: number; y: number; canvas: Cnv; mask: Cnv | null; maskOn: boolean; clip: boolean; styles: LayerStyle[]
  text?: TextSpec; shape?: ShapeSpec; adjust?: { type: string; params: Params }; parent?: string; board?: { x: number; y: number; w: number; h: number; bg: string }; smart?: { src: Cnv; t: import('./ops').Affine }; collapsed?: boolean; label?: string; ver: number
}
let nid = 1
export const uid = () => 'L' + (nid++).toString(36) + Math.random().toString(36).slice(2, 5)
export interface Snap { w: number; h: number; layers: Layer[]; sel: Cnv | null; active: string; label: string }
const frozen = new WeakSet<Cnv>()

export class Doc {
  w: number; h: number; layers: Layer[] = []; sel: Cnv | null = null; active = ''; name = 'Untitled'; id = 'D' + Date.now().toString(36); bgTransparent = true
  hist: Snap[] = []; hi = -1; dirty = false; guides: { v: boolean; pos: number }[] = []
  listeners = new Set<() => void>(); private cache = new Map<string, { ver: number; c: Cnv; pad: number }>()
  constructor(w: number, h: number) { this.w = w; this.h = h }
  on(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f) }
  emit() { for (const f of this.listeners) f() }
  get cur(): Layer | undefined { return this.layers.find((l) => l.id === this.active) }
  byId(id: string) { return this.layers.find((l) => l.id === id) }
  // ----- layer creation -----
  add(kind: Kind, name: string, canvas: Cnv, x = 0, y = 0, extra: Partial<Layer> = {}): Layer {
    const l: Layer = { id: uid(), name, kind, visible: true, opacity: 1, fill: 1, blend: 'normal', locked: false, x, y, canvas, mask: null, maskOn: true, clip: false, styles: [], ver: 0, ...extra }
    const i = this.cur ? this.layers.indexOf(this.cur) + 1 : this.layers.length
    const at = i; const c = this.cur; if (c?.kind === 'group' && !c.collapsed) l.parent = c.id; else if (c?.parent) l.parent = c.parent
    this.layers.splice(at, 0, l); this.active = l.id; return l
  }
  addRaster(name = 'Layer', c?: Cnv, x = 0, y = 0) { return this.add('raster', name, c ?? mk(this.w, this.h), x, y) }
  addText(t: Partial<TextSpec> = {}, x = 40, y = 40) { const spec = { ...defaultText(), ...t }, r = renderText(spec); return this.add('text', spec.text.split('\n')[0]!.slice(0, 24) || 'Text', r.canvas, x, y, { text: spec }) }
  addShape(s: Partial<ShapeSpec> = {}, x = 40, y = 40) { const spec = { ...defaultShape(), ...s }, r = renderShape(spec); return this.add('shape', spec.kind[0]!.toUpperCase() + spec.kind.slice(1), r.canvas, x, y, { shape: spec }) }
  addAdjust(type: string, params: Params, name: string) { const c = mk(1, 1); return this.add('adjust', name, c, 0, 0, { adjust: { type, params: structuredClone(params) } }) }
  addGroup(name = 'Group') { return this.add('group', name, mk(1, 1), 0, 0) }
  /** Re-rasterise a text or shape layer after its spec changed. Keeps its centre fixed. */
  refresh(l: Layer) {
    const cx = l.x + l.canvas.width / 2, cy = l.y + l.canvas.height / 2
    if (l.kind === 'text' && l.text) { l.canvas = renderText(l.text).canvas; l.name = l.text.text.split('\n')[0]!.slice(0, 24) || 'Text' }
    if (l.kind === 'shape' && l.shape) l.canvas = renderShape(l.shape).canvas
    l.x = Math.round(cx - l.canvas.width / 2); l.y = Math.round(cy - l.canvas.height / 2); this.touch(l)
  }
  touch(l: Layer) { l.ver++; this.dirty = true }
  /** Make a layer's pixels safe to edit (history may share them) and return the canvas. */
  own(l: Layer): Cnv { if (frozen.has(l.canvas)) { l.canvas = clone(l.canvas) } return l.canvas }
  ownMask(l: Layer): Cnv { if (l.mask && frozen.has(l.mask)) l.mask = clone(l.mask); return l.mask! }
  /** Text and shape layers become plain pixels as soon as they are painted on. */
  rasterize(l: Layer) { delete l.smart; if (l.kind === 'text' || l.kind === 'shape') { l.kind = 'raster'; delete l.text; delete l.shape } }
  remove(id: string) { const l = this.byId(id); if (!l) return; const kids = this.layers.filter((k) => k.parent === id); this.layers = this.layers.filter((k) => k.id !== id && !kids.includes(k)); this.active = this.layers[Math.min(this.layers.length - 1, Math.max(0, this.layers.indexOf(l) - 1))]?.id ?? '' }
  move(id: string, dir: 1 | -1 | 'top' | 'bottom') {
    const i = this.layers.findIndex((l) => l.id === id); if (i < 0) return; const [l] = this.layers.splice(i, 1)
    const j = dir === 'top' ? this.layers.length : dir === 'bottom' ? 0 : Math.max(0, Math.min(this.layers.length, i + dir)); this.layers.splice(j, 0, l!)
  }
  duplicate(id: string) { const l = this.byId(id); if (!l) return; const c: Layer = { ...l, id: uid(), name: l.name + ' copy', canvas: clone(l.canvas), mask: l.mask ? clone(l.mask) : null, styles: structuredClone(l.styles), text: l.text && { ...l.text }, shape: l.shape && structuredClone(l.shape), adjust: l.adjust && structuredClone(l.adjust), ver: 0 }; this.layers.splice(this.layers.indexOf(l) + 1, 0, c); this.active = c.id; return c }
  /** Merge layer down into the one below (both must be pixel layers). Returns false when it cannot. */
  mergeDown(id: string) {
    const i = this.layers.findIndex((l) => l.id === id); const top = this.layers[i], bot = this.layers[i - 1]; if (!top || !bot || top.kind === 'group' || bot.kind === 'group' || top.kind === 'adjust') return false
    if (bot.kind === 'adjust') return false
    const x0 = Math.min(top.x, bot.x), y0 = Math.min(top.y, bot.y), x1 = Math.max(top.x + top.canvas.width, bot.x + bot.canvas.width), y1 = Math.max(top.y + top.canvas.height, bot.y + bot.canvas.height), c = mk(x1 - x0, y1 - y0), g = ctxOf(c)
    for (const l of [bot, top]) { const b = this.bitmap(l); g.globalAlpha = l.opacity; g.globalCompositeOperation = NATIVE[l.blend] ?? 'source-over'; g.drawImage(b.c, l.x - b.pad - x0, l.y - b.pad - y0) }
    bot.canvas = c; bot.x = x0; bot.y = y0; bot.kind = 'raster'; delete bot.text; delete bot.shape; bot.mask = null; bot.styles = []; bot.opacity = 1; bot.blend = 'normal'; this.touch(bot); this.layers.splice(i, 1); this.active = bot.id; return true
  }
  /** One layer with everything merged. */
  flatten() { const c = this.renderFull(), l = { ...this.layers[0]!, id: uid(), name: 'Background', kind: 'raster' as Kind, canvas: c, x: 0, y: 0, mask: null, styles: [], opacity: 1, blend: 'normal' as Blend, visible: true, parent: undefined, text: undefined, shape: undefined, adjust: undefined, ver: 0 }; this.layers = [l]; this.active = l.id }
  /** A new layer on top holding everything visible, like Stamp Visible. */
  stampVisible() { const c = this.renderFull(); this.active = this.layers.filter((l) => !l.parent).at(-1)?.id ?? this.active; const l = this.add('raster', 'Stamped', c, 0, 0); l.parent = undefined; return l }
  // ----- history -----
  snap(label: string): Snap { return { w: this.w, h: this.h, layers: this.layers.map((l) => ({ ...l, styles: structuredClone(l.styles), text: l.text && { ...l.text }, shape: l.shape && structuredClone(l.shape), adjust: l.adjust && structuredClone(l.adjust) })), sel: this.sel, active: this.active, label } }
  commit(label: string) {
    for (const l of this.layers) { frozen.add(l.canvas); if (l.mask) frozen.add(l.mask) } if (this.sel) frozen.add(this.sel)
    this.hist.length = this.hi + 1; this.hist.push(this.snap(label)); if (this.hist.length > 60) this.hist.shift(); this.hi = this.hist.length - 1; this.dirty = true; this.emit()
  }
  restore(i: number) {
    const s = this.hist[i]; if (!s) return; this.hi = i; this.w = s.w; this.h = s.h; this.sel = s.sel; this.active = s.active
    this.layers = s.layers.map((l) => ({ ...l, styles: structuredClone(l.styles), text: l.text && { ...l.text }, shape: l.shape && structuredClone(l.shape), adjust: l.adjust && structuredClone(l.adjust), ver: l.ver + 1 + Math.floor(Math.random() * 1e6) }))
    this.dirty = true; this.emit()
  }
  undo() { if (this.hi > 0) this.restore(this.hi - 1) }
  redo() { if (this.hi < this.hist.length - 1) this.restore(this.hi + 1) }
  // ----- rendering -----
  /** The layer drawn with its styles and mask, cached until the layer changes. */
  bitmap(l: Layer): { c: Cnv; pad: number } {
    const key = l.id + (l.maskOn && l.mask ? 'm' : ''), hit = this.cache.get(key); const mver = l.mask ? (this as any)._mv?.get(l.mask) ?? 0 : 0
    const ver = l.ver * 1000 + l.styles.length + JSON.stringify(l.styles).length + mver + (l.fill < 1 ? Math.round(l.fill * 100) : 0)
    if (hit && hit.ver === ver && hit.c.width > 0) return hit
    let c = l.canvas, pad = 0
    if (l.fill < 1) { c = mk(l.canvas.width, l.canvas.height); const g = ctxOf(c); g.globalAlpha = l.fill; g.drawImage(l.canvas, 0, 0) }
    if (l.maskOn && l.mask) { const m = mk(c.width, c.height), g = ctxOf(m); g.drawImage(c, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(l.mask, 0, 0); c = m }
    if (l.styles.some((s) => s.on)) { const r = applyStyles(c, l.styles); c = r.canvas; pad = r.pad }
    const out = { ver, c, pad }; this.cache.set(key, out); return out
  }
  invalidate() { this.cache.clear() }
  /** Composite everything at scale s (1 = document pixels). */
  render(s = 1, override?: Override): Cnv {
    const out = mk(Math.max(1, Math.round(this.w * s)), Math.max(1, Math.round(this.h * s)))
    this.compose(ctxOf(out), out, s, this.layers.filter((l) => !l.parent), override); return out
  }
  renderFull() { return this.render(1) }
  private compose(g: CanvasRenderingContext2D, target: Cnv, s: number, list: Layer[], ov?: Override) {
    g.imageSmoothingQuality = 'high'
    let lastBase: Layer | null = null, baseCanvas: Cnv | null = null
    for (const l of list) {
      if (!l.visible) continue
      if (l.kind === 'group') { const kids = this.layers.filter((k) => k.parent === l.id); let t = mk(target.width, target.height); this.compose(ctxOf(t), t, s, kids, ov); if (l.board) { const B = l.board, c2 = mk(target.width, target.height), g2 = ctxOf(c2); if (B.bg !== 'transparent') { g2.fillStyle = B.bg; g2.fillRect(B.x * s, B.y * s, B.w * s, B.h * s) } g2.save(); g2.beginPath(); g2.rect(B.x * s, B.y * s, B.w * s, B.h * s); g2.clip(); g2.drawImage(t, 0, 0); g2.restore(); t = c2 } this.blendOnto(g, target, t, l.blend, l.opacity, l.maskOn ? l.mask : null, l, s); lastBase = null; continue }
      if (l.kind === 'adjust') { this.adjustOnto(g, target, l, s); continue }
      const o = ov && ov.id === l.id ? { c: ov.canvas, pad: 0, x: ov.x, y: ov.y, w: ov.w ?? ov.canvas.width, h: ov.h ?? ov.canvas.height } : null
      const b = o ?? { ...this.bitmap(l), x: l.x, w: 0, h: 0 }, bx = o ? o.x : l.x - b.pad, by = o ? o.y : l.y - b.pad
      const layerCanvas = o ? o.c : b.c, dw = o ? o.w : layerCanvas.width, dh = o ? o.h : layerCanvas.height
      if (l.clip && lastBase && baseCanvas) { const t = mk(target.width, target.height), tg = ctxOf(t); tg.drawImage(layerCanvas, bx * s, by * s, dw * s, dh * s); tg.globalCompositeOperation = 'destination-in'; const bb = this.bitmap(lastBase); tg.drawImage(bb.c, (lastBase.x - bb.pad) * s, (lastBase.y - bb.pad) * s, bb.c.width * s, bb.c.height * s); this.blendOnto(g, target, t, l.blend, l.opacity, null, l, s, true); continue }
      if (l.blend === 'normal' || NATIVE[l.blend]) { g.save(); g.globalAlpha = l.opacity; g.globalCompositeOperation = NATIVE[l.blend] ?? 'source-over'; g.drawImage(layerCanvas, bx * s, by * s, dw * s, dh * s); g.restore() }
      else { const t = mk(target.width, target.height); ctxOf(t).drawImage(layerCanvas, bx * s, by * s, dw * s, dh * s); this.blendOnto(g, target, t, l.blend, l.opacity, null, l, s, true) }
      lastBase = l; baseCanvas = layerCanvas
    }
  }
  private blendOnto(g: CanvasRenderingContext2D, target: Cnv, src: Cnv, blend: Blend, opacity: number, mask: Cnv | null, l: Layer, s: number, already = false) {
    let t = src
    if (mask && !already) { t = mk(target.width, target.height); const tg = ctxOf(t); tg.drawImage(src, 0, 0); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(mask, l.x * s, l.y * s, mask.width * s, mask.height * s) }
    if (NATIVE[blend]) { g.save(); g.globalAlpha = opacity; g.globalCompositeOperation = NATIVE[blend]!; g.drawImage(t, 0, 0); g.restore(); return }
    const w = target.width, h = target.height, bd = ctxOf(target).getImageData(0, 0, w, h), sd = ctxOf(t).getImageData(0, 0, w, h)
    manualBlend(bd.data, sd.data, blend, opacity); g.putImageData(bd, 0, 0)
  }
  private adjustOnto(g: CanvasRenderingContext2D, target: Cnv, l: Layer, s: number) {
    if (!l.adjust || l.opacity <= 0) return
    const w = target.width, h = target.height, im = g.getImageData(0, 0, w, h)
    const orig = (l.mask && l.maskOn) || l.opacity < 1 ? new Uint8ClampedArray(im.data) : null
    if (l.adjust.type.startsWith('f:')) applyFilter(im, l.adjust.type.slice(2), scaleParams(l.adjust.params, s)); else applyAdjust(im, l.adjust.type, l.adjust.params)
    if (orig) {
      let mk2: Uint8ClampedArray | null = null
      if (l.mask && l.maskOn) { const m = mk(w, h), mg = ctxOf(m); mg.drawImage(l.mask, l.x * s, l.y * s, l.mask.width * s, l.mask.height * s); mk2 = mg.getImageData(0, 0, w, h).data }
      for (let i = 0; i < im.data.length; i += 4) { const k = l.opacity * (mk2 ? mk2[i + 3]! / 255 : 1); if (k < 1) for (let c = 0; c < 3; c++) im.data[i + c] = orig[i + c]! + (im.data[i + c]! - orig[i + c]!) * k }
    }
    g.putImageData(im, 0, 0)
  }
  /** Layer ids touched by a mask edit need their cache dropped. */
  bumpMask(l: Layer) { const m = ((this as any)._mv ??= new WeakMap<Cnv, number>()) as WeakMap<Cnv, number>; if (l.mask) m.set(l.mask, (m.get(l.mask) ?? 0) + 1); l.ver++ }
  resize(w: number, h: number, ox = 0, oy = 0) { this.w = w; this.h = h; for (const l of this.layers) { l.x += ox; l.y += oy } this.sel = null; this.invalidate() }
}

function manualBlend(b: Uint8ClampedArray, s: Uint8ClampedArray, mode: Blend, op: number) {
  for (let i = 0; i < b.length; i += 4) {
    const sa = s[i + 3]! / 255 * op; if (sa <= 0) continue
    const ba = b[i + 3]! / 255, out = [0, 0, 0], B = [b[i]!, b[i + 1]!, b[i + 2]!], S = [s[i]!, s[i + 1]!, s[i + 2]!]
    if (mode === 'darker-color' || mode === 'lighter-color') { const lb = B[0]! * 0.3 + B[1]! * 0.59 + B[2]! * 0.11, ls = S[0]! * 0.3 + S[1]! * 0.59 + S[2]! * 0.11; const pick = (mode === 'darker-color') === (ls < lb) ? S : B; out[0] = pick[0]!; out[1] = pick[1]!; out[2] = pick[2]! }
    else for (let c = 0; c < 3; c++) {
      const cb = B[c]! / 255, cs = S[c]! / 255; let r: number
      switch (mode) {
        case 'linear-burn': r = cb + cs - 1; break
        case 'vivid-light': r = cs < 0.5 ? (cs === 0 ? 0 : 1 - Math.min(1, (1 - cb) / (2 * cs))) : (cs === 1 ? 1 : Math.min(1, cb / (2 * (1 - cs)))); break
        case 'linear-light': r = cb + 2 * cs - 1; break
        case 'pin-light': r = cs < 0.5 ? Math.min(cb, 2 * cs) : Math.max(cb, 2 * (cs - 0.5)); break
        case 'hard-mix': r = cb + cs >= 1 ? 1 : 0; break
        case 'subtract': r = cb - cs; break
        case 'divide': r = cs === 0 ? 1 : cb / cs; break
        default: r = cs
      }
      out[c] = Math.max(0, Math.min(1, r)) * 255
    }
    // blend result mixes with backdrop where the backdrop exists, source colour where it does not
    const mixc = (c: number) => (1 - ba) * S[c]! + ba * out[c]!
    const ra = sa + ba * (1 - sa)
    for (let c = 0; c < 3; c++) b[i + c] = ra ? ((1 - sa) * ba * B[c]! + sa * mixc(c)) / ra : 0
    b[i + 3] = ra * 255
  }
}
export { hex2rgb, rgb2hsl, hsl2rgb }
