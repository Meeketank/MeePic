// Panels: toolbox, options bar, layers, adjustments, filters, properties, history, colour.
import { app, on, opt, setOpt, commit, invalidate, fire, redraw, toScreen, useColor, toast, type OptDef } from './app'
import { h, $, fieldsEl, dialog, pickFiles, type Field } from './ui-kit'
import { icon } from './icons'
import { BLENDS, type Layer } from './doc'
import { ADJUSTMENTS, FILTERS, curveLut, type Params } from './pixels'
import { FONTS, FONT_SIZES, TEXT_COLORS, addFontFile, loadLocalFonts, STYLE_DEFS, type LayerStyle, type ShapeSpec, mk, ctxOf } from './raster'
import { cmds, addAdjustLayer, adjustDialog, filterDialog2, addStyle, rec, savedActions, saveActions, runStep, runOnLayer } from './commands'
import { applyPreset, GRADS, SHAPES, crop, applyCrop, xf, applyTransform, cancelTransform, setXf } from './tools'
import { applyAdjust } from './pixels'

const run = (id: string) => void cmds.find((c) => c.id === id)?.run()
let commitTimer: ReturnType<typeof setTimeout> | undefined
export function commitSoon(label: string) { clearTimeout(commitTimer); commitTimer = setTimeout(() => commit(label), 450) }
const doc = () => app.doc
const GROUPS = ['Basic', 'Select', 'Paint', 'Retouch', 'Type']

// ---------- toolbox ----------
export function buildToolbox() {
  const box = $('toolbox'); box.innerHTML = ''
  for (const g of GROUPS) {
    const list = [...app.tools.values()].filter((t) => t.group === g); if (!list.length) continue
    const col = h('div', { class: 'tg' }); for (const t of list) col.append(h('button', { class: 'tb' + (app.tool === t.id ? ' on' : ''), 'data-tool': t.id, title: `${t.label}${t.key ? ' (' + t.key + ')' : ''}`, 'aria-label': t.label, html: icon(t.icon, 22), onclick: () => selectTool(t.id) }))
    box.append(col)
  }
  const sw = h('div', { class: 'fgbg' }, h('input', { type: 'color', id: 'bgc', value: app.bg, class: 'bgc', 'aria-label': 'Background colour' }), h('input', { type: 'color', id: 'fgc', value: app.fg, class: 'fgc', 'aria-label': 'Foreground colour' }), h('button', { class: 'swp', title: 'Swap colours (X)', 'aria-label': 'Swap colours', html: icon('swap', 14), onclick: swapColors }))
  box.append(sw); const fgc = $<HTMLInputElement>('fgc'), bgc = $<HTMLInputElement>('bgc')
  fgc.oninput = () => { app.fg = fgc.value; fire('color') }; fgc.onchange = () => useColor(fgc.value); bgc.oninput = () => { app.bg = bgc.value; fire('color') }
}
export function swapColors() { [app.fg, app.bg] = [app.bg, app.fg]; fire('color') }
export function selectTool(id: string) {
  if (!app.tools.has(id)) return; const prev = app.tools.get(app.tool); if (prev?.id !== id) prev?.deactivate?.()
  if (xf.on && id !== 'transform') applyTransform(); app.tool = id; app.tools.get(id)!.activate?.(); fire('tool'); redraw()
}
on((w) => { if (w === 'tool') { document.querySelectorAll<HTMLElement>('#toolbox .tb').forEach((b) => b.classList.toggle('on', b.dataset.tool === app.tool)); buildOptbar() } if (w === 'color') { const f = document.getElementById('fgc') as HTMLInputElement | null, b = document.getElementById('bgc') as HTMLInputElement | null; if (f) f.value = app.fg; if (b) b.value = app.bg } })

// ---------- options bar ----------
function optEl(t: string, o: OptDef): HTMLElement {
  const v = opt(t, o.key)
  if (o.type === 'check') { const i = h('input', { type: 'checkbox', checked: !!v }) as HTMLInputElement; i.onchange = () => setOpt(t, o.key, i.checked); return h('label', { class: 'oi chk' }, i, h('span', {}, o.label)) }
  if (o.type === 'select') { const s = h('select', {}, ...(o.options ?? []).map(([val, l]) => h('option', { value: val, selected: String(v) === val }, l))) as HTMLSelectElement; s.onchange = () => { setOpt(t, o.key, s.value); if (o.key === 'preset') { applyPreset(s.value); buildOptbar() } if (t === 'crop' && o.key === 'aspect') { const r = crop.r, a = s.value; if (r && a !== 'free') { const [x, y] = a === 'orig' ? [app.doc.w, app.doc.h] : a.split(':').map(Number); r.h = r.w * y! / x!; redraw() } } }; return h('label', { class: 'oi' }, h('span', {}, o.label), s) }
  const out = h('output', {}, String(+(+v).toFixed(2))), r = h('input', { type: 'range', min: o.min, max: o.max, step: o.step ?? 1, value: v }) as HTMLInputElement
  r.oninput = () => { setOpt(t, o.key, +r.value); out.textContent = String(+(+r.value).toFixed(2)); if (t === 'crop') redraw() }; return h('label', { class: 'oi rg' }, h('span', {}, o.label), r, out)
}
export function buildOptbar() {
  const bar = $('optbar'); bar.innerHTML = ''; const t = app.tools.get(app.tool); if (!t) return
  bar.append(h('span', { class: 'otitle', html: icon(t.icon, 16) + '<b>' + t.label + '</b>' }))
  for (const o of t.opts) bar.append(optEl(t.id, o))
  if (t.hint) bar.append(h('span', { class: 'hintline' }, t.hint))
  if (['crop', 'transform', 'pen', 'poly', 'perspective'].includes(t.id)) bar.append(h('span', { class: 'grow' }), h('button', { class: 'btn pri sm', onclick: () => t.enter?.() ?? (t.id === 'crop' && applyCrop()), html: icon('check', 16) + ' Apply' }), h('button', { class: 'btn sm', onclick: () => t.cancel?.(), html: icon('x', 16) + ' Cancel' }))
  if (t.id === 'transform') { bar.append(...xfBtns()) }
  if (app.doc?.sel && ['marquee', 'ellipse', 'lasso', 'poly', 'wand', 'quick'].includes(t.id)) bar.append(h('span', { class: 'grow' }), h('button', { class: 'btn sm', onclick: () => run('feather') }, 'Feather'), h('button', { class: 'btn sm', onclick: () => run('inv') }, 'Invert'), h('button', { class: 'btn sm', onclick: () => run('none') }, 'Deselect'))
  if (t.id === 'clone' || t.id === 'heal') bar.append(h('span', { class: 'grow' }), h('button', { class: 'btn sm', onclick: () => toast('Alt-click on desktop. On a phone, use the Source button, then tap the spot to copy from.'), }, 'How to set source'))
}
function xfBtns() { return [h('button', { class: 'btn sm', onclick: () => { setXf({ flipX: !xf.t.flipX }) } }, 'Flip H'), h('button', { class: 'btn sm', onclick: () => setXf({ flipY: !xf.t.flipY }) }, 'Flip V'), h('button', { class: 'btn sm', onclick: () => setXf({ rot: xf.t.rot + 90 }) }, 'Rotate 90°'), h('label', { class: 'oi rg' }, h('span', {}, 'Skew'), h('input', { type: 'range', min: -60, max: 60, value: xf.t.skx, oninput: (e: Event) => setXf({ skx: +(e.target as HTMLInputElement).value }) }))] }
on((w) => { if (w === 'doc' || w === 'commit') { if (['marquee', 'ellipse', 'lasso', 'poly', 'wand', 'quick'].includes(app.tool)) buildOptbar() } })

