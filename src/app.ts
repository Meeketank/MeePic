// Shared editor state: the open document, the view (zoom and pan), colours, tool options, and redraw scheduling.
import { Doc, type Override } from './doc'
import { mk, ctxOf, type Cnv } from './raster'

export interface OptDef { key: string; label: string; type: 'range' | 'check' | 'color' | 'select' | 'text'; min?: number; max?: number; step?: number; def: any; options?: [string, string][] }
export interface P { x: number; y: number; sx: number; sy: number; pressure: number; shift: boolean; alt: boolean; ctrl: boolean; touch: boolean; dbl?: boolean }
export interface Tool { ns?: string; id: string; label: string; key?: string; group: string; icon: string; opts: OptDef[]; cursor?: string; down?(p: P): void; move?(p: P): void; up?(p: P): void; hover?(p: P): void; overlay?(g: CanvasRenderingContext2D): void; activate?(): void; deactivate?(): void; enter?(): void; cancel?(): void; hint?: string }

export const app = {
  doc: null as unknown as Doc, tool: 'move', fg: '#111111', bg: '#ffffff', zoom: 1, px: 0, py: 0, vw: 0, vh: 0, dpr: 1,
  opts: {} as Record<string, Record<string, any>>, editMask: false, override: undefined as Override | undefined, grid: false, guides: { v: [] as number[], h: [] as number[] }, snap: true, ants: 0, hover: null as { x: number; y: number } | null,
  tools: new Map<string, Tool>(), swatches: [] as string[], recentColors: [] as string[], listeners: new Set<(what: string) => void>(),
}
export const on = (f: (what: string) => void) => { app.listeners.add(f); return () => app.listeners.delete(f) }
export const fire = (what: string) => { for (const f of app.listeners) f(what) }
export const opt = <T = any>(tool: string, key: string): T => { const t = app.tools.get(tool); const v = app.opts[t?.ns ?? tool]?.[key]; return (v !== undefined ? v : t?.opts.find((o) => o.key === key)?.def) as T }
export const setOpt = (tool: string, key: string, v: any) => { (app.opts[app.tools.get(tool)?.ns ?? tool] ??= {})[key] = v; try { localStorage.setItem('meepic-opts', JSON.stringify(app.opts)) } catch { /* private mode */ } fire('opts') }
try { app.opts = JSON.parse(localStorage.getItem('meepic-opts') ?? '{}') } catch { /* fresh */ }
try { app.swatches = JSON.parse(localStorage.getItem('meepic-swatches') ?? '[]') } catch { /* fresh */ }
if (!app.swatches.length) app.swatches = ['#000000', '#ffffff', '#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#2563eb', '#7c3aed', '#ec4899', '#78350f', '#94a3b8']
export function useColor(c: string) { app.recentColors = [c, ...app.recentColors.filter((x) => x !== c)].slice(0, 10) }

let renderDirty = true, comp: Cnv | null = null, compScale = 0, raf = 0
export const invalidate = () => { renderDirty = true; schedule() }
export function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint() }) }
export const redraw = schedule
let canvas: HTMLCanvasElement | null = null, g: CanvasRenderingContext2D | null = null
export function attachCanvas(c: HTMLCanvasElement) { canvas = c; g = c.getContext('2d')!; resizeView() }
export function resizeView() {
  if (!canvas) return; const r = canvas.parentElement!.getBoundingClientRect(); app.dpr = Math.min(2, window.devicePixelRatio || 1)
  app.vw = Math.max(1, r.width); app.vh = Math.max(1, r.height); canvas.width = Math.round(app.vw * app.dpr); canvas.height = Math.round(app.vh * app.dpr); canvas.style.width = app.vw + 'px'; canvas.style.height = app.vh + 'px'; schedule()
}
export function setDoc(d: Doc) {
  app.doc?.invalidate(); app.doc = d; d.on(() => { invalidate(); fire('doc') }); comp = null; fit(); fire('doc'); fire('doc:new'); invalidate()
}
export function fit(margin = 24) {
  const d = app.doc; if (!d) return; const z = Math.min((app.vw - margin * 2) / d.w, (app.vh - margin * 2) / d.h); app.zoom = Math.max(0.02, Math.min(z, 1)); center(); schedule(); fire('view')
}
export function center() { const d = app.doc; app.px = (app.vw - d.w * app.zoom) / 2; app.py = (app.vh - d.h * app.zoom) / 2 }
export function zoomAt(f: number, sx = app.vw / 2, sy = app.vh / 2) {
  const nz = Math.max(0.02, Math.min(32, app.zoom * f)), k = nz / app.zoom; app.px = sx - (sx - app.px) * k; app.py = sy - (sy - app.py) * k; app.zoom = nz; schedule(); fire('view')
}
export const toDoc = (sx: number, sy: number): [number, number] => [(sx - app.px) / app.zoom, (sy - app.py) / app.zoom]
export const toScreen = (x: number, y: number): [number, number] => [x * app.zoom + app.px, y * app.zoom + app.py]
export const tool = () => app.tools.get(app.tool)!

