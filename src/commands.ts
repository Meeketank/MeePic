// Every menu command. The menus, the command palette and the keyboard shortcuts all read this one list.
import { app, commit, toast, invalidate, fit, zoomAt, fire, setDoc, opt } from './app'
import { Doc, BLENDS, type Layer } from './doc'
import { mk, ctxOf, clone, imgData, combineSel, selFeather, selGrow, selInvert, selSmooth, selBounds, newStyle, STYLE_DEFS, wandSelect, hex2rgb, defaultText, type Cnv, type LayerStyle } from './raster'
import { applyAdjust, applyFilter, scaleParams, ADJUSTMENTS, FILTERS, parseCube, type Params, type Px } from './pixels'
import { resample, trimTransparent, inpaint, warpQuad } from './ops'
import { target, selectSubject, beginTransform, setXf, applyTransform, applyCrop, GRADS, gradStops } from './tools'
import { dialog, busy, nextFrame, pickFiles, confirmBox, download, type Field, h, sheet } from './ui-kit'
import { openAny, docFromImage, encode, EXT, pngBlob, type ExportOpts, writeMeePic } from './formats'

export interface Cmd { id: string; label: string; menu: string; keys?: string; run: () => void | Promise<void>; hint?: string; when?: () => boolean }
export const cmds: Cmd[] = []
const add = (menu: string, id: string, label: string, run: Cmd['run'], keys?: string) => cmds.push({ id, menu, label, run, keys })
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const K = (k: string) => (isMac ? k.replace('Ctrl', '⌘').replace('Alt', '⌥').replace('Shift', '⇧') : k)
const doc = () => app.doc

// ---------- applying pixel operations ----------
export interface Scaler { scale: number }
/** Run a pixel function on a layer's canvas, restricted to the selection. */
export async function runOnLayer(label: string, fn: (px: Px) => void) {
  const t = target(); if (!t || t.mask) { if (t?.mask) toast('Switch off mask editing first.'); return }
  busy(true, label + '…'); await nextFrame()
  try {
    const c = t.c, g = ctxOf(c), im = g.getImageData(0, 0, c.width, c.height), orig = doc().sel ? new Uint8ClampedArray(im.data) : null; fn(im)
    if (orig) { const s = ctxOf(doc().sel!).getImageData(0, 0, doc().w, doc().h).data, W = doc().w, H = doc().h; for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const X = x + t.l.x, Y = y + t.l.y, a = X >= 0 && Y >= 0 && X < W && Y < H ? s[(Y * W + X) * 4 + 3]! / 255 : 0, i = (y * c.width + x) * 4; if (a < 1) for (let q = 0; q < 4; q++) im.data[i + q] = orig[i + q]! + (im.data[i + q]! - orig[i + q]!) * a } }
    g.putImageData(im, 0, 0); doc().touch(t.l); commit(label)
  } finally { busy(false) }
}
function previewOn(layer: Layer, fn: (px: Px) => void) {
  const c = layer.canvas, k = Math.min(1, 700 / Math.max(c.width, c.height)), pc = mk(c.width * k, c.height * k); ctxOf(pc).drawImage(c, 0, 0, pc.width, pc.height)
  const im = ctxOf(pc).getImageData(0, 0, pc.width, pc.height), orig = doc().sel ? new Uint8ClampedArray(im.data) : null; fn(im)
  if (orig) { const sc = mk(pc.width, pc.height); ctxOf(sc).drawImage(doc().sel!, -layer.x * k, -layer.y * k, doc().w * k, doc().h * k); const s = ctxOf(sc).getImageData(0, 0, sc.width, sc.height).data; for (let i = 0; i < im.data.length; i += 4) { const a = s[i + 3]! / 255; for (let q = 0; q < 4; q++) im.data[i + q] = orig[i + q]! + (im.data[i + q]! - orig[i + q]!) * a } }
  ctxOf(pc).putImageData(im, 0, 0); app.override = { id: layer.id, canvas: pc, x: layer.x, y: layer.y, w: c.width, h: c.height }; invalidate()
  return k
}
function fieldsFor(def: Record<string, any>, ranges: Record<string, [number, number, number]> | undefined, label: (k: string) => string = (k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())): Field[] {
  return Object.entries(def).filter(([k]) => k !== 'seed' && k !== 'table' && k !== 'size' || (ranges && k in ranges)).map(([k, v]) => {
    if (ranges?.[k]) return { key: k, label: label(k), type: 'range', min: ranges[k]![0], max: ranges[k]![1], step: ranges[k]![2], def: v } as Field
    if (typeof v === 'boolean') return { key: k, label: label(k), type: 'check', def: v } as Field
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) return { key: k, label: label(k), type: 'color', def: v } as Field
    if (k === 'range') return { key: k, label: 'Range', type: 'select', def: v, options: [['reds', 'Reds'], ['yellows', 'Yellows'], ['greens', 'Greens'], ['cyans', 'Cyans'], ['blues', 'Blues'], ['magentas', 'Magentas']] } as Field
    return { key: k, label: label(k), type: typeof v === 'number' ? 'number' : 'text', def: v } as Field
  }).filter((f) => f.type !== 'text' || f.key !== 'name')
}
// previewOn needs radius scaling by the preview ratio, so wrap it
const _preview = previewOn
function previewScaled(layer: Layer, fn: (px: Px, k: number) => void) { const c = layer.canvas, k = Math.min(1, 700 / Math.max(c.width, c.height)); return _preview(layer, (px) => fn(px, k)) }
export function filterDialog2(type: string) {
  const def = FILTERS[type]!, t = target(); if (!t || t.mask) return; const layer = t.l
  dialog({ title: def.label, fields: [...fieldsFor(def.def, def.ranges), { key: 'n', label: 'The preview is a smaller copy. The full picture is processed when you press Apply.', type: 'note' }], vals: structuredClone(def.def), ok: 'Apply',
    onChange: (v) => { previewScaled(layer, (px, k) => applyFilter(px, type, scaleParams(v, k))) }, onOk: async (v) => { app.override = undefined; await runOnLayer(def.label, (px) => applyFilter(px, type, v)); record({ k: 'filter', type, params: structuredClone(v) }) }, onCancel: () => { app.override = undefined; invalidate() } })
}
export function adjustDialog(type: string) {
  const def = ADJUSTMENTS[type]!, t = target(); if (!t || t.mask) return; const layer = t.l
  if (!Object.keys(def.def).length) { void runOnLayer(def.label, (px) => applyAdjust(px, type, {})); record({ k: 'adjust', type, params: {} }); return }
  if (type === 'curves' || type === 'lut') { addAdjustLayer(type); return }
  dialog({ title: def.label, fields: fieldsFor(def.def, def.ranges), vals: structuredClone(def.def), ok: 'Apply to layer', onChange: (v) => { previewScaled(layer, (px, k) => applyAdjust(px, type, type === 'clarity' || type === 'shadowsHighlights' ? scaleParams(v, k) : v)) }, onOk: async (v) => { app.override = undefined; await runOnLayer(def.label, (px) => applyAdjust(px, type, v)); record({ k: 'adjust', type, params: structuredClone(v) }) }, onCancel: () => { app.override = undefined; invalidate() } })
}
export function addAdjustLayer(type: string, params?: Params) {
  const def = ADJUSTMENTS[type]!; const l = doc().addAdjust(type, params ?? def.def, def.label); l.x = 0; l.y = 0; commit('Add ' + def.label); fire('layers'); fire('props-focus'); return l
}
export async function importCube(): Promise<void> {
  const [f] = await pickFiles('.cube,.CUBE'); if (!f) return; const p = parseCube(await f.text()); if (!p) { toast('That file is not a valid .cube colour lookup.'); return }
  const l = addAdjustLayer('lut', { name: f.name, size: p.size, table: p.table, amount: 100 }); l.name = f.name.replace(/\.cube$/i, '')
}
// ---------- action recorder ----------
export type Step = { k: 'adjust' | 'filter'; type: string; params: Params } | { k: 'cmd'; id: string }
export const rec = { on: false, steps: [] as Step[] }
function record(s: Step) { if (rec.on) { rec.steps.push(s); fire('rec') } }
export async function runStep(s: Step) {
  if (s.k === 'cmd') { await cmds.find((c) => c.id === s.id)?.run(); return }
  const sel = doc().sel; void sel
  await runOnLayer(s.k === 'adjust' ? ADJUSTMENTS[s.type]!.label : FILTERS[s.type]!.label, (px) => (s.k === 'adjust' ? applyAdjust(px, s.type, s.params) : applyFilter(px, s.type, s.params)))
}
export const savedActions = (): { name: string; steps: Step[] }[] => { try { return JSON.parse(localStorage.getItem('meepic-actions') ?? '[]') } catch { return [] } }
export const saveActions = (a: { name: string; steps: Step[] }[]) => localStorage.setItem('meepic-actions', JSON.stringify(a))