// ---------- side panel ----------
type Tab = 'layers' | 'adjust' | 'filters' | 'props' | 'history' | 'color'
let tab: Tab = 'layers'
export const setTab = (t: Tab) => { tab = t; buildSide(); document.body.classList.add('sideopen') }
export function buildSide() {
  const tabs = $('tabs'); tabs.innerHTML = ''
  for (const [id, label, ic] of [['layers', 'Layers', 'layers'], ['adjust', 'Adjust', 'adjust'], ['filters', 'Filters', 'filter'], ['props', 'Properties', 'props'], ['history', 'History', 'history'], ['color', 'Colour', 'swatch']] as const) tabs.append(h('button', { class: 'tab' + (tab === id ? ' on' : ''), onclick: () => setTab(id), 'aria-label': label, title: label, html: icon(ic, 18) + `<span>${label}</span>` }))
  tabs.append(h('button', { class: 'tab sheetx', onclick: () => document.body.classList.remove('sideopen'), 'aria-label': 'Close panel', html: icon('x', 18) }))
  const body = $('sidebody'); body.innerHTML = ''
  ;({ layers: layersPanel, adjust: adjustPanel, filters: filtersPanel, props: propsPanel, history: historyPanel, color: colorPanel })[tab](body)
}
on((w) => { if (w === 'layers' || w === 'commit' || w === 'doc:new' || w === 'opened') { if (tab === 'layers' || tab === 'props' || tab === 'history' || tab === 'adjust') buildSide() } if (w === 'props-focus') setTab('props'); if (w === 'xf' && tab === 'props') { /* numeric boxes are rebuilt on commit */ } if (w === 'color' && tab === 'color') buildSide() })

