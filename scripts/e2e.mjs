// End-to-end checks in headless Chromium against `vite preview` (npm run build && npx vite preview --port 4173).
import { createRequire } from 'node:module'
const require = createRequire(process.env.PW_ROOT ? process.env.PW_ROOT + '/' : import.meta.url)
const { chromium } = require('playwright')
const URL_ = process.env.URL || 'http://127.0.0.1:4173/', SHOTS = process.env.SHOTS || '/tmp/shots'
let pass = 0, fail = 0; const errs = []
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m) } }
const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1360, height: 820 }, acceptDownloads: true }), p = await ctx.newPage()
p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
await p.goto(URL_); await p.waitForTimeout(1500)
const ev = (f, a) => p.evaluate(f, a)
const newDoc = (w, h, bg = 'white') => ev(([w, h, bg]) => window.__meepic.newDoc(w, h, bg), [w, h, bg])
const scr = (x, y) => ev(([x, y]) => { const m = window.__meepic, [sx, sy] = m.toScreen(x, y), r = document.getElementById('view').getBoundingClientRect(); return [r.left + sx, r.top + sy] }, [x, y])
const px = (x, y) => ev(([x, y]) => { const c = window.__meepic.app.doc.render(1); return Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data) }, [x, y])
const drag = async (a, bb, steps = 8) => { const [x0, y0] = await scr(...a), [x1, y1] = await scr(...bb); await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= steps; i++) await p.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await p.mouse.up() }
const tool = async (id) => { await ev((id) => window.__meepic.selectTool(id), id); await p.waitForTimeout(60) }
const layers = () => ev(() => window.__meepic.app.doc.layers.length)
const cmd = (id) => ev((id) => window.__meepic.cmds.find((c) => c.id === id).run(), id)

