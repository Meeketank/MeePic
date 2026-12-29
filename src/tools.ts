// The tools: every pointer interaction on the canvas.
import { app, opt, setOpt, commit, toast, invalidate, redraw, toScreen, zoomAt, fire, useColor, type Tool, type P, type OptDef } from './app'
import { mk, ctxOf, clone, combineSel, wandSelect, selFeather, hex2rgb, type Cnv, type SelOp, type ShapeSpec, defaultText } from './raster'
import { Stroke, Retouch, TIPS, PRESETS, type Target, type BrushOpts, type RetouchOpts, type RetouchKind } from './brush'
import { bake, warpQuad, drawGradient, floodFill, guessSubject, redEye, type GradKind, type Affine } from './ops'
import type { Layer } from './doc'

const reg = (t: Tool) => { app.tools.set(t.id, t); return t }
const R = (key: string, label: string, min: number, max: number, def: number, step = 1): OptDef => ({ key, label, type: 'range', min, max, step, def })
const C = (key: string, label: string, def: boolean): OptDef => ({ key, label, type: 'check', def })
const S = (key: string, label: string, def: string, options: [string, string][]): OptDef => ({ key, label, type: 'select', def, options })

/** Make a raster layer large enough to paint anywhere on the document. */
export function cover(l: Layer) {
  const d = app.doc, x0 = Math.min(0, l.x), y0 = Math.min(0, l.y), x1 = Math.max(d.w, l.x + l.canvas.width), y1 = Math.max(d.h, l.y + l.canvas.height)
  if (x0 === l.x && y0 === l.y && x1 - x0 === l.canvas.width && y1 - y0 === l.canvas.height) return
  const nc = mk(x1 - x0, y1 - y0); ctxOf(nc).drawImage(l.canvas, l.x - x0, l.y - y0)
  if (l.mask) { const nm = mk(nc.width, nc.height), g = ctxOf(nm); g.fillStyle = '#fff'; g.fillRect(0, 0, nm.width, nm.height); g.clearRect(l.x - x0, l.y - y0, l.mask.width, l.mask.height); g.drawImage(l.mask, l.x - x0, l.y - y0); l.mask = nm }
  l.canvas = nc; l.x = x0; l.y = y0; app.doc.touch(l)
}
export function target(forMask = app.editMask): Target | null {
  const d = app.doc, l = d.cur; if (!l) { toast('Add a layer first.'); return null }
  if (l.locked) { toast('This layer is locked. Unlock it in the Layers panel.'); return null }
  if (l.kind === 'group') { toast('Pick a layer inside the group to paint.'); return null }
  if (forMask || l.kind === 'adjust') { if (!l.mask) { if (l.kind === 'adjust') { l.mask = mk(d.w, d.h); const g = ctxOf(l.mask); g.fillStyle = '#fff'; g.fillRect(0, 0, d.w, d.h); l.x = 0; l.y = 0 } else return null } const m = d.ownMask(l); return { l, c: m, mask: true } }
  if (!l.visible) { toast('This layer is hidden. Turn it on to paint.'); return null }
  if (l.smart) { toast('This is a Smart Object. Use Layer > Rasterize layer to paint on it.'); return null }
  d.rasterize(l); cover(l); return { l, c: d.own(l), mask: false }
}
const selOp = (p: P): SelOp => { const m = opt<string>('marquee', 'mode') as SelOp; return p.shift && p.alt ? 'intersect' : p.shift ? 'add' : p.alt ? 'subtract' : m }
const MODE = S('mode', 'Selection', 'replace', [['replace', 'New'], ['add', 'Add'], ['subtract', 'Subtract'], ['intersect', 'Intersect']])
function setSel(sel: Cnv | null, label: string) { app.doc.sel = sel; commit(label) }
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < app.doc.w && y < app.doc.h

// ---------- move ----------
let mv: { l: Layer; ox: number; oy: number; sx: number; sy: number; moved: boolean } | null = null
export function layerAt(x: number, y: number, deep = true): Layer | null {
  const d = app.doc
  for (let i = d.layers.length - 1; i >= 0; i--) {
    const l = d.layers[i]!; if (!l.visible || l.kind === 'adjust' || l.kind === 'group') continue
    const lx = Math.floor(x - l.x), ly = Math.floor(y - l.y); if (lx < 0 || ly < 0 || lx >= l.canvas.width || ly >= l.canvas.height) continue
    if (!deep) return l
    if (ctxOf(l.canvas).getImageData(lx, ly, 1, 1).data[3]! > 12) return l
  }
  return null
}
reg({ id: 'move', label: 'Move', key: 'V', group: 'Basic', icon: 'move', hint: 'Drag to move the layer. Arrow keys nudge.', opts: [C('auto', 'Auto-select layer', false)],
  down(p) { let l = app.doc.cur; if (opt('move', 'auto') || !l) { const h = layerAt(p.x, p.y); if (h) { l = h; app.doc.active = h.id; fire('layers') } } if (!l || l.kind === 'adjust' || l.kind === 'group') return; if (l.locked) { toast('This layer is locked.'); return } mv = { l, ox: l.x, oy: l.y, sx: p.x, sy: p.y, moved: false } },
  move(p) { if (!mv) return; mv.l.x = Math.round(mv.ox + p.x - mv.sx); mv.l.y = Math.round(mv.oy + p.y - mv.sy); if (app.snap) { const d = app.doc, w = mv.l.canvas.width, h = mv.l.canvas.height, tol = 6 / app.zoom, gv = [0, d.w / 2, d.w, ...app.guides.v], gh = [0, d.h / 2, d.h, ...app.guides.h]; const near = (pos: number, size: number, gs: number[]) => { for (const e of gs) for (const o of [0, size / 2, size]) if (Math.abs(pos + o - e) < tol) return Math.round(e - o); return pos }; mv.l.x = near(mv.l.x, w, gv); mv.l.y = near(mv.l.y, h, gh) } mv.moved = true; app.doc.touch(mv.l); invalidate() },
  up() { if (mv?.moved) commit('Move layer'); mv = null } })

// ---------- selection tools ----------
let drag: { x: number; y: number; x2: number; y2: number } | null = null, free: [number, number][] = [], poly: [number, number][] = [], polyHover: [number, number] | null = null
const normRect = (d: { x: number; y: number; x2: number; y2: number }, shift: boolean, alt: boolean) => { let x = d.x, y = d.y, w = d.x2 - d.x, h = d.y2 - d.y; if (shift) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m } if (alt) { x -= w; y -= h; w *= 2; h *= 2 } return { x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) } }
const rectTool = (id: string, label: string, key: string, icon: string, ell: boolean) => reg({ ns: 'marquee', id, label, key, group: 'Select', icon, hint: 'Drag. Shift adds, Alt subtracts.', opts: [MODE, R('feather', 'Feather', 0, 80, 0), S('style', 'Style', 'free', [['free', 'Free'], ['square', 'Square'], ['169', '16:9'], ['43', '4:3']])],
  down(p) { drag = { x: p.x, y: p.y, x2: p.x, y2: p.y } },
  move(p) { if (drag) { drag.x2 = p.x; drag.y2 = p.y; redraw() } },
  up(p) {
    if (!drag) return; drag.x2 = p.x; drag.y2 = p.y; const st = opt<string>(id, 'style'); const r = normRect(drag, p.shift && !app.doc.sel ? true : st === 'square', false); let { w, h } = r; if (st === '169') h = w * 9 / 16; if (st === '43') h = w * 3 / 4; drag = null
    if (w < 2 || h < 2) { if (app.doc.sel) setSel(null, 'Deselect'); return }
    const f = opt<number>(id, 'feather'), op = selOp(p); let s = combineSel(app.doc.sel, app.doc.w, app.doc.h, op, (g) => { g.beginPath(); ell ? g.ellipse(r.x + w / 2, r.y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2) : g.rect(r.x, r.y, w, h); g.fill() }); if (f) s = selFeather(s, f); setSel(s, ell ? 'Elliptical selection' : 'Rectangular selection')
  },
  overlay(g) { if (!drag) return; const r = normRect(drag, false, false), [sx, sy] = toScreen(r.x, r.y); g.strokeStyle = '#fff'; g.setLineDash([5, 4]); ell ? (g.beginPath(), g.ellipse(sx + r.w * app.zoom / 2, sy + r.h * app.zoom / 2, r.w * app.zoom / 2, r.h * app.zoom / 2, 0, 0, 7), g.stroke()) : g.strokeRect(sx, sy, r.w * app.zoom, r.h * app.zoom); g.strokeStyle = '#000'; g.lineDashOffset = 4; ell ? 0 : g.strokeRect(sx, sy, r.w * app.zoom, r.h * app.zoom) } })