/** Snap a screen zoom to a render scale tier so panning and small zooms do not re-composite. */
const tier = (z: number) => { const t = z * app.dpr; if (t >= 1) return 1; const tiers = [0.75, 0.5, 0.35, 0.25, 0.18, 0.125, 0.09, 0.0625, 0.04]; return tiers.find((v) => v <= t * 1.05) ?? 0.03 }
export function composite(): Cnv { const s = tier(app.zoom); if (renderDirty || !comp || s !== compScale) { comp = app.doc.render(s, app.override); compScale = s; renderDirty = false } return comp }
const checker = (() => { const c = mk(16, 16), x = ctxOf(c); x.fillStyle = '#c9ced8'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#eef0f5'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); return c })()
const checkerDark = (() => { const c = mk(16, 16), x = ctxOf(c); x.fillStyle = '#2b3350'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#353e60'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); return c })()
let antsCanvas: Cnv | null = null, antsPat: CanvasPattern | null = null
function paint() {
  if (!g || !canvas || !app.doc) return; const d = app.doc, z = app.zoom, dpr = app.dpr
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const x = Math.round(app.px), y = Math.round(app.py), w = d.w * z, h = d.h * z
  g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 18; g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.restore()
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  const dark = document.documentElement.dataset.theme === 'dark'; g.fillStyle = g.createPattern(dark ? checkerDark : checker, 'repeat')!; g.fillRect(x, y, w, h)
  const c = composite(); g.imageSmoothingEnabled = z < 1 || z * dpr < 1.001 ? true : false; g.imageSmoothingQuality = 'high'; g.drawImage(c, x, y, w, h)
  g.restore()
  for (const b of d.layers) if (b.board && b.visible) { const B = b.board, bx = x + B.x * z, by = y + B.y * z; g.save(); g.strokeStyle = '#a855f7'; g.lineWidth = 1.5; g.strokeRect(bx + .5, by + .5, B.w * z, B.h * z); g.fillStyle = '#a855f7'; g.font = '600 12px system-ui,sans-serif'; g.fillText(b.name, bx, by - 6); g.restore() }
  if (app.guides.v.length || app.guides.h.length) { g.save(); g.strokeStyle = '#06b6d4'; g.lineWidth = 1; g.beginPath(); for (const gx of app.guides.v) { const sx = Math.round(x + gx * z) + .5; g.moveTo(sx, y); g.lineTo(sx, y + h) } for (const gy of app.guides.h) { const sy = Math.round(y + gy * z) + .5; g.moveTo(x, sy); g.lineTo(x + w, sy) } g.stroke(); g.restore() }
  if (app.grid) { const step = 50; g.save(); g.strokeStyle = 'rgba(120,130,160,.45)'; g.lineWidth = 1; g.beginPath(); for (let gx = 0; gx <= d.w; gx += step) { const sx = Math.round(x + gx * z) + .5; g.moveTo(sx, y); g.lineTo(sx, y + h) } for (let gy = 0; gy <= d.h; gy += step) { const sy = Math.round(y + gy * z) + .5; g.moveTo(x, sy); g.lineTo(x + w, sy) } g.stroke(); g.restore() }
  if (d.sel) drawAnts(g, d.sel, x, y, w, h)
  g.save(); tool()?.overlay?.(g); g.restore()
  const t = tool(), ns = t?.ns ?? t?.id
  if (app.hover && (ns === 'brush' || ns === 'retouch' || ns === 'liquify') && t.id !== 'spot') { const r = Math.max(2, opt<number>(t.id, 'size') * z / 2); g.save(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(0,0,0,.7)'; g.beginPath(); g.arc(app.hover.x, app.hover.y, r + 1, 0, 7); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.arc(app.hover.x, app.hover.y, r, 0, 7); g.stroke(); g.restore() }
}
function drawAnts(g: CanvasRenderingContext2D, sel: Cnv, x: number, y: number, w: number, h: number) {
  const W = Math.ceil(app.vw * app.dpr), H = Math.ceil(app.vh * app.dpr); if (!antsCanvas || antsCanvas.width !== W || antsCanvas.height !== H) antsCanvas = mk(W, H)
  const a = ctxOf(antsCanvas), t = mk(W, H), tg = ctxOf(t), k = app.dpr, o = Math.max(1, Math.round(k))
  tg.imageSmoothingEnabled = true; tg.drawImage(sel, x * k, y * k, w * k, h * k)
  a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'source-over'; a.clearRect(0, 0, W, H)
  for (const [dx, dy] of [[o, 0], [-o, 0], [0, o], [0, -o]]) a.drawImage(t, dx!, dy!)
  a.globalCompositeOperation = 'destination-out'; a.drawImage(t, 0, 0)
  a.globalCompositeOperation = 'source-in'
  if (!antsPat) { const p = mk(10, 10), pg = ctxOf(p); pg.fillStyle = '#fff'; pg.fillRect(0, 0, 10, 10); pg.fillStyle = '#000'; pg.beginPath(); pg.moveTo(0, 5); pg.lineTo(5, 0); pg.lineTo(10, 0); pg.lineTo(0, 10); pg.closePath(); pg.moveTo(10, 5); pg.lineTo(5, 10); pg.lineTo(10, 10); pg.closePath(); pg.fill(); antsPat = a.createPattern(p, 'repeat') }
  a.save(); a.translate(app.ants % 10, 0); a.fillStyle = antsPat!; a.fillRect(-10, 0, W + 10, H); a.restore()
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(antsCanvas, 0, 0); g.restore()
}
setInterval(() => { if (app.doc?.sel && document.visibilityState === 'visible') { app.ants = (app.ants + 2) % 20; schedule() } }, 120)

/** Make the current doc history entry and refresh panels. */
export function commit(label: string) { app.doc.invalidate(); app.doc.commit(label); app.override = undefined; invalidate(); fire('commit') }
export function toast(msg: string, ms = 2600) { fire('toast:' + msg + '|' + ms) }