// ---------- File ----------
export const SIZES: [string, number, number][] = [['Instagram post 1080 × 1080', 1080, 1080], ['Instagram portrait 1080 × 1350', 1080, 1350], ['Instagram story / Reel 1080 × 1920', 1080, 1920], ['YouTube thumbnail 1280 × 720', 1280, 720], ['Facebook cover 1640 × 624', 1640, 624], ['X / Twitter header 1500 × 500', 1500, 500], ['LinkedIn banner 1584 × 396', 1584, 396], ['WhatsApp profile 640 × 640', 640, 640], ['Passport photo 35 × 45 mm at 600 dpi (827 × 1063)', 827, 1063], ['A4 at 150 dpi (1240 × 1754)', 1240, 1754], ['HD wallpaper 1920 × 1080', 1920, 1080], ['4K wallpaper 3840 × 2160', 3840, 2160], ['Phone wallpaper 1170 × 2532', 1170, 2532], ['App icon 1024 × 1024', 1024, 1024], ['Pinterest pin 1000 × 1500', 1000, 1500], ['Facebook post 1200 × 630', 1200, 630], ['YouTube channel art 2560 × 1440', 2560, 1440], ['A3 at 150 dpi (1754 × 2480)', 1754, 2480], ['A5 at 150 dpi (874 × 1240)', 874, 1240], ['US Letter at 150 dpi (1275 × 1650)', 1275, 1650], ['Business card 1050 × 600', 1050, 600], ['Poster 18 × 24 in at 100 dpi (1800 × 2400)', 1800, 2400], ['Square 2000 × 2000', 2000, 2000]]
export function newDialog() {
  dialog({ title: 'New picture', fields: [{ key: 'preset', label: 'Size', type: 'select', def: 'custom', options: [['custom', 'Custom'], ...SIZES.map(([n], i) => [String(i), n] as [string, string])] }, { key: 'w', label: 'Width (px)', type: 'number', def: 1920, min: 1, max: 12000 }, { key: 'h', label: 'Height (px)', type: 'number', def: 1080, min: 1, max: 12000 }, { key: 'swap', label: 'Swap width and height', type: 'check', def: false }, { key: 'bg', label: 'Background', type: 'select', def: 'white', options: [['white', 'White'], ['transparent', 'Transparent'], ['color', 'Foreground colour'], ['black', 'Black']] }], ok: 'Create',
    onChange: (v) => { if (v.preset !== 'custom' && SIZES[+v.preset]) { v.w = SIZES[+v.preset]![1]; v.h = SIZES[+v.preset]![2] } }, onOk: (v) => { const a = Math.min(12000, Math.max(1, v.w | 0)), b = Math.min(12000, Math.max(1, v.h | 0)); newDoc(v.swap ? b : a, v.swap ? a : b, v.bg) } })
}
export function newDoc(w: number, h: number, bg: string) { const d = new Doc(w, h); d.name = 'Untitled'; const c = mk(w, h); if (bg !== 'transparent') { const g = ctxOf(c); g.fillStyle = bg === 'white' ? '#fff' : bg === 'black' ? '#000' : app.fg; g.fillRect(0, 0, w, h) } d.addRaster(bg === 'transparent' ? 'Layer 1' : 'Background', c); d.commit('New'); d.dirty = false; setDoc(d); fire('opened') }
export async function openFiles(files: File[]) {
  for (const f of files) {
    try { busy(true, 'Opening ' + f.name); await nextFrame(); const r = await openAny(f); if (r.doc) { setDoc(r.doc); if (r.note) toast(r.note, 5000) } else if (r.image) { if (files.length === 1 || !app.doc) { const d = docFromImage(r.image, f.name.replace(/\.[^.]+$/, '')); setDoc(d) } else placeImage(r.image, f.name) } fire('opened') } catch (e) { toast((e as Error).message, 6000) } finally { busy(false) }
  }
}
export function placeImage(c: Cnv, name = 'Image') { const d = doc(); const k = Math.min(1, d.w / c.width, d.h / c.height); const cv = k < 1 ? resample(c, c.width * k, c.height * k) : c; const l = d.addRaster(name.replace(/\.[^.]+$/, ''), cv, Math.round((d.w - cv.width) / 2), Math.round((d.h - cv.height) / 2)); void l; commit('Place image'); fire('layers') }
export async function placeFiles() { const fs = await pickFiles('image/*,.svg,.heic,.psd', true); for (const f of fs) { try { const r = await openAny(f); const c = r.image ?? r.doc?.render(1); if (c) placeImage(c, f.name) } catch (e) { toast((e as Error).message, 5000) } } }
export async function pasteFromClipboard(asNewDoc: boolean) {
  try { const items = await navigator.clipboard.read(); for (const it of items) { const type = it.types.find((t) => t.startsWith('image/')); if (type) { const b = await it.getType(type), c = (await openAny(new File([b], 'Pasted.png', { type }))).image!; if (asNewDoc || !app.doc) setDoc(docFromImage(c, 'Pasted')); else placeImage(c, 'Pasted'); fire('opened'); return } } toast('There is no picture on the clipboard.') } catch { toast('Allow clipboard access, or press Ctrl+V while the editor is focused.') }
}
export function setNameFromFile(n: string) { doc().name = n }
export function exportDialog(onSave?: (blob: Blob, name: string, o: ExportOpts) => void | Promise<void>) {
  const d = doc(), v = { format: 'png', quality: 0.9, scale: 1, bg: 'transparent', name: d.name } as Record<string, any>
  const info = h('div', { class: 'xinfo' }, 'Working out file size…'), prev = h('canvas', { class: 'xprev', width: 240, height: 160 })
  let timer: any, seq = 0
  const opts = (): ExportOpts => ({ format: v.format, quality: v.quality, scale: v.scale, bg: v.bg === 'transparent' ? null : v.bg === 'white' ? '#ffffff' : v.bg === 'black' ? '#000000' : app.fg })
  const upd = () => { clearTimeout(timer); timer = setTimeout(async () => { const my = ++seq; const o = opts(); try { const w = Math.round(d.w * o.scale), hh = Math.round(d.h * o.scale); const b = await encode(d, o); if (my !== seq) return; const sz = b.size > 1048576 ? (b.size / 1048576).toFixed(2) + ' MB' : Math.round(b.size / 1024) + ' KB'; info.textContent = `${w} × ${hh} px, about ${sz}`; const pc = prev.getContext('2d')!; pc.clearRect(0, 0, 240, 160); const src = d.render(Math.min(1, 240 / d.w, 160 / d.h)); pc.fillStyle = '#c9ced8'; pc.fillRect(0, 0, 240, 160); const kx = (240 - src.width) / 2, ky = (160 - src.height) / 2; if (o.bg) { pc.fillStyle = o.bg; pc.fillRect(kx, ky, src.width, src.height) } pc.drawImage(src, kx, ky) } catch (e) { info.textContent = (e as Error).message } }, 250) }
  dialog({ title: 'Export', vals: v, ok: onSave ? 'Save' : 'Download', extra: h('div', { class: 'xwrap' }, prev, info),
    fields: [{ key: 'name', label: 'File name', type: 'text', def: d.name }, { key: 'format', label: 'Format', type: 'select', def: 'png', options: [['png', 'PNG (lossless, transparency)'], ['jpeg', 'JPEG (small photos)'], ['webp', 'WebP (small, transparency)'], ['pdf', 'PDF (one page)'], ['svg', 'SVG (picture inside)'], ['ico', 'ICO (icon, many sizes)'], ['bmp', 'BMP'], ['psd', 'PSD (pixel layers; adjustments are baked in, groups flattened)'], ['meepic', 'MeePic project (layers, editable)']] },
      { key: 'quality', label: 'Quality (JPEG, WebP, PDF)', type: 'range', min: 0.1, max: 1, step: 0.01, def: 0.9 }, { key: 'scale', label: 'Scale', type: 'range', min: 0.1, max: 4, step: 0.05, def: 1 }, { key: 'bg', label: 'Background (JPEG needs one)', type: 'select', def: 'transparent', options: [['transparent', 'Transparent'], ['white', 'White'], ['black', 'Black'], ['fg', 'Foreground colour']] }],
    onChange: upd, onOk: async () => { const o = opts(); if (o.format === 'jpeg' && !o.bg) o.bg = '#ffffff'; busy(true, 'Saving…'); await nextFrame(); try { const b = await encode(d, o), name = (v.name || 'picture') + '.' + EXT[o.format]; if (onSave) await onSave(b, name, o); else download(b, name); toast('Saved ' + name) } finally { busy(false) } } })
}
export async function quickExport(format: ExportOpts['format']) { const o: ExportOpts = { format, quality: 0.92, scale: 1, bg: format === 'jpeg' ? '#ffffff' : null }; busy(true, 'Saving…'); await nextFrame(); try { download(await encode(doc(), o), doc().name + '.' + EXT[format]) } finally { busy(false) } }
export async function saveProject() { const b = await writeMeePic(doc()); download(b, doc().name + '.meepic'); doc().dirty = false; toast('Project saved. It keeps every layer.') }
export async function shareImage() { const b = await pngBlob(doc().render(1)); const f = new File([b], doc().name + '.png', { type: 'image/png' }); if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: doc().name }).catch(() => undefined); else { download(b, doc().name + '.png'); toast('Sharing is not available here, so the file was downloaded.') } }

