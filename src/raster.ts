// Canvas helpers: text and shape rasterising, layer styles, selection maths. DOM only (canvas), no UI.
import { gaussian, hex2rgb } from './pixels'
export type Cnv = HTMLCanvasElement
export const mk = (w: number, h: number): Cnv => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c }
export const ctxOf = (c: Cnv) => c.getContext('2d')!
export function clone(c: Cnv): Cnv { const o = mk(c.width, c.height); ctxOf(o).drawImage(c, 0, 0); return o }
export const imgData = (c: Cnv, x = 0, y = 0, w = c.width, h = c.height) => ctxOf(c).getImageData(x, y, w, h)

// ---------- text ----------
export interface TextSpec { text: string; font: string; size: number; weight: number; italic: boolean; color: string; align: 'left' | 'center' | 'right' | 'justify'; lineHeight: number; tracking: number; boxW: number; strokeW: number; strokeColor: string; underline: boolean; caps: boolean; rot: number
  strike: boolean; smallCaps: boolean; shift: number; wordSpacing: number; indent: number; grad: boolean; color2: string; gradAngle: number
  shadow: boolean; shadowColor: string; shadowBlur: number; shadowX: number; shadowY: number; bg: boolean; bgColor: string; bgPad: number; warp: number; opacity: number }
export const defaultText = (): TextSpec => ({ text: 'Your text', font: 'Inter Variable', size: 96, weight: 700, italic: false, color: '#ffffff', align: 'left', lineHeight: 1.2, tracking: 0, boxW: 0, strokeW: 0, strokeColor: '#000000', underline: false, caps: false, rot: 0,
  strike: false, smallCaps: false, shift: 0, wordSpacing: 0, indent: 0, grad: false, color2: '#ff3d9a', gradAngle: 90, shadow: false, shadowColor: '#000000', shadowBlur: 8, shadowX: 4, shadowY: 4, bg: false, bgColor: '#ffe14d', bgPad: 12, warp: 0, opacity: 1 })