await newDoc(800, 600); await p.waitForTimeout(500)
ok(await layers() === 1, 'new doc has one layer'); ok((await px(10, 10))[0] === 255, 'new doc is white')
// brush
await ev(() => { const a = window.__meepic.app; a.fg = '#ff0000'; window.__meepic.fire('color') }); await tool('brush')
await ev(() => { window.__meepic.selectTool('brush') }); await p.evaluate(() => { const m = window.__meepic; localStorage.removeItem('x') })
await drag([100, 100], [300, 100]); const bp = await px(200, 100); ok(bp[0] > 200 && bp[1] < 80, 'brush paints foreground colour ' + bp)
// undo / redo
await cmd('undo'); ok((await px(200, 100))[1] > 200, 'undo removes stroke'); await cmd('redo'); ok((await px(200, 100))[1] < 80, 'redo restores stroke')
// eraser
await tool('eraser'); await drag([100, 100], [300, 100]); const ep = await px(200, 100); ok(ep[3] === 255 && ep[0] === 255 && ep[1] > 200 || ep[3] < 255, 'eraser removes paint (white bg layer erased to transparent or white) ' + ep)
// rect selection + fill
await cmd('undo'); await tool('marquee'); await drag([400, 300], [600, 450]); const hasSel = await ev(() => !!window.__meepic.app.doc.sel); ok(hasSel, 'marquee makes a selection')
await ev(() => { window.__meepic.app.fg = '#0000ff' }); await cmd('fillfg'); ok((await px(500, 380))[2] === 255 && (await px(500, 380))[0] === 0, 'fill selection blue'); ok((await px(350, 380))[0] === 255, 'outside selection untouched')
await cmd('inv'); await cmd('none'); ok(!(await ev(() => !!window.__meepic.app.doc.sel)), 'deselect')
// gradient
await tool('gradient'); await ev(() => { window.__meepic.app.fg = '#000000'; window.__meepic.app.bg = '#ffffff' }); await drag([50, 500], [750, 500]); const g1 = await px(60, 520), g2 = await px(740, 520); ok(g1[0] < 60 && g2[0] > 200, 'gradient fg to bg ' + g1 + ' ' + g2)
// text
await cmd('undo'); const n0 = await layers(); await tool('text'); const [tx, ty] = await scr(100, 200); await p.mouse.click(tx, ty); await p.waitForTimeout(200); ok(await layers() === n0 + 1, 'text tool adds a layer'); ok(await ev(() => window.__meepic.app.doc.cur.kind) === 'text', 'layer is text')
// shape
await tool('shape'); await drag([500, 50], [700, 200]); ok(await ev(() => window.__meepic.app.doc.cur.kind) === 'shape', 'shape layer')
// adjustment layer
const before = await px(60, 520); await cmd('adjl_invert'); const after = await px(60, 520); ok(Math.abs(before[0] - after[0]) > 100, 'invert adjustment layer changes pixels'); ok(await ev(() => window.__meepic.app.doc.cur.kind) === 'adjust', 'adjust layer kind')
await cmd('undo')
// every adjustment and filter on a photo-like layer must not throw
await ev(() => { const m = window.__meepic, d = m.app.doc; d.active = d.layers[0].id })
for (const id of await ev(() => window.__meepic.cmds.filter((c) => c.id.startsWith('adjl_') && c.id !== 'adjl_cube').map((c) => c.id))) { await cmd(id); await p.waitForTimeout(15) }
ok(true, 'all adjustment layers can be added'); await ev(() => { const d = window.__meepic.app.doc; d.layers = d.layers.filter((l) => l.kind !== 'adjust') ; d.invalidate() })
// filter dialog apply
await ev(() => window.__meepic.app.doc.active = window.__meepic.app.doc.layers[0].id)
await cmd('flt_gaussianBlur'); await p.waitForSelector('.dlg'); await p.click('.dlg .btn.pri'); await p.waitForTimeout(600); ok(!(await p.$('.dlg')), 'filter dialog closes after apply')
// export png
await cmd('export'); await p.waitForSelector('.dlg'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.dlg .btn.pri')]); ok(dl.suggestedFilename().endsWith('.png'), 'export downloads png ' + dl.suggestedFilename())
// roundtrips in page
const rt = await ev(async () => {
  const m = window.__meepic, f = await import('/assets/' + [...document.scripts].length ? '' : '').catch(() => null); void f
  return null
})
// meepic + psd roundtrip using the real encoders through the page's bundle
const res = await ev(async () => {
  const m = window.__meepic, d = m.app.doc, out = {}
  const { encode } = await window.__meepic.fmt()
  const mp = await encode(d, { format: 'meepic', quality: 1, scale: 1, bg: null }), r1 = await m.openFiles([new File([mp], 'a.meepic')]); void r1
  out.meepicLayers = m.app.doc.layers.length
  const psd = await encode(d, { format: 'psd', quality: 1, scale: 1, bg: null }); out.psdSize = psd.size
  const back = await (await window.__meepic.fmt()).openAny(new File([psd], 'a.psd')); out.psdLayers = back.doc.layers.length; out.psdW = back.doc.w
  for (const k of ['jpeg', 'webp', 'bmp', 'ico', 'svg', 'pdf']) { const b = await encode(d, { format: k, quality: .8, scale: .5, bg: '#ffffff' }); out[k] = b.size }
  return out
})
ok(res.meepicLayers >= 2, 'meepic round trip keeps layers ' + res.meepicLayers); ok(res.psdLayers >= 2 && res.psdW === 800, 'psd round trip ' + JSON.stringify(res)); ok(res.jpeg > 100 && res.webp > 100 && res.bmp > 1000 && res.ico > 100 && res.svg > 100 && res.pdf > 100, 'all export formats produce data ' + JSON.stringify(res))
await p.screenshot({ path: SHOTS + '/e2e-desktop.png' })
// phone
const ph = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), pp = await ph.newPage()
pp.on('pageerror', (e) => errs.push('phone: ' + e.message)); await pp.goto(URL_); await pp.waitForTimeout(1500); await pp.screenshot({ path: SHOTS + '/phone-home.png' })
await pp.evaluate(() => window.__meepic.newDoc(1080, 1350, 'white')); await pp.waitForTimeout(500); await pp.screenshot({ path: SHOTS + '/phone-editor.png' })
await pp.click('#sideBtn'); await pp.waitForTimeout(400); await pp.screenshot({ path: SHOTS + '/phone-layers.png' })
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors'); console.log(`${pass} passed, ${fail} failed`)
await b.close(); process.exit(fail || errs.length ? 1 : 0)