// ---------- Edit ----------
let clip: { c: Cnv; x: number; y: number } | null = null
function selOrAll(): { c: Cnv; x: number; y: number } | null {
  const t = target(); if (!t || t.mask) return null; const d = doc(), l = t.l, b = d.sel ? selBounds(d.sel) : { x: 0, y: 0, w: d.w, h: d.h }; if (!b) return null
  const o = mk(b.w, b.h), g = ctxOf(o); g.drawImage(l.canvas, l.x - b.x, l.y - b.y); if (d.sel) { g.globalCompositeOperation = 'destination-in'; g.drawImage(d.sel, -b.x, -b.y) } return { c: o, x: b.x, y: b.y }
}
function clearSel() { const t = target(); if (!t || t.mask) return; const d = doc(), g = ctxOf(t.c); g.save(); g.globalCompositeOperation = 'destination-out'; if (d.sel) g.drawImage(d.sel, -t.l.x, -t.l.y); else g.fillRect(0, 0, t.c.width, t.c.height); g.restore(); d.touch(t.l) }
async function toClipboard(c: Cnv) { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': await pngBlob(c) })]) } catch { /* clipboard blocked: the in-app copy still works */ } }
add('Edit', 'undo', 'Undo', () => { doc().undo(); fire('layers') }, 'Ctrl+Z'); add('Edit', 'redo', 'Redo', () => { doc().redo(); fire('layers') }, 'Ctrl+Shift+Z')
add('Edit', 'cut', 'Cut', () => { const s = selOrAll(); if (!s) return; clip = s; void toClipboard(s.c); clearSel(); commit('Cut') }, 'Ctrl+X')
add('Edit', 'copy', 'Copy', () => { const s = selOrAll(); if (!s) return; clip = s; void toClipboard(s.c); toast('Copied') }, 'Ctrl+C')
add('Edit', 'copymerged', 'Copy merged', () => { const d = doc(), b = d.sel ? selBounds(d.sel) : { x: 0, y: 0, w: d.w, h: d.h }; if (!b) return; const full = d.render(1), o = mk(b.w, b.h), g = ctxOf(o); g.drawImage(full, -b.x, -b.y); if (d.sel) { g.globalCompositeOperation = 'destination-in'; g.drawImage(d.sel, -b.x, -b.y) } clip = { c: o, x: b.x, y: b.y }; void toClipboard(o); toast('Copied all layers') }, 'Ctrl+Shift+C')
add('Edit', 'paste', 'Paste', () => { if (clip) { const l = doc().addRaster('Pasted', clone(clip.c), clip.x, clip.y); void l; commit('Paste'); fire('layers') } else void pasteFromClipboard(false) }, 'Ctrl+V')
add('Edit', 'pasteimg', 'Paste as new picture', () => pasteFromClipboard(true))
add('Edit', 'fillfg', 'Fill with foreground', () => fillSel(app.fg), 'Alt+Backspace'); add('Edit', 'fillbg', 'Fill with background', () => fillSel(app.bg), 'Ctrl+Backspace')
function fillSel(color: string) { const t = target(); if (!t) return; const d = doc(), g = ctxOf(t.c); g.save(); if (d.sel) { const tmp = mk(t.c.width, t.c.height), tg = ctxOf(tmp); tg.fillStyle = t.mask ? (color === '#ffffff' ? '#fff' : '#000') : color; tg.fillRect(0, 0, tmp.width, tmp.height); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(d.sel, -t.l.x, -t.l.y); g.drawImage(tmp, 0, 0) } else { g.fillStyle = color; g.fillRect(0, 0, t.c.width, t.c.height) } g.restore(); d.touch(t.l); commit('Fill') }
add('Edit', 'clear', 'Delete selected pixels', () => { clearSel(); commit('Delete') }, 'Delete')
add('Edit', 'strokesel', 'Stroke selection…', () => { const d = doc(); if (!d.sel) { toast('Make a selection first.'); return } dialog({ title: 'Stroke selection', fields: [{ key: 'w', label: 'Width', type: 'range', min: 1, max: 60, def: 6 }, { key: 'pos', label: 'Position', type: 'select', def: 'center', options: [['center', 'Centre'], ['outside', 'Outside'], ['inside', 'Inside']] }], onOk: (v) => { const t = target(); if (!t || t.mask) return; const big = selGrow(d.sel!, v.pos === 'outside' ? v.w : v.pos === 'center' ? v.w / 2 : 0), small = selGrow(d.sel!, v.pos === 'inside' ? -v.w : v.pos === 'center' ? -v.w / 2 : 0), ring = mk(d.w, d.h), rg = ctxOf(ring); rg.drawImage(big, 0, 0); rg.globalCompositeOperation = 'destination-out'; rg.drawImage(small, 0, 0); rg.globalCompositeOperation = 'source-in'; rg.fillStyle = app.fg; rg.fillRect(0, 0, d.w, d.h); ctxOf(t.c).drawImage(ring, -t.l.x, -t.l.y); d.touch(t.l); commit('Stroke selection') } }) })
add('Edit', 'remove', 'Remove selected object (fill from surroundings)', async () => { const d = doc(); if (!d.sel) { toast('Select what to remove first (Lasso, Quick Selection or Brush on a selection).'); return } const t = target(); if (!t || t.mask) return; busy(true, 'Filling…'); await nextFrame(); try { const hole = mk(t.c.width, t.c.height); ctxOf(hole).drawImage(selGrow(d.sel, 3), -t.l.x, -t.l.y); const out = inpaint(t.c, hole); ctxOf(t.c).drawImage(out, 0, 0); d.touch(t.l); d.sel = null; commit('Remove object') } finally { busy(false) } })
add('Edit', 'transform', 'Free transform…', () => { app.tool = 'transform'; fire('tool'); app.tools.get('transform')!.activate?.() }, 'Ctrl+T')
/** A Smart Object keeps its original only until it is rasterized, so ask before any command that would do that. */
const okRaster = async (l: { smart?: unknown }) => !l.smart || confirmBox('Rasterize the Smart Object?', 'This turns it into plain pixels. You will no longer be able to scale or rotate it without losing quality. Undo brings it back.', 'Rasterize')
const flipLayer = async (axis: 'h' | 'v') => { const l = doc().cur; if (!l || l.kind === 'adjust' || l.kind === 'group') return; if (!(await okRaster(l))) return; const d = doc(), c = d.own(l), o = mk(c.width, c.height), g = ctxOf(o); axis === 'h' ? (g.translate(c.width, 0), g.scale(-1, 1)) : (g.translate(0, c.height), g.scale(1, -1)); g.drawImage(c, 0, 0); l.canvas = o; d.rasterize(l); if (l.mask) l.mask = null; d.touch(l); commit('Flip layer') }
export async function perspectiveDialog() {
  const d = doc(), l = d.cur; if (!l || l.kind === 'adjust' || l.kind === 'group') { toast('Pick a picture, text or shape layer first.'); return } if (!(await okRaster(l))) return
  d.rasterize(l); const src = clone(d.own(l)), w = src.width, h = src.height
  const mkq = (v: Record<string, number>): [number, number][] => [[w * v.tlx! / 100, h * v.tly! / 100], [w * (1 + v.trx! / 100), h * v.try! / 100], [w * (1 + v.brx! / 100), h * (1 + v.bry! / 100)], [w * v.blx! / 100, h * (1 + v.bly! / 100)]]
  const R = (key: string, label: string) => ({ key, label, type: 'range' as const, min: -60, max: 60, step: 0.5, def: 0 })
  const vals: Record<string, number> = { tlx: 0, tly: 0, trx: 0, try: 0, brx: 0, bry: 0, blx: 0, bly: 0 }
  const show = (v: Record<string, number>) => { const r = warpQuad(src, mkq(v)); app.override = { id: l.id, canvas: r.canvas, x: l.x + r.dx, y: l.y + r.dy, w: r.canvas.width, h: r.canvas.height }; invalidate() }
  dialog({ title: 'Perspective and distort', ok: 'Apply', vals, fields: [R('tlx', 'Top left, across %'), R('tly', 'Top left, down %'), R('trx', 'Top right, across %'), R('try', 'Top right, down %'), R('brx', 'Bottom right, across %'), R('bry', 'Bottom right, down %'), R('blx', 'Bottom left, across %'), R('bly', 'Bottom left, down %')],
    onChange: (v) => show(v), onOk: (v) => { app.override = undefined; const r = warpQuad(src, mkq(v)); l.canvas = r.canvas; l.x += r.dx; l.y += r.dy; if (l.mask) l.mask = null; d.touch(l); commit('Perspective') }, onCancel: () => { app.override = undefined; invalidate() } })
}
add('Edit', 'perspective', 'Perspective and distort…', perspectiveDialog)
add('Edit', 'flipLh', 'Flip layer horizontally', () => flipLayer('h')); add('Edit', 'flipLv', 'Flip layer vertically', () => flipLayer('v'))
add('Edit', 'rotL90', 'Rotate layer 90° clockwise', () => { if (beginTransform()) { setXf({ rot: 90 }); applyTransform() } }); add('Edit', 'rotL180', 'Rotate layer 180°', () => { if (beginTransform()) { setXf({ rot: 180 }); applyTransform() } })

// ---------- Select ----------
const setSel = (s: Cnv | null, label: string) => { doc().sel = s; commit(label) }
add('Select', 'all', 'All', () => { const d = doc(); const c = mk(d.w, d.h); ctxOf(c).fillRect(0, 0, d.w, d.h); setSel(c, 'Select all') }, 'Ctrl+A'); add('Select', 'none', 'Deselect', () => { if (doc().sel) setSel(null, 'Deselect') }, 'Ctrl+D')
add('Select', 'inv', 'Inverse', () => setSel(selInvert(doc().sel, doc().w, doc().h), 'Invert selection'), 'Ctrl+Shift+I')
const selDialog = (title: string, key: string, def: number, max: number, fn: (s: Cnv, v: number) => Cnv) => () => { if (!doc().sel) { toast('Make a selection first.'); return } dialog({ title, fields: [{ key, label: 'Pixels', type: 'range', min: 1, max, def }], onOk: (v) => setSel(fn(doc().sel!, v[key]), title) }) }
add('Select', 'feather', 'Feather…', selDialog('Feather selection', 'r', 12, 150, (s, v) => selFeather(s, v))); add('Select', 'expand', 'Expand…', selDialog('Expand selection', 'r', 6, 100, (s, v) => selGrow(s, v))); add('Select', 'contract', 'Contract…', selDialog('Contract selection', 'r', 6, 100, (s, v) => selGrow(s, -v))); add('Select', 'smooth', 'Smooth…', selDialog('Smooth selection', 'r', 4, 40, (s, v) => selSmooth(s, v)))
add('Select', 'border', 'Border…', selDialog('Border selection', 'r', 8, 80, (s, v) => { const o = selGrow(s, v / 2), i = selGrow(s, -v / 2), r = mk(s.width, s.height), g = ctxOf(r); g.drawImage(o, 0, 0); g.globalCompositeOperation = 'destination-out'; g.drawImage(i, 0, 0); return r }))
add('Select', 'subject', 'Select subject (plain backgrounds)', selectSubject)
add('Select', 'colorrange', 'Color range…', () => { dialog({ title: 'Color range', fields: [{ key: 'c', label: 'Pick this colour', type: 'color', def: app.fg }, { key: 'f', label: 'Fuzziness', type: 'range', min: 0, max: 200, def: 40 }], onOk: (v) => { const full = doc().render(1), im = imgData(full), [r, g, b] = hex2rgb(v.c), out = new Uint8ClampedArray(im.data.length); const t2 = v.f * v.f * 3; for (let i = 0; i < im.data.length; i += 4) if ((im.data[i]! - r) ** 2 + (im.data[i + 1]! - g) ** 2 + (im.data[i + 2]! - b) ** 2 <= t2) { out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 255 } const c = mk(full.width, full.height); ctxOf(c).putImageData(new ImageData(out, full.width, full.height), 0, 0); setSel(c, 'Color range') } }) })
add('Select', 'sel2mask', 'Selection to layer mask', () => { const d = doc(), l = d.cur; if (!l || !d.sel) { toast('Make a selection first.'); return } const m = mk(l.canvas.width, l.canvas.height); ctxOf(m).drawImage(d.sel, -l.x, -l.y); l.mask = m; l.maskOn = true; d.sel = null; d.touch(l); commit('Mask from selection'); fire('layers') })
add('Select', 'layerpx', 'Select layer pixels', () => { const d = doc(), l = d.cur; if (!l) return; const c = mk(d.w, d.h); ctxOf(c).drawImage(d.bitmap(l).c, l.x - d.bitmap(l).pad, l.y - d.bitmap(l).pad); const t = clone(c), im = imgData(t); for (let i = 3; i < im.data.length; i += 4) im.data[i] = im.data[i]! > 10 ? 255 : 0; ctxOf(t).putImageData(im, 0, 0); setSel(t, 'Select layer pixels') })

// ---------- Layer ----------
add('Layer', 'newlayer', 'New layer', () => { doc().addRaster('Layer ' + (doc().layers.length + 1)); commit('New layer'); fire('layers') }, 'Ctrl+Shift+N')
add('Layer', 'newgroup', 'Group layer (new group)', () => { const d = doc(), c = d.cur; const g = d.addGroup('Group ' + (d.layers.filter((l) => l.kind === 'group').length + 1)); if (c && c.kind !== 'group' && c.id !== g.id) { c.parent = g.id; g.collapsed = false; d.active = c.id } commit('Group'); fire('layers') })
add('Layer', 'dup', 'Duplicate layer', () => { if (doc().cur) { doc().duplicate(doc().active); commit('Duplicate layer'); fire('layers') } }, 'Ctrl+J')
add('Layer', 'del', 'Delete layer', () => { if (doc().layers.length <= 1) { toast('A picture needs at least one layer.'); return } doc().remove(doc().active); commit('Delete layer'); fire('layers') })
add('Layer', 'viacopy', 'Layer via copy (selection)', () => { const s = selOrAll(); if (!s) return; doc().addRaster('Copy', s.c, s.x, s.y); commit('Layer via copy'); fire('layers') })
add('Layer', 'viacut', 'Layer via cut (selection)', () => { const s = selOrAll(); if (!s) return; clearSel(); doc().addRaster('Cut', s.c, s.x, s.y); commit('Layer via cut'); fire('layers') }, 'Ctrl+Shift+J')
add('Layer', 'merge', 'Merge down', () => { if (doc().mergeDown(doc().active)) { commit('Merge down'); fire('layers') } else toast('Merge works on two picture layers, one above the other.') }, 'Ctrl+E')
add('Layer', 'stamp', 'Stamp visible (new layer from everything)', () => { doc().stampVisible(); commit('Stamp visible'); fire('layers') }, 'Ctrl+Alt+Shift+E')
add('Layer', 'flatten', 'Flatten image', () => { doc().flatten(); commit('Flatten'); fire('layers') })
add('Layer', 'rasterize', 'Rasterize layer', () => { const l = doc().cur; if (l && (l.kind === 'text' || l.kind === 'shape' || l.smart)) { doc().rasterize(l); commit('Rasterize'); fire('layers') } })
add('Layer', 'maskreveal', 'Add layer mask (reveal all)', () => addMask('reveal')); add('Layer', 'maskhide', 'Add layer mask (hide all)', () => addMask('hide')); add('Layer', 'maskdel', 'Delete layer mask', () => { const l = doc().cur; if (l?.mask) { l.mask = null; app.editMask = false; doc().touch(l); commit('Delete mask'); fire('layers') } })
add('Layer', 'maskapply', 'Apply layer mask', () => { const l = doc().cur; if (!l?.mask || l.kind === 'adjust') return; const c = doc().own(l), g = ctxOf(c); g.globalCompositeOperation = 'destination-in'; g.drawImage(l.mask, 0, 0); l.mask = null; doc().touch(l); commit('Apply mask'); fire('layers') })
add('Layer', 'maskinv', 'Invert layer mask', () => { const l = doc().cur; if (!l?.mask) return; const m = doc().ownMask(l), im = imgData(m); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255 - im.data[i]!; ctxOf(m).putImageData(im, 0, 0); doc().bumpMask(l); commit('Invert mask') })
function addMask(kind: 'reveal' | 'hide') { const l = doc().cur; if (!l || l.kind === 'group') return; if (l.mask) { toast('This layer already has a mask.'); return } const m = mk(l.canvas.width, l.canvas.height); if (kind === 'reveal') { const g = ctxOf(m); g.fillStyle = '#fff'; g.fillRect(0, 0, m.width, m.height) } l.mask = m; l.maskOn = true; app.editMask = true; doc().bumpMask(l); commit('Add mask'); fire('layers') }
add('Layer', 'clip', 'Create clipping mask', () => { const l = doc().cur; if (l) { l.clip = !l.clip; doc().touch(l); commit(l.clip ? 'Clipping mask' : 'Release clipping mask'); fire('layers') } }, 'Ctrl+Alt+G')
add('Layer', 'up', 'Bring forward', () => { doc().move(doc().active, 1); commit('Move layer up'); fire('layers') }, 'Ctrl+]'); add('Layer', 'down', 'Send backward', () => { doc().move(doc().active, -1); commit('Move layer down'); fire('layers') }, 'Ctrl+['); add('Layer', 'top', 'Bring to front', () => { doc().move(doc().active, 'top'); commit('Layer to front'); fire('layers') }, 'Ctrl+Shift+]'); add('Layer', 'bottom', 'Send to back', () => { doc().move(doc().active, 'bottom'); commit('Layer to back'); fire('layers') }, 'Ctrl+Shift+[')
const alignTo = (how: string) => () => { const d = doc(), l = d.cur; if (!l || l.kind === 'adjust' || l.kind === 'group') return; const b = d.sel ? selBounds(d.sel) ?? { x: 0, y: 0, w: d.w, h: d.h } : { x: 0, y: 0, w: d.w, h: d.h }; const w = l.canvas.width, hh = l.canvas.height; if (how === 'left') l.x = b.x; if (how === 'hcenter') l.x = Math.round(b.x + (b.w - w) / 2); if (how === 'right') l.x = b.x + b.w - w; if (how === 'top') l.y = b.y; if (how === 'vcenter') l.y = Math.round(b.y + (b.h - hh) / 2); if (how === 'bottom') l.y = b.y + b.h - hh; d.touch(l); commit('Align layer') }
for (const [id, label] of [['left', 'Align left'], ['hcenter', 'Align horizontal centre'], ['right', 'Align right'], ['top', 'Align top'], ['vcenter', 'Align vertical centre'], ['bottom', 'Align bottom']] as const) add('Layer', 'al_' + id, label, alignTo(id))
add('Layer', 'hideothers', 'Show only this layer', () => { for (const l of doc().layers) l.visible = l === doc().cur; doc().invalidate(); commit('Show only layer'); fire('layers') })
add('Layer', 'showall', 'Show all layers', () => { for (const l of doc().layers) l.visible = true; commit('Show all'); fire('layers') })
let styleClip: LayerStyle[] | null = null
add('Layer', 'copystyle', 'Copy layer style', () => { styleClip = structuredClone(doc().cur?.styles ?? []); toast('Style copied') }); add('Layer', 'pastestyle', 'Paste layer style', () => { if (styleClip && doc().cur) { doc().cur!.styles = structuredClone(styleClip); doc().touch(doc().cur!); commit('Paste style'); fire('layers') } }); add('Layer', 'clearstyle', 'Clear layer style', () => { if (doc().cur) { doc().cur!.styles = []; doc().touch(doc().cur!); commit('Clear style'); fire('layers') } })
export function addStyle(type: LayerStyle['type']) { const l = doc().cur; if (!l || l.kind === 'adjust' || l.kind === 'group') { toast('Layer styles work on picture, text and shape layers.'); return } l.styles.push(newStyle(type)); doc().touch(l); commit('Add ' + STYLE_DEFS[type].label); fire('layers'); fire('props-focus') }
for (const t of Object.keys(STYLE_DEFS) as LayerStyle['type'][]) add('Layer style', 'style_' + t, STYLE_DEFS[t].label, () => addStyle(t))
add('Layer', 'newfill', 'New solid fill layer', () => { const d = doc(); d.addShape({ kind: 'rect', w: d.w, h: d.h, fill: app.fg }, 0, 0).name = 'Colour fill'; doc().cur!.x = -2; doc().cur!.y = -2; commit('Fill layer'); fire('layers') })
add('Layer', 'newgrad', 'New gradient fill layer', () => { const d = doc(), st = gradStops(opt('gradient', 'grad') || 'fgbg'); const l = d.addShape({ kind: 'rect', w: d.w, h: d.h, fill: st[0]![1], fill2: st[st.length - 1]![1], gradient: true, gradAngle: 90 }, 0, 0); l.name = 'Gradient fill'; l.x = -2; l.y = -2; commit('Gradient layer'); fire('layers') }); void GRADS
for (const [t, def] of Object.entries(ADJUSTMENTS)) add('Adjustment layer', 'adjl_' + t, def.label, () => { addAdjustLayer(t) })
add('Adjustment layer', 'adjl_cube', 'Color lookup from a .cube file…', () => { void importCube() })

// ---------- Image ----------
add('Image', 'size', 'Image size…', () => { const d = doc(); dialog({ title: 'Image size', fields: [{ key: 'w', label: 'Width (px)', type: 'number', def: d.w, min: 1, max: 12000 }, { key: 'h', label: 'Height (px)', type: 'number', def: d.h, min: 1, max: 12000 }, { key: 'lock', label: 'Keep proportions', type: 'check', def: true }], onChange: (v) => { if (v.lock && v._last === 'w') v.h = Math.round(v.w * d.h / d.w) }, onOk: (v) => { const w = Math.min(12000, Math.max(1, v.w | 0)), hh = v.lock ? Math.round(w * d.h / d.w) : Math.min(12000, Math.max(1, v.h | 0)), kx = w / d.w, ky = hh / d.h; for (const l of d.layers) { if (l.kind === 'adjust' || l.kind === 'group') continue; l.canvas = resample(l.canvas, l.canvas.width * kx, l.canvas.height * ky); if (l.mask) l.mask = resample(l.mask, l.canvas.width, l.canvas.height); l.x = Math.round(l.x * kx); l.y = Math.round(l.y * ky); if (l.text) l.text.size = Math.max(1, l.text.size * kx); d.rasterize(l); d.touch(l) } d.w = w; d.h = hh; d.sel = null; commit('Image size'); fit(); fire('size') } }) })
add('Image', 'canvas', 'Canvas size…', () => { const d = doc(); dialog({ title: 'Canvas size', fields: [{ key: 'w', label: 'Width (px)', type: 'number', def: d.w }, { key: 'h', label: 'Height (px)', type: 'number', def: d.h }, { key: 'ax', label: 'Anchor horizontally', type: 'select', def: '1', options: [['0', 'Left'], ['1', 'Centre'], ['2', 'Right']] }, { key: 'ay', label: 'Anchor vertically', type: 'select', def: '1', options: [['0', 'Top'], ['1', 'Middle'], ['2', 'Bottom']] }], onOk: (v) => { const w = Math.min(12000, Math.max(1, v.w | 0)), hh = Math.min(12000, Math.max(1, v.h | 0)); d.resize(w, hh, Math.round((w - d.w) * (+v.ax / 2)), Math.round((hh - d.h) * (+v.ay / 2))); commit('Canvas size'); fit(); fire('size') } }) })
const rotateImage = (deg: 90 | 180 | 270) => { const d = doc(), W = d.w, H = d.h; for (const l of d.layers) { if (l.kind === 'adjust' || l.kind === 'group') continue; const w = l.canvas.width, hh = l.canvas.height, sw = deg === 180 ? w : hh, sh = deg === 180 ? hh : w, o = mk(sw, sh), g = ctxOf(o); g.translate(sw / 2, sh / 2); g.rotate(deg * Math.PI / 180); g.drawImage(d.own(l), -w / 2, -hh / 2); const cx = l.x + w / 2 - W / 2, cy = l.y + hh / 2 - H / 2, a = deg * Math.PI / 180, nx = cx * Math.cos(a) - cy * Math.sin(a), ny = cx * Math.sin(a) + cy * Math.cos(a), NW = deg === 180 ? W : H, NH = deg === 180 ? H : W; l.canvas = o; l.x = Math.round(NW / 2 + nx - sw / 2); l.y = Math.round(NH / 2 + ny - sh / 2); d.rasterize(l); l.mask = null; d.touch(l) } if (deg !== 180) { d.w = H; d.h = W } d.sel = null; commit('Rotate image'); fit(); fire('size') }
add('Image', 'rot90', 'Rotate 90° clockwise', () => rotateImage(90)); add('Image', 'rot270', 'Rotate 90° anticlockwise', () => rotateImage(270)); add('Image', 'rot180', 'Rotate 180°', () => rotateImage(180))
const flipImage = (axis: 'h' | 'v') => { const d = doc(); for (const l of d.layers) { if (l.kind === 'adjust' || l.kind === 'group') continue; const c = d.own(l), o = mk(c.width, c.height), g = ctxOf(o); if (axis === 'h') { g.translate(c.width, 0); g.scale(-1, 1); l.x = d.w - l.x - c.width } else { g.translate(0, c.height); g.scale(1, -1); l.y = d.h - l.y - c.height } g.drawImage(c, 0, 0); l.canvas = o; d.rasterize(l); l.mask = null; d.touch(l) } d.sel = null; commit('Flip image') }
add('Image', 'flipH', 'Flip image horizontally', () => flipImage('h')); add('Image', 'flipV', 'Flip image vertically', () => flipImage('v'))
add('Image', 'trim', 'Trim transparent edges', () => { const d = doc(), full = d.render(1), t = trimTransparent(full); if (!t) return; d.resize(t.canvas.width, t.canvas.height, -t.x, -t.y); commit('Trim'); fit(); fire('size') })
add('Image', 'cropsel', 'Crop to selection', () => { const d = doc(); const b = d.sel ? selBounds(d.sel) : null; if (!b) { toast('Make a selection first.'); return } d.resize(b.w, b.h, -b.x, -b.y); commit('Crop to selection'); fit(); fire('size') })
add('Image', 'autotone', 'Auto tone', () => runOnLayer('Auto tone', (px) => applyAdjust(px, 'autoTone', { clip: 0.5 })))
add('Image', 'autocontrast', 'Auto contrast', () => runOnLayer('Auto contrast', (px) => { applyAdjust(px, 'equalize', {}); }))
add('Image', 'gray', 'Convert to black and white', () => runOnLayer('Black and white', (px) => applyAdjust(px, 'desaturate', {})))
add('Image', 'dupimg', 'Duplicate picture as new', () => { const d = doc(), n = docFromImage(d.render(1), d.name + ' copy'); setDoc(n); fire('opened') })
add('Image', 'revealall', 'Reveal all (fit canvas to every layer)', () => { const d = doc(); let x0 = 0, y0 = 0, x1 = d.w, y1 = d.h; for (const l of d.layers) if (l.kind !== 'adjust' && l.kind !== 'group') { x0 = Math.min(x0, l.x); y0 = Math.min(y0, l.y); x1 = Math.max(x1, l.x + l.canvas.width); y1 = Math.max(y1, l.y + l.canvas.height) } d.resize(x1 - x0, y1 - y0, -x0, -y0); commit('Reveal all'); fit() })
for (const [t, def] of Object.entries(ADJUSTMENTS)) add('Adjust', 'adj_' + t, def.label + (Object.keys(def.def).length ? '…' : ''), () => adjustDialog(t))
for (const [t, def] of Object.entries(FILTERS)) add('Filter', 'flt_' + t, def.group + ': ' + def.label + '…', () => filterDialog2(t))

// ---------- View ----------
add('View', 'zin', 'Zoom in', () => zoomAt(1.2), 'Ctrl+='); add('View', 'zout', 'Zoom out', () => zoomAt(1 / 1.2), 'Ctrl+-'); add('View', 'zfit', 'Fit on screen', () => fit(), 'Ctrl+0'); add('View', 'z100', 'Actual pixels (100%)', () => { app.zoom = 1; app.px = (app.vw - doc().w) / 2; app.py = (app.vh - doc().h) / 2; fire('view'); invalidate() }, 'Ctrl+1'); add('View', 'z200', 'Zoom 200%', () => { const z = 2 / app.zoom; zoomAt(z) })
add('View', 'guide', 'Add guide…', () => void dialog({ title: 'Add guide', ok: 'Add', fields: [{ key: 'dir', label: 'Direction', type: 'select', def: 'v', options: [['v', 'Vertical'], ['h', 'Horizontal']] }, { key: 'pos', label: 'Position (px)', type: 'number', def: Math.round(doc().w / 2), min: 0, max: 20000 }], onOk: (v) => { (v.dir === 'v' ? app.guides.v : app.guides.h).push(+v.pos); invalidate(); fire('view') } }))
add('View', 'clearguides', 'Clear guides', () => { app.guides.v = []; app.guides.h = []; invalidate(); fire('view') })
add('View', 'snap', 'Snap to guides and edges (toggle)', () => { app.snap = !app.snap; toast('Snapping ' + (app.snap ? 'on' : 'off')) })
add('View', 'grid', 'Show grid', () => { app.grid = !app.grid; invalidate(); fire('view') }, "Ctrl+'")
add('View', 'theme', 'Switch light and dark', () => document.getElementById('themeBtn')?.click())
add('View', 'full', 'Full screen', () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.() })
// ---------- Help ----------
add('Help', 'meebg', 'Remove background with MeeBG (opens in a new tab)', () => { window.open('https://meebg.meeket.in', '_blank', 'noopener') })
add('Help', 'keys', 'Keyboard shortcuts', () => { const rows = cmds.filter((c) => c.keys).map((c) => h('tr', {}, h('td', {}, c.label), h('td', {}, h('kbd', {}, K(c.keys!))))), tools = [...app.tools.values()].filter((t) => t.key).map((t) => h('tr', {}, h('td', {}, t.label), h('td', {}, h('kbd', {}, t.key!)))); sheet('Keyboard shortcuts', h('div', { class: 'keys' }, h('table', {}, ...tools, ...rows))) })
void defaultText; void wandSelect; void combineSel; void applyCrop; void clone; void BLENDS; void writeMeePic; void confirmBox