const BUILTIN_FONTS = ['Inter Variable', 'Arial', 'Arial Black', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Calibri', 'Candara', 'Century Gothic', 'Futura', 'Gill Sans', 'Optima', 'Avenir', 'Helvetica Neue', 'Impact', 'Haettenschweiler', 'Franklin Gothic Medium', 'Georgia', 'Times New Roman', 'Palatino', 'Palatino Linotype', 'Book Antiqua', 'Garamond', 'Baskerville', 'Bookman', 'Cambria', 'Didot', 'Rockwell', 'Courier New', 'Consolas', 'Lucida Console', 'Monaco', 'Menlo', 'Comic Sans MS', 'Chalkboard', 'Marker Felt', 'Papyrus', 'Brush Script MT', 'Lucida Handwriting', 'Snell Roundhand', 'Copperplate', 'American Typewriter', 'system-ui', 'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy']
/** Font names in the picker: built-ins that this device really has, plus installed and uploaded ones. */
export const FONTS: string[] = [...BUILTIN_FONTS]
export const FONT_SIZES = [8, 10, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96, 120, 160, 200, 300, 400, 600]
export const TEXT_COLORS = ['#ffffff', '#000000', '#f43f5e', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#2563eb', '#7c3aed', '#ec4899', '#94a3b8', '#78350f']
const have = (f: string) => { try { return document.fonts.check(`16px "${f}"`) || ['system-ui', 'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy'].includes(f) } catch { return true } }
export function refreshFonts(extra: string[] = []) {
  const set = new Set<string>(); for (const f of [...BUILTIN_FONTS, ...extra, ...uploaded]) if (uploaded.has(f) || extra.includes(f) || have(f) || f === 'Inter Variable') set.add(f)
  FONTS.length = 0; FONTS.push(...[...set].sort((a, b) => a === 'Inter Variable' ? -1 : b === 'Inter Variable' ? 1 : a.localeCompare(b)))
}
const uploaded = new Set<string>()
/** Load a .ttf/.otf/.woff/.woff2 file as a usable font and return its name. */
export async function addFontFile(file: File): Promise<string> {
  const name = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Custom'
  const ff = new FontFace(name, await file.arrayBuffer()); await ff.load(); document.fonts.add(ff); uploaded.add(name); refreshFonts(); return name
}
/** Ask the browser for every installed font (Chrome and Edge only). Returns how many were added. */
export async function loadLocalFonts(): Promise<number> {
  const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
  if (!q) return -1
  const fams = [...new Set((await q.call(window)).map((f) => f.family))]; refreshFonts(fams); return fams.length
}
export function renderText(t: TextSpec): { canvas: Cnv; w: number; h: number } {
  const m = mk(8, 8), mc = ctxOf(m), fnt = (sz: number) => `${t.italic ? 'italic ' : ''}${t.weight} ${sz}px "${t.font}", sans-serif`
  const src = t.caps ? t.text.toUpperCase() : t.text
  const glyphs = (ln: string) => [...ln].map((ch) => { const sc = t.smallCaps && !t.caps && ch !== ch.toUpperCase(); const sz = sc ? t.size * 0.78 : t.size; mc.font = fnt(sz); const c2 = sc ? ch.toUpperCase() : ch; return { ch: c2, sz, w: mc.measureText(c2).width + t.tracking * t.size / 1000 + (ch === ' ' ? t.wordSpacing : 0) } })
  const simple = !t.tracking && !t.wordSpacing && !t.smallCaps && t.align !== 'justify'
  const measure = (s: string) => { if (simple) { mc.font = fnt(t.size); return mc.measureText(s).width } return glyphs(s).reduce((a, g) => a + g.w, 0) }
  const lines: { s: string; last: boolean; first: boolean }[] = []
  src.split('\n').forEach((para) => {
    if (!t.boxW) { lines.push({ s: para, last: true, first: true }); return }
    let cur = '', first = true
    const flush = (last: boolean) => { lines.push({ s: cur, last, first }); first = false }
    for (const word of para.split(' ')) { const tryL = cur ? cur + ' ' + word : word; if (measure(tryL) + (first ? t.indent : 0) > t.boxW && cur) { flush(false); cur = word } else cur = tryL }
    flush(true)
  })
  if (!lines.length) lines.push({ s: '', last: true, first: true })
  const lh = t.size * t.lineHeight, bw = t.boxW || Math.max(...lines.map((l) => measure(l.s) + (l.first ? t.indent : 0)), 1)
  const pad = Math.ceil(t.strokeW + t.size * 0.3 + (t.bg ? t.bgPad : 0) + (t.shadow ? t.shadowBlur * 2 + Math.max(Math.abs(t.shadowX), Math.abs(t.shadowY)) : 0) + Math.abs(t.shift) * t.size / 100)
  const W = Math.ceil(bw + pad * 2), H = Math.ceil(lh * lines.length + pad * 2), c = mk(W, H), g = ctxOf(c)
  g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.lineWidth = t.strokeW * 2; g.strokeStyle = t.strokeColor
  if (t.bg) { g.fillStyle = t.bgColor; const r = t.size * 0.15; g.beginPath(); g.roundRect(pad - t.bgPad, pad - t.bgPad / 2, bw + t.bgPad * 2, lh * lines.length + t.bgPad, r); g.fill() }
  let fill: string | CanvasGradient = t.color
  if (t.grad) { const a = t.gradAngle * Math.PI / 180, dx = Math.cos(a) * bw / 2, dy = Math.sin(a) * lh * lines.length / 2, cx = pad + bw / 2, cy = pad + lh * lines.length / 2, gr = g.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy); gr.addColorStop(0, t.color); gr.addColorStop(1, t.color2); fill = gr }
  g.fillStyle = fill
  if (t.shadow) { g.shadowColor = t.shadowColor; g.shadowBlur = t.shadowBlur; g.shadowOffsetX = t.shadowX; g.shadowOffsetY = t.shadowY }
  lines.forEach((ln, i) => {
    const w = measure(ln.s), ind = ln.first ? t.indent : 0, free = bw - w - ind
    const extra = t.align === 'justify' && !ln.last && ln.s.includes(' ') ? free / ln.s.split(' ').length - 1 : 0
    let x = pad + ind + (t.align === 'center' ? free / 2 : t.align === 'right' ? free : 0)
    const y = pad + lh * i + t.size * 0.5 * t.lineHeight + t.size * 0.35 - t.shift * t.size / 100, x0 = x
    if (simple) { g.font = fnt(t.size); if (t.strokeW) g.strokeText(ln.s, x, y); g.fillText(ln.s, x, y); x += w }
    else for (const gl of glyphs(ln.s)) { g.font = fnt(gl.sz); if (t.strokeW) g.strokeText(gl.ch, x, y); g.fillText(gl.ch, x, y); x += gl.w + (gl.ch === ' ' && extra > 0 ? extra : 0) }
    const th = Math.max(1, t.size / 14), end = x
    if (t.underline) g.fillRect(x0, y + t.size * 0.1, end - x0, th)
    if (t.strike) g.fillRect(x0, y - t.size * 0.28, end - x0, th)
  })
  g.shadowColor = 'transparent'
  let out = c, OW = W, OH = H
  if (t.warp) {
    const amp = H * 0.6 * t.warp / 100, A = Math.abs(amp), r = mk(W, H + Math.ceil(A)), rg = ctxOf(r)
    for (let xx = 0; xx < W; xx++) { const u = xx / Math.max(1, W - 1) * 2 - 1, dy = amp >= 0 ? A * u * u : A * (1 - u * u); rg.drawImage(c, xx, 0, 1, H, xx, dy, 1, H) }
    out = r; OH = r.height
  }
  if (t.opacity < 1) { const r = mk(OW, OH), rg = ctxOf(r); rg.globalAlpha = t.opacity; rg.drawImage(out, 0, 0); out = r }
  if (!t.rot) return { canvas: out, w: OW, h: OH }
  const a = t.rot * Math.PI / 180, cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)), RW = Math.ceil(OW * cs + OH * sn), RH = Math.ceil(OW * sn + OH * cs), r = mk(RW, RH), rg = ctxOf(r)
  rg.translate(RW / 2, RH / 2); rg.rotate(a); rg.drawImage(out, -OW / 2, -OH / 2); return { canvas: r, w: RW, h: RH }
}

