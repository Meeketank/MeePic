import '@fontsource-variable/inter'
import './handoff'
import './style.css'
import { refreshFonts } from './raster'
document.fonts?.ready.then(() => refreshFonts())
import { app, on, attachCanvas, resizeView, setDoc, fit, zoomAt, fire, tool, toast, redraw, opt, setOpt, type P, toScreen } from './app'
import './tools'
import { cmds, newDialog, newDoc, openFiles, exportDialog, quickExport, saveProject, shareImage, placeFiles, pasteFromClipboard, K, type Cmd } from './commands'
import { buildToolbox, buildOptbar, buildSide, selectTool, setTab, swapColors, LOOKS, applyLook } from './ui'
import { h, $, popMenu, toastMsg, pickFiles, dialog, sheet, busy, nextFrame, esc, type MenuItem } from './ui-kit'
import { icon } from './icons'
import { saveLocal, listLocal, getLocal, delLocal } from './store'
import { listDrive, saveDrive, readDrive, savePreview, DriveError } from './drive'
import { applyTransform, setXf, applyCrop, xf, crop, setCloneSource } from './tools'
import { writeMeePic, openAny } from './formats'
import apps from './apps.json'

const doc = () => app.doc
// ---------- theme ----------
const setTheme = (t: string) => { document.documentElement.dataset.theme = t; try { localStorage.setItem('meepic-theme', t) } catch { /* private mode */ } paintThemeIcons(); redraw(); if (app.doc) buildSide() }
const paintThemeIcons = () => { const dark = document.documentElement.dataset.theme === 'dark'; for (const id of ['themeBtn', 'themeH']) { const b = document.getElementById(id); if (b) b.innerHTML = icon(dark ? 'sun' : 'moon', 20) } }
const toggleTheme = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
$('themeBtn').onclick = toggleTheme; $('themeH').onclick = toggleTheme; paintThemeIcons()
matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => { if (!localStorage.getItem('meepic-theme')) setTheme(e.matches ? 'light' : 'dark') })
const ACCENTS = [['', 'Blue'], ['violet', 'Violet'], ['rose', 'Rose'], ['emerald', 'Emerald'], ['amber', 'Amber'], ['cyan', 'Cyan']]
const setAccent = (a: string) => { if (a) document.documentElement.dataset.accent = a; else delete document.documentElement.dataset.accent; try { a ? localStorage.setItem('meepic-accent', a) : localStorage.removeItem('meepic-accent') } catch { /* ok */ } redraw() }
// ---------- icons ----------
$('undoBtn').innerHTML = icon('undo'); $('redoBtn').innerHTML = icon('redo'); $('cmdBtn').innerHTML = icon('search'); $('menuBtn').innerHTML = icon('menu'); $('sideBtn').innerHTML = icon('layers', 22); $('acctBtn').innerHTML = icon('user')
// ---------- apps list ----------
$('appsList').innerHTML = apps.map((a) => (a.live && !('current' in a && a.current) ? `<li><a href="${a.url}" rel="noopener">${esc(a.name)} <small>${esc(a.blurb)}</small></a></li>` : `<li><span>${esc(a.name)} <small>${esc(a.blurb)}${'current' in a && a.current ? ' (this app)' : ''}</small></span></li>`)).join('')
// signed-in hint
try { const hint = JSON.parse(localStorage.getItem('meegroup-hint') ?? 'null'); if (hint?.name) { const n = hint.name.split(' ')[0]; ($('acct') as HTMLElement).textContent = n; ($('acctBtn') as HTMLElement).title = hint.name; ($('acctBtn') as HTMLElement).innerHTML = hint.picture ? `<img src="${hint.picture}" alt="" width="26" height="26" style="border-radius:50%" referrerpolicy="no-referrer">` : icon('user') } } catch { /* no hint */ }