// More shortcuts, same ones Photoshop users know. Applied by command id so the menus, palette and Keyboard shortcuts sheet all show them.
const MORE_KEYS: Record<string, string> = { adj_invert: 'Ctrl+I', adj_levels: 'Ctrl+L', adj_curves: 'Ctrl+M', adj_hueSat: 'Ctrl+U', adj_colorBalance: 'Ctrl+B', adj_desaturate: 'Ctrl+Shift+U', autotone: 'Ctrl+Shift+L', autocontrast: 'Ctrl+Alt+Shift+L', newgroup: 'Ctrl+G', size: 'Ctrl+Alt+I', canvas: 'Ctrl+Alt+C', feather: 'Shift+F6', remove: 'Shift+F5', pasteimg: 'Ctrl+Shift+V', full: 'F11', keys: 'F1', viacopy: 'Ctrl+Alt+J', del: 'Ctrl+Alt+Delete', dupimg: 'Ctrl+Alt+D', layerpx: 'Ctrl+Alt+P', rot90: 'Ctrl+Alt+R', maskreveal: 'Ctrl+Alt+M', theme: 'Ctrl+Alt+T', sel2mask: 'Ctrl+Alt+K' }
for (const c of cmds) if (!c.keys && MORE_KEYS[c.id]) c.keys = MORE_KEYS[c.id]