rectTool('marquee', 'Rectangular Marquee', 'M', 'marquee', false); rectTool('ellipse', 'Elliptical Marquee', 'M', 'ellipse', true)
const drawPath = (g: CanvasRenderingContext2D, pts: [number, number][], close: boolean) => { g.save(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.setLineDash([6, 4]); g.beginPath(); pts.forEach(([x, y], i) => { const [sx, sy] = toScreen(x, y); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy) }); if (close) g.closePath(); g.stroke(); g.strokeStyle = '#000'; g.lineDashOffset = 5; g.stroke(); g.restore() }
function pathSel(pts: [number, number][], p: P, label: string) { if (pts.length < 3) return; const f = opt<number>('lasso', 'feather'); let s = combineSel(app.doc.sel, app.doc.w, app.doc.h, selOp(p), (g) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill() }); if (f) s = selFeather(s, f); setSel(s, label) }
reg({ id: 'lasso', label: 'Lasso', key: 'L', group: 'Select', icon: 'lasso', hint: 'Draw around what you want.', opts: [MODE, R('feather', 'Feather', 0, 80, 0)],
  down(p) { free = [[p.x, p.y]] }, move(p) { if (free.length) { free.push([p.x, p.y]); redraw() } }, up(p) { pathSel(free, p, 'Lasso selection'); free = [] }, overlay(g) { if (free.length) drawPath(g, free, true) } })
// Magnetic lasso: as you drag, the outline follows the strongest edge between the last point and the pointer (live-wire, Dijkstra on edge strength).
let mag: [number, number][] = [], magG: { g: Float32Array; w: number; h: number; k: number } | null = null
function magGrad() {
  const d = app.doc, k = Math.min(1, 2000 / Math.max(d.w, d.h)), r = d.render(k), w = r.width, h = r.height, im = ctxOf(r).getImageData(0, 0, w, h).data, L = new Float32Array(w * h), g = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) L[i] = 0.3 * im[i * 4]! + 0.59 * im[i * 4 + 1]! + 0.11 * im[i * 4 + 2]!
  let mx = 1; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, gx = L[i + 1]! - L[i - 1]!, gy = L[i + w]! - L[i - w]!, v = Math.hypot(gx, gy); g[i] = v; if (v > mx) mx = v }
  for (let i = 0; i < g.length; i++) g[i] = g[i]! / mx
  magG = { g, w, h, k }
}
const snapEdge = (x: number, y: number, G = magG!): [number, number] => { const { g, w, h, k } = G, cx = Math.round(x * k), cy = Math.round(y * k), R = Math.max(6, Math.round(14 * k)); let best = -1, bx = x, by = y; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const X = cx + dx, Y = cy + dy; if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue; const v = g[Y * w + X]! - Math.hypot(dx, dy) * 0.004; if (v > best) { best = v; bx = X / k; by = Y / k } } return best > 0.12 ? [bx, by] : [x, y] }
export function liveWire(ax: number, ay: number, bx: number, by: number, G = magG!): [number, number][] {
  ;[bx, by] = snapEdge(bx, by, G)
  const { g, w, h, k } = G, pad = 14, sx = Math.round(ax * k), sy = Math.round(ay * k), tx = Math.round(bx * k), ty = Math.round(by * k)
  const x0 = Math.max(0, Math.min(sx, tx) - pad), y0 = Math.max(0, Math.min(sy, ty) - pad), x1 = Math.min(w - 1, Math.max(sx, tx) + pad), y1 = Math.min(h - 1, Math.max(sy, ty) + pad), W = x1 - x0 + 1, H = y1 - y0 + 1
  if (sx < 0 || sy < 0 || tx < 0 || ty < 0 || sx >= w || tx >= w || sy >= h || ty >= h) return [[bx, by]]
  const dist = new Float32Array(W * H).fill(1e9), prev = new Int32Array(W * H).fill(-1), heap: [number, number][] = []
  const push = (c: number, i: number) => { heap.push([c, i]); let n = heap.length - 1; while (n > 0) { const p = (n - 1) >> 1; if (heap[p]![0] <= heap[n]![0]) break; [heap[p], heap[n]] = [heap[n]!, heap[p]!]; n = p } }
  const pop = () => { const top = heap[0]!, last = heap.pop()!; if (heap.length) { heap[0] = last; let n = 0; for (;;) { const l = 2 * n + 1, r = l + 1; let m = n; if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l; if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r; if (m === n) break; [heap[m], heap[n]] = [heap[n]!, heap[m]!]; n = m } } return top }
  const s0 = (sy - y0) * W + (sx - x0), t0 = (ty - y0) * W + (tx - x0); dist[s0] = 0; push(0, s0)
  while (heap.length) { const [c, i] = pop(); if (i === t0) break; if (c > dist[i]!) continue; const cx = i % W, cy = (i / W) | 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx, step = (dx && dy ? 1.414 : 1) * (0.06 + (1 - g[(ny + y0) * w + nx + x0]!)), nc = c + step; if (nc < dist[j]!) { dist[j] = nc; prev[j] = i; push(nc, j) } } }
  const path: [number, number][] = []; let i = t0; while (i >= 0 && i !== s0) { path.push([((i % W) + x0) / k, (((i / W) | 0) + y0) / k]); i = prev[i]! } return path.reverse()
}
reg({ ns: 'lasso', id: 'magnetic', label: 'Magnetic Lasso', key: 'L', group: 'Select', icon: 'lasso', hint: 'Drag slowly along an edge. The outline clings to it.', opts: [MODE, R('feather', 'Feather', 0, 80, 0)],
  down(p) { magGrad(); mag = [snapEdge(p.x, p.y)] }, move(p) { if (!mag.length) return; const l = mag[mag.length - 1]!; if (Math.hypot(p.x - l[0], p.y - l[1]) * app.zoom > 10) { mag.push(...liveWire(l[0], l[1], p.x, p.y)); redraw() } },
  up(p) { pathSel(mag, p, 'Magnetic lasso selection'); mag = []; magG = null }, cancel() { mag = []; redraw() }, overlay(g) { if (mag.length) drawPath(g, mag, true) } })
const finishPoly = (p: P) => { if (poly.length >= 3) pathSel(poly, p, 'Polygon selection'); poly = []; polyHover = null }
reg({ ns: 'lasso', id: 'poly', label: 'Polygon Lasso', key: 'L', group: 'Select', icon: 'poly', hint: 'Click corners. Double-tap or Enter to close.', opts: [MODE, R('feather', 'Feather', 0, 80, 0)],
  down(p) { if (p.dbl) return; if (poly.length > 2) { const [fx, fy] = toScreen(poly[0]![0], poly[0]![1]); if (Math.hypot(fx - p.sx, fy - p.sy) < 12) { finishPoly(p); return } } poly.push([p.x, p.y]); redraw() }, hover(p) { if (poly.length) { polyHover = [p.x, p.y]; redraw() } },
  up(p) { if (p.dbl) finishPoly(p) }, enter() { finishPoly({ x: 0, y: 0, sx: 0, sy: 0, pressure: 1, shift: false, alt: false, ctrl: false, touch: false }) }, cancel() { poly = []; redraw() }, deactivate() { poly = [] },
  overlay(g) { if (poly.length) drawPath(g, polyHover ? [...poly, polyHover] : poly, false) } })
