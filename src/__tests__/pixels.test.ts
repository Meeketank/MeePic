import { describe, it, expect } from 'vitest'
import { ADJUSTMENTS, FILTERS, applyAdjust, applyFilter } from '../pixels'

const img = () => { const d = new Uint8ClampedArray(16 * 16 * 4); for (let i = 0; i < d.length; i += 4) { d[i] = (i * 7) % 256; d[i + 1] = (i * 13) % 256; d[i + 2] = (i * 3) % 256; d[i + 3] = 255 } return { data: d, width: 16, height: 16 } as unknown as ImageData }
const ok = (a: ImageData) => a.data.every((v) => Number.isFinite(v))

describe('pixels', () => {
  it('every adjustment runs with its defaults', () => { for (const [k, def] of Object.entries(ADJUSTMENTS)) { const i = img(); applyAdjust(i, k, { ...def.def }); expect(ok(i), k).toBe(true) } })
  it('every filter runs with its defaults', () => { for (const [k, def] of Object.entries(FILTERS)) { const i = img(); applyFilter(i, k, { ...def.def }); expect(ok(i), k).toBe(true) } })
  it('invert twice restores the image', () => { const i = img(), o = Uint8ClampedArray.from(i.data); applyAdjust(i, 'invert', {}); applyAdjust(i, 'invert', {}); expect([...i.data]).toEqual([...o]) })
})