// On-device cut-out. The model files live on MeeBG (one cached copy for both apps); nothing about the picture leaves this device.
const BG_BASE = () => localStorage.getItem('meepic-bg-base') || 'https://meebg.meeket.in/imgly/'
export async function removeBackgroundAI() {
  const d = doc(), l = d.cur; if (!l || l.kind === 'group' || l.kind === 'adjust') { toast('Pick a picture layer first.'); return } if (!(await okRaster(l))) return
  d.rasterize(l); const src = clone(d.own(l)); busy(true, 'Loading the cut-out model (first time only, about 45 MB)')
  try {
    const { removeBackground } = await import('@imgly/background-removal')
    const blob: Blob = await new Promise((res) => src.toBlob((b) => res(b!), 'image/png'))
    const out = await removeBackground(blob, { publicPath: BG_BASE(), model: 'isnet_quint8', device: 'cpu', progress: (k, c, t) => busy(true, k.startsWith('fetch:') ? `Loading the model, ${Math.round((c / t) * 100)} percent` : 'Cutting out the subject') })
    const bmp = await createImageBitmap(out), ac = mk(src.width, src.height); ctxOf(ac).drawImage(bmp, 0, 0, src.width, src.height)
    // Keep the photo's own colours under the new alpha, then re-estimate the edge from colour (hair) while the old background colour is still available.
    const pic = ctxOf(src).getImageData(0, 0, src.width, src.height), am = ctxOf(ac).getImageData(0, 0, src.width, src.height).data
    for (let i = 3; i < pic.data.length; i += 4) pic.data[i] = Math.min(pic.data[i]!, am[i]!)
    applyFilter(pic, 'refineEdges', { band: Math.max(4, Math.round(Math.max(src.width, src.height) / 160)), shift: 0, feather: 0, detail: 0.7, decontaminate: 0.9 })
    const nc = mk(src.width, src.height); ctxOf(nc).putImageData(pic, 0, 0)
    l.canvas = nc; d.touch(l); commit('Remove background'); toast('Background removed. For hair and fine edges, MeeBG has stronger tools.')
  } catch (e) { toast('The cut-out model could not load. Check your connection and try again.'); console.error(e) } finally { busy(false) }
}
add('Select', 'removebg', 'Remove background (on-device AI)', () => removeBackgroundAI())

