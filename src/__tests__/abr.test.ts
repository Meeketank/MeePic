import { describe, it, expect } from 'vitest'
import { parseAbr } from '../abr'

const u16 = (n: number) => [(n >> 8) & 255, n & 255], u32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]
const pix = (w: number, h: number) => Array.from({ length: w * h }, (_, i) => (i * 7) % 256)
const packRows = (px: number[], w: number, h: number) => { const lens: number[] = [], rows: number[] = []; for (let y = 0; y < h; y++) { const r = [w - 1, ...px.slice(y * w, y * w + w)]; lens.push(...u16(r.length)); rows.push(...r) } return [...lens, ...rows] }

describe('abr', () => {
  it('reads a version 1 sampled brush, raw and run-length', () => {
    for (const rle of [0, 1]) {
      const w = 5, h = 4, px = pix(w, h), data = rle ? packRows(px, w, h) : px
      const body = [...u32(0), ...u16(25), 0, ...u16(0), ...u16(0), ...u16(h), ...u16(w), ...u32(0), ...u32(0), ...u32(h), ...u32(w), ...u16(8), rle, ...data]
      const file = new Uint8Array([...u16(1), ...u16(1), ...u16(2), ...u32(body.length), ...body])
      const t = parseAbr(file.buffer)
      expect(t.length).toBe(1); expect(t[0]!.w).toBe(5); expect(Array.from(t[0]!.alpha)).toEqual(px); expect(t[0]!.spacing).toBe(25)
    }
  })
  it('reads a version 6 sample section', () => {
    const w = 6, h = 3, px = pix(w, h), brush = [...new Array(301).fill(0), ...u32(0), ...u32(0), ...u32(h), ...u32(w), ...u16(8), 0, ...px]
    const pad = (4 - (brush.length % 4)) % 4, samp = [...u32(brush.length), ...brush, ...new Array(pad).fill(0)]
    const file = new Uint8Array([...u16(6), ...u16(2), ...[0x38, 0x42, 0x49, 0x4d], ...[0x73, 0x61, 0x6d, 0x70], ...u32(samp.length), ...samp])
    const t = parseAbr(file.buffer)
    expect(t.length).toBe(1); expect(Array.from(t[0]!.alpha)).toEqual(px)
  })
})