/** Pixels of the whole picture (all layers) or only the active layer, for the wand and quick selection. */
function sampleSource(all: boolean): Cnv { const d = app.doc; if (all || !d.cur || d.cur.kind === 'group' || d.cur.kind === 'adjust') return d.render(1); const c = mk(d.w, d.h); ctxOf(c).drawImage(d.bitmap(d.cur).c, d.cur.x - d.bitmap(d.cur).pad, d.cur.y - d.bitmap(d.cur).pad); return c }
reg({ id: 'wand', label: 'Magic Wand', key: 'W', group: 'Select', icon: 'wand', hint: 'Click a colour to select it.', opts: [MODE, R('tol', 'Tolerance', 0, 160, 32), C('contig', 'Contiguous', true), C('all', 'All layers', true), R('feather', 'Feather', 0, 40, 0)],
  down(p) { if (!inside(p.x, p.y)) return; let s = wandSelect(sampleSource(opt('wand', 'all')), Math.floor(p.x), Math.floor(p.y), opt('wand', 'tol'), opt('wand', 'contig')); const f = opt<number>('wand', 'feather'), m = (p.shift ? 'add' : p.alt ? 'subtract' : opt<string>('wand', 'mode')) as SelOp
    s = combineSel(app.doc.sel, app.doc.w, app.doc.h, m, (g) => g.drawImage(s, 0, 0)); if (f) s = selFeather(s, f); setSel(s, 'Magic wand') } })
let qs: { src: Cnv; sel: Cnv } | null = null
reg({ id: 'quick', label: 'Quick Selection', key: 'W', group: 'Select', icon: 'quick', hint: 'Paint over the thing you want. It grows to similar colours.', opts: [R('size', 'Brush', 6, 200, 40), R('tol', 'Edge sensitivity', 4, 100, 28), C('subtract', 'Subtract', false)],
  down(p) { qs = { src: sampleSource(true), sel: app.doc.sel ? clone(app.doc.sel) : mk(app.doc.w, app.doc.h) }; this.move!(p) },
  move(p) {
    if (!qs || !inside(p.x, p.y)) return; const r = opt<number>('quick', 'size') / 2, x0 = Math.max(0, Math.floor(p.x - r)), y0 = Math.max(0, Math.floor(p.y - r)), w = Math.min(app.doc.w, Math.ceil(p.x + r)) - x0, h = Math.min(app.doc.h, Math.ceil(p.y + r)) - y0; if (w < 1 || h < 1) return
    const sub = mk(w, h); ctxOf(sub).drawImage(qs.src, -x0, -y0); const m = wandSelect(sub, Math.floor(p.x - x0), Math.floor(p.y - y0), opt('quick', 'tol'), true), g = ctxOf(qs.sel), sg = opt<boolean>('quick', 'subtract') || p.alt
    const clip = mk(w, h), cg = ctxOf(clip); cg.beginPath(); cg.arc(p.x - x0, p.y - y0, r, 0, 7); cg.fill(); cg.globalCompositeOperation = 'source-in'; cg.drawImage(m, 0, 0)
    g.globalCompositeOperation = sg ? 'destination-out' : 'source-over'; g.drawImage(clip, x0, y0); g.globalCompositeOperation = 'source-over'; app.doc.sel = qs.sel; redraw()
  },
  up() { if (qs) { qs = null; setSel(app.doc.sel, 'Quick selection') } } })
export function selectSubject() { const s = guessSubject(app.doc.render(1)); setSel(s, 'Select subject'); toast('Subject selected. Works best on a plain background. For hair and busy scenes, use MeeBG.') }

// ---------- eyedropper ----------
function sample(x: number, y: number, all: boolean): string | null {
  if (!inside(x, y)) return null; const d = app.doc, c = all ? d.render(1) : d.cur ? d.bitmap(d.cur).c : null; if (!c) return null; const px = all ? [x, y] : [x - d.cur!.x + d.bitmap(d.cur!).pad, y - d.cur!.y + d.bitmap(d.cur!).pad]
  if (px[0]! < 0 || px[1]! < 0 || px[0]! >= c.width || px[1]! >= c.height) return null; const v = ctxOf(c).getImageData(Math.floor(px[0]!), Math.floor(px[1]!), 1, 1).data; return '#' + [v[0]!, v[1]!, v[2]!].map((n) => n.toString(16).padStart(2, '0')).join('')
}
export const pick = (x: number, y: number, bg = false) => { const c = sample(x, y, opt('eyedropper', 'all')); if (!c) return; if (bg) app.bg = c; else app.fg = c; useColor(c); fire('color') }
reg({ id: 'eyedropper', label: 'Eyedropper', key: 'I', group: 'Basic', icon: 'eyedropper', hint: 'Tap a colour to pick it. Alt picks the background colour.', opts: [C('all', 'All layers', true)], down(p) { pick(p.x, p.y, p.alt) }, move(p) { pick(p.x, p.y, p.alt) } })
reg({ id: 'hand', label: 'Hand', key: 'H', group: 'Basic', icon: 'hand', hint: 'Drag to pan. Two fingers also pan and zoom.', opts: [] })
reg({ id: 'zoom', label: 'Zoom', key: 'Z', group: 'Basic', icon: 'zoom', hint: 'Click to zoom in, Alt-click to zoom out.', opts: [], down(p) { zoomAt(p.alt ? 0.6 : 1.7, p.sx, p.sy) } })

// ---------- brush family ----------
const BRUSH_OPTS: OptDef[] = [S('preset', 'Brush', 'soft', Object.entries(PRESETS).map(([k, v]) => [k, v.label] as [string, string])), R('size', 'Size', 1, 600, 40), R('hardness', 'Hardness', 0, 1, 0.5, 0.01), R('opacity', 'Opacity', 0.02, 1, 1, 0.01), R('flow', 'Flow', 0.02, 1, 1, 0.01), R('spacing', 'Spacing', 0.02, 1, 0.1, 0.01), R('roundness', 'Roundness', 0.1, 1, 1, 0.01), R('angle', 'Angle', -180, 180, 0), R('scatter', 'Scatter', 0, 3, 0, 0.05), R('jitter', 'Size jitter', 0, 1, 0, 0.05), R('smoothing', 'Smoothing', 0, 0.95, 0.25, 0.01), C('pressureSize', 'Pen pressure: size', true), C('pressureOpacity', 'Pen pressure: opacity', false), C('lockAlpha', 'Lock transparency', false)]
export function applyPreset(id: string) { const p = PRESETS[id]; if (!p) return; setOpt('brush', 'tipId', ''); for (const [k, v] of Object.entries(p)) if (k !== 'label') setOpt('brush', k, v) }
let stroke: Stroke | null = null, sm: [number, number] | null = null
const brushOpts = (erase: boolean, hard?: number): BrushOpts => ({ size: opt('brush', 'size'), hardness: hard ?? opt('brush', 'hardness'), opacity: opt('brush', 'opacity'), flow: opt('brush', 'flow'), spacing: opt('brush', 'spacing'), roundness: opt('brush', 'roundness'), angle: opt('brush', 'angle'), scatter: opt('brush', 'scatter'), jitter: opt('brush', 'jitter'), tipId: opt('brush', 'tipId') || undefined, pressureSize: opt('brush', 'pressureSize'), pressureOpacity: opt('brush', 'pressureOpacity'), color: app.fg, erase, lockAlpha: opt('brush', 'lockAlpha'), smoothing: opt('brush', 'smoothing'), noise: opt('brush', 'noise') ?? 0 })
const pr = (p: P) => (p.touch || p.pressure === 0.5 ? 1 : p.pressure || 1)
const paintTool = (id: string, label: string, key: string, icon: string, erase: boolean, hard?: number) => reg({ ns: 'brush', id, label, key, group: 'Paint', icon, hint: erase ? 'Drag to erase.' : 'Drag to paint. [ and ] change size.', opts: BRUSH_OPTS,
  down(p) { const t = target(); if (!t) return; if (p.alt && id === 'brush') { pick(p.x, p.y); return } stroke = new Stroke(t, brushOpts(erase, hard), app.doc.sel); sm = [p.x, p.y]; stroke.to(p.x, p.y, pr(p)); stroke.flush(); app.doc.touch(t.l); invalidate() },
  move(p) { if (!stroke) return; const k = stroke.o.smoothing; sm = [sm![0] + (p.x - sm![0]) * (1 - k), sm![1] + (p.y - sm![1]) * (1 - k)]; stroke.to(sm[0], sm[1], pr(p)); stroke.flush(); app.doc.touch(stroke.t.l); invalidate() },
  up(p) { if (!stroke) return; stroke.to(p.x, p.y, pr(p)); stroke.flush(); app.doc.touch(stroke.t.l); useColor(app.fg); stroke = null; commit(label + ' stroke') },
  cursor: 'brush' })