// ---------- shapes ----------
export interface ShapeSpec { kind: 'rect' | 'ellipse' | 'triangle' | 'polygon' | 'star' | 'line' | 'arrow' | 'heart' | 'bubble' | 'path' | 'ring' | 'cross' | 'diamond'; w: number; h: number; fill: string; fill2: string; gradient: boolean; gradAngle: number; noFill: boolean; stroke: string; strokeW: number; dash: boolean; radius: number; sides: number; inner: number; points?: [number, number][]; closed?: boolean; rot: number }
export const defaultShape = (kind: ShapeSpec['kind'] = 'rect'): ShapeSpec => ({ kind, w: 400, h: 300, fill: '#2563eb', fill2: '#7c3aed', gradient: false, gradAngle: 45, noFill: false, stroke: '#ffffff', strokeW: 0, dash: false, radius: 0, sides: 5, inner: 0.45, rot: 0 })
export function shapePath(s: ShapeSpec, g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2, cy = y + h / 2
  g.beginPath()
  switch (s.kind) {
    case 'rect': { const r = Math.min(s.radius, w / 2, h / 2); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); break }
    case 'ellipse': g.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2); break
    case 'ring': g.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2); g.ellipse(cx, cy, w / 2 * 0.62, h / 2 * 0.62, 0, 0, Math.PI * 2, true); break
    case 'triangle': g.moveTo(cx, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath(); break
    case 'diamond': g.moveTo(cx, y); g.lineTo(x + w, cy); g.lineTo(cx, y + h); g.lineTo(x, cy); g.closePath(); break
    case 'cross': { const a = w / 3, b = h / 3; g.rect(x + a, y, a, h); g.rect(x, y + b, w, b); break }
    case 'polygon': case 'star': {
      const n = Math.max(3, s.sides | 0), pts = s.kind === 'star' ? n * 2 : n
      for (let i = 0; i < pts; i++) { const a = -Math.PI / 2 + i / pts * Math.PI * 2, k = s.kind === 'star' && i % 2 ? s.inner : 1; const px = cx + Math.cos(a) * w / 2 * k, py = cy + Math.sin(a) * h / 2 * k; i ? g.lineTo(px, py) : g.moveTo(px, py) }
      g.closePath(); break
    }
    case 'heart': g.moveTo(cx, y + h); g.bezierCurveTo(x - w * 0.15, y + h * 0.55, x + w * 0.05, y - h * 0.05, cx, y + h * 0.3); g.bezierCurveTo(x + w * 0.95, y - h * 0.05, x + w * 1.15, y + h * 0.55, cx, y + h); g.closePath(); break
    case 'bubble': { const r = Math.min(40, w / 4, h / 4), bh = h * 0.82; g.roundRect ? g.roundRect(x, y, w, bh, r) : g.rect(x, y, w, bh); g.moveTo(x + w * 0.2, y + bh - 2); g.lineTo(x + w * 0.16, y + h); g.lineTo(x + w * 0.38, y + bh - 2); break }
    case 'arrow': { const t = h * 0.3; g.moveTo(x, cy - t / 2); g.lineTo(x + w * 0.62, cy - t / 2); g.lineTo(x + w * 0.62, y); g.lineTo(x + w, cy); g.lineTo(x + w * 0.62, y + h); g.lineTo(x + w * 0.62, cy + t / 2); g.lineTo(x, cy + t / 2); g.closePath(); break }
    case 'line': g.moveTo(x, cy); g.lineTo(x + w, cy); break
    case 'path': { const p = s.points ?? []; p.forEach(([px, py], i) => i ? g.lineTo(x + px, y + py) : g.moveTo(x + px, y + py)); if (s.closed) g.closePath(); break }
  }
}
export function renderShape(s: ShapeSpec): { canvas: Cnv; w: number; h: number } {
  const pad = Math.ceil(s.strokeW / 2 + 2), W = Math.ceil(s.w + pad * 2), H = Math.ceil(s.h + pad * 2), c = mk(W, H), g = ctxOf(c)
  shapePath(s, g, pad, pad, s.w, s.h)
  if (!s.noFill && s.kind !== 'line' && !(s.kind === 'path' && !s.closed)) {
    if (s.gradient) { const a = s.gradAngle * Math.PI / 180, dx = Math.cos(a) * s.w / 2, dy = Math.sin(a) * s.h / 2, gr = g.createLinearGradient(pad + s.w / 2 - dx, pad + s.h / 2 - dy, pad + s.w / 2 + dx, pad + s.h / 2 + dy); gr.addColorStop(0, s.fill); gr.addColorStop(1, s.fill2); g.fillStyle = gr } else g.fillStyle = s.fill
    g.fill('evenodd')
  }
  const lineLike = s.kind === 'line' || (s.kind === 'path' && !s.closed)
  if (s.strokeW > 0 || lineLike) { g.lineWidth = Math.max(s.strokeW, lineLike ? 4 : 0); g.strokeStyle = lineLike && !s.strokeW ? s.fill : s.stroke; g.lineJoin = 'round'; g.lineCap = 'round'; if (s.dash) g.setLineDash([g.lineWidth * 2, g.lineWidth * 1.6]); g.stroke() }
  if (!s.rot) return { canvas: c, w: W, h: H }
  const a = s.rot * Math.PI / 180, cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)), RW = Math.ceil(W * cs + H * sn), RH = Math.ceil(W * sn + H * cs), r = mk(RW, RH), rg = ctxOf(r)
  rg.translate(RW / 2, RH / 2); rg.rotate(a); rg.drawImage(c, -W / 2, -H / 2); return { canvas: r, w: RW, h: RH }
}

