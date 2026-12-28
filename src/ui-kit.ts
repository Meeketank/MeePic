// Small DOM helpers: element builder, form dialogs with live preview, modal sheets, toasts, menus.
import { icon } from './icons'
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v); else e.setAttribute(k, v === true ? '' : String(v)) }
  for (const c of kids) if (c) e.append(c)
  return e
}
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export function toastMsg(msg: string, ms = 2600) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout((toastMsg as any)._t); (toastMsg as any)._t = setTimeout(() => t.classList.remove('on'), ms) }

export interface Field { key: string; label: string; type: 'range' | 'check' | 'select' | 'color' | 'number' | 'text' | 'note'; min?: number; max?: number; step?: number; def?: any; options?: [string, string][]; text?: string }
/** Build the controls for a list of fields. onChange fires with the whole value object on any change. */
export function fieldsEl(fields: Field[], vals: Record<string, any>, onChange: (key: string) => void): HTMLElement {
  const root = h('div', { class: 'fields' })
  for (const f of fields) {
    if (f.type === 'note') { root.append(h('p', { class: 'note' }, f.text ?? f.label)); continue }
    const id = 'f_' + f.key + Math.random().toString(36).slice(2, 6)
    let input: HTMLElement
    if (f.type === 'range') {
      const out = h('output', {}, fmt(vals[f.key], f.step)), r = h('input', { type: 'range', id, min: f.min, max: f.max, step: f.step ?? 1, value: vals[f.key] }) as HTMLInputElement
      r.addEventListener('input', () => { vals[f.key] = +r.value; out.textContent = fmt(+r.value, f.step); onChange(f.key) })
      const n = h('input', { type: 'number', class: 'num', min: f.min, max: f.max, step: f.step ?? 1, value: vals[f.key], 'aria-label': f.label }) as HTMLInputElement
      n.addEventListener('change', () => { const v = Math.max(f.min ?? -1e9, Math.min(f.max ?? 1e9, +n.value)); vals[f.key] = v; r.value = String(v); n.value = String(v); out.textContent = fmt(v, f.step); onChange(f.key) })
      r.addEventListener('input', () => { n.value = String(+r.value) })
      root.append(h('label', { class: 'fld', for: id }, h('span', { class: 'fl' }, f.label), r, n)); continue
    } else if (f.type === 'check') { input = h('input', { type: 'checkbox', id, checked: !!vals[f.key] }); input.addEventListener('change', () => { vals[f.key] = (input as HTMLInputElement).checked; onChange(f.key) }); root.append(h('label', { class: 'fld chk', for: id }, input, h('span', { class: 'fl' }, f.label))); continue }
    else if (f.type === 'select') { input = h('select', { id }, ...(f.options ?? []).map(([v, l]) => h('option', { value: v, selected: String(vals[f.key]) === v }, l))); input.addEventListener('change', () => { const v = (input as HTMLSelectElement).value; vals[f.key] = typeof f.def === 'number' ? +v : v; onChange(f.key) }) }
    else if (f.type === 'color') { input = h('input', { type: 'color', id, value: vals[f.key] }); input.addEventListener('input', () => { vals[f.key] = (input as HTMLInputElement).value; onChange(f.key) }) }
    else { input = h('input', { type: f.type === 'number' ? 'number' : 'text', id, value: vals[f.key], min: f.min, max: f.max, step: f.step }); input.addEventListener('input', () => { const v = (input as HTMLInputElement).value; vals[f.key] = f.type === 'number' ? +v : v; onChange(f.key) }) }
    root.append(h('label', { class: 'fld', for: id }, h('span', { class: 'fl' }, f.label), input))
  }
  return root
}
const fmt = (v: number, step = 1) => (step < 1 ? (+v).toFixed(step < 0.1 ? 2 : 1) : String(Math.round(v)))
export interface DlgOpts { title: string; fields: Field[]; vals?: Record<string, any>; ok?: string; onChange?: (v: Record<string, any>) => void; onOk: (v: Record<string, any>) => void | Promise<void>; onCancel?: () => void; extra?: HTMLElement; wide?: boolean; noCancel?: boolean }
export function dialog(o: DlgOpts) {
  const vals = o.vals ?? Object.fromEntries(o.fields.filter((f) => f.type !== 'note').map((f) => [f.key, f.def]))
  const back = $('modal'); back.innerHTML = ''; back.classList.add('on')
  const close = (ok: boolean) => { back.classList.remove('on'); back.innerHTML = ''; document.removeEventListener('keydown', key); if (!ok) o.onCancel?.() }
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false); if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA' && (e.target as HTMLElement).tagName !== 'SELECT') { e.preventDefault(); void go() } }
  let busy = false; const go = async () => { if (busy) return; busy = true; try { await o.onOk(vals); close(true) } finally { busy = false } }
  const body = h('div', { class: 'dlg' + (o.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title },
    h('div', { class: 'dh' }, h('b', {}, o.title), h('button', { class: 'ib', 'aria-label': 'Close', onclick: () => close(false), html: icon('x', 18) })),
    h('div', { class: 'db' }, o.extra ?? null, fieldsEl(o.fields, vals, () => o.onChange?.(vals))),
    h('div', { class: 'df' }, o.noCancel ? null : h('button', { class: 'btn', onclick: () => close(false) }, 'Cancel'), h('button', { class: 'btn pri', onclick: () => void go() }, o.ok ?? 'Apply')))
  back.append(body); back.onclick = (e) => { if (e.target === back) close(false) }; document.addEventListener('keydown', key)
  o.onChange?.(vals); setTimeout(() => body.querySelector<HTMLElement>('input,select,button.pri')?.focus({ preventScroll: true }), 30)
  return { close: () => close(true), vals }
}
export function sheet(title: string, content: HTMLElement, onClose?: () => void) {
  const back = $('modal'); back.innerHTML = ''; back.classList.add('on'); const close = () => { back.classList.remove('on'); back.innerHTML = ''; document.removeEventListener('keydown', key); onClose?.() }
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
  back.append(h('div', { class: 'dlg wide', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'dh' }, h('b', {}, title), h('button', { class: 'ib', 'aria-label': 'Close', onclick: close, html: icon('x', 18) })), h('div', { class: 'db' }, content)))
  back.onclick = (e) => { if (e.target === back) close() }; document.addEventListener('keydown', key); return close
}
export function confirmBox(title: string, text: string, ok = 'OK'): Promise<boolean> { return new Promise((res) => { let done = false; dialog({ title, fields: [{ key: 'n', label: text, type: 'note' }], ok, onOk: () => { done = true; res(true) }, onCancel: () => { if (!done) res(false) } }) }) }
export interface MenuItem { label: string; run?: () => void; keys?: string; sub?: MenuItem[]; sep?: boolean; disabled?: boolean; checked?: boolean }
export function popMenu(anchor: HTMLElement, items: MenuItem[]) {
  closeMenu(); const m = $('menu'); m.innerHTML = ''
  const build = (list: MenuItem[], parent: HTMLElement) => { for (const it of list) { if (it.sep) { parent.append(h('hr')); continue } const row = h('button', { class: 'mi', disabled: it.disabled, role: 'menuitem' }, h('span', {}, (it.checked ? '✓ ' : '') + it.label), it.keys ? h('kbd', {}, it.keys) : it.sub ? h('span', { class: 'arr' }, '›') : null)
    if (it.sub) { const subEl = h('div', { class: 'submenu' }); build(it.sub, subEl); const wrap = h('div', { class: 'sw' }, row, subEl); row.addEventListener('click', () => wrap.classList.toggle('open')); parent.append(wrap) } else { row.addEventListener('click', () => { closeMenu(); it.run?.() }); parent.append(row) } } }
  build(items, m); m.classList.add('on'); const r = anchor.getBoundingClientRect(); const mobile = innerWidth < 700
  m.style.left = mobile ? '8px' : Math.min(r.left, innerWidth - 270) + 'px'; m.style.top = mobile ? 'auto' : r.bottom + 4 + 'px'; m.style.bottom = mobile ? '8px' : 'auto'; m.style.right = mobile ? '8px' : 'auto'; m.style.maxHeight = mobile ? '70vh' : innerHeight - r.bottom - 14 + 'px'
  if (!mobile) { const mh = Math.min(m.scrollHeight, innerHeight - 16); if (r.bottom + 4 + mh > innerHeight - 8) m.style.top = Math.max(8, innerHeight - mh - 8) + 'px'; m.style.maxHeight = innerHeight - 16 + 'px' }
  setTimeout(() => { const off = (e: Event) => { if (!m.contains(e.target as Node)) { closeMenu(); document.removeEventListener('pointerdown', off, true) } }; document.addEventListener('pointerdown', off, true) }, 0)
}
export const closeMenu = () => { const m = $('menu'); m.classList.remove('on'); m.innerHTML = '' }
export function busy(on: boolean, msg = 'Working') { const b = $('busy'); b.hidden = !on; $('busyMsg').textContent = msg }
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)))
export function download(blob: Blob, name: string) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 4000) }
export function pickFiles(accept: string, multiple = false, capture = false): Promise<File[]> { return new Promise((res) => { const i = h('input', { type: 'file', accept, multiple, capture: capture ? 'environment' : undefined, style: { display: 'none' } }) as HTMLInputElement; i.addEventListener('change', () => { res(Array.from(i.files ?? [])); i.remove() }); i.addEventListener('cancel', () => { res([]); i.remove() }); document.body.append(i); i.click() }) }