paintTool('brush', 'Brush', 'B', 'brush', false); paintTool('pencil', 'Pencil', 'N', 'pencil', false, 1); paintTool('eraser', 'Eraser', 'E', 'eraser', true)

// ---------- retouch ----------
const RT_OPTS: OptDef[] = [R('size', 'Size', 4, 500, 60), R('hardness', 'Hardness', 0, 1, 0.4, 0.01), R('strength', 'Strength', 0.02, 1, 0.5, 0.01), R('spacing', 'Spacing', 0.05, 1, 0.15, 0.01)]
let rt: Retouch | null = null, cloneSrc: [number, number] | null = null, cloneOff: [number, number] | null = null, firstDown: [number, number] | null = null
const rtOpts = (id = app.tool): RetouchOpts => ({ size: opt(id, 'size'), hardness: opt(id, 'hardness'), strength: opt(id, 'strength'), spacing: opt(id, 'spacing'), range: opt(id, 'range') ?? 'mid', sponge: opt(id, 'sponge') ?? 'saturate', liq: opt('liquify', 'mode') ?? 'push', srcX: 0, srcY: 0 })
const retouch = (id: RetouchKind, label: string, key: string, icon: string, extra: OptDef[] = [], hint = 'Drag over the area.') => reg({ ns: id === 'liquify' ? 'retouch' : 'retouch', id, label, key, group: 'Retouch', icon, hint, opts: [...extra, ...RT_OPTS],
  down(p) {
    if ((id === 'clone' || id === 'heal') && p.alt) { cloneSrc = [p.x, p.y]; cloneOff = null; toast('Source set. Now paint where you want the copy.'); redraw(); return }
    if ((id === 'clone' || id === 'heal') && !cloneSrc) { toast('Alt-click (or long-press the Source button) to pick what to copy from first.'); return }
    const t = target(); if (!t || t.mask) return; if (id === 'clone' || id === 'heal') { if (!cloneOff) cloneOff = [cloneSrc![0] - p.x, cloneSrc![1] - p.y]; firstDown = [p.x, p.y] }
    rt = new Retouch(t, id, rtOpts(id), app.doc.sel, cloneOff); rt.to(p.x, p.y); app.doc.touch(t.l); invalidate()
  },
  move(p) { if (!rt) return; rt.to(p.x, p.y); app.doc.touch(rt.t.l); invalidate() },
  up() { if (!rt) return; rt = null; commit(label) }, overlay(g) { if ((id === 'clone' || id === 'heal') && cloneSrc) { const [sx, sy] = toScreen(cloneSrc[0], cloneSrc[1]); g.strokeStyle = '#22c55e'; g.lineWidth = 2; g.beginPath(); g.arc(sx, sy, 10, 0, 7); g.moveTo(sx - 14, sy); g.lineTo(sx + 14, sy); g.moveTo(sx, sy - 14); g.lineTo(sx, sy + 14); g.stroke() } } })
void firstDown
retouch('blur', 'Blur', 'R', 'blur'); retouch('sharpen', 'Sharpen', 'R', 'sharpen'); retouch('smudge', 'Smudge', 'R', 'smudge')
retouch('dodge', 'Dodge (lighten)', 'O', 'dodge', [S('range', 'Range', 'mid', [['shadows', 'Shadows'], ['mid', 'Midtones'], ['highlights', 'Highlights']])]); retouch('burn', 'Burn (darken)', 'O', 'burn', [S('range', 'Range', 'mid', [['shadows', 'Shadows'], ['mid', 'Midtones'], ['highlights', 'Highlights']])])
retouch('sponge', 'Sponge', 'O', 'sponge', [S('sponge', 'Mode', 'saturate', [['saturate', 'Saturate'], ['desaturate', 'Desaturate']])])
retouch('clone', 'Clone Stamp', 'S', 'clone', [], 'Alt-click to pick a source, then paint.'); retouch('heal', 'Healing Brush', 'J', 'heal', [], 'Alt-click a clean spot, then paint over the blemish. Texture is copied, colour is matched.')
retouch('spot', 'Spot Heal', 'J', 'spot', [], 'Paint over a blemish. The source is found for you.')
retouch('liquify', 'Liquify', 'Q', 'liquify', [S('mode', 'Mode', 'push', [['push', 'Push'], ['bloat', 'Bloat'], ['pucker', 'Pucker'], ['twirl', 'Twirl']])], 'Drag to push pixels. Switch mode to bloat, pucker or twirl.')
app.tools.get('liquify')!.ns = 'liquify'; app.tools.get('liquify')!.opts = [S('mode', 'Mode', 'push', [['push', 'Push'], ['bloat', 'Bloat'], ['pucker', 'Pucker'], ['twirl', 'Twirl']]), ...RT_OPTS]
export const setCloneSource = (x: number, y: number) => { cloneSrc = [x, y]; cloneOff = null }

// ---------- red eye ----------
// Patch: draw round the flaw, then drag the outline over clean texture. The flaw is replaced with that texture, matched to the old brightness.
let patch: [number, number][] = [], patchPh: '' | 'draw' | 'drag' = '', patchStart: [number, number] = [0, 0], patchOff: [number, number] = [0, 0]
const inPoly = (pt: [number, number][], x: number, y: number) => { let c = false; for (let i = 0, j = pt.length - 1; i < pt.length; j = i++) { const [xi, yi] = pt[i]!, [xj, yj] = pt[j]!; if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c } return c }
export function applyPatch(poly: [number, number][], dx: number, dy: number): boolean {
  const t = target(false); if (!t || t.mask) return false; const c = t.c, W = c.width, H = c.height, ox = t.l.x, oy = t.l.y
  const pts = poly.map(([x, y]) => [x - ox, y - oy] as [number, number]), xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1])
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), x1 = Math.min(W, Math.ceil(Math.max(...xs))), y1 = Math.min(H, Math.ceil(Math.max(...ys))), w = x1 - x0, h = y1 - y0
  if (w < 2 || h < 2) return false
  const g = ctxOf(c), dst = g.getImageData(x0, y0, w, h), sx = Math.max(0, Math.min(W - w, Math.round(x0 + dx))), sy = Math.max(0, Math.min(H - h, Math.round(y0 + dy))), src = g.getImageData(sx, sy, w, h)
  const m = mk(w, h), mg = ctxOf(m); mg.fillStyle = '#fff'; mg.beginPath(); pts.forEach(([x, y], i) => i ? mg.lineTo(x - x0, y - y0) : mg.moveTo(x - x0, y - y0)); mg.closePath(); mg.fill()
  const fm = mk(w, h), fg = ctxOf(fm); fg.filter = 'blur(' + Math.max(1, Math.min(w, h) / 14) + 'px)'; fg.drawImage(m, 0, 0); const mask = fg.getImageData(0, 0, w, h).data
  let ad = [0, 0, 0], as = [0, 0, 0], n = 0
  for (let i = 0; i < w * h; i++) if (mask[i * 4 + 3]! > 8 && mask[i * 4 + 3]! < 140) { for (let k = 0; k < 3; k++) { ad[k]! += dst.data[i * 4 + k]!; as[k]! += src.data[i * 4 + k]! } n++ }
  const dl = n ? ad.map((v, k) => (v - as[k]!) / n) : [0, 0, 0]
  for (let i = 0; i < w * h; i++) { const a = mask[i * 4 + 3]! / 255; if (a <= 0) continue; for (let k = 0; k < 3; k++) { const v = src.data[i * 4 + k]! + dl[k]! * 0.9; dst.data[i * 4 + k] = dst.data[i * 4 + k]! * (1 - a) + Math.max(0, Math.min(255, v)) * a } dst.data[i * 4 + 3] = Math.max(dst.data[i * 4 + 3]!, src.data[i * 4 + 3]! * a) }
  g.putImageData(dst, x0, y0); app.doc.touch(t.l); return true
}
reg({ id: 'patch', label: 'Patch', key: 'J', group: 'Retouch', icon: 'heal', hint: 'Draw round the flaw. Then drag the outline onto clean texture.', opts: [],
  down(p) { const nearP = patch.length > 2 && (inPoly(patch, p.x, p.y) || patch.some(([x, y]) => Math.hypot(x - p.x, y - p.y) < 30 / app.zoom)); if (nearP) { patchPh = 'drag'; patchStart = [p.x, p.y]; patchOff = [0, 0] } else { patchPh = 'draw'; patch = [[p.x, p.y]] } },
  move(p) { if (patchPh === 'draw') patch.push([p.x, p.y]); else if (patchPh === 'drag') patchOff = [p.x - patchStart[0], p.y - patchStart[1]]; redraw() },
  up() { if (patchPh === 'draw') { if (patch.length < 3) patch = []; else toast('Now drag the outline onto clean texture. Esc to start over.') } else if (patchPh === 'drag') { if (Math.hypot(patchOff[0], patchOff[1]) > 2 && applyPatch(patch, patchOff[0], patchOff[1])) { commit('Patch'); patch = [] } patchOff = [0, 0] } patchPh = ''; redraw(); invalidate() },
  cancel() { patch = []; redraw() }, deactivate() { patch = [] },
  overlay(g) { if (patch.length) { drawPath(g, patch.map(([x, y]) => [x + patchOff[0], y + patchOff[1]] as [number, number]), true); if (patchOff[0] || patchOff[1]) { g.setLineDash([5, 4]); drawPath(g, patch, true); g.setLineDash([]) } } } })