// ---------- layer styles ----------
export interface LayerStyle { type: 'dropShadow' | 'innerShadow' | 'outerGlow' | 'innerGlow' | 'stroke' | 'colorOverlay' | 'gradientOverlay' | 'bevel' | 'satin'; on: boolean; color: string; color2: string; opacity: number; size: number; distance: number; angle: number; spread: number; position: 'outside' | 'inside' | 'center'; blend: GlobalCompositeOperation }
export const STYLE_DEFS: Record<LayerStyle['type'], { label: string; def: Partial<LayerStyle> }> = {
  dropShadow: { label: 'Drop Shadow', def: { color: '#000000', opacity: 0.55, size: 14, distance: 14, angle: 120, spread: 0, blend: 'multiply' } },
  innerShadow: { label: 'Inner Shadow', def: { color: '#000000', opacity: 0.6, size: 12, distance: 8, angle: 120, blend: 'multiply' } },
  outerGlow: { label: 'Outer Glow', def: { color: '#ffd84a', opacity: 0.8, size: 20, spread: 0.3, blend: 'screen' } },
  innerGlow: { label: 'Inner Glow', def: { color: '#fff3a8', opacity: 0.8, size: 16, blend: 'screen' } },
  stroke: { label: 'Stroke', def: { color: '#ffffff', opacity: 1, size: 6, position: 'outside', blend: 'source-over' } },
  colorOverlay: { label: 'Color Overlay', def: { color: '#ff3b6b', opacity: 1, blend: 'source-over' } },
  gradientOverlay: { label: 'Gradient Overlay', def: { color: '#ff7a18', color2: '#af002d', opacity: 1, angle: 90, blend: 'source-over' } },
  bevel: { label: 'Bevel and Emboss', def: { color: '#ffffff', color2: '#000000', opacity: 0.75, size: 6, angle: 120, distance: 3, blend: 'source-over' } },
  satin: { label: 'Satin', def: { color: '#000000', opacity: 0.4, size: 14, distance: 14, angle: 19, blend: 'multiply' } },
}
export const newStyle = (type: LayerStyle['type']): LayerStyle => ({ type, on: true, color: '#000000', color2: '#ffffff', opacity: 1, size: 8, distance: 0, angle: 120, spread: 0, position: 'outside', blend: 'source-over', ...STYLE_DEFS[type].def })
const rad = (d: number) => d * Math.PI / 180
function tint(src: Cnv, color: string): Cnv { const o = mk(src.width, src.height), g = ctxOf(o); g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, o.width, o.height); return o }
function blurred(src: Cnv, sigma: number): Cnv { if (sigma < 0.5) return src; const o = clone(src), im = imgData(o); gaussian(im, sigma); ctxOf(o).putImageData(im, 0, 0); return o }
function dilate(src: Cnv, r: number): Cnv { const o = mk(src.width, src.height), g = ctxOf(o); const N = Math.max(12, Math.round(r * 4)); for (const rr of [r, r * 0.66, r * 0.33]) for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2; g.drawImage(src, Math.cos(a) * rr, Math.sin(a) * rr) } g.drawImage(src, 0, 0); return o }
function inverted(src: Cnv): Cnv { const o = mk(src.width, src.height), g = ctxOf(o); g.fillStyle = '#000'; g.fillRect(0, 0, o.width, o.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(src, 0, 0); return o }
function withAlpha(src: Cnv, a: number): Cnv { const o = mk(src.width, src.height), g = ctxOf(o); g.globalAlpha = a; g.drawImage(src, 0, 0); return o }
/** Draws the layer with its styles into a larger canvas (padding for glows and shadows). Returns the canvas and the padding used. */
export function applyStyles(layer: Cnv, styles: LayerStyle[]): { canvas: Cnv; pad: number } {
  const on = styles.filter((s) => s.on)
  if (!on.length) return { canvas: layer, pad: 0 }
  const pad = Math.ceil(Math.max(0, ...on.map((s) => (s.type === 'dropShadow' ? s.distance + s.size * 2 : s.type === 'outerGlow' || s.type === 'stroke' ? s.size * 2 + 2 : 0)))), W = layer.width + pad * 2, H = layer.height + pad * 2
  const base = mk(W, H); ctxOf(base).drawImage(layer, pad, pad)
  const under = mk(W, H), ug = ctxOf(under), over = mk(W, H), og = ctxOf(over)
  const order: LayerStyle['type'][] = ['dropShadow', 'outerGlow', 'stroke']
  for (const t of order) for (const s of on.filter((x) => x.type === t)) {
    const a = rad(s.angle)
    if (t === 'dropShadow') { const sil = s.spread ? dilate(base, s.spread * s.size / 2) : base, b = blurred(tint(sil, s.color), s.size / 2); ug.globalAlpha = s.opacity; ug.drawImage(b, Math.cos(a) * -s.distance, Math.sin(a) * s.distance); ug.globalAlpha = 1 }
    else if (t === 'outerGlow') { const sil = dilate(base, s.spread * s.size / 2), b = blurred(tint(sil, s.color), s.size / 2); ug.globalAlpha = s.opacity; ug.drawImage(b, 0, 0); ug.globalAlpha = s.opacity * 0.6; ug.drawImage(b, 0, 0); ug.globalAlpha = 1 }
    else if (t === 'stroke') {
      if (s.position === 'outside') { const d = tint(dilate(base, s.size), s.color); ug.globalAlpha = s.opacity; ug.drawImage(d, 0, 0); ug.globalAlpha = 1 }
      else if (s.position === 'center') { const d = tint(dilate(base, s.size / 2), s.color); ug.globalAlpha = s.opacity; ug.drawImage(d, 0, 0); ug.globalAlpha = 1 }
    }
  }
  ug.drawImage(base, 0, 0)
  // inside effects clipped to the layer shape
  const inner = mk(W, H), ig = ctxOf(inner)
  for (const s of on) {
    const a = rad(s.angle)
    if (s.type === 'colorOverlay') { const t = tint(base, s.color); ig.globalAlpha = s.opacity; ig.globalCompositeOperation = 'source-over'; ig.drawImage(t, 0, 0); ig.globalAlpha = 1 }
    else if (s.type === 'gradientOverlay') { const t = mk(W, H), tg = ctxOf(t), dx = Math.cos(rad(s.angle)) * W / 2, dy = -Math.sin(rad(s.angle)) * H / 2, gr = tg.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy); gr.addColorStop(0, s.color); gr.addColorStop(1, s.color2); tg.fillStyle = gr; tg.fillRect(0, 0, W, H); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(base, 0, 0); ig.globalAlpha = s.opacity; ig.drawImage(t, 0, 0); ig.globalAlpha = 1 }
    else if (s.type === 'innerShadow' || s.type === 'innerGlow') {
      const hole = inverted(base), dist = s.type === 'innerShadow' ? s.distance : 0, b = blurred(tint(hole, s.color), s.size / 2), t = mk(W, H), tg = ctxOf(t); tg.drawImage(b, Math.cos(a) * -dist * -1 * -1, Math.sin(a) * dist); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(base, 0, 0)
      ig.save(); ig.globalAlpha = s.opacity * (s.type === 'innerGlow' ? 1.3 : 1); ig.drawImage(t, 0, 0); ig.restore()
    } else if (s.type === 'stroke' && s.position !== 'outside') { const hole = inverted(base), d = dilate(hole, s.position === 'inside' ? s.size : s.size / 2), t = tint(d, s.color), tg = ctxOf(t); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(base, 0, 0); ig.globalAlpha = s.opacity; ig.drawImage(t, 0, 0); ig.globalAlpha = 1 }
    else if (s.type === 'bevel' || s.type === 'satin') {
      const d = s.type === 'bevel' ? s.distance : s.distance, dx = Math.cos(a) * d, dy = -Math.sin(a) * d
      if (s.type === 'bevel') {
        const hi = mk(W, H), hg = ctxOf(hi); hg.drawImage(base, 0, 0); hg.globalCompositeOperation = 'destination-out'; hg.drawImage(base, dx, dy); const hl = withAlpha(tint(blurred(hi, s.size / 4), s.color), s.opacity)
        const lo = mk(W, H), lg = ctxOf(lo); lg.drawImage(base, 0, 0); lg.globalCompositeOperation = 'destination-out'; lg.drawImage(base, -dx, -dy); const sh = withAlpha(tint(blurred(lo, s.size / 4), s.color2), s.opacity)
        const t = mk(W, H), tg = ctxOf(t); tg.drawImage(hl, 0, 0); tg.drawImage(sh, 0, 0); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(base, 0, 0); ig.drawImage(t, 0, 0)
      } else {
        const t = mk(W, H), tg = ctxOf(t); tg.drawImage(base, dx, dy); tg.globalCompositeOperation = 'destination-out'; tg.drawImage(base, -dx, -dy); const b = withAlpha(tint(blurred(t, s.size / 2), s.color), s.opacity), cl = mk(W, H), cg = ctxOf(cl); cg.drawImage(b, 0, 0); cg.globalCompositeOperation = 'destination-in'; cg.drawImage(base, 0, 0); ig.drawImage(cl, 0, 0)
      }
    }
  }
  ug.drawImage(inner, 0, 0); void over; void og
  return { canvas: under, pad }
}