export { scaleParams }

// Smart filter: a filter that stays editable. It is an adjustment layer whose type is "f:<filter>", so masks, opacity, blend, history and saving all work.
export function addFilterLayer(type: string) {
  const def = FILTERS[type]!; const l = doc().addAdjust('f:' + type, def.def, def.label + ' (smart)'); l.x = 0; l.y = 0; commit('Add ' + def.label); fire('layers'); fire('props-focus'); return l
}
for (const [t, def] of Object.entries(FILTERS)) add('Smart filter', 'sf_' + t, def.group + ': ' + def.label, () => { addFilterLayer(t) })

add('Layer', 'smart', 'Convert to Smart Object (lossless scaling and rotating)', () => { const l = doc().cur; if (!l || l.kind === 'adjust' || l.kind === 'group') { toast('Pick a picture layer first.'); return } if (l.smart) { toast('Already a Smart Object.'); return } doc().rasterize(l); l.smart = { src: clone(doc().own(l)), t: { sx: 1, sy: 1, rot: 0, skx: 0, sky: 0, flipX: false, flipY: false } }; l.name = l.name + ' (smart)'; commit('Smart Object'); fire('layers') })

add('File', 'abr', 'Import brushes (.abr)…', async () => {
  const [f] = await pickFiles('.abr'); if (!f) return
  try {
    const { parseAbr } = await import('./abr'), { addBrushTip, applyPreset } = await import('./tools'), tips = parseAbr(await f.arrayBuffer())
    if (!tips.length) { toast('No sampled brushes found in that file. Round and soft brushes inside .abr files are not imported.'); return }
    const stamp = Date.now().toString(36); let first = ''
    tips.slice(0, 60).forEach((t, i) => { const c = mk(t.w, t.h), g = ctxOf(c), im = g.createImageData(t.w, t.h); for (let k = 0; k < t.w * t.h; k++) { im.data[k * 4] = 255; im.data[k * 4 + 1] = 255; im.data[k * 4 + 2] = 255; im.data[k * 4 + 3] = t.alpha[k]! } g.putImageData(im, 0, 0); const id = 'abr_' + stamp + '_' + i; if (!first) first = id; addBrushTip(id, t.name + ' (' + f.name.replace(/\.abr$/i, '') + ')', c, Math.max(0.05, Math.min(1.5, t.spacing / 100)), Math.min(200, Math.max(t.w, t.h))) })
    app.tool = 'brush'; applyPreset(first); fire('tool'); toast(tips.length + ' brush tips added. Pick them in the Brush list.')
  } catch (e) { console.error(e); toast('That brush file could not be read.') }
})