reg({ id: 'redeye', label: 'Red Eye', key: 'Y', group: 'Retouch', icon: 'redeye', hint: 'Drag a box around the red eye.', opts: [],
  down(p) { drag = { x: p.x, y: p.y, x2: p.x, y2: p.y } }, move(p) { if (drag) { drag.x2 = p.x; drag.y2 = p.y; redraw() } },
  up() { if (!drag) return; const r = normRect(drag, false, false); drag = null; const t = target(); if (!t || t.mask) return; const x = Math.round(r.x - t.l.x), y = Math.round(r.y - t.l.y), w = Math.max(4, Math.round(r.w)), h = Math.max(4, Math.round(r.h)); redEye(t.c, Math.max(0, x), Math.max(0, y), Math.min(w, t.c.width - Math.max(0, x)), Math.min(h, t.c.height - Math.max(0, y))); app.doc.touch(t.l); commit('Red eye') },
  overlay(g) { if (drag) { const r = normRect(drag, false, false), [sx, sy] = toScreen(r.x, r.y); g.strokeStyle = '#ef4444'; g.strokeRect(sx, sy, r.w * app.zoom, r.h * app.zoom) } } })

// ---------- gradient and bucket ----------
export const GRADS: Record<string, [number, string][] | 'fgbg' | 'fgclear'> = { fgbg: 'fgbg', fgclear: 'fgclear', sunset: [[0, '#ff512f'], [0.5, '#dd2476'], [1, '#4a00e0']], ocean: [[0, '#00c6ff'], [1, '#0072ff']], aurora: [[0, '#00ff87'], [0.5, '#60efff'], [1, '#7b2ff7']], candy: [[0, '#ff9a9e'], [1, '#a18cd1']], fire: [[0, '#f12711'], [1, '#f5af19']], rainbow: [[0, '#ff0000'], [0.17, '#ffff00'], [0.33, '#00ff00'], [0.5, '#00ffff'], [0.67, '#0000ff'], [0.83, '#ff00ff'], [1, '#ff0000']], mint: [[0, '#11998e'], [1, '#38ef7d']], night: [[0, '#0f2027'], [0.5, '#203a43'], [1, '#2c5364']] }
export const gradStops = (name: string): [number, string][] => { const g = GRADS[name]; if (g === 'fgbg' || !g) return [[0, app.fg], [1, app.bg]]; if (g === 'fgclear') { const [r, gg, b] = hex2rgb(app.fg); return [[0, app.fg], [1, `rgba(${r},${gg},${b},0)`]] } return g }
let gr: { a: [number, number]; b: [number, number] } | null = null
reg({ id: 'gradient', label: 'Gradient', key: 'G', group: 'Paint', icon: 'gradient', hint: 'Drag to set the direction.', opts: [S('kind', 'Type', 'linear', [['linear', 'Linear'], ['radial', 'Radial'], ['angular', 'Angular'], ['reflected', 'Reflected'], ['diamond', 'Diamond']]), S('grad', 'Colours', 'fgbg', [['fgbg', 'Foreground to background'], ['fgclear', 'Foreground to clear'], ...Object.keys(GRADS).slice(2).map((k) => [k, k[0]!.toUpperCase() + k.slice(1)] as [string, string])]), R('opacity', 'Opacity', 0.05, 1, 1, 0.01), C('reverse', 'Reverse', false)],
  down(p) { gr = { a: [p.x, p.y], b: [p.x, p.y] } }, move(p) { if (gr) { gr.b = [p.x, p.y]; redraw() } },
  up(p) { if (!gr) return; gr.b = [p.x, p.y]; const t = target(); if (!t) { gr = null; return }
    const d = app.doc, tmp = mk(t.c.width, t.c.height), g = ctxOf(tmp); let stops = gradStops(opt('gradient', 'grad')); if (opt('gradient', 'reverse')) stops = stops.map(([o, c]) => [1 - o, c] as [number, number | string] as [number, string]).sort((x, y) => x[0] - y[0])
    drawGradient(g, tmp.width, tmp.height, opt<GradKind>('gradient', 'kind'), [gr.a[0] - t.l.x, gr.a[1] - t.l.y], [gr.b[0] - t.l.x, gr.b[1] - t.l.y], stops)
    if (d.sel) { g.globalCompositeOperation = 'destination-in'; g.drawImage(d.sel, -t.l.x, -t.l.y) } const cg = ctxOf(t.c); cg.save(); cg.globalAlpha = opt('gradient', 'opacity'); cg.globalCompositeOperation = t.mask ? 'source-over' : 'source-over'; cg.drawImage(tmp, 0, 0); cg.restore(); d.touch(t.l); gr = null; commit('Gradient') },
  overlay(g) { if (!gr) return; const [ax, ay] = toScreen(gr.a[0], gr.a[1]), [bx, by] = toScreen(gr.b[0], gr.b[1]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(ax, ay, 4, 0, 7); g.arc(bx, by, 4, 0, 7); g.fill() } })
reg({ id: 'bucket', label: 'Paint Bucket', key: 'K', group: 'Paint', icon: 'bucket', hint: 'Click to fill similar pixels with the foreground colour.', opts: [R('tol', 'Tolerance', 0, 160, 32), C('contig', 'Contiguous', true)],
  down(p) { const t = target(); if (!t) return; const x = Math.floor(p.x - t.l.x), y = Math.floor(p.y - t.l.y); if (x < 0 || y < 0 || x >= t.c.width || y >= t.c.height) return; floodFill(t.c, x, y, t.mask ? (app.fg === '#ffffff' ? '#ffffff' : '#000000') : app.fg, opt('bucket', 'tol'), app.doc.sel ? shiftSel(t.l) : null, opt('bucket', 'contig')); app.doc.touch(t.l); commit('Bucket fill') } })
function shiftSel(l: Layer): Cnv { const o = mk(l.canvas.width, l.canvas.height); ctxOf(o).drawImage(app.doc.sel!, -l.x, -l.y); return o }

// ---------- text ----------
reg({ id: 'text', label: 'Text', key: 'T', group: 'Type', icon: 'text', hint: 'Tap to add text, then type right on the picture. Style it in Properties.', opts: [],
  down(p) { const hit = layerAt(p.x, p.y, false); if (hit?.kind === 'text' && hit.text) { app.doc.active = hit.id; fire('layers'); fire('props-focus'); return } const l = app.doc.addText({ color: app.fg === '#ffffff' || app.fg === '#111111' ? app.fg : app.fg, size: Math.round(app.doc.w / 12), text: 'Your text' }, Math.round(p.x), Math.round(p.y)); l.x = Math.round(p.x); l.y = Math.round(p.y - l.canvas.height / 2); commit('Add text'); fire('layers'); fire('props-focus') } })
// ---------- shapes ----------
export const SHAPES: [ShapeSpec['kind'], string][] = [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['triangle', 'Triangle'], ['polygon', 'Polygon'], ['star', 'Star'], ['line', 'Line'], ['arrow', 'Arrow'], ['heart', 'Heart'], ['bubble', 'Speech bubble'], ['ring', 'Ring'], ['cross', 'Cross'], ['diamond', 'Diamond']]
let shp: { x: number; y: number; x2: number; y2: number } | null = null
reg({ id: 'shape', label: 'Shapes', key: 'U', group: 'Type', icon: 'shape', hint: 'Drag to draw a shape. Shift keeps it square.', opts: [S('kind', 'Shape', 'rect', SHAPES), C('stroke', 'Outline', false), R('radius', 'Corner radius', 0, 200, 0), R('sides', 'Sides / points', 3, 20, 5)],
  down(p) { shp = { x: p.x, y: p.y, x2: p.x, y2: p.y } }, move(p) { if (shp) { shp.x2 = p.x; shp.y2 = p.y; redraw() } },
  up(p) { if (!shp) return; shp.x2 = p.x; shp.y2 = p.y; const r = normRect(shp, p.shift, false); shp = null; const k = opt<ShapeSpec['kind']>('shape', 'kind'); if (r.w < 4 && r.h < 4) { r.w = 300; r.h = k === 'line' ? 10 : 300 } if (k === 'line') r.h = Math.max(r.h, 6)
    const l = app.doc.addShape({ kind: k, w: Math.max(4, Math.round(r.w)), h: Math.max(4, Math.round(r.h)), fill: app.fg, strokeW: opt('shape', 'stroke') ? 8 : 0, stroke: app.bg, radius: opt('shape', 'radius'), sides: opt('shape', 'sides'), noFill: false }, 0, 0); l.x = Math.round(r.x - 2); l.y = Math.round(r.y - 2); app.doc.touch(l); commit('Add shape'); fire('layers') },
  overlay(g) { if (!shp) return; const r = normRect(shp, false, false), [sx, sy] = toScreen(r.x, r.y); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.strokeRect(sx, sy, r.w * app.zoom, r.h * app.zoom) } })
// ---------- pen ----------
let pen: [number, number][] = [], penH: ([number, number] | null)[] = [], penDrag = false
const PEN_P = { x: 0, y: 0, sx: 0, sy: 0, pressure: 1, shift: false, alt: false, ctrl: false, touch: false }
/** Turn anchors with optional out-handles (the in-handle mirrors it) into a dense polyline. */
function flattenPen(): [number, number][] { const out: [number, number][] = []; const n = pen.length; for (let i = 0; i < n - 1; i++) { const a = pen[i]!, b = pen[i + 1]!, ha = penH[i], hb = penH[i + 1]; if (!ha && !hb) { out.push(a); continue } const c1: [number, number] = ha ? [ha[0], ha[1]] : a, c2: [number, number] = hb ? [2 * b[0] - hb[0], 2 * b[1] - hb[1]] : b; for (let t = 0; t < 1; t += 1 / 24) { const u = 1 - t; out.push([u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0], u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]]) } } out.push(pen[n - 1]!); return out }
function finishPen() { if (pen.length < 2) { pen = []; penH = []; redraw(); return }
  const curved = penH.some(Boolean); if (curved) pen = flattenPen(); penH = []
  if (opt<boolean>('pen', 'sel')) { const pts = pen.slice(); pen = []; pathSel(pts, PEN_P as P, 'Path to selection'); return } const xs = pen.map((q) => q[0]), ys = pen.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(4, Math.max(...xs) - x0), h = Math.max(4, Math.max(...ys) - y0), smooth = !curved && opt<boolean>('pen', 'smooth'), closed = opt<boolean>('pen', 'closed')
  let pts = pen.map(([x, y]) => [x - x0, y - y0] as [number, number]); if (smooth && pts.length > 2) { const o: [number, number][] = []; for (let i = 0; i < pts.length - 1; i++) { const a = pts[Math.max(0, i - 1)]!, b = pts[i]!, c = pts[i + 1]!, d = pts[Math.min(pts.length - 1, i + 2)]!; for (let t = 0; t < 1; t += 0.1) { const t2 = t * t, t3 = t2 * t; o.push([0.5 * (2 * b[0] + (-a[0] + c[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 + (-a[0] + 3 * b[0] - 3 * c[0] + d[0]) * t3), 0.5 * (2 * b[1] + (-a[1] + c[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 + (-a[1] + 3 * b[1] - 3 * c[1] + d[1]) * t3)]) } } o.push(pts[pts.length - 1]!); pts = o }
  const l = app.doc.addShape({ kind: 'path', w, h, points: pts, closed, fill: app.fg, stroke: app.fg, strokeW: closed ? 0 : opt('pen', 'width'), noFill: !closed }, 0, 0); l.name = 'Path'; l.x = Math.round(x0 - 2); l.y = Math.round(y0 - 2); app.doc.touch(l); pen = []; commit('Pen path'); fire('layers') }
reg({ id: 'pen', label: 'Pen', key: 'P', group: 'Type', icon: 'pen', hint: 'Click points. Double-tap or Enter to finish.', opts: [C('smooth', 'Curve through points', true), C('closed', 'Closed filled shape', false), C('sel', 'Make a selection instead', false), R('width', 'Line width', 1, 80, 8)],
  down(p) { if (p.dbl) return; if (pen.length > 2) { const [fx, fy] = toScreen(pen[0]![0], pen[0]![1]); if (Math.hypot(fx - p.sx, fy - p.sy) < 12) { if (opt<boolean>('pen', 'sel') || opt<boolean>('pen', 'closed')) { finishPen(); return } } } pen.push([p.x, p.y]); penH.push(null); penDrag = true; redraw() },
  move(p) { if (!penDrag || !pen.length) return; const a = pen[pen.length - 1]!; if (Math.hypot(p.x - a[0], p.y - a[1]) > 4 / app.zoom) { penH[penH.length - 1] = [p.x, p.y]; redraw() } }, up(p) { penDrag = false; if (p.dbl) finishPen() }, enter() { finishPen() }, cancel() { pen = []; penH = []; redraw() }, deactivate() { pen = []; penH = [] },
  overlay(g) { if (pen.length) { g.strokeStyle = app.fg; g.lineWidth = 2; g.beginPath(); flattenPen().forEach(([x, y], i) => { const [sx, sy] = toScreen(x, y); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy) }); g.stroke(); g.strokeStyle = '#38bdf8'; g.lineWidth = 1; pen.forEach(([x, y], i) => { const h = penH[i]; if (!h) return; const [sx, sy] = toScreen(x, y), [hx, hy] = toScreen(h[0], h[1]), [mx, my] = toScreen(2 * x - h[0], 2 * y - h[1]); g.beginPath(); g.moveTo(mx, my); g.lineTo(hx, hy); g.stroke(); g.fillStyle = '#38bdf8'; for (const [qx, qy] of [[hx, hy], [mx, my]]) { g.beginPath(); g.arc(qx!, qy!, 3, 0, 7); g.fill() } void sx; void sy }); g.strokeStyle = app.fg; g.fillStyle = '#fff'; for (const [x, y] of pen) { const [sx, sy] = toScreen(x, y); g.beginPath(); g.arc(sx, sy, 4, 0, 7); g.fill(); g.stroke() } } } })

// Perspective: drag the four corners. Enter applies, Esc cancels. Uses the same mesh warp as the Perspective dialog.
const pw = { l: null as Layer | null, src: null as Cnv | null, q: [] as [number, number][], k: 1, i: -1 }
function pwBegin() {
  const d = app.doc, l = d.cur; if (!l || l.kind === 'adjust' || l.kind === 'group') { toast('Pick a picture, text or shape layer first.'); return false }
  if (l.smart) { toast('Smart Object: use Layer > Rasterize layer first, or Free Transform to keep it lossless.'); return false }
  d.rasterize(l); const c = d.own(l), k = Math.min(1, 900 / Math.max(c.width, c.height)); pw.l = l; pw.k = k; pw.src = k < 1 ? (() => { const t = mk(Math.round(c.width * k), Math.round(c.height * k)); ctxOf(t).drawImage(c, 0, 0, t.width, t.height); return t })() : clone(c)
  pw.q = [[l.x, l.y], [l.x + c.width, l.y], [l.x + c.width, l.y + c.height], [l.x, l.y + c.height]]; return true
}
function pwPreview() { const l = pw.l!, q = pw.q.map(([x, y]) => [(x - l.x) * pw.k, (y - l.y) * pw.k] as [number, number]), r = warpQuad(pw.src!, q); app.override = { id: l.id, canvas: r.canvas, x: l.x + r.dx / pw.k, y: l.y + r.dy / pw.k, w: r.canvas.width / pw.k, h: r.canvas.height / pw.k }; invalidate() }
function pwApply() {
  const l = pw.l; if (!l) return; const c = app.doc.own(l), q = pw.q.map(([x, y]) => [x - l.x, y - l.y] as [number, number]), r = warpQuad(c, q)
  app.override = undefined; l.canvas = r.canvas; l.x += r.dx; l.y += r.dy; if (l.mask) l.mask = null; app.doc.touch(l); pw.l = null; commit('Perspective'); app.tool = 'move'; fire('tool')
}
reg({ id: 'perspective', label: 'Perspective', key: 'E', group: 'Basic', icon: 'persp', hint: 'Drag a corner. Enter applies, Esc cancels.', opts: [],
  activate() { if (!pwBegin()) app.tool = 'move' }, deactivate() { if (pw.l) { app.override = undefined; pw.l = null; invalidate() } },
  down(p) { pw.i = -1; const tol = 20 / app.zoom * (p.touch ? 1.8 : 1); pw.q.forEach(([x, y], i) => { if (Math.hypot(x - p.x, y - p.y) < tol) pw.i = i }) },
  move(p) { if (pw.i < 0 || !pw.l) return; pw.q[pw.i] = [p.x, p.y]; pwPreview(); redraw() }, up() { pw.i = -1 },
  enter() { pwApply() }, cancel() { app.override = undefined; pw.l = null; app.tool = 'move'; fire('tool'); invalidate() },
  overlay(g) { if (!pw.l) return; const pts = pw.q.map(([x, y]) => toScreen(x, y)); g.strokeStyle = '#38bdf8'; g.lineWidth = 1.5; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x!, y!) : g.moveTo(x!, y!)); g.closePath(); g.stroke(); g.fillStyle = '#fff'; for (const [x, y] of pts) { g.beginPath(); g.arc(x!, y!, 6, 0, 7); g.fill(); g.stroke() } } })

// ---------- crop ----------
export const crop = { r: null as { x: number; y: number; w: number; h: number } | null, mode: '' as string, start: null as any }
const ASPECTS: [string, string][] = [['free', 'Free'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:4', '3:4'], ['4:3', '4:3'], ['16:9', '16:9'], ['9:16', '9:16'], ['3:2', '3:2'], ['2:3', '2:3'], ['orig', 'Original']]
const aspect = () => { const a = opt<string>('crop', 'aspect'); if (a === 'free') return 0; if (a === 'orig') return app.doc.w / app.doc.h; const [x, y] = a.split(':').map(Number); return x! / y! }
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
const hpos = (r: { x: number; y: number; w: number; h: number }, h: string): [number, number] => [r.x + (h.includes('w') ? 0 : h.includes('e') ? r.w : r.w / 2), r.y + (h.includes('n') ? 0 : h.includes('s') ? r.h : r.h / 2)]
reg({ id: 'crop', label: 'Crop', key: 'C', group: 'Basic', icon: 'crop', hint: 'Drag the box, then press Enter or tap the tick.', opts: [S('aspect', 'Ratio', 'free', ASPECTS), R('angle', 'Straighten', -45, 45, 0, 0.1), C('thirds', 'Grid', true)],
  activate() { crop.r = { x: 0, y: 0, w: app.doc.w, h: app.doc.h }; redraw() }, deactivate() { crop.r = null },
  down(p) { const r = crop.r; if (!r) return; const tol = 16 / app.zoom; crop.mode = ''; for (const h of HANDLES) { const [hx, hy] = hpos(r, h); if (Math.hypot(hx - p.x, hy - p.y) < tol * (p.touch ? 1.8 : 1)) crop.mode = h } if (!crop.mode) { const whole = r.x === 0 && r.y === 0 && r.w === app.doc.w && r.h === app.doc.h; if (!whole && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) crop.mode = 'move'; else { crop.mode = 'new'; crop.r = { x: p.x, y: p.y, w: 1, h: 1 } } } crop.start = { x: p.x, y: p.y, r: { ...crop.r! } } },
  move(p) {
    const r = crop.r, s = crop.start; if (!r || !s || !crop.mode) return; const dx = p.x - s.x, dy = p.y - s.y, o = s.r as typeof r, ar = aspect(), m = crop.mode
    if (m === 'move') { r.x = o.x + dx; r.y = o.y + dy } else if (m === 'new') { r.x = Math.min(s.x, p.x); r.y = Math.min(s.y, p.y); r.w = Math.abs(p.x - s.x); r.h = ar ? r.w / ar : Math.abs(p.y - s.y); if (ar && p.y < s.y) r.y = s.y - r.h }
    else { let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h; if (m.includes('w')) x0 += dx; if (m.includes('e')) x1 += dx; if (m.includes('n')) y0 += dy; if (m.includes('s')) y1 += dy; r.x = Math.min(x0, x1); r.y = Math.min(y0, y1); r.w = Math.abs(x1 - x0); r.h = Math.abs(y1 - y0); if (ar) { if (m === 'n' || m === 's') r.w = r.h * ar; else r.h = r.w / ar } }
    { const D = app.doc, x0 = Math.max(0, r.x), y0 = Math.max(0, r.y), x1 = Math.min(D.w, r.x + r.w), y1 = Math.min(D.h, r.y + r.h); if (m === 'move') { r.x = Math.max(0, Math.min(D.w - r.w, r.x)); r.y = Math.max(0, Math.min(D.h - r.h, r.y)) } else { r.x = x0; r.y = y0; r.w = Math.max(1, x1 - x0); r.h = Math.max(1, y1 - y0) } }
    redraw()
  }, up() { if (crop.r && crop.r.w < 4) crop.r = { x: 0, y: 0, w: app.doc.w, h: app.doc.h }; crop.mode = '' },
  enter() { applyCrop() }, cancel() { crop.r = null; app.tool = 'move'; fire('tool'); redraw() },
  overlay(g) {
    const r = crop.r; if (!r) return; const [sx, sy] = toScreen(r.x, r.y), w = r.w * app.zoom, h = r.h * app.zoom, [dx, dy] = toScreen(0, 0)
    g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.rect(dx, dy, app.doc.w * app.zoom, app.doc.h * app.zoom); g.rect(sx, sy, w, h); g.fill('evenodd')
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(sx, sy, w, h)
    if (opt('crop', 'thirds')) { g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.55)'; g.beginPath(); for (let i = 1; i < 3; i++) { g.moveTo(sx + w * i / 3, sy); g.lineTo(sx + w * i / 3, sy + h); g.moveTo(sx, sy + h * i / 3); g.lineTo(sx + w, sy + h * i / 3) } g.stroke() }
    g.fillStyle = '#fff'; for (const hh of HANDLES) { const [hx, hy] = hpos({ x: sx, y: sy, w, h }, hh); g.fillRect(hx - 5, hy - 5, 10, 10) }
    g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(sx + 4, sy + 4, 78, 18); g.fillStyle = '#fff'; g.font = '11px sans-serif'; g.fillText(`${Math.round(r.w)} × ${Math.round(r.h)}`, sx + 8, sy + 17)
  } })
export function applyCrop() {
  const r = crop.r, d = app.doc; if (!r) return; const ang = opt<number>('crop', 'angle')
  if (ang) { const cx = d.w / 2, cy = d.h / 2, a = ang * Math.PI / 180; for (const l of d.layers) { if (l.kind === 'adjust' || l.kind === 'group') continue; const lc = l.x + l.canvas.width / 2 - cx, lcy = l.y + l.canvas.height / 2 - cy, nx = cx + lc * Math.cos(a) - lcy * Math.sin(a), ny = cy + lc * Math.sin(a) + lcy * Math.cos(a); const b = bake(d.own(l), { sx: 1, sy: 1, rot: ang, skx: 0, sky: 0, flipX: false, flipY: false }); l.canvas = b.canvas; l.x = Math.round(nx - b.canvas.width / 2); l.y = Math.round(ny - b.canvas.height / 2); d.rasterize(l); if (l.mask) l.mask = null; d.touch(l) } setOpt('crop', 'angle', 0) }
  const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y)), w = Math.max(1, Math.min(d.w - x, Math.round(r.w))), h = Math.max(1, Math.min(d.h - y, Math.round(r.h)))
  d.resize(w, h, -x, -y); crop.r = { x: 0, y: 0, w, h }; commit('Crop'); fire('size'); import('./app').then((m) => m.fit())
}
// ---------- free transform ----------
export const xf = { on: false, t: { sx: 1, sy: 1, rot: 0, skx: 0, sky: 0, flipX: false, flipY: false } as Affine, layer: null as Layer | null, proxy: null as Cnv | null, scale: 1, mode: '', start: null as any, cx: 0, cy: 0, bw: 0, bh: 0 }
export function beginTransform() {
  const l = app.doc.cur; if (!l || l.kind === 'adjust' || l.kind === 'group') { toast('Pick a picture, text or shape layer to transform.'); return false }
  if (l.locked) { toast('This layer is locked.'); return false }
  const base = l.smart?.src ?? l.canvas; xf.layer = l; xf.t = l.smart ? { ...l.smart.t } : { sx: 1, sy: 1, rot: 0, skx: 0, sky: 0, flipX: false, flipY: false }; xf.bw = base.width; xf.bh = base.height; xf.cx = l.x + l.canvas.width / 2; xf.cy = l.y + l.canvas.height / 2
  const k = Math.min(1, 1000 / Math.max(base.width, base.height)); xf.scale = k; xf.proxy = k < 1 ? (() => { const c = mk(base.width * k, base.height * k); ctxOf(c).drawImage(base, 0, 0, c.width, c.height); return c })() : base; xf.on = true; return true
}
function xfPreview() {
  const l = xf.layer!, b = bake(xf.proxy!, xf.t), w = b.canvas.width / xf.scale, h = b.canvas.height / xf.scale
  app.override = { id: l.id, canvas: b.canvas, x: xf.cx - w / 2, y: xf.cy - h / 2, w, h }; invalidate()
}
export function setXf(patch: Partial<Affine> & { cx?: number; cy?: number }) { if (!xf.on) return; Object.assign(xf.t, patch); if (patch.cx !== undefined) xf.cx = patch.cx; if (patch.cy !== undefined) xf.cy = patch.cy; xfPreview(); fire('xf') }
export function applyTransform() {
  if (!xf.on || !xf.layer) return; const l = xf.layer, d = app.doc; if (!l.smart) d.rasterize(l); const b = bake(l.smart ? l.smart.src : d.own(l), xf.t); if (l.smart) l.smart.t = { ...xf.t }; l.canvas = b.canvas; l.x = Math.round(xf.cx - b.canvas.width / 2); l.y = Math.round(xf.cy - b.canvas.height / 2); if (l.mask) l.mask = null; d.touch(l); xf.on = false; xf.layer = null; app.override = undefined; commit('Transform'); fire('layers')
}
export function cancelTransform() { xf.on = false; xf.layer = null; app.override = undefined; invalidate(); redraw() }
const xfCorners = () => { const t = xf.t, a = t.rot * Math.PI / 180, hw = xf.bw * t.sx / 2, hh = xf.bh * t.sy / 2, tx = Math.tan(t.skx * Math.PI / 180), ty = Math.tan(t.sky * Math.PI / 180); return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => { const sx = x! + tx * y!, sy = y! + ty * x!; return [xf.cx + sx * Math.cos(a) - sy * Math.sin(a), xf.cy + sx * Math.sin(a) + sy * Math.cos(a)] as [number, number] }) }
reg({ id: 'transform', label: 'Free Transform', key: 'T', group: 'Basic', icon: 'transform', hint: 'Drag corners to scale, outside to rotate. Enter applies.', opts: [C('ratio', 'Keep proportions', true)],
  activate() { if (!beginTransform()) app.tool = 'move' }, deactivate() { if (xf.on) applyTransform() },
  down(p) {
    if (!xf.on) return; const c = xfCorners(), tol = 18 / app.zoom * (p.touch ? 1.8 : 1); xf.mode = ''
    c.forEach((q, i) => { if (Math.hypot(q[0] - p.x, q[1] - p.y) < tol) xf.mode = 'c' + i }); if (!xf.mode) { const t = xf.t, a = -t.rot * Math.PI / 180, dx = p.x - xf.cx, dy = p.y - xf.cy, lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a); xf.mode = Math.abs(lx) <= xf.bw * t.sx / 2 && Math.abs(ly) <= xf.bh * t.sy / 2 ? 'move' : 'rot' }
    xf.start = { x: p.x, y: p.y, t: { ...xf.t }, cx: xf.cx, cy: xf.cy, ang: Math.atan2(p.y - xf.cy, p.x - xf.cx) }
  },
  move(p) {
    if (!xf.on || !xf.mode) return; const s = xf.start
    if (xf.mode === 'move') { xf.cx = s.cx + p.x - s.x; xf.cy = s.cy + p.y - s.y } else if (xf.mode === 'rot') { let r = s.t.rot + (Math.atan2(p.y - xf.cy, p.x - xf.cx) - s.ang) * 180 / Math.PI; if (p.shift) r = Math.round(r / 15) * 15; xf.t.rot = r }
    else { const a = -xf.t.rot * Math.PI / 180, dx = p.x - xf.cx, dy = p.y - xf.cy, lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a); let sx = Math.abs(lx) * 2 / xf.bw, sy = Math.abs(ly) * 2 / xf.bh; if (opt('transform', 'ratio') !== p.shift) { const k = Math.max(sx, sy); sx = sy = k } xf.t.sx = Math.max(0.01, sx); xf.t.sy = Math.max(0.01, sy) }
    xfPreview(); fire('xf')
  },
  enter() { applyTransform(); app.tool = 'move'; fire('tool') }, cancel() { cancelTransform(); app.tool = 'move'; fire('tool') },
  overlay(g) { if (!xf.on) return; const c = xfCorners().map(([x, y]) => toScreen(x, y)); g.strokeStyle = '#38bdf8'; g.lineWidth = 1.5; g.beginPath(); c.forEach(([x, y], i) => i ? g.lineTo(x!, y!) : g.moveTo(x!, y!)); g.closePath(); g.stroke(); g.fillStyle = '#fff'; for (const [x, y] of c) { g.fillRect(x! - 6, y! - 6, 12, 12); g.strokeRect(x! - 6, y! - 6, 12, 12) } } })
void defaultText; void selFeather

/** Add an imported .abr tip to the brush list. */
export function addBrushTip(id: string, label: string, alpha: Cnv, spacing: number, size: number) {
  TIPS.set(id, alpha); PRESETS[id] = { label, size, hardness: 1, spacing, tipId: id } as never
  const sel = BRUSH_OPTS.find((o) => o.key === 'preset'); sel?.options?.push([id, label])
}
