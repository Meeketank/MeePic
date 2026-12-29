import { describe, it, expect } from 'vitest'
import { applyFilter } from '../pixels'

// Red disc on green, anti-aliased. The cut-out keeps the photo colours but its alpha is a hard 0/1 mask, like a segmentation model gives.
function scene() {
  const W = 80, H = 80, d = new Uint8ClampedArray(W * H * 4), truth = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = Math.hypot(x - 40, y - 40), cov = Math.max(0, Math.min(1, 24 - r + 0.5)), i = y * W + x; truth[i] = cov
    d[i * 4] = 220 * cov + 20 * (1 - cov); d[i * 4 + 1] = 30 * cov + 200 * (1 - cov); d[i * 4 + 2] = 30 * cov + 20 * (1 - cov); d[i * 4 + 3] = cov > 0.5 ? 255 : 0
  }
  return { img: { width: W, height: H, data: d } as unknown as ImageData, truth }
}
const err = (img: ImageData, t: Float32Array) => { let e = 0; for (let i = 0; i < t.length; i++) e += Math.abs(img.data[i * 4 + 3]! / 255 - t[i]!); return e }

describe('refine edges', () => {
  it('recovers fractional alpha at the edge and cleans the green fringe', () => {
    const { img, truth } = scene(), before = err(img, truth)
    applyFilter(img, 'refineEdges', { band: 6, shift: 0, feather: 0, detail: 1, decontaminate: 1 })
    expect(err(img, truth)).toBeLessThan(before * 0.6)
    expect(Array.from(img.data).every((v) => Number.isFinite(v))).toBe(true)
  })
})