// Artboards: named frames on one big canvas. Each is a group that clips its layers to the frame; "Export artboards" saves each frame as its own PNG.
function boards() { return doc().layers.filter((l) => l.board) }
add('Layer', 'artboard', 'New artboard…', () => {
  const d = doc(), bs = boards(), nextX = bs.length ? Math.max(...bs.map((b) => b.board!.x + b.board!.w)) + 100 : 0
  void dialog({ title: 'New artboard', ok: 'Create', fields: [{ key: 'name', label: 'Name', type: 'text', def: 'Artboard ' + (bs.length + 1) }, { key: 'preset', label: 'Size', type: 'select', def: 'custom', options: [['custom', 'Custom'], ...SIZES.map(([n], i) => [String(i), n] as [string, string])] }, { key: 'w', label: 'Width (px)', type: 'number', def: 1080, min: 1, max: 12000 }, { key: 'h', label: 'Height (px)', type: 'number', def: 1080, min: 1, max: 12000 }, { key: 'bg', label: 'Background', type: 'color', def: '#ffffff' }],
    onChange: (v) => { if (v.preset !== 'custom' && SIZES[+v.preset]) { v.w = SIZES[+v.preset]![1]; v.h = SIZES[+v.preset]![2] } },
    onOk: (v) => { const w = Math.min(12000, Math.max(1, v.w | 0)), h = Math.min(12000, Math.max(1, v.h | 0)), x = bs.length ? nextX : 0, W = Math.max(d.w, x + w), H = Math.max(d.h, h); if (W > 20000 || H > 20000) { toast('The canvas would be too large. Keep artboards smaller or fewer.'); return } if (W !== d.w || H !== d.h) d.resize(W, H); const g = d.addGroup(v.name || 'Artboard'); g.parent = undefined; g.board = { x, y: 0, w, h, bg: v.bg }; commit('New artboard'); fire('layers') } })
})
add('File', 'exportboards', 'Export artboards (one PNG each)…', async () => {
  const bs = boards(); if (!bs.length) { toast('Add an artboard first: Layer > New artboard.'); return }
  busy(true, 'Exporting artboards')
  try { for (const b of bs) { const B = b.board!, full = doc().render(1), c = mk(B.w, B.h); ctxOf(c).drawImage(full, -B.x, -B.y); const blob: Blob = await new Promise((res) => c.toBlob((x) => res(x!), 'image/png')); download(blob, (b.name || 'artboard') + '.png'); await new Promise((r) => setTimeout(r, 250)) } toast(bs.length + ' artboards saved') } finally { busy(false) }
})