function thumb(l: Layer): HTMLElement {
  const c = document.createElement('canvas'); c.width = 40; c.height = 40; const g = c.getContext('2d')!; g.fillStyle = document.documentElement.dataset.theme === 'dark' ? '#303a5c' : '#dfe3ee'; g.fillRect(0, 0, 40, 40)
  if (l.kind === 'adjust') { g.fillStyle = '#7c8bb8'; g.beginPath(); g.arc(20, 20, 11, 0, 7); g.stroke(); g.fill(); return h('span', { class: 'th' }, c) }
  if (l.kind === 'group') { c.width = 0 } else { const k = Math.min(40 / l.canvas.width, 40 / l.canvas.height); g.drawImage(l.canvas, (40 - l.canvas.width * k) / 2, (40 - l.canvas.height * k) / 2, l.canvas.width * k, l.canvas.height * k) }
  return h('span', { class: 'th' }, c.width ? c : h('span', { html: icon('group', 20) }))
}
function layersPanel(body: HTMLElement) {
  const d = doc(), l = d.cur
  const tb = h('div', { class: 'ltb' },
    ...([['plus', 'New layer', 'newlayer'], ['group', 'New group', 'newgroup'], ['mask', 'Add mask', 'maskreveal'], ['copy', 'Duplicate', 'dup'], ['trash', 'Delete', 'del']] as const).map(([i, t, c]) => h('button', { class: 'ib', title: t, 'aria-label': t, html: icon(i, 18), onclick: () => run(c) })),
    h('button', { class: 'ib', title: 'Layer style (fx)', 'aria-label': 'Layer style', html: '<b>fx</b>', onclick: (e: Event) => fxMenu(e.currentTarget as HTMLElement) }), h('button', { class: 'ib', title: 'Move up', 'aria-label': 'Move layer up', html: icon('chevron', 18).replace('<svg ', '<svg style="transform:rotate(180deg)" '), onclick: () => run('up') }), h('button', { class: 'ib', title: 'Move down', 'aria-label': 'Move layer down', html: icon('chevron', 18), onclick: () => run('down') }))
  body.append(tb)
  if (l) {
    const bl = h('select', { 'aria-label': 'Blend mode' }, ...BLENDS.map(([v, n]) => h('option', { value: v, selected: l.blend === v }, n))) as HTMLSelectElement; bl.onchange = () => { l.blend = bl.value as Layer['blend']; d.touch(l); commit('Blend mode') }
    const op = h('input', { type: 'range', min: 0, max: 100, value: Math.round(l.opacity * 100), 'aria-label': 'Opacity' }) as HTMLInputElement, ov = h('output', {}, Math.round(l.opacity * 100) + '%'); op.oninput = () => { l.opacity = +op.value / 100; ov.textContent = op.value + '%'; d.touch(l); invalidate() }; op.onchange = () => commit('Opacity')
    body.append(h('div', { class: 'lrow' }, bl, h('label', { class: 'oi rg' }, h('span', {}, 'Opacity'), op, ov)))
  }
  const list = h('div', { class: 'llist', role: 'listbox', 'aria-label': 'Layers' })
  const visible = (x: Layer) => { let p = x.parent; while (p) { const g = d.byId(p); if (!g) break; if (g.collapsed) return false; p = g.parent } return true }
  let dragId = ''
  for (const x of [...d.layers].reverse()) {
    if (!visible(x)) continue
    const depth = (() => { let n = 0, p = x.parent; while (p) { n++; p = d.byId(p)?.parent } return n })()
    const row = h('div', { class: 'lr' + (x.id === d.active ? ' on' : '') + (x.clip ? ' clip' : ''), role: 'option', 'aria-selected': x.id === d.active ? 'true' : 'false', draggable: 'true', style: { paddingLeft: 6 + depth * 14 + 'px' } },
      h('button', { class: 'ib sm', title: x.visible ? 'Hide' : 'Show', 'aria-label': x.visible ? 'Hide layer' : 'Show layer', html: icon(x.visible ? 'eye' : 'eyeoff', 16), onclick: (e: Event) => { e.stopPropagation(); x.visible = !x.visible; d.touch(x); commit(x.visible ? 'Show layer' : 'Hide layer') } }),
      x.kind === 'group' ? h('button', { class: 'ib sm', 'aria-label': 'Open or close group', html: icon('chevron', 14).replace('<svg ', `<svg style="transform:rotate(${x.collapsed ? -90 : 0}deg)" `), onclick: (e: Event) => { e.stopPropagation(); x.collapsed = !x.collapsed; buildSide() } }) : null,
      thumb(x), x.mask ? h('span', { class: 'th mk' + (app.editMask && x.id === d.active ? ' on' : ''), title: 'Mask. Tap to paint on it.', onclick: (e: Event) => { e.stopPropagation(); d.active = x.id; app.editMask = !app.editMask; buildSide(); fire('mask') } }, maskThumb(x)) : null,
      h('span', { class: 'ln', ondblclick: () => rename(x) }, x.name, x.styles.length ? h('i', {}, ' fx') : null), x.locked ? h('span', { class: 'lk', html: icon('lock', 13) }) : null)
    row.addEventListener('click', () => { d.active = x.id; app.editMask = false; buildSide(); fire('active') })
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); d.active = x.id; buildSide(); layerMenu(row) })
    row.addEventListener('dragstart', () => { dragId = x.id }); row.addEventListener('dragover', (e) => e.preventDefault())
    row.addEventListener('drop', (e) => { e.preventDefault(); if (!dragId || dragId === x.id) return; const from = d.layers.findIndex((q) => q.id === dragId), to = d.layers.findIndex((q) => q.id === x.id); const [m] = d.layers.splice(from, 1); d.layers.splice(to, 0, m!); m!.parent = x.kind === 'group' ? x.id : x.parent; commit('Reorder layers'); fire('layers') })
    list.append(row)
  }
  body.append(list)
  if (l) body.append(h('div', { class: 'lfoot' }, h('label', { class: 'oi chk' }, h('input', { type: 'checkbox', checked: l.locked, onchange: (e: Event) => { l.locked = (e.target as HTMLInputElement).checked; commit(l.locked ? 'Lock layer' : 'Unlock layer') } }), h('span', {}, 'Lock')), h('button', { class: 'btn sm', onclick: (e: Event) => layerMenu(e.currentTarget as HTMLElement) }, 'More…')))
}
function maskThumb(l: Layer) { const c = document.createElement('canvas'); c.width = c.height = 40; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 40, 40); if (l.mask) { const k = Math.min(40 / l.mask.width, 40 / l.mask.height); const t = mk(l.mask.width, l.mask.height), tg = ctxOf(t); tg.fillStyle = '#fff'; tg.fillRect(0, 0, t.width, t.height); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(l.mask, 0, 0); g.drawImage(t, 0, 0, l.mask.width * k, l.mask.height * k) } return c }
function rename(l: Layer) { dialog({ title: 'Rename layer', fields: [{ key: 'n', label: 'Name', type: 'text', def: l.name }], onOk: (v) => { l.name = String(v.n).slice(0, 60) || l.name; commit('Rename layer') } }) }
import { popMenu } from './ui-kit'
function layerMenu(a: HTMLElement) { popMenu(a, [{ label: 'Rename…', run: () => doc().cur && rename(doc().cur!) }, { label: 'Merge down', run: () => run('merge') }, { label: 'Stamp visible', run: () => run('stamp') }, { label: 'Rasterize', run: () => run('rasterize') }, { sep: true, label: '' }, { label: 'Mask: from selection', run: () => run('sel2mask') }, { label: 'Mask: hide all', run: () => run('maskhide') }, { label: 'Mask: apply', run: () => run('maskapply') }, { label: 'Mask: invert', run: () => run('maskinv') }, { label: 'Mask: delete', run: () => run('maskdel') }, { sep: true, label: '' }, { label: 'Clipping mask on/off', run: () => run('clip') }, { label: 'Show only this layer', run: () => run('hideothers') }, { label: 'Show all layers', run: () => run('showall') }, { sep: true, label: '' }, { label: 'Align', sub: ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'].map((k) => ({ label: cmds.find((c) => c.id === 'al_' + k)!.label, run: () => run('al_' + k) })) }, { label: 'Copy style', run: () => run('copystyle') }, { label: 'Paste style', run: () => run('pastestyle') }, { label: 'Clear style', run: () => run('clearstyle') }]) }
function fxMenu(a: HTMLElement) { popMenu(a, (Object.keys(STYLE_DEFS) as LayerStyle['type'][]).map((t) => ({ label: STYLE_DEFS[t].label, run: () => addStyle(t) }))) }

// ---------- looks ----------
export const LOOKS: Record<string, [string, Params][]> = {
  Vivid: [['vibrance', { vibrance: 45, saturation: 8 }], ['brightnessContrast', { brightness: 4, contrast: 14 }]],
  'Teal and orange': [['colorBalance', { shR: -18, shG: 0, shB: 14, miR: 4, miG: 0, miB: -4, hiR: 16, hiG: 6, hiB: -16 }], ['brightnessContrast', { brightness: 0, contrast: 12 }], ['vibrance', { vibrance: 20, saturation: 0 }]],
  'Film fade': [['curves', { rgb: [[0, 24], [64, 70], [192, 200], [255, 238]], r: [[0, 0], [255, 255]], g: [[0, 0], [255, 255]], b: [[0, 8], [255, 245]] }], ['hueSat', { hue: 0, saturation: -14, lightness: 0 }], ['grain', { amount: 18, size: 1, mono: true, seed: 7 }]],
  'Noir': [['blackWhite', { r: 50, y: 70, g: 40, c: 60, b: 20, m: 80, tint: false, tintColor: '#c9a46a', tintAmount: 40 }], ['brightnessContrast', { brightness: -4, contrast: 38 }], ['vignette', { amount: -55, size: 45, feather: 60, round: 0 }]],
  'Golden hour': [['temperature', { temperature: 40, tint: 6 }], ['photoFilter', { color: '#ec8a00', density: 18, keepLuminosity: true }], ['vignette', { amount: -30, size: 55, feather: 70, round: 0 }]],
  'Cool mist': [['temperature', { temperature: -35, tint: -4 }], ['hueSat', { hue: 0, saturation: -12, lightness: 6 }], ['brightnessContrast', { brightness: 6, contrast: -8 }]],
  Vintage: [['sepia', { amount: 45 }], ['curves', { rgb: [[0, 16], [255, 240]], r: [[0, 0], [255, 255]], g: [[0, 0], [255, 255]], b: [[0, 0], [255, 255]] }], ['vignette', { amount: -45, size: 40, feather: 60, round: 0 }], ['grain', { amount: 22, size: 2, mono: true, seed: 3 }]],
  Dreamy: [['clarity', { clarity: -30, dehaze: -10, texture: 0 }], ['brightnessContrast', { brightness: 8, contrast: -6 }], ['temperature', { temperature: 10, tint: 10 }]],
  Cinematic: [['splitTone', { shadow: '#0b4f6c', highlight: '#f2a65a', balance: 0, amount: 55 }], ['brightnessContrast', { brightness: -3, contrast: 20 }], ['vignette', { amount: -40, size: 50, feather: 70, round: 0 }]],
  'Pop art': [['posterize', { levels: 5 }], ['vibrance', { vibrance: 80, saturation: 25 }], ['brightnessContrast', { brightness: 0, contrast: 25 }]],
  Cyberpunk: [['splitTone', { shadow: '#2b00ff', highlight: '#ff2bd6', balance: 0, amount: 70 }], ['vibrance', { vibrance: 40, saturation: 10 }], ['brightnessContrast', { brightness: 0, contrast: 16 }]],
  'Soft pastel': [['hueSat', { hue: 0, saturation: -18, lightness: 12 }], ['brightnessContrast', { brightness: 6, contrast: -14 }], ['temperature', { temperature: 6, tint: 8 }]],
}
export function applyLook(name: string) { const steps = LOOKS[name]!; const g = doc().addGroup('Look: ' + name); const gid = g.id; for (const [t, p] of steps) { const l = addAdjustLayer(t, p); l.parent = gid } g.collapsed = true; commit('Look ' + name); fire('layers') }
function histogram(): HTMLElement {
  const c = document.createElement('canvas'); c.width = 240; c.height = 70; c.className = 'hist'
  try { const src = doc().render(Math.min(1, 300 / Math.max(doc().w, doc().h))), im = ctxOf(src).getImageData(0, 0, src.width, src.height).data, bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; for (let i = 0; i < im.length; i += 4) if (im[i + 3]) { bins[0]![im[i]!]!++; bins[1]![im[i + 1]!]!++; bins[2]![im[i + 2]!]!++ }
    const mx = Math.max(...bins.flatMap((b) => Array.from(b.slice(2, 254)))) || 1, g = c.getContext('2d')!; g.globalCompositeOperation = 'lighter'; ['#ff3b30', '#34c759', '#3b82f6'].forEach((col, k) => { g.fillStyle = col + '99'; for (let x = 0; x < 256; x++) { const hh = Math.min(70, bins[k]![x]! / mx * 70); g.fillRect(x * 240 / 256, 70 - hh, 1, hh) } }) } catch { /* empty doc */ }
  return c
}
function adjustPanel(body: HTMLElement) {
  body.append(h('div', { class: 'sec' }, h('h4', {}, 'Histogram'), histogram()))
  body.append(h('h4', {}, 'Looks (one tap, editable)'), h('div', { class: 'chips' }, ...Object.keys(LOOKS).map((k) => h('button', { class: 'chip', onclick: () => applyLook(k) }, k))))
  body.append(h('h4', {}, 'Add adjustment layer'), h('p', { class: 'note' }, 'Edits stay live and never change your pixels.'), h('div', { class: 'chips' }, ...Object.entries(ADJUSTMENTS).map(([k, d]) => h('button', { class: 'chip', onclick: () => addAdjustLayer(k) }, d.label))), h('button', { class: 'btn sm', onclick: () => run('adjl_cube') }, 'Colour lookup (.cube)…'))
  body.append(h('h4', {}, 'Apply to the layer now'), h('div', { class: 'chips' }, ...Object.entries(ADJUSTMENTS).map(([k, d]) => h('button', { class: 'chip alt', onclick: () => adjustDialog(k) }, d.label))))
  body.append(h('h4', {}, 'Auto'), h('div', { class: 'chips' }, h('button', { class: 'chip', onclick: () => run('autotone') }, 'Auto tone'), h('button', { class: 'chip', onclick: () => run('autocontrast') }, 'Equalise'), h('button', { class: 'chip', onclick: () => run('gray') }, 'Black and white')))
  void applyAdjust
}
function filtersPanel(body: HTMLElement) {
  const groups = [...new Set(Object.values(FILTERS).map((f) => f.group))]
  for (const g of groups) body.append(h('h4', {}, g), h('div', { class: 'chips' }, ...Object.entries(FILTERS).filter(([, f]) => f.group === g).map(([k, f]) => h('button', { class: 'chip', onclick: () => filterDialog2(k) }, f.label))))
  body.append(h('h4', {}, 'Actions'), actionsBox())
}
function actionsBox(): HTMLElement {
  const box = h('div', { class: 'actions' }), saved = savedActions()
  const upd = () => { box.innerHTML = ''; box.append(h('p', { class: 'note' }, 'Record the adjustments and filters you apply, then replay them on other pictures.'), h('div', { class: 'chips' }, h('button', { class: 'chip' + (rec.on ? ' hot' : ''), onclick: () => { if (rec.on) { rec.on = false; if (rec.steps.length) dialog({ title: 'Save action', fields: [{ key: 'n', label: 'Name', type: 'text', def: 'My action' }], onOk: (v) => { const a = savedActions(); a.push({ name: v.n, steps: [...rec.steps] }); saveActions(a); rec.steps = []; buildSide() } }); } else { rec.on = true; rec.steps = [] } upd() } }, rec.on ? `Stop recording (${rec.steps.length})` : 'Record'))); for (const a of saved) box.append(h('div', { class: 'arow' }, h('span', {}, `${a.name} (${a.steps.length})`), h('button', { class: 'chip', onclick: async () => { for (const s of a.steps) await runStep(s) } }, 'Play'), h('button', { class: 'chip', onclick: () => { saveActions(savedActions().filter((x) => x.name !== a.name)); buildSide() } }, 'Delete'))) }
  upd(); on((w) => { if (w === 'rec') upd() }); void runOnLayer; return box
}

// ---------- properties ----------
function paramFields(type: string, p: Params): Field[] {
  const def = type.startsWith('f:') ? FILTERS[type.slice(2)] : ADJUSTMENTS[type]; if (!def) return []
  return Object.entries(def.def).filter(([k]) => k !== 'table' && k !== 'name' && k !== 'seed' && !(k === 'size' && type === 'lut')).map(([k, v]) => {
    const label = k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), r = def.ranges?.[k]
    if (r) return { key: k, label, type: 'range', min: r[0], max: r[1], step: r[2], def: v } as Field
    if (typeof v === 'boolean') return { key: k, label, type: 'check', def: v } as Field
    if (typeof v === 'string' && /^#/.test(v)) return { key: k, label, type: 'color', def: v } as Field
    if (k === 'range') return { key: k, label: 'Range', type: 'select', def: v, options: [['reds', 'Reds'], ['yellows', 'Yellows'], ['greens', 'Greens'], ['cyans', 'Cyans'], ['blues', 'Blues'], ['magentas', 'Magentas']] } as Field
    return { key: k, label, type: 'number', def: v } as Field
  }).filter(() => p !== undefined)
}
function curvesEditor(l: Layer): HTMLElement {
  const P = l.adjust!.params; let ch: 'rgb' | 'r' | 'g' | 'b' = 'rgb'; const cv = document.createElement('canvas'), S = 220; cv.width = cv.height = S * 1; cv.className = 'curves'; const g = cv.getContext('2d')!; let sel = -1
  const draw = () => { g.clearRect(0, 0, S, S); g.fillStyle = document.documentElement.dataset.theme === 'dark' ? '#10162c' : '#f4f6fb'; g.fillRect(0, 0, S, S); g.strokeStyle = '#8890b055'; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * S / 4, 0); g.lineTo(i * S / 4, S); g.moveTo(0, i * S / 4); g.lineTo(S, i * S / 4); g.stroke() }
    const pts: [number, number][] = P[ch], lut = curveLut(pts); g.strokeStyle = { rgb: '#e8ecf8', r: '#ff3b30', g: '#34c759', b: '#3b82f6' }[ch]; if (document.documentElement.dataset.theme !== 'dark' && ch === 'rgb') g.strokeStyle = '#222'; g.lineWidth = 2; g.beginPath(); for (let x = 0; x < 256; x++) { const px = x / 255 * S, py = S - lut[x]! / 255 * S; x ? g.lineTo(px, py) : g.moveTo(px, py) } g.stroke(); g.fillStyle = '#fff'; g.strokeStyle = '#2563eb'; pts.forEach(([x, y], i) => { g.beginPath(); g.arc(x / 255 * S, S - y / 255 * S, i === sel ? 7 : 5, 0, 7); g.fill(); g.stroke() }) }
  const at = (e: PointerEvent): [number, number] => { const r = cv.getBoundingClientRect(); return [Math.max(0, Math.min(255, (e.clientX - r.left) / r.width * 255)), Math.max(0, Math.min(255, 255 - (e.clientY - r.top) / r.height * 255))] }
  cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); const [x, y] = at(e), pts: [number, number][] = P[ch]; sel = pts.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 16); if (sel < 0) { pts.push([x, y]); pts.sort((a, b) => a[0] - b[0]); sel = pts.findIndex((q) => q[0] === x) } draw() }
  cv.onpointermove = (e) => { if (sel < 0 || !(e.buttons & 1)) return; const pts: [number, number][] = P[ch], [x, y] = at(e); const lo = pts[sel - 1]?.[0] ?? -1, hi = pts[sel + 1]?.[0] ?? 256; pts[sel] = [Math.max(lo + 1, Math.min(hi - 1, x)), y]; draw(); l.adjust!.params = P; doc().touch(l); invalidate() }
  cv.onpointerup = () => { sel = -1; draw(); commitSoon('Curves') }; cv.ondblclick = (e) => { const [x, y] = at(e as unknown as PointerEvent), pts: [number, number][] = P[ch], i = pts.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 16); if (i > 0 && i < pts.length - 1) { pts.splice(i, 1); draw(); doc().touch(l); invalidate(); commitSoon('Curves') } }
  const tabs = h('div', { class: 'chips' }, ...(['rgb', 'r', 'g', 'b'] as const).map((c) => h('button', { class: 'chip' + (c === 'rgb' ? ' on' : ''), onclick: (e: Event) => { ch = c; tabs.querySelectorAll('.chip').forEach((b) => b.classList.remove('on')); (e.target as HTMLElement).classList.add('on'); draw() } }, c === 'rgb' ? 'RGB' : c.toUpperCase())), h('button', { class: 'chip', onclick: () => { P[ch] = [[0, 0], [255, 255]]; draw(); doc().touch(l); invalidate(); commitSoon('Reset curve') } }, 'Reset'))
  draw(); return h('div', {}, tabs, cv, h('p', { class: 'note' }, 'Tap the line to add a point and drag it. Double-click a point to remove it.'))
}
function propsPanel(body: HTMLElement) {
  const d = doc(), l = d.cur; if (!l) { body.append(h('p', { class: 'note' }, 'No layer selected.')); return }
  body.append(h('h4', {}, l.name + ' (' + l.kind + ')'))
  const live = (label: string) => { d.touch(l); invalidate(); commitSoon(label) }
  if (l.kind === 'adjust' && l.adjust) {
    const p = l.adjust.params; if (['levels', 'curves', 'exposure', 'brightnessContrast'].includes(l.adjust.type)) body.append(h('p', { class: 'note' }, 'Histogram of the whole picture'), histogram()); if (l.adjust.type === 'curves') body.append(curvesEditor(l)); else if (l.adjust.type === 'lut') body.append(h('p', { class: 'note' }, 'Colour lookup: ' + (p.name || 'no file') + '. Add a .cube file from the Adjust tab.'), fieldsEl([{ key: 'amount', label: 'Amount', type: 'range', min: 0, max: 100, step: 1, def: 100 }], p, () => live('Colour lookup')))
    else body.append(fieldsEl(paramFields(l.adjust.type, p), p, () => live(l.name)))
    body.append(h('button', { class: 'btn sm', onclick: () => { toast('Use Adjust, Apply to the layer now, to bake an adjustment into pixels.') } }, 'About baking'))
  }
  if (l.kind === 'text' && l.text) {
    const t = l.text, ta = h('textarea', { rows: 3, 'aria-label': 'Text', id: 'textEdit' }, t.text) as HTMLTextAreaElement; ta.oninput = () => { t.text = ta.value; d.refresh(l); invalidate(); commitSoon('Edit text') }
    const upd = () => { d.refresh(l); invalidate(); commitSoon('Edit text') }
    const tb = (label: string, title: string, on: () => boolean, tog: () => void, style = '') => { const b = h('button', { class: 'btn sm tbtn' + (on() ? ' on' : ''), title, 'aria-label': title, style, onclick: () => { tog(); b.classList.toggle('on', on()); upd() } }, label); return b }
    const bar = h('div', { class: 'tbar' },
      tb('B', 'Bold', () => t.weight >= 600, () => { t.weight = t.weight >= 600 ? 400 : 700 }, 'font-weight:800'),
      tb('I', 'Italic', () => t.italic, () => { t.italic = !t.italic }, 'font-style:italic'),
      tb('U', 'Underline', () => t.underline, () => { t.underline = !t.underline }, 'text-decoration:underline'),
      tb('S', 'Strikethrough', () => t.strike, () => { t.strike = !t.strike }, 'text-decoration:line-through'),
      tb('AA', 'All caps', () => t.caps, () => { t.caps = !t.caps }),
      tb('Aa', 'Small caps', () => t.smallCaps, () => { t.smallCaps = !t.smallCaps }),
      tb('x\u00b2', 'Superscript', () => t.shift > 0, () => { t.shift = t.shift > 0 ? 0 : 35 }),
      tb('x\u2082', 'Subscript', () => t.shift < 0, () => { t.shift = t.shift < 0 ? 0 : -25 }))
    const aligns = h('div', { class: 'tbar' }, ...(['left', 'center', 'right', 'justify'] as const).map((al) => tb(al === 'left' ? 'L' : al === 'center' ? 'C' : al === 'right' ? 'R' : 'J', 'Align ' + al, () => t.align === al, () => { t.align = al; aligns.querySelectorAll('.tbtn').forEach((x) => x.classList.remove('on')) })))
    const fontIn = h('input', { class: 'inp', list: 'fontlist', value: t.font.replace(' Variable', ''), 'aria-label': 'Font family', placeholder: 'Font family' }) as HTMLInputElement
    const dl = h('datalist', { id: 'fontlist' }, ...FONTS.map((f) => h('option', { value: f.replace(' Variable', '') })))
    fontIn.onchange = () => { const v = fontIn.value.trim(); if (!v) return; t.font = v === 'Inter' ? 'Inter Variable' : v; upd() }
    const sizeIn = h('input', { class: 'inp', type: 'number', min: 4, max: 2000, value: String(t.size), 'aria-label': 'Font size', style: 'width:84px' }) as HTMLInputElement
    sizeIn.oninput = () => { t.size = Math.max(4, +sizeIn.value || t.size); upd() }
    const sizeSel = h('select', { class: 'inp', 'aria-label': 'Size presets' }, h('option', { value: '' }, 'Size'), ...FONT_SIZES.map((n) => h('option', { value: String(n) }, String(n)))) as HTMLSelectElement
    sizeSel.onchange = () => { if (sizeSel.value) { t.size = +sizeSel.value; sizeIn.value = sizeSel.value; sizeSel.value = ''; upd() } }
    const upBtn = h('button', { class: 'btn sm', onclick: async () => { try { const fs = await pickFiles('.ttf,.otf,.woff,.woff2', true); for (const f of fs) { t.font = await addFontFile(f) } fontIn.value = t.font; upd(); toast('Font added: ' + t.font) } catch { toast('That font file could not be read.') } } }, 'Upload font')
    const locBtn = h('button', { class: 'btn sm', onclick: async () => { try { const n = await loadLocalFonts(); if (n < 0) toast('This browser cannot list installed fonts. Type a font name, or upload a font file.'); else { toast(n + ' installed fonts added'); dl.replaceChildren(...FONTS.map((f) => h('option', { value: f.replace(' Variable', '') }))) } } catch { toast('Font access was not allowed.') } } }, 'Installed fonts')
    const sw = h('div', { class: 'tswatch' }, ...TEXT_COLORS.map((c) => h('button', { class: 'sw', style: 'background:' + c, title: c, 'aria-label': 'Colour ' + c, onclick: () => { t.color = c; upd(); renderPanel() } })))
    const renderPanel = () => fire('layers')
    body.append(ta, bar, aligns, h('div', { class: 'row' }, fontIn, dl), h('div', { class: 'row' }, sizeIn, sizeSel), h('div', { class: 'row' }, upBtn, locBtn), sw,
      fieldsEl([{ key: 'weight', label: 'Weight', type: 'range', min: 100, max: 900, step: 100, def: t.weight }, { key: 'color', label: 'Colour', type: 'color', def: t.color }, { key: 'opacity', label: 'Opacity', type: 'range', min: 0, max: 1, step: 0.01, def: t.opacity },
        { key: 'grad', label: 'Gradient fill', type: 'check', def: t.grad }, { key: 'color2', label: 'Gradient colour 2', type: 'color', def: t.color2 }, { key: 'gradAngle', label: 'Gradient angle', type: 'range', min: -180, max: 180, step: 1, def: t.gradAngle },
        { key: 'lineHeight', label: 'Line height', type: 'range', min: 0.6, max: 3, step: 0.05, def: t.lineHeight }, { key: 'tracking', label: 'Letter spacing', type: 'range', min: -100, max: 800, step: 5, def: t.tracking }, { key: 'wordSpacing', label: 'Word spacing', type: 'range', min: -40, max: 300, step: 1, def: t.wordSpacing },
        { key: 'indent', label: 'First line indent', type: 'range', min: 0, max: 600, step: 5, def: t.indent }, { key: 'shift', label: 'Baseline shift %', type: 'range', min: -100, max: 100, step: 1, def: t.shift }, { key: 'boxW', label: 'Wrap width (0 = none)', type: 'range', min: 0, max: Math.max(2000, d.w), step: 10, def: t.boxW },
        { key: 'strokeW', label: 'Outline', type: 'range', min: 0, max: 40, step: 1, def: t.strokeW }, { key: 'strokeColor', label: 'Outline colour', type: 'color', def: t.strokeColor },
        { key: 'shadow', label: 'Text shadow', type: 'check', def: t.shadow }, { key: 'shadowColor', label: 'Shadow colour', type: 'color', def: t.shadowColor }, { key: 'shadowBlur', label: 'Shadow blur', type: 'range', min: 0, max: 60, step: 1, def: t.shadowBlur }, { key: 'shadowX', label: 'Shadow X', type: 'range', min: -60, max: 60, step: 1, def: t.shadowX }, { key: 'shadowY', label: 'Shadow Y', type: 'range', min: -60, max: 60, step: 1, def: t.shadowY },
        { key: 'bg', label: 'Highlight box', type: 'check', def: t.bg }, { key: 'bgColor', label: 'Highlight colour', type: 'color', def: t.bgColor }, { key: 'bgPad', label: 'Highlight padding', type: 'range', min: 0, max: 80, step: 1, def: t.bgPad },
        { key: 'warp', label: 'Arch / bend', type: 'range', min: -100, max: 100, step: 1, def: t.warp }, { key: 'rot', label: 'Rotate', type: 'range', min: -180, max: 180, step: 1, def: t.rot }], t as unknown as Record<string, any>, upd))
    if ((window as any)._focusText) { (window as any)._focusText = false; setTimeout(() => ta.focus(), 50) }
  }
  if (l.kind === 'shape' && l.shape) {
    const s = l.shape; const isPath = s.kind === 'path'
    body.append(fieldsEl([...(isPath ? [] : [{ key: 'kind', label: 'Shape', type: 'select', def: s.kind, options: SHAPES } as Field, { key: 'w', label: 'Width', type: 'range', min: 4, max: 4000, step: 1, def: s.w } as Field, { key: 'h', label: 'Height', type: 'range', min: 4, max: 4000, step: 1, def: s.h } as Field]), { key: 'fill', label: 'Fill', type: 'color', def: s.fill }, { key: 'gradient', label: 'Gradient fill', type: 'check', def: s.gradient }, { key: 'fill2', label: 'Gradient end', type: 'color', def: s.fill2 }, { key: 'gradAngle', label: 'Gradient angle', type: 'range', min: 0, max: 360, step: 1, def: s.gradAngle }, { key: 'noFill', label: 'No fill', type: 'check', def: s.noFill }, { key: 'stroke', label: 'Outline colour', type: 'color', def: s.stroke }, { key: 'strokeW', label: 'Outline width', type: 'range', min: 0, max: 80, step: 1, def: s.strokeW }, { key: 'dash', label: 'Dashed', type: 'check', def: s.dash }, { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 400, step: 1, def: s.radius }, { key: 'sides', label: 'Sides / points', type: 'range', min: 3, max: 24, step: 1, def: s.sides }, { key: 'inner', label: 'Star depth', type: 'range', min: 0.1, max: 0.9, step: 0.01, def: s.inner }, { key: 'rot', label: 'Rotate', type: 'range', min: -180, max: 180, step: 1, def: s.rot }], s as unknown as Record<string, any>, () => { d.refresh(l); l.name = (SHAPES.find((x) => x[0] === (s as ShapeSpec).kind)?.[1] ?? 'Path'); invalidate(); commitSoon('Edit shape') }))
  }
  if (l.kind !== 'adjust' && l.kind !== 'group') {
    body.append(h('h4', {}, 'Position'), fieldsEl([{ key: 'x', label: 'X', type: 'number', def: l.x }, { key: 'y', label: 'Y', type: 'number', def: l.y }], l as unknown as Record<string, any>, () => live('Move layer')))
    if (l.styles.length) body.append(h('h4', {}, 'Layer styles'))
    l.styles.forEach((s, i) => {
      const def = STYLE_DEFS[s.type], fields: Field[] = [{ key: 'on', label: def.label, type: 'check', def: s.on }]
      if (s.type !== 'colorOverlay') fields.push({ key: 'color', label: s.type === 'gradientOverlay' ? 'Colour 1' : 'Colour', type: 'color', def: s.color }); if (s.type === 'gradientOverlay' || s.type === 'bevel') fields.push({ key: 'color2', label: s.type === 'bevel' ? 'Shadow colour' : 'Colour 2', type: 'color', def: s.color2 }); if (s.type === 'colorOverlay') fields.push({ key: 'color', label: 'Colour', type: 'color', def: s.color })
      fields.push({ key: 'opacity', label: 'Opacity', type: 'range', min: 0, max: 1, step: 0.01, def: s.opacity }); if (!['colorOverlay', 'gradientOverlay'].includes(s.type)) fields.push({ key: 'size', label: 'Size', type: 'range', min: 0, max: 80, step: 1, def: s.size })
      if (['dropShadow', 'innerShadow', 'bevel', 'satin'].includes(s.type)) fields.push({ key: 'distance', label: 'Distance', type: 'range', min: 0, max: 80, step: 1, def: s.distance }); if (['dropShadow', 'innerShadow', 'bevel', 'satin', 'gradientOverlay'].includes(s.type)) fields.push({ key: 'angle', label: 'Angle', type: 'range', min: -180, max: 180, step: 1, def: s.angle }); if (['dropShadow', 'outerGlow'].includes(s.type)) fields.push({ key: 'spread', label: 'Spread', type: 'range', min: 0, max: 1, step: 0.01, def: s.spread }); if (s.type === 'stroke') fields.push({ key: 'position', label: 'Position', type: 'select', def: s.position, options: [['outside', 'Outside'], ['center', 'Centre'], ['inside', 'Inside']] })
      body.append(h('div', { class: 'styl' }, fieldsEl(fields, s as unknown as Record<string, any>, () => live(def.label)), h('button', { class: 'btn sm', onclick: () => { l.styles.splice(i, 1); d.touch(l); commit('Remove style'); fire('layers') } }, 'Remove ' + def.label)))
    })
    body.append(h('button', { class: 'btn sm', onclick: (e: Event) => fxMenu(e.currentTarget as HTMLElement) }, '+ Layer style'))
  }
}
// ---------- history ----------
function historyPanel(body: HTMLElement) {
  const d = doc(); body.append(h('p', { class: 'note' }, 'Tap a step to go back to it. Changing something new drops the steps after it.'))
  const list = h('div', { class: 'hlist' }); d.hist.forEach((s, i) => list.append(h('button', { class: 'hrow' + (i === d.hi ? ' on' : '') + (i > d.hi ? ' future' : ''), onclick: () => { d.restore(i); fire('layers') } }, `${i + 1}. ${s.label}`))); body.append(list)
}
// ---------- colour ----------
function colorPanel(body: HTMLElement) {
  const hex = h('input', { type: 'text', value: app.fg, class: 'hex', 'aria-label': 'Hex colour', maxlength: 7, onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (/^#[0-9a-f]{6}$/i.test(v)) { app.fg = v; useColor(v); fire('color') } } })
  body.append(h('div', { class: 'row2' }, h('span', { class: 'cbig', style: { background: app.fg } }), h('span', { class: 'cbig', style: { background: app.bg } }), hex, h('button', { class: 'btn sm', onclick: swapColors }, 'Swap')))
  const sw = (list: string[], title: string, canDel = false) => { body.append(h('h4', {}, title)); const w = h('div', { class: 'swatches' }); for (const c of list) w.append(h('button', { class: 'sw', style: { background: c }, title: c, 'aria-label': c, onclick: (e: MouseEvent) => { if (e.altKey) app.bg = c; else app.fg = c; fire('color') }, oncontextmenu: (e: Event) => { e.preventDefault(); if (canDel) { app.swatches = app.swatches.filter((x) => x !== c); try { localStorage.setItem('meepic-swatches', JSON.stringify(app.swatches)) } catch { /* ok */ } buildSide() } } })); body.append(w) }
  sw(app.swatches, 'Swatches'); if (app.recentColors.length) sw(app.recentColors, 'Recent')
  body.append(h('button', { class: 'btn sm', onclick: () => { if (!app.swatches.includes(app.fg)) app.swatches.push(app.fg); try { localStorage.setItem('meepic-swatches', JSON.stringify(app.swatches)) } catch { /* ok */ } buildSide() } }, 'Save colour to swatches'))
  body.append(h('h4', {}, 'Gradients'), h('div', { class: 'swatches' }, ...Object.keys(GRADS).slice(2).map((k) => { const st = GRADS[k] as [number, string][]; return h('button', { class: 'sw wide', style: { background: `linear-gradient(90deg,${st.map(([o, c]) => c + ' ' + o * 100 + '%').join(',')})` }, title: k, 'aria-label': k + ' gradient', onclick: () => { setOpt('gradient', 'grad', k); selectTool('gradient') } }) })))
  if ('EyeDropper' in window) body.append(h('button', { class: 'btn sm', onclick: async () => { try { const r = await new (window as any).EyeDropper().open(); app.fg = r.sRGBHex; useColor(r.sRGBHex); fire('color') } catch { /* cancelled */ } } }, 'Pick a colour from anywhere on screen'))
}
void crop; void cancelTransform; void ADJUSTMENTS

// Type straight on the picture: an invisible textarea sits over the text layer. The canvas draws the glyphs, this only supplies caret, selection and keyboard.
let inl: HTMLTextAreaElement | null = null, inlId = ''
function inlineLoop() {
  const d = app.doc, l = d?.cur, on = !!d && app.tool === 'text' && l?.kind === 'text' && !!l.text && !xf.on && !document.getElementById('modal')?.classList.contains('on')
  if (on && l) {
    const t = l.text!
    if (!inl) { inl = document.createElement('textarea'); inl.className = 'inl'; inl.setAttribute('aria-label', 'Type on the picture'); document.getElementById('stage')!.append(inl); inl.addEventListener('input', () => { const c = app.doc.cur; if (!c?.text) return; c.text.text = inl!.value; app.doc.refresh(c); invalidate(); commitSoon('Edit text') }); inl.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { inl!.blur() } }) }
    if (inlId !== l.id) { inlId = l.id; inl.value = t.text }
    else if (document.activeElement !== inl && inl.value !== t.text) inl.value = t.text
    const pad = t.size * 0.3 + t.strokeW + (t.bg ? t.bgPad : 0), [sx, sy] = toScreen(l.x + pad, l.y + pad), z = app.zoom, w = Math.max(40, (t.boxW || l.canvas.width - pad * 2) * z + 8), h = Math.max(t.size * t.lineHeight * z, l.canvas.height * z - pad * 2 * z)
    const s = inl.style; s.display = 'block'; s.left = sx + 'px'; s.top = sy + 'px'; s.width = w + 'px'; s.height = h + 'px'; s.font = `${t.italic ? 'italic ' : ''}${t.weight} ${t.size * z}px "${t.font}", sans-serif`; s.lineHeight = String(t.lineHeight); s.textAlign = t.align === 'justify' ? 'left' : t.align; s.caretColor = t.color; s.letterSpacing = (t.tracking * t.size / 1000 * z) + 'px'; s.pointerEvents = 'none'
  } else if (inl) { inl.style.display = 'none'; if (document.activeElement === inl) inl.blur() }
  requestAnimationFrame(inlineLoop)
}
requestAnimationFrame(inlineLoop)
on((w) => { if (w === 'props-focus') setTimeout(() => { if (inl && app.tool === 'text') { inl.style.pointerEvents = 'none'; inl.focus() } }, 80) })