// ---------- selections ----------
export type SelOp = 'replace' | 'add' | 'subtract' | 'intersect'
/** Combine a new mask shape (drawn by `draw` in white) into the selection canvas. */
export function combineSel(cur: Cnv | null, w: number, h: number, op: SelOp, draw: (g: CanvasRenderingContext2D) => void): Cnv {
  const n = mk(w, h), g = ctxOf(n); g.fillStyle = '#fff'; g.strokeStyle = '#fff'
  if (!cur || op === 'replace') { draw(g); return n }
  if (op === 'add') { g.drawImage(cur, 0, 0); draw(g); return n }
  if (op === 'subtract') { g.drawImage(cur, 0, 0); g.globalCompositeOperation = 'destination-out'; draw(g); return n }
  const t = mk(w, h), tg = ctxOf(t); tg.fillStyle = '#fff'; draw(tg); g.drawImage(cur, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(t, 0, 0); return n
}
export function selBounds(sel: Cnv): { x: number; y: number; w: number; h: number } | null {
  const { data, width: w, height: h } = imgData(sel); let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]! > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}
export function selFeather(sel: Cnv, r: number): Cnv { return blurred(sel, r / 2) }
export function selGrow(sel: Cnv, r: number): Cnv {
  if (r === 0) return sel
  if (r > 0) return dilate(sel, r)
  const e = dilate(inverted(sel), -r), o = mk(sel.width, sel.height), g = ctxOf(o); g.drawImage(sel, 0, 0); g.globalCompositeOperation = 'destination-out'; g.drawImage(e, 0, 0); return o
}
export function selInvert(sel: Cnv | null, w: number, h: number): Cnv { return sel ? inverted(sel) : (() => { const o = mk(w, h); ctxOf(o).fillRect(0, 0, w, h); return o })() }
export function selSmooth(sel: Cnv, r: number): Cnv { const b = blurred(sel, r), im = imgData(b); for (let i = 3; i < im.data.length; i += 4) im.data[i] = im.data[i]! > 127 ? 255 : 0; const o = mk(b.width, b.height); ctxOf(o).putImageData(im, 0, 0); return o }
/** Flood fill select: pixels similar to the one at (x,y). tol 0..255 */
export function wandSelect(src: Cnv, x: number, y: number, tol: number, contiguous: boolean): Cnv {
  const { data, width: w, height: h } = imgData(src), out = new Uint8ClampedArray(w * h * 4), seen = new Uint8Array(w * h), i0 = (y * w + x) * 4
  const r0 = data[i0]!, g0 = data[i0 + 1]!, b0 = data[i0 + 2]!, a0 = data[i0 + 3]!, t2 = tol * tol * 3
  const ok = (i: number) => { const da = data[i + 3]! - a0; if (a0 < 10 && data[i + 3]! < 10) return true; return (data[i]! - r0) ** 2 + (data[i + 1]! - g0) ** 2 + (data[i + 2]! - b0) ** 2 + da * da * 0.5 <= t2 }
  const mark = (p: number) => { out[p * 4] = out[p * 4 + 1] = out[p * 4 + 2] = out[p * 4 + 3] = 255 }
  if (!contiguous) { for (let p = 0; p < w * h; p++) if (ok(p * 4)) mark(p) }
  else { const st = [y * w + x]; seen[y * w + x] = 1; while (st.length) { const p = st.pop()!; if (!ok(p * 4)) continue; mark(p); const px = p % w, py = (p / w) | 0; if (px > 0 && !seen[p - 1]) { seen[p - 1] = 1; st.push(p - 1) } if (px < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; st.push(p + 1) } if (py > 0 && !seen[p - w]) { seen[p - w] = 1; st.push(p - w) } if (py < h - 1 && !seen[p + w]) { seen[p + w] = 1; st.push(p + w) } } }
  const o = mk(w, h); ctxOf(o).putImageData(new ImageData(out, w, h), 0, 0); return o
}
export { hex2rgb }