// ---------- views ----------
let started = false
function enterEditor() {
  document.body.dataset.view = 'app'; location.hash = 'edit'
  if (!started) { started = true; attachCanvas($<HTMLCanvasElement>('view')); buildToolbox(); buildOptbar(); buildSide(); wire() } resizeView(); if (app.doc) fit()
}
function goHome() { document.body.dataset.view = 'home'; if (location.hash) history.replaceState(null, '', location.pathname); void renderRecent() }
on((w) => { if (w === 'opened') enterEditor(); if (w === 'doc:new') { updateDocUI(); if (started) { buildOptbar(); buildSide() } } if (w.startsWith('toast:')) { const [m, ms] = w.slice(6).split('|'); toastMsg(m!.replace(/\|\d+$/, ''), +(ms ?? 2600)) } if (w === 'view' || w === 'size') updateZoom(); if (w === 'commit') afterCommit() })
function updateDocUI() { const d = doc(); if (!d) return; $('docname').textContent = d.name; $('docsize').textContent = `${d.w} × ${d.h}`; updateZoom() }
const updateZoom = () => { $('zoomBtn').textContent = Math.round(app.zoom * 100) + '%'; if (doc()) $('docsize').textContent = `${doc().w} × ${doc().h}` }
$('brandBtn').onclick = (e) => { e.preventDefault(); goHome() }
$('openEd').onclick = () => { if (doc()) enterEditor(); else newDialog(); if (!doc()) { /* dialog creates doc then fires opened */ } }
$('heroOpen').onclick = async () => { const f = await pickFiles('image/*,.psd,.meepic,.svg,.heic', true); if (f.length) void openFiles(f) }
$('heroCam').onclick = async () => { const f = await pickFiles('image/*', false, true); if (f.length) void openFiles(f) }
$('heroNew').onclick = () => { newDialog() }
// If the New dialog is opened from the home view, make sure the editor appears once the doc exists (fire('opened') does it).
async function renderRecent() {
  try { const list = await listLocal(); $('recentSec').hidden = !list.length; const box = $('recent'); box.innerHTML = ''
    for (const s of list.slice(0, 12)) { const b = h('button', { class: 'rc', 'aria-label': 'Open ' + s.name }, h('img', { src: s.thumb, alt: '', loading: 'lazy' }), h('span', {}, s.name), h('small', {}, `${s.w} × ${s.h} · ${new Date(s.updated).toLocaleDateString()}`), h('button', { class: 'x', 'aria-label': 'Delete ' + s.name, html: icon('x', 14), onclick: async (e: Event) => { e.stopPropagation(); await delLocal(s.id); void renderRecent() } })); b.onclick = async () => { const r = await getLocal(s.id); if (r) { const d = (await openAny(new File([r.blob], s.name + '.meepic'))).doc!; d.id = s.id; setDoc(d); fire('opened') } }; box.append(b) } } catch { /* no storage */ }
}
// ---------- autosave ----------
let saveTimer: ReturnType<typeof setTimeout> | undefined
function afterCommit() { updateDocUI(); clearTimeout(saveTimer); $('saveState').textContent = 'Unsaved'; saveTimer = setTimeout(async () => { try { await saveLocal(doc()); $('saveState').textContent = 'Saved on this device'; if (localStorage.getItem(AUTO)) { drivePending = true; setTimeout(driveAuto, 3000) } } catch { $('saveState').textContent = 'Could not save here' } }, 2500) }
// ---------- File commands ----------
const addC = (c: Cmd) => cmds.unshift(c)
for (const c of [
  { id: 'new', menu: 'File', label: 'New…', keys: 'Ctrl+N', run: newDialog },
  { id: 'open', menu: 'File', label: 'Open…', keys: 'Ctrl+O', run: async () => { const f = await pickFiles('image/*,.psd,.meepic,.svg,.heic,.tif,.tiff', true); if (f.length) await openFiles(f) } },
  { id: 'camera', menu: 'File', label: 'Take a photo…', run: async () => { const f = await pickFiles('image/*', false, true); if (f.length) await openFiles(f) } },
  { id: 'drive-open', menu: 'File', label: 'Open from Google Drive…', run: driveOpen },
  { id: 'place', menu: 'File', label: 'Place picture as layer…', run: placeFiles },
  { id: 'save', menu: 'File', label: 'Save project (.meepic)', keys: 'Ctrl+S', run: saveProject },
  { id: 'drive-save', menu: 'File', label: 'Save to Google Drive', run: driveSave },
  { id: 'export', menu: 'File', label: 'Export as…', keys: 'Ctrl+Shift+S', run: () => exportDialog() },
  { id: 'export-drive', menu: 'File', label: 'Export to Google Drive…', run: () => exportDialog(async (b, name) => { await saveDrive(name, b) }) },
  { id: 'png', menu: 'File', label: 'Quick export PNG', run: () => quickExport('png') },
  { id: 'jpg', menu: 'File', label: 'Quick export JPEG', run: () => quickExport('jpeg') },
  { id: 'share', menu: 'File', label: 'Share…', run: shareImage },
  { id: 'home', menu: 'File', label: 'Close and go to start page', run: goHome },
] as Cmd[]) addC(c)
cmds.sort((a, b) => 0 * a.id.length - 0 * b.id.length)
async function driveErr(e: unknown) { const de = e as DriveError; if (de instanceof DriveError && de.code === 'signin') { toast('Sign in first, then try again.'); setTimeout(() => { location.href = '/account' }, 1200) } else toast(de.message || 'Google Drive failed.', 6000) }
// Once a picture has been saved to Drive, every later change is sent there by itself. Failures are retried forever.
/** Sends the Drive id of the saved file and a PNG preview, so other MeeBuilds Applications can show it. Never blocks the save. */
async function sendPreview(d: any, driveId: string) {
  try { const k = Math.min(1, 1600 / Math.max(d.w, d.h)), c = d.render(k) as HTMLCanvasElement, png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')); if (png) await savePreview(driveId, d.name + '.png', png) } catch { /* the project itself is saved; the preview is retried on the next save */ }
}
const AUTO = 'meepic.autodrive', IDS = 'meepic.driveIds'
const driveIds = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(IDS) ?? '{}') } catch { return {} } }
let drivePending = false, driveBusy = false
async function driveAuto() {
  if (driveBusy || !drivePending || document.hidden || !localStorage.getItem(AUTO)) return
  driveBusy = true
  try { const d = doc() as any, ids = driveIds(); ids[d.id] = await saveDrive(d.name + '.meepic', await writeMeePic(d), d.driveId ?? ids[d.id]); localStorage.setItem(IDS, JSON.stringify(ids)); void sendPreview(d, ids[d.id]!); drivePending = false; $('saveState').textContent = 'Saved on this device and in Drive' }
  catch { /* signed out, offline or token trouble: the next tick tries again */ } finally { driveBusy = false }
}
setInterval(driveAuto, 20000); addEventListener('online', driveAuto); addEventListener('focus', driveAuto)
async function driveSave() { busy(true, 'Saving to Drive…'); await nextFrame(); try { const d = doc() as any, b = await writeMeePic(d); const ids = driveIds(); d.driveId = ids[d.id] = await saveDrive(d.name + '.meepic', b, d.driveId ?? ids[d.id]); localStorage.setItem(IDS, JSON.stringify(ids)); localStorage.setItem(AUTO, '1'); void sendPreview(d, d.driveId); toast('Saved to Google Drive (folder MeePic). Later changes are saved there automatically.') } catch (e) { await driveErr(e) } finally { busy(false) } }
async function driveOpen() {
  busy(true, 'Reading Drive…'); let files; try { files = await listDrive() } catch (e) { busy(false); return driveErr(e) } busy(false)
  const list = h('div', { class: 'hlist' }, files.length ? '' : h('p', { class: 'note' }, 'No MeePic files in your Drive yet. Use File, Save to Google Drive.'))
  let close = () => {}; close = sheet('Open from Google Drive', h('div', {}, h('p', { class: 'note' }, 'Only files saved by MeePic are listed. They sit in a folder called MeePic.'), list))
  for (const f of files) list.append(h('button', { class: 'hrow', onclick: async () => { close(); busy(true, 'Downloading…'); try { const r = await openAny(new File([await readDrive(f.id)], f.name)); if (r.doc) { (r.doc as any).driveId = f.id; setDoc(r.doc); fire('opened') } } catch (e) { await driveErr(e) } finally { busy(false) } } }, `${f.name}  ·  ${new Date(f.modifiedTime).toLocaleDateString()}`))
}
/** Opened from another MeeBuilds Application ("Edit in MeePic" on a picture there): ?open=<Drive file id>. */
async function openFromLink(id: string, retry = true) {
  history.replaceState(null, '', location.pathname); busy(true, 'Opening your picture from Google Drive…')
  try { const r = await openAny(new File([await readDrive(id)], 'drive.meepic')); if (r.doc) { (r.doc as any).driveId = id; setDoc(r.doc); fire('opened') } else toast('That file could not be opened here.') }
  catch (e) { if (retry && e instanceof DriveError && e.code === 'signin') sessionStorage.setItem('meepic.pendingOpen', id); await driveErr(e) } finally { busy(false) }
}
// ---------- menus ----------
const MENUS = ['File', 'Edit', 'Image', 'Layer', 'Select', 'Filter', 'Adjust', 'View', 'Help']
function menuItems(name: string): MenuItem[] {
  const mk1 = (c: Cmd): MenuItem => ({ label: c.label, keys: c.keys ? K(c.keys) : undefined, run: () => void c.run() })
  const by = (m: string) => cmds.filter((c) => c.menu === m)
  if (name === 'Filter') { const gs: Record<string, MenuItem[]> = {}; for (const c of by('Filter')) { const [g, l] = c.label.split(': '); (gs[g!] ??= []).push({ label: l!, run: () => void c.run() }) } const sf: Record<string, MenuItem[]> = {}; for (const c of by('Smart filter')) { const [g, l] = c.label.split(': '); (sf[g!] ??= []).push({ label: l!, run: () => void c.run() }) } return [...Object.entries(gs).map(([g, sub]) => ({ label: g, sub })), { sep: true, label: '' }, { label: 'Smart filters (stay editable)', sub: Object.entries(sf).map(([g, sub]) => ({ label: g, sub })) }] }
  if (name === 'Layer') return [...by('Layer').map(mk1), { sep: true, label: '' }, { label: 'Layer style', sub: by('Layer style').map(mk1) }, { label: 'New adjustment layer', sub: by('Adjustment layer').map(mk1) }]
  if (name === 'Adjust') return [{ label: 'Looks', sub: Object.keys(LOOKS).map((k) => ({ label: k, run: () => applyLook(k) })) }, { sep: true, label: '' }, ...by('Adjust').map(mk1)]
  if (name === 'View') return [...by('View').map(mk1), { sep: true, label: '' }, { label: 'Colour theme', sub: ACCENTS.map(([a, n]) => ({ label: n, run: () => setAccent(a), checked: (document.documentElement.dataset.accent ?? '') === a })) }]
  return by(name).map(mk1)
}
const bar = $('menubar'); for (const m of MENUS) bar.append(h('button', { onclick: (e: Event) => { const b = e.currentTarget as HTMLElement; popMenu(b, menuItems(m)) } }, m))
$('menuBtn').onclick = (e) => popMenu(e.currentTarget as HTMLElement, MENUS.map((m) => ({ label: m, sub: menuItems(m) })))
$('undoBtn').onclick = () => run('undo'); $('redoBtn').onclick = () => run('redo'); $('exportBtn').onclick = () => exportDialog(); $('cmdBtn').onclick = () => openPalette()
$('zoomBtn').onclick = (e) => popMenu(e.currentTarget as HTMLElement, [['Fit on screen', 'zfit'], ['100%', 'z100'], ['200%', 'z200'], ['Zoom in', 'zin'], ['Zoom out', 'zout']].map(([l, id]) => ({ label: l!, run: () => run(id!) })))
$('sideBtn').onclick = () => { document.body.classList.add('sideopen'); setTab('layers') }
const run = (id: string) => void cmds.find((c) => c.id === id)?.run()
// ---------- command palette ----------
function openPalette() {
  const p = $('palette'); p.innerHTML = ''; p.classList.add('on'); const entries: { label: string; sub: string; run: () => void }[] = [...cmds.map((c) => ({ label: c.label.replace(': ', ' · '), sub: c.menu + (c.keys ? '  ' + K(c.keys) : ''), run: () => void c.run() })), ...[...app.tools.values()].map((t) => ({ label: 'Tool: ' + t.label, sub: t.key ?? '', run: () => selectTool(t.id) })), ...Object.keys(LOOKS).map((k) => ({ label: 'Look: ' + k, sub: 'One tap', run: () => applyLook(k) }))]
  const input = h('input', { type: 'text', placeholder: 'Type what you want to do…', 'aria-label': 'Search commands' }) as HTMLInputElement, ul = h('ul', { role: 'listbox' }); let sel = 0, shown: typeof entries = []
  const draw = () => { const q = input.value.toLowerCase().split(/\s+/).filter(Boolean); shown = entries.filter((e) => q.every((w) => (e.label + ' ' + e.sub).toLowerCase().includes(w))).slice(0, 40); sel = Math.min(sel, Math.max(0, shown.length - 1)); ul.innerHTML = ''; shown.forEach((e, i) => ul.append(h('li', { class: i === sel ? 'on' : '', role: 'option', onclick: () => go(i) }, h('span', {}, e.label), h('small', {}, e.sub)))); ul.children[sel]?.scrollIntoView({ block: 'nearest' }) }
  const close = () => { p.classList.remove('on'); p.innerHTML = '' }, go = (i: number) => { const e = shown[i]; close(); e?.run() }
  input.oninput = () => { sel = 0; draw() }; input.onkeydown = (e) => { if (e.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + 1); draw(); e.preventDefault() } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault() } else if (e.key === 'Enter') go(sel); else if (e.key === 'Escape') close() }
  p.onclick = (e) => { if (e.target === p) close() }; p.append(h('div', { class: 'pal' }, input, ul)); draw(); input.focus()
}
// ---------- pointer input ----------
function wire() {
  const cv = $<HTMLCanvasElement>('view'), ptrs = new Map<number, { x: number; y: number }>()
  let panning: { sx: number; sy: number; px: number; py: number } | null = null, space = false, toolDown = false, gesture: { d: number; cx: number; cy: number; z: number; px: number; py: number } | null = null, pend: ReturnType<typeof setTimeout> | undefined, lastTap = { t: 0, x: 0, y: 0 }, lastP: P | null = null
  const pt = (e: PointerEvent): P => { const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top; return { x: (sx - app.px) / app.zoom, y: (sy - app.py) / app.zoom, sx, sy, pressure: e.pressure || 0.5, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, touch: e.pointerType === 'touch' } }
  const startTool = (p: P) => { toolDown = true; tool().down?.(p) }
  cv.addEventListener('pointerdown', (e) => {
    if (!doc()) return; cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); const p = pt(e); lastP = p
    if (ptrs.size === 2) { clearTimeout(pend); if (toolDown) { tool().cancel?.(); try { doc().restore(doc().hi) } catch { /* nothing to restore */ } toolDown = false; fire('layers') } const [a, b] = [...ptrs.values()]; gesture = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), cx: (a!.x + b!.x) / 2, cy: (a!.y + b!.y) / 2, z: app.zoom, px: app.px, py: app.py }; return }
    if (e.button === 1 || space || app.tool === 'hand') { panning = { sx: e.clientX, sy: e.clientY, px: app.px, py: app.py }; cv.style.cursor = 'grabbing'; return }
    const now = performance.now(); p.dbl = now - lastTap.t < 380 && Math.hypot(p.sx - lastTap.x, p.sy - lastTap.y) < 26; lastTap = { t: now, x: p.sx, y: p.sy }
    if (app.tool === 'mask-none') return
    if (p.touch && !p.dbl) { pend = setTimeout(() => startTool(p), 70) } else startTool(p)
  })
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect(); app.hover = e.pointerType === 'mouse' ? { x: e.clientX - r.left, y: e.clientY - r.top } : null
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (gesture && ptrs.size >= 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y), cx = (a!.x + b!.x) / 2, cy = (a!.y + b!.y) / 2, nz = Math.max(0.02, Math.min(32, gesture.z * d / (gesture.d || 1))), k = nz / gesture.z, rr = cv.getBoundingClientRect(); app.zoom = nz; app.px = (cx - rr.left) - ((gesture.cx - rr.left) - gesture.px) * k; app.py = (cy - rr.top) - ((gesture.cy - rr.top) - gesture.py) * k; redraw(); updateZoom(); return }
    if (panning) { app.px = panning.px + e.clientX - panning.sx; app.py = panning.py + e.clientY - panning.sy; redraw(); return }
    const p = pt(e); lastP = p; if (doc()) { $('pos').textContent = `${Math.floor(p.x)}, ${Math.floor(p.y)}`; }
    if (!ptrs.has(e.pointerId)) { tool()?.hover?.(p); if (app.hover) redraw(); return }
    if (pend) { clearTimeout(pend); pend = undefined; if (!toolDown) startTool(p) }
    if (toolDown) { for (const ce of (e.getCoalescedEvents?.() ?? [e]).slice(0, 24)) tool().move?.(pt(ce)) } 
  })
  const end = (e: PointerEvent) => {
    ptrs.delete(e.pointerId); if (ptrs.size < 2) gesture = null
    if (panning) { panning = null; cv.style.cursor = ''; return }
    if (pend) { clearTimeout(pend); pend = undefined; if (!gesture && ptrs.size === 0) { const p = lastP ?? pt(e); startTool(p) } }
    if (toolDown && ptrs.size === 0) { toolDown = false; const p = pt(e); tool().up?.(p) }
    if (ptrs.size === 0) toolDown = false
  }
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('pointerleave', () => { app.hover = null; redraw() })
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); else { app.px -= e.shiftKey ? e.deltaY : e.deltaX; app.py -= e.shiftKey ? 0 : e.deltaY; redraw() } updateZoom() }, { passive: false })
  cv.addEventListener('contextmenu', (e) => {
    e.preventDefault(); if (!doc()) return
    const c = (id: string, label?: string): MenuItem => { const m = cmds.find((x) => x.id === id); return { label: label ?? m?.label ?? id, keys: m?.keys ? K(m.keys) : undefined, run: () => void m?.run() } }
    const sub = (label: string, ids: string[]): MenuItem => ({ label, sub: ids.map((i) => c(i)) })
    const l = doc().cur, hasSel = !!doc().sel
    const items: MenuItem[] = [c('undo'), { sep: true, label: '' }, c('cut'), c('copy'), c('paste'), { sep: true, label: '' },
      ...(hasSel ? [c('none', 'Deselect'), c('inv'), c('feather'), c('viacopy'), c('viacut'), c('sel2mask'), c('remove'), { sep: true, label: '' }] : [c('all')]),
      ...(l && l.kind !== 'group' ? [c('transform'), c('dup'), c('del'), sub('Arrange', ['up', 'down', 'top', 'bottom', 'merge']), sub('Layer style', cmds.filter((x) => x.menu === 'Layer style').map((x) => x.id)), { sep: true, label: '' }] : []),
      sub('Zoom', ['zin', 'zout', 'zfit', 'z100']), c('grid'), c('guide')]
    const r = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0, x: e.clientX, y: e.clientY }) } as unknown as HTMLElement
    popMenu(r, items)
  })
  // Pinch or Ctrl+wheel over the picture zooms the picture, never the whole page (Safari fires gesture events).
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) $('stage').addEventListener(ev, (e) => e.preventDefault())
  addEventListener('wheel', (e) => { if ((e.ctrlKey || e.metaKey) && document.body.dataset.view === 'app') e.preventDefault() }, { passive: false })
  // long-press to set the clone source on touch
  new ResizeObserver(() => resizeView()).observe($('stage')); addEventListener('resize', resizeView)
  addEventListener('keydown', (e) => keydown(e, (v) => { space = v })); addEventListener('keyup', (e) => { if (e.code === 'Space') { space = false } })
  addEventListener('paste', (e) => { if ((e.target as HTMLElement)?.matches?.('input,textarea')) return; const f = Array.from(e.clipboardData?.files ?? []).filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); void openFiles(doc() ? [] : f); if (doc()) void Promise.all(f.map((x) => openAny(x))).then((rs) => rs.forEach((r) => r.image && cmdsPlace(r.image))) } })
  const cmdsPlace = (c: HTMLCanvasElement) => import('./commands').then((m) => m.placeImage(c, 'Pasted'))
  $('docname').onclick = () => dialog({ title: 'Rename picture', fields: [{ key: 'n', label: 'Name', type: 'text', def: doc().name }], onOk: (v) => { doc().name = String(v.n).slice(0, 80) || doc().name; updateDocUI() } })
  void setCloneSource
}
function keydown(e: KeyboardEvent, setSpace: (v: boolean) => void) {
  if (document.body.dataset.view !== 'app' || !doc()) return; const t = e.target as HTMLElement
  if (t.matches?.('input[type=text],input[type=number],textarea,select') ) return
  if ($('modal').classList.contains('on') || $('palette').classList.contains('on')) return
  const mod = e.ctrlKey || e.metaKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (e.code === 'Space' && !mod) { setSpace(true); e.preventDefault(); return }
  if (mod && key === 'k') { e.preventDefault(); openPalette(); return }
  const combo = (mod ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (key.length === 1 ? key.toUpperCase() : key === 'Backspace' ? 'Backspace' : key)
  const norm = (s: string) => s.replace('Ctrl+Alt+Shift+', 'Ctrl+Alt+Shift+').toLowerCase()
  const cmd = cmds.find((c) => c.keys && norm(c.keys) === norm(combo)) ?? (mod && key === 'y' ? cmds.find((c) => c.id === 'redo') : undefined) ?? (mod && key === '=' ? cmds.find((c) => c.id === 'zin') : undefined) ?? (mod && key === '+' ? cmds.find((c) => c.id === 'zin') : undefined)
  if (cmd) { e.preventDefault(); void cmd.run(); return }
  if (mod) return
  if (key === 'Enter') { tool().enter?.(); e.preventDefault(); return }
  if (key === 'Escape') { if (xf.on || crop.r || ['poly', 'pen'].includes(app.tool)) tool().cancel?.(); else if (doc().sel) run('none'); return }
  if (key === 'x') { swapColors(); return } if (key === 'd') { app.fg = '#000000'; app.bg = '#ffffff'; fire('color'); return }
  if (key === '[' || key === ']') { const ns = tool().ns ?? tool().id; if (['brush', 'retouch', 'liquify'].includes(ns)) { const cur = opt<number>(tool().id, 'size'); setOpt(tool().id, 'size', Math.max(1, Math.round(key === ']' ? cur * 1.15 + 1 : cur / 1.15 - 1))); buildOptbar() } return }
  if (/^[0-9]$/.test(key) && ['brush', 'eraser', 'pencil'].includes(app.tool)) { setOpt(app.tool, 'opacity', key === '0' ? 1 : +key / 10); buildOptbar(); return }
  if (key === '+' || key === '=') { zoomAt(1.25); return } if (key === '-') { zoomAt(0.8); return } if (key === '0') { fit(); return } if (key === '1') { run('z100'); return }
  if (app.tool === 'move' && key.startsWith('Arrow') && doc().cur) { const l = doc().cur!, n = e.shiftKey ? 10 : 1; if (key === 'ArrowLeft') l.x -= n; if (key === 'ArrowRight') l.x += n; if (key === 'ArrowUp') l.y -= n; if (key === 'ArrowDown') l.y += n; doc().touch(l); fire('doc'); e.preventDefault(); clearTimeout((keydown as any)._t); (keydown as any)._t = setTimeout(() => { import('./app').then((m) => m.commit('Nudge layer')) }, 400); return }
  const same = [...app.tools.values()].filter((t) => t.key?.toLowerCase() === key); if (same.length) { const i = same.findIndex((t) => t.id === app.tool); selectTool(same[(i + 1) % same.length]!.id) }
  if (key === 'Delete' || key === 'Backspace') { /* handled by command list */ }
}
addEventListener('keyup', (e) => { if (e.code === 'Space') { /* pan handled by closure */ } })
// ---------- drag and drop ----------
addEventListener('dragover', (e) => { e.preventDefault() }); addEventListener('drop', (e) => { e.preventDefault(); const fs = Array.from(e.dataTransfer?.files ?? []); if (fs.length) { if (doc() && document.body.dataset.view === 'app') void import('./commands').then(async (m) => { for (const f of fs) { try { const r = await openAny(f); const c = r.image ?? r.doc?.render(1); if (c) m.placeImage(c, f.name) } catch (err) { toast((err as Error).message) } } }); else void openFiles(fs) } })
// ---------- boot ----------
addEventListener('beforeunload', (e) => { if (doc()?.dirty && $('saveState').textContent === 'Unsaved') { e.preventDefault() } })
const splash = $('splash'); setTimeout(() => { splash.classList.add('out'); setTimeout(() => splash.remove(), 600) }, 1100)
{ const o = new URLSearchParams(location.search).get('open'); if (o && /^[\w-]{10,}$/.test(o)) void openFromLink(o); else { const p = sessionStorage.getItem('meepic.pendingOpen'); if (p) { sessionStorage.removeItem('meepic.pendingOpen'); void openFromLink(p, false) } } }
void renderRecent(); if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => undefined)
if (location.hash === '#edit') { /* a reload in the editor goes to the start page where recent pictures wait */ history.replaceState(null, '', location.pathname) }
;(window as any).__meepic = { fmt: () => import('./formats'), app, newDoc, setDoc, openFiles, cmds, selectTool, toScreen, applyCrop, applyTransform, setXf, pasteFromClipboard, fire, LOOKS }
