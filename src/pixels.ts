// Pixel maths: colour adjustments and filters on RGBA ImageData. Pure functions, no DOM, so they are unit tested in node.
export type Px = { data: Uint8ClampedArray; width: number; height: number }
export type Params = Record<string, any>
const clamp = (v: number, a = 0, b = 255) => (v < a ? a : v > b ? b : v)
const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b
export function hex2rgb(h: string): [number, number, number] { const m = /^#?([0-9a-f]{6})$/i.exec(h) ?? /^#?([0-9a-f]{3})$/i.exec(h); if (!m) return [0, 0, 0]; let s = m[1]!; if (s.length === 3) s = s.split('').map((c) => c + c).join(''); const n = parseInt(s, 16); return [n >> 16, (n >> 8) & 255, n & 255] }
export function rgb2hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6 }
  return [h, s, l]
}
function h2c(p: number, q: number, t: number) { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
export function hsl2rgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  return [h2c(p, q, h + 1 / 3) * 255, h2c(p, q, h) * 255, h2c(p, q, h - 1 / 3) * 255]
}
/** Monotone cubic interpolation through control points (x,y in 0..255) into a 256 entry table. */
export function curveLut(pts: [number, number][]): Uint8ClampedArray {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length, lut = new Uint8ClampedArray(256)
  if (n < 2) { for (let i = 0; i < 256; i++) lut[i] = i; return lut }
  const dx: number[] = [], m: number[] = [], t: number[] = new Array(n).fill(0)
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1]![0] - p[i]![0] || 1e-6; m[i] = (p[i + 1]![1] - p[i]![1]) / dx[i]! }
  t[0] = m[0]!; t[n - 1] = m[n - 2]!
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2
  for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = 0; t[i + 1] = 0 } else { const a = t[i]! / m[i]!, b = t[i + 1]! / m[i]!, s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]!; t[i + 1] = k * b * m[i]! } } }
  let seg = 0
  for (let x = 0; x < 256; x++) {
    if (x <= p[0]![0]) { lut[x] = p[0]![1]; continue }
    if (x >= p[n - 1]![0]) { lut[x] = p[n - 1]![1]; continue }
    while (seg < n - 2 && x > p[seg + 1]![0]) seg++
    const h = dx[seg]!, u = (x - p[seg]![0]) / h, u2 = u * u, u3 = u2 * u
    lut[x] = (2 * u3 - 3 * u2 + 1) * p[seg]![1] + (u3 - 2 * u2 + u) * h * t[seg]! + (-2 * u3 + 3 * u2) * p[seg + 1]![1] + (u3 - u2) * h * t[seg + 1]!
  }
  return lut
}
/** Parse an Adobe/Resolve .cube 3D LUT. Returns the size and an RGB float table, or null when it is not one. */
export function parseCube(text: string): { size: number; table: Float32Array } | null {
  let size = 0; const v: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === '#') continue
    const m = /^LUT_3D_SIZE\s+(\d+)/i.exec(l); if (m) { size = +m[1]!; continue }
    if (/^[A-Z_]+/i.test(l) && !/^[-+\d.]/.test(l)) continue
    const p = l.split(/\s+/).map(Number); if (p.length >= 3 && p.every((x) => Number.isFinite(x))) v.push(p[0]!, p[1]!, p[2]!)
  }
  if (!size || v.length !== size ** 3 * 3) return null
  return { size, table: Float32Array.from(v) }
}
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a || 1), 0, 1) * 1; return t * t * (3 - 2 * t) }

export const ADJUSTMENTS: Record<string, { label: string; def: Params; ranges?: Record<string, [number, number, number]> }> = {
  brightnessContrast: { label: 'Brightness / Contrast', def: { brightness: 0, contrast: 0 }, ranges: { brightness: [-100, 100, 1], contrast: [-100, 100, 1] } },
  exposure: { label: 'Exposure', def: { exposure: 0, offset: 0, gamma: 1 }, ranges: { exposure: [-4, 4, 0.05], offset: [-0.5, 0.5, 0.01], gamma: [0.2, 3, 0.01] } },
  levels: { label: 'Levels', def: { inBlack: 0, gamma: 1, inWhite: 255, outBlack: 0, outWhite: 255 }, ranges: { inBlack: [0, 254, 1], gamma: [0.1, 4, 0.01], inWhite: [1, 255, 1], outBlack: [0, 254, 1], outWhite: [1, 255, 1] } },
  curves: { label: 'Curves', def: { rgb: [[0, 0], [255, 255]], r: [[0, 0], [255, 255]], g: [[0, 0], [255, 255]], b: [[0, 0], [255, 255]] } },
  hueSat: { label: 'Hue / Saturation', def: { hue: 0, saturation: 0, lightness: 0 }, ranges: { hue: [-180, 180, 1], saturation: [-100, 100, 1], lightness: [-100, 100, 1] } },
  vibrance: { label: 'Vibrance', def: { vibrance: 0, saturation: 0 }, ranges: { vibrance: [-100, 100, 1], saturation: [-100, 100, 1] } },
  temperature: { label: 'Temperature / Tint', def: { temperature: 0, tint: 0 }, ranges: { temperature: [-100, 100, 1], tint: [-100, 100, 1] } },
  colorBalance: { label: 'Color Balance', def: { shR: 0, shG: 0, shB: 0, miR: 0, miG: 0, miB: 0, hiR: 0, hiG: 0, hiB: 0 }, ranges: Object.fromEntries(['shR', 'shG', 'shB', 'miR', 'miG', 'miB', 'hiR', 'hiG', 'hiB'].map((k) => [k, [-100, 100, 1] as [number, number, number]])) },
  blackWhite: { label: 'Black & White', def: { r: 40, y: 60, g: 40, c: 60, b: 20, m: 80, tint: false, tintColor: '#c9a46a', tintAmount: 40 }, ranges: { r: [-200, 300, 1], y: [-200, 300, 1], g: [-200, 300, 1], c: [-200, 300, 1], b: [-200, 300, 1], m: [-200, 300, 1], tintAmount: [0, 100, 1] } },
  channelMixer: { label: 'Channel Mixer', def: { rr: 100, rg: 0, rb: 0, gr: 0, gg: 100, gb: 0, br: 0, bg: 0, bb: 100 }, ranges: Object.fromEntries(['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'].map((k) => [k, [-200, 200, 1] as [number, number, number]])) },
  gradientMap: { label: 'Gradient Map', def: { from: '#000000', mid: '#ff5a3c', to: '#ffffff', useMid: true, reverse: false } },
  duotone: { label: 'Duotone', def: { shadow: '#1b1464', light: '#ff9a8b' } },
  photoFilter: { label: 'Photo Filter', def: { color: '#ec8a00', density: 25, keepLuminosity: true }, ranges: { density: [0, 100, 1] } },
  selectiveColor: { label: 'Selective Color', def: { range: 'reds', hue: 0, saturation: 0, lightness: 0 }, ranges: { hue: [-100, 100, 1], saturation: [-100, 100, 1], lightness: [-100, 100, 1] } },
  shadowsHighlights: { label: 'Shadows / Highlights', def: { shadows: 0, highlights: 0, radius: 30 }, ranges: { shadows: [0, 100, 1], highlights: [0, 100, 1], radius: [2, 120, 1] } },
  splitTone: { label: 'Split Toning', def: { shadow: '#2a6bff', highlight: '#ffb347', balance: 0, amount: 40 }, ranges: { balance: [-100, 100, 1], amount: [0, 100, 1] } },
  vignette: { label: 'Vignette', def: { amount: -40, size: 55, feather: 60, round: 0 }, ranges: { amount: [-100, 100, 1], size: [0, 100, 1], feather: [0, 100, 1], round: [0, 100, 1] } },
  grain: { label: 'Film Grain', def: { amount: 25, size: 1, mono: true, seed: 7 }, ranges: { amount: [0, 100, 1], size: [1, 6, 1] } },
  clarity: { label: 'Clarity / Dehaze', def: { clarity: 0, dehaze: 0, texture: 0 }, ranges: { clarity: [-100, 100, 1], dehaze: [-100, 100, 1], texture: [-100, 100, 1] } },
  threshold: { label: 'Threshold', def: { level: 128 }, ranges: { level: [1, 255, 1] } },
  posterize: { label: 'Posterize', def: { levels: 5 }, ranges: { levels: [2, 32, 1] } },
  invert: { label: 'Invert', def: {} },
  desaturate: { label: 'Desaturate', def: {} },
  sepia: { label: 'Sepia', def: { amount: 100 }, ranges: { amount: [0, 100, 1] } },
  equalize: { label: 'Equalize', def: {} },
  autoTone: { label: 'Auto Tone', def: { clip: 0.5 }, ranges: { clip: [0, 5, 0.1] } },
  replaceColor: { label: 'Replace Color', def: { from: '#d22d2d', fuzz: 40, hue: 80, saturation: 0, lightness: 0 }, ranges: { fuzz: [1, 100, 1], hue: [-180, 180, 1], saturation: [-100, 100, 1], lightness: [-100, 100, 1] } },
  lut: { label: 'Color Lookup (.cube)', def: { name: '', size: 0, table: null, amount: 100 }, ranges: { amount: [0, 100, 1] } },
}
const HUE_RANGES: Record<string, number> = { reds: 0, yellows: 60, greens: 120, cyans: 180, blues: 240, magentas: 300 }

export function applyAdjust(img: Px, type: string, p: Params): void {
  const d = img.data, n = d.length
  const each = (f: (r: number, g: number, b: number) => [number, number, number]) => { for (let i = 0; i < n; i += 4) { const o = f(d[i]!, d[i + 1]!, d[i + 2]!); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2] } }
  switch (type) {
    case 'brightnessContrast': {
      const c = p.contrast, f = c >= 0 ? 1 / (1 - c / 101) : 1 + c / 100, br = p.brightness * 1.7
      const lut = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) lut[i] = (i - 128) * f + 128 + br
      each((r, g, b) => [lut[r]!, lut[g]!, lut[b]!]); break
    }
    case 'exposure': {
      const k = 2 ** p.exposure, off = p.offset * 255, ig = 1 / p.gamma, lut = new Uint8ClampedArray(256)
      for (let i = 0; i < 256; i++) lut[i] = 255 * Math.pow(clamp((i * k + off) / 255, 0, 1), ig)
      each((r, g, b) => [lut[r]!, lut[g]!, lut[b]!]); break
    }
    case 'levels': {
      const l = new Uint8ClampedArray(256), ib = p.inBlack, iw = Math.max(ib + 1, p.inWhite), ig = 1 / p.gamma
      for (let i = 0; i < 256; i++) l[i] = p.outBlack + (p.outWhite - p.outBlack) * Math.pow(clamp((i - ib) / (iw - ib), 0, 1), ig)
      const ch = p.channel ?? 'rgb'
      for (let i = 0; i < n; i += 4) { if (ch === 'rgb' || ch === 'r') d[i] = l[d[i]!]!; if (ch === 'rgb' || ch === 'g') d[i + 1] = l[d[i + 1]!]!; if (ch === 'rgb' || ch === 'b') d[i + 2] = l[d[i + 2]!]! }
      break
    }
    case 'curves': {
      const m = curveLut(p.rgb), lr = curveLut(p.r), lg = curveLut(p.g), lb = curveLut(p.b)
      each((r, g, b) => [lr[m[r]!]!, lg[m[g]!]!, lb[m[b]!]!]); break
    }
    case 'hueSat': {
      const s = p.saturation / 100, l = p.lightness / 100, h = p.hue / 360
      each((r, g, b) => { let [H, S, L] = rgb2hsl(r, g, b); H = (H + h + 1) % 1; S = s >= 0 ? S + (1 - S) * s * (S > 0 || p.colorize ? 1 : 0) : S * (1 + s); if (p.colorize) { H = (p.hue + 180) / 360 % 1; S = (p.saturation + 100) / 200 }; L = l >= 0 ? L + (1 - L) * l : L * (1 + l); return hsl2rgb(H, clamp(S, 0, 1), clamp(L, 0, 1)) }); break
    }
    case 'vibrance': {
      const v = p.vibrance / 100, s = 1 + p.saturation / 100
      each((r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, k = 1 + (v >= 0 ? v * (1 - sat) : v), y = lum(r, g, b), f = k * s; return [y + (r - y) * f, y + (g - y) * f, y + (b - y) * f] }); break
    }
    case 'temperature': {
      const t = p.temperature / 100, ti = p.tint / 100
      each((r, g, b) => [r * (1 + 0.25 * t) + 6 * ti, g * (1 - 0.12 * ti), b * (1 - 0.25 * t) + 6 * ti]); break
    }
    case 'colorBalance': {
      each((r, g, b) => {
        const y = lum(r, g, b) / 255, sh = (1 - y) ** 2, hi = y ** 2, mi = 1 - Math.abs(2 * y - 1)
        return [r + (p.shR * sh + p.miR * mi + p.hiR * hi) * 0.7, g + (p.shG * sh + p.miG * mi + p.hiG * hi) * 0.7, b + (p.shB * sh + p.miB * mi + p.hiB * hi) * 0.7]
      }); break
    }
    case 'blackWhite': {
      const w = [p.r, p.y, p.g, p.c, p.b, p.m].map((x: number) => x / 100), tc = hex2rgb(p.tintColor)
      each((r, g, b) => {
        const [h, s, l] = rgb2hsl(r, g, b), pos = h * 6, i = Math.floor(pos) % 6, f = pos - Math.floor(pos), wt = w[i]! * (1 - f) + w[(i + 1) % 6]! * f
        const base = lum(r, g, b), gray = clamp(base * (1 + (wt - 0.5) * 2 * s * (1 - Math.abs(2 * l - 1))))
        if (!p.tint) return [gray, gray, gray]
        const k = p.tintAmount / 100, tl = lum(tc[0], tc[1], tc[2]) || 1, f2 = gray / tl
        return [gray * (1 - k) + tc[0] * f2 * k, gray * (1 - k) + tc[1] * f2 * k, gray * (1 - k) + tc[2] * f2 * k]
      }); break
    }
    case 'channelMixer': {
      const k = (x: number) => x / 100
      each((r, g, b) => [r * k(p.rr) + g * k(p.rg) + b * k(p.rb), r * k(p.gr) + g * k(p.gg) + b * k(p.gb), r * k(p.br) + g * k(p.bg) + b * k(p.bb)]); break
    }
    case 'gradientMap': {
      const a = hex2rgb(p.from), m = hex2rgb(p.mid), z = hex2rgb(p.to), lut: [number, number, number][] = []
      for (let i = 0; i < 256; i++) { let t = i / 255; if (p.reverse) t = 1 - t; let c: [number, number, number]; if (p.useMid) { c = t < 0.5 ? a.map((v, j) => v + (m[j]! - v) * t * 2) as [number, number, number] : m.map((v, j) => v + (z[j]! - v) * (t - 0.5) * 2) as [number, number, number] } else c = a.map((v, j) => v + (z[j]! - v) * t) as [number, number, number]; lut.push(c) }
      each((r, g, b) => lut[Math.round(lum(r, g, b))]!); break
    }
    case 'duotone': applyAdjust(img, 'gradientMap', { from: p.shadow, to: p.light, mid: '#000', useMid: false, reverse: false }); break
    case 'photoFilter': {
      const c = hex2rgb(p.color), k = p.density / 100
      each((r, g, b) => { const y0 = lum(r, g, b); let R = r + (c[0] * r / 255 - r) * k, G = g + (c[1] * g / 255 - g) * k, B = b + (c[2] * b / 255 - b) * k; if (p.keepLuminosity) { const y1 = lum(R, G, B) || 1, s = y0 / y1; R *= s; G *= s; B *= s } return [R, G, B] }); break
    }
    case 'selectiveColor': {
      const centre = HUE_RANGES[p.range] ?? 0, h = p.hue / 100 * 30 / 360, s = p.saturation / 100, l = p.lightness / 100
      each((r, g, b) => {
        let [H, S, L] = rgb2hsl(r, g, b); const dh = Math.min(Math.abs(H * 360 - centre), 360 - Math.abs(H * 360 - centre)), w = (1 - smooth(25, 60, dh)) * Math.min(1, S * 4)
        if (w <= 0) return [r, g, b]
        H = (H + h * w + 1) % 1; S = clamp(s >= 0 ? S + (1 - S) * s * w : S * (1 + s * w), 0, 1); L = clamp(l >= 0 ? L + (1 - L) * l * w : L * (1 + l * w), 0, 1); return hsl2rgb(H, S, L)
      }); break
    }
    case 'shadowsHighlights': {
      const sh = p.shadows / 100, hi = p.highlights / 100
      const g = new Uint8ClampedArray(img.data); const gray = { data: g, width: img.width, height: img.height }
      toGrayInPlace(gray); gaussian(gray, p.radius)
      for (let i = 0; i < n; i += 4) {
        const L = g[i]! / 255, up = sh * (1 - L) ** 2 * 120, dn = hi * L * L * 120
        d[i] = d[i]! + up - dn * (d[i]! / 255); d[i + 1] = d[i + 1]! + up - dn * (d[i + 1]! / 255); d[i + 2] = d[i + 2]! + up - dn * (d[i + 2]! / 255)
      }
      break
    }
    case 'splitTone': {
      const s = hex2rgb(p.shadow), h = hex2rgb(p.highlight), k = p.amount / 100 * 0.6, bal = p.balance / 100
      each((r, g, b) => { const y = lum(r, g, b) / 255, w = smooth(0, 1, y + bal * 0.5), c = [0, 1, 2].map((i) => s[i]! * (1 - w) + h[i]! * w); const o = [r, g, b]; return o.map((v, i) => v + (c[i]! - 128) * k * 0.5 + (c[i]! * v / 255 - v) * k * 0.5) as [number, number, number] }); break
    }
    case 'vignette': {
      const { width: w, height: ht } = img, a = p.amount / 100, cx = w / 2, cy = ht / 2, rn = p.round / 100, mix = (x: number, y: number) => x * (1 - rn) + y * rn
      const rx = mix(w / 2, Math.min(w, ht) / 2) * Math.SQRT2, ry = mix(ht / 2, Math.min(w, ht) / 2) * Math.SQRT2, inner = p.size / 100, fe = Math.max(0.01, p.feather / 100)
      for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) {
        const dd = Math.hypot((x - cx) / rx, (y - cy) / ry), t = smooth(inner * 0.8, inner * 0.8 + fe, dd), i = (y * w + x) * 4
        const f = a < 0 ? 1 + a * t : 1; for (let c = 0; c < 3; c++) d[i + c] = a < 0 ? d[i + c]! * f : d[i + c]! + (255 - d[i + c]!) * a * t
      }
      break
    }
    case 'grain': {
      let s = (p.seed | 0) || 1; const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) - 0.5 }
      const sz = p.size | 0 || 1, w = img.width, a = p.amount * 1.1
      for (let y = 0; y < img.height; y += sz) for (let x = 0; x < w; x += sz) {
        const nz = rnd() * a, c3 = [nz, p.mono ? nz : rnd() * a, p.mono ? nz : rnd() * a]
        for (let yy = y; yy < Math.min(img.height, y + sz); yy++) for (let xx = x; xx < Math.min(w, x + sz); xx++) { const i = (yy * w + xx) * 4; const y0 = lum(d[i]!, d[i + 1]!, d[i + 2]!) / 255, wt = 1 - Math.abs(y0 * 2 - 1) * 0.5; d[i] = d[i]! + c3[0]! * wt; d[i + 1] = d[i + 1]! + c3[1]! * wt; d[i + 2] = d[i + 2]! + c3[2]! * wt }
      }
      break
    }
    case 'clarity': {
      const orig = new Uint8ClampedArray(d), big: Px = { data: new Uint8ClampedArray(orig), width: img.width, height: img.height }, small: Px = { data: new Uint8ClampedArray(orig), width: img.width, height: img.height }
      const m = Math.max(img.width, img.height) / 1000
      if (p.clarity) gaussian(big, 20 * m); if (p.texture) gaussian(small, 2.5 * m)
      for (let i = 0; i < n; i += 4) for (let c = 0; c < 3; c++) {
        let v = orig[i + c]!
        if (p.clarity) { const yy = lum(orig[i]!, orig[i + 1]!, orig[i + 2]!) / 255, mid = 1 - Math.abs(yy * 2 - 1) * 0.6; v += (orig[i + c]! - big.data[i + c]!) * p.clarity / 100 * 1.2 * mid }
        if (p.texture) v += (orig[i + c]! - small.data[i + c]!) * p.texture / 100 * 1.5
        if (p.dehaze) { const k = p.dehaze / 100; v = (v - 255 * 0.12 * k) / (1 - 0.12 * k) + (k < 0 ? 40 * -k : 0) * (1 - v / 255); v = (v - 128) * (1 + 0.18 * k) + 128 }
        d[i + c] = v
      }
      break
    }
    case 'threshold': each((r, g, b) => { const v = lum(r, g, b) >= p.level ? 255 : 0; return [v, v, v] }); break
    case 'posterize': { const s = p.levels - 1; each((r, g, b) => [Math.round(r / 255 * s) / s * 255, Math.round(g / 255 * s) / s * 255, Math.round(b / 255 * s) / s * 255]); break }
    case 'invert': each((r, g, b) => [255 - r, 255 - g, 255 - b]); break
    case 'desaturate': each((r, g, b) => { const y = lum(r, g, b); return [y, y, y] }); break
    case 'sepia': { const k = (p.amount ?? 100) / 100; each((r, g, b) => [r + (r * 0.393 + g * 0.769 + b * 0.189 - r) * k, g + (r * 0.349 + g * 0.686 + b * 0.168 - g) * k, b + (r * 0.272 + g * 0.534 + b * 0.131 - b) * k]); break }
    case 'equalize': {
      const h = new Float64Array(256); let tot = 0
      for (let i = 0; i < n; i += 4) if (d[i + 3]) { h[Math.round(lum(d[i]!, d[i + 1]!, d[i + 2]!))]!++; tot++ }
      const cdf = new Float64Array(256); let acc = 0; for (let i = 0; i < 256; i++) { acc += h[i]!; cdf[i] = acc / (tot || 1) * 255 }
      each((r, g, b) => { const y = lum(r, g, b) || 1, t = cdf[Math.round(y)]! / y; return [r * t, g * t, b * t] }); break
    }
    case 'autoTone': {
      const hr = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; let tot = 0
      for (let i = 0; i < n; i += 4) if (d[i + 3]) { hr[0]![d[i]!]!++; hr[1]![d[i + 1]!]!++; hr[2]![d[i + 2]!]!++; tot++ }
      const cut = tot * (p.clip ?? 0.5) / 100, lo: number[] = [], hi: number[] = []
      for (let c = 0; c < 3; c++) { let a = 0, i = 0; while (i < 254 && a + hr[c]![i]! <= cut) { a += hr[c]![i]!; i++ } lo.push(i); a = 0; i = 255; while (i > 1 && a + hr[c]![i]! <= cut) { a += hr[c]![i]!; i-- } hi.push(i) }
      // the same stretch for all three keeps colour balance; it uses the widest black and white points
      const L = Math.min(...lo), H = Math.max(...hi, L + 1)
      each((r, g, b) => [(r - L) / (H - L) * 255, (g - L) / (H - L) * 255, (b - L) / (H - L) * 255]); break
    }
    case 'replaceColor': {
      const c = hex2rgb(p.from), [h0, s0] = rgb2hsl(c[0], c[1], c[2]), fz = p.fuzz / 100
      each((r, g, b) => {
        const [h, s, l] = rgb2hsl(r, g, b); let dh = Math.abs(h - h0); dh = Math.min(dh, 1 - dh); const dist = Math.hypot(dh * 2, (s - s0) * 0.6), w = 1 - smooth(fz * 0.25, fz * 0.9 + 0.05, dist)
        if (w <= 0.001) return [r, g, b]
        const nh = (h + p.hue / 360 + 1) % 1, ns = clamp(p.saturation >= 0 ? s + (1 - s) * p.saturation / 100 : s * (1 + p.saturation / 100), 0, 1), nl = clamp(p.lightness >= 0 ? l + (1 - l) * p.lightness / 100 : l * (1 + p.lightness / 100), 0, 1), o = hsl2rgb(nh, ns, nl)
        return [r + (o[0] - r) * w, g + (o[1] - g) * w, b + (o[2] - b) * w]
      }); break
    }
    case 'lut': {
      const sz: number = p.size, t: Float32Array | null = p.table ? (p.table instanceof Float32Array ? p.table : Float32Array.from(p.table)) : null; if (!t || !sz) return
      const k = (p.amount ?? 100) / 100, m = sz - 1
      each((r, g, b) => {
        const x = r / 255 * m, y = g / 255 * m, z = b / 255 * m, x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), x1 = Math.min(m, x0 + 1), y1 = Math.min(m, y0 + 1), z1 = Math.min(m, z0 + 1), fx = x - x0, fy = y - y0, fz = z - z0, out: number[] = [0, 0, 0]
        const at = (xi: number, yi: number, zi: number, c: number) => t[((zi * sz + yi) * sz + xi) * 3 + c]!
        for (let c = 0; c < 3; c++) {
          const c00 = at(x0, y0, z0, c) * (1 - fx) + at(x1, y0, z0, c) * fx, c10 = at(x0, y1, z0, c) * (1 - fx) + at(x1, y1, z0, c) * fx, c01 = at(x0, y0, z1, c) * (1 - fx) + at(x1, y0, z1, c) * fx, c11 = at(x0, y1, z1, c) * (1 - fx) + at(x1, y1, z1, c) * fx
          out[c] = ((c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz) * 255
        }
        return [r + (out[0]! - r) * k, g + (out[1]! - g) * k, b + (out[2]! - b) * k]
      }); break
    }
  }
}
function toGrayInPlace(img: Px) { const d = img.data; for (let i = 0; i < d.length; i += 4) { const y = lum(d[i]!, d[i + 1]!, d[i + 2]!); d[i] = d[i + 1] = d[i + 2] = y; d[i + 3] = 255 } }

// ---------- blur family ----------
function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, horiz: boolean) {
  const len = horiz ? w : h, lines = horiz ? h : w, stride = horiz ? 4 : w * 4, lstride = horiz ? w * 4 : 4, k = 1 / (2 * r + 1)
  for (let l = 0; l < lines; l++) {
    const base = l * lstride
    for (let c = 0; c < 4; c++) {
      let acc = 0
      for (let i = -r; i <= r; i++) acc += src[base + Math.min(len - 1, Math.max(0, i)) * stride + c]!
      for (let i = 0; i < len; i++) {
        dst[base + i * stride + c] = acc * k
        acc += src[base + Math.min(len - 1, i + r + 1) * stride + c]! - src[base + Math.max(0, i - r) * stride + c]!
      }
    }
  }
}
function boxesForGauss(sigma: number, n = 3): number[] {
  const wi = Math.sqrt(12 * sigma * sigma / n + 1); let wl = Math.floor(wi); if (wl % 2 === 0) wl--
  const wu = wl + 2, m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4)), out: number[] = []
  for (let i = 0; i < n; i++) out.push(((i < m ? wl : wu) - 1) / 2)
  return out
}
/** Gaussian blur (three box passes) in premultiplied colour so transparent edges do not bleed black. */
export function gaussian(img: Px, sigma: number) {
  if (sigma < 0.3) return
  const { width: w, height: h, data: d } = img, n = w * h * 4
  let a = new Float32Array(n), b = new Float32Array(n)
  for (let i = 0; i < n; i += 4) { const al = d[i + 3]! / 255; a[i] = d[i]! * al; a[i + 1] = d[i + 1]! * al; a[i + 2] = d[i + 2]! * al; a[i + 3] = d[i + 3]! }
  for (const r of boxesForGauss(sigma)) { const rr = Math.max(0, Math.round(r)); if (!rr) continue; boxPass(a, b, w, h, rr, true); boxPass(b, a, w, h, rr, false) }
  for (let i = 0; i < n; i += 4) { const al = a[i + 3]! / 255; const inv = al > 0.001 ? 1 / al : 0; d[i] = a[i]! * inv; d[i + 1] = a[i + 1]! * inv; d[i + 2] = a[i + 2]! * inv; d[i + 3] = a[i + 3]! }
  b = a = null as never
}
function boxBlur(img: Px, r: number) { const { width: w, height: h, data: d } = img, n = w * h * 4; const a = Float32Array.from(d), b = new Float32Array(n); const rr = Math.max(1, Math.round(r)); boxPass(a, b, w, h, rr, true); boxPass(b, a, w, h, rr, false); for (let i = 0; i < n; i++) d[i] = a[i]! }
function convolve(img: Px, k: number[], div = 1, bias = 0, alphaToo = false) {
  const { width: w, height: h, data: d } = img, src = new Uint8ClampedArray(d), s = Math.sqrt(k.length) | 0, o = s >> 1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const xx = Math.min(w - 1, Math.max(0, x + i - o)), yy = Math.min(h - 1, Math.max(0, y + j - o)), q = (yy * w + xx) * 4, kv = k[j * s + i]!; r += src[q]! * kv; g += src[q + 1]! * kv; b += src[q + 2]! * kv; a += src[q + 3]! * kv }
    const q = (y * w + x) * 4; d[q] = r / div + bias; d[q + 1] = g / div + bias; d[q + 2] = b / div + bias; if (alphaToo) d[q + 3] = a / div
  }
}
function motion(img: Px, dist: number, angle: number) {
  const { width: w, height: h, data: d } = img, src = new Uint8ClampedArray(d), dx = Math.cos(angle * Math.PI / 180), dy = -Math.sin(angle * Math.PI / 180), steps = Math.max(1, Math.round(dist))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let s = 0; s < steps; s++) { const t = s - (steps - 1) / 2, xx = Math.min(w - 1, Math.max(0, Math.round(x + dx * t))), yy = Math.min(h - 1, Math.max(0, Math.round(y + dy * t))), q = (yy * w + xx) * 4, al = src[q + 3]!; r += src[q]! * al; g += src[q + 1]! * al; b += src[q + 2]! * al; a += al }
    const q = (y * w + x) * 4; d[q] = a ? r / a : 0; d[q + 1] = a ? g / a : 0; d[q + 2] = a ? b / a : 0; d[q + 3] = a / steps
  }
}
function radial(img: Px, amount: number, zoom: boolean, cx: number, cy: number) {
  const { width: w, height: h, data: d } = img, src = new Uint8ClampedArray(d), steps = 12, X = cx * w, Y = cy * h
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0; const vx = x - X, vy = y - Y
    for (let s = 0; s < steps; s++) {
      const t = (s / (steps - 1) - 0.5) * amount / 100; let xx: number, yy: number
      if (zoom) { xx = X + vx * (1 + t); yy = Y + vy * (1 + t) } else { const c = Math.cos(t), sn = Math.sin(t); xx = X + vx * c - vy * sn; yy = Y + vx * sn + vy * c }
      xx = Math.min(w - 1, Math.max(0, Math.round(xx))); yy = Math.min(h - 1, Math.max(0, Math.round(yy))); const q = (yy * w + xx) * 4, al = src[q + 3]!; r += src[q]! * al; g += src[q + 1]! * al; b += src[q + 2]! * al; a += al
    }
    const q = (y * w + x) * 4; d[q] = a ? r / a : 0; d[q + 1] = a ? g / a : 0; d[q + 2] = a ? b / a : 0; d[q + 3] = a / steps
  }
}
function surface(img: Px, radius: number, thr: number) {
  const { width: w, height: h, data: d } = img, src = new Uint8ClampedArray(d), r = Math.max(1, Math.round(radius)), t2 = 2 * thr * thr + 1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q0 = (y * w + x) * 4; let sr = 0, sg = 0, sb = 0, ws = 0
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const xx = Math.min(w - 1, Math.max(0, x + i)), yy = Math.min(h - 1, Math.max(0, y + j)), q = (yy * w + xx) * 4; const dr = src[q]! - src[q0]!, dg = src[q + 1]! - src[q0 + 1]!, db = src[q + 2]! - src[q0 + 2]!, wt = Math.exp(-(dr * dr + dg * dg + db * db) / 3 / t2) * Math.exp(-(i * i + j * j) / (2 * r * r)); sr += src[q]! * wt; sg += src[q + 1]! * wt; sb += src[q + 2]! * wt; ws += wt }
    d[q0] = sr / ws; d[q0 + 1] = sg / ws; d[q0 + 2] = sb / ws
  }
}
function median(img: Px, r: number) {
  const { width: w, height: h, data: d } = img, src = new Uint8ClampedArray(d), rr = Math.max(1, Math.round(r)), buf = [new Uint8Array((2 * rr + 1) ** 2), new Uint8Array((2 * rr + 1) ** 2), new Uint8Array((2 * rr + 1) ** 2)]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = 0
    for (let j = -rr; j <= rr; j++) for (let i = -rr; i <= rr; i++) { const q = (Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4; buf[0]![c] = src[q]!; buf[1]![c] = src[q + 1]!; buf[2]![c] = src[q + 2]!; c++ }
    const q = (y * w + x) * 4; for (let k = 0; k < 3; k++) { const s = buf[k]!.subarray(0, c).sort(); d[q + k] = s[c >> 1]! }
  }
}
/** Bilinear remap: for each output pixel, fn returns the source position. */
function remap(img: Px, fn: (x: number, y: number) => [number, number] | null) {
  const { width: w, height: h, data: d } = img, src = new Uint8ClampedArray(d)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4, p = fn(x, y)
    if (!p) continue
    let [sx, sy] = p; sx = Math.min(w - 1.001, Math.max(0, sx)); sy = Math.min(h - 1.001, Math.max(0, sy))
    const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, a = (y0 * w + x0) * 4, b = a + 4, c = a + w * 4, e = c + 4
    for (let k = 0; k < 4; k++) d[q + k] = (src[a + k]! * (1 - fx) + src[b + k]! * fx) * (1 - fy) + (src[c + k]! * (1 - fx) + src[e + k]! * fx) * fy
  }
}
function noiseField(seed: number) {
  const P = new Uint8Array(512), perm = Array.from({ length: 256 }, (_, i) => i); let s = seed || 1
  for (let i = 255; i > 0; i--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (i + 1); [perm[i], perm[j]] = [perm[j]!, perm[i]!] }
  for (let i = 0; i < 512; i++) P[i] = perm[i & 255]!
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), lerp = (a: number, b: number, t: number) => a + t * (b - a)
  const grad = (h: number, x: number, y: number) => { const u = (h & 7) < 4 ? x : y, v = (h & 7) < 4 ? y : x; return ((h & 1) ? -u : u) + ((h & 2) ? -2 * v : 2 * v) }
  return (x: number, y: number) => { const X = Math.floor(x) & 255, Y = Math.floor(y) & 255; x -= Math.floor(x); y -= Math.floor(y); const u = fade(x), v = fade(y), A = P[X]! + Y, B = P[X + 1]! + Y; return lerp(lerp(grad(P[A]!, x, y), grad(P[B]!, x - 1, y), u), lerp(grad(P[A + 1]!, x, y - 1), grad(P[B + 1]!, x - 1, y - 1), u), v) * 0.5 + 0.5 }
}

export const FILTERS: Record<string, { label: string; group: string; def: Params; ranges?: Record<string, [number, number, number]> }> = {
  refineEdges: { label: 'Refine edges and hair', group: 'Edges', def: { band: 10, shift: 0, feather: 0, detail: 0.7, decontaminate: 0.9 }, ranges: { band: [2, 60, 1], shift: [-20, 20, 0.5], feather: [0, 20, 0.5], detail: [0, 1, 0.05], decontaminate: [0, 1, 0.05] } },
  gaussianBlur: { label: 'Gaussian Blur', group: 'Blur', def: { radius: 6 }, ranges: { radius: [0.5, 80, 0.5] } },
  boxBlur: { label: 'Box Blur', group: 'Blur', def: { radius: 5 }, ranges: { radius: [1, 60, 1] } },
  motionBlur: { label: 'Motion Blur', group: 'Blur', def: { distance: 20, angle: 0 }, ranges: { distance: [2, 150, 1], angle: [-180, 180, 1] } },
  radialBlur: { label: 'Radial Blur (spin)', group: 'Blur', def: { amount: 30, cx: 0.5, cy: 0.5 }, ranges: { amount: [1, 100, 1], cx: [0, 1, 0.01], cy: [0, 1, 0.01] } },
  zoomBlur: { label: 'Zoom Blur', group: 'Blur', def: { amount: 40, cx: 0.5, cy: 0.5 }, ranges: { amount: [1, 100, 1], cx: [0, 1, 0.01], cy: [0, 1, 0.01] } },
  surfaceBlur: { label: 'Surface Blur (smooth skin)', group: 'Blur', def: { radius: 5, threshold: 25 }, ranges: { radius: [1, 12, 1], threshold: [2, 100, 1] } },
  lensBlur: { label: 'Lens Blur (bokeh)', group: 'Blur', def: { radius: 8 }, ranges: { radius: [1, 40, 1] } },
  tiltShift: { label: 'Tilt-Shift', group: 'Blur', def: { blur: 10, focus: 0.5, width: 0.2, angle: 0 }, ranges: { blur: [1, 40, 1], focus: [0, 1, 0.01], width: [0.02, 0.8, 0.01], angle: [-90, 90, 1] } },
  sharpen: { label: 'Sharpen', group: 'Sharpen', def: { amount: 100 }, ranges: { amount: [1, 300, 1] } },
  unsharp: { label: 'Unsharp Mask', group: 'Sharpen', def: { amount: 120, radius: 2, threshold: 0 }, ranges: { amount: [1, 500, 1], radius: [0.3, 30, 0.1], threshold: [0, 50, 1] } },
  highPass: { label: 'High Pass', group: 'Sharpen', def: { radius: 4 }, ranges: { radius: [0.5, 60, 0.5] } },
  addNoise: { label: 'Add Noise', group: 'Noise', def: { amount: 20, mono: true, seed: 3 }, ranges: { amount: [1, 100, 1] } },
  reduceNoise: { label: 'Reduce Noise', group: 'Noise', def: { strength: 40 }, ranges: { strength: [5, 100, 1] } },
  median: { label: 'Median', group: 'Noise', def: { radius: 2 }, ranges: { radius: [1, 8, 1] } },
  pixelate: { label: 'Pixelate / Mosaic', group: 'Pixelate', def: { size: 12 }, ranges: { size: [2, 120, 1] } },
  halftone: { label: 'Color Halftone', group: 'Pixelate', def: { size: 10 }, ranges: { size: [4, 40, 1] } },
  crystallize: { label: 'Crystallize', group: 'Pixelate', def: { size: 24, seed: 5 }, ranges: { size: [6, 100, 1] } },
  twirl: { label: 'Twirl', group: 'Distort', def: { angle: 200, radius: 0.5 }, ranges: { angle: [-720, 720, 1], radius: [0.05, 1.5, 0.01] } },
  wave: { label: 'Wave', group: 'Distort', def: { amplitude: 12, wavelength: 60 }, ranges: { amplitude: [1, 80, 1], wavelength: [8, 300, 1] } },
  ripple: { label: 'Ripple', group: 'Distort', def: { amplitude: 6, wavelength: 24 }, ranges: { amplitude: [1, 40, 1], wavelength: [6, 120, 1] } },
  spherize: { label: 'Spherize / Pinch', group: 'Distort', def: { amount: 60, radius: 0.5 }, ranges: { amount: [-100, 100, 1], radius: [0.1, 1.5, 0.01] } },
  shear: { label: 'ZigZag', group: 'Distort', def: { amount: 20, rings: 6 }, ranges: { amount: [-100, 100, 1], rings: [1, 20, 1] } },
  fisheye: { label: 'Fisheye', group: 'Distort', def: { strength: 50 }, ranges: { strength: [-100, 100, 1] } },
  emboss: { label: 'Emboss', group: 'Stylize', def: { strength: 100 }, ranges: { strength: [10, 300, 1] } },
  findEdges: { label: 'Find Edges', group: 'Stylize', def: { invert: false } },
  oilPaint: { label: 'Oil Paint', group: 'Stylize', def: { radius: 3, levels: 20 }, ranges: { radius: [1, 8, 1], levels: [4, 40, 1] } },
  solarize: { label: 'Solarize', group: 'Stylize', def: { threshold: 128 }, ranges: { threshold: [0, 255, 1] } },
  glow: { label: 'Diffuse Glow', group: 'Stylize', def: { radius: 14, amount: 60 }, ranges: { radius: [2, 60, 1], amount: [0, 100, 1] } },
  cartoon: { label: 'Cartoon', group: 'Stylize', def: { levels: 6, edge: 50 }, ranges: { levels: [2, 12, 1], edge: [0, 100, 1] } },
  sketch: { label: 'Pencil Sketch', group: 'Stylize', def: { detail: 8 }, ranges: { detail: [2, 30, 1] } },
  chromatic: { label: 'Chromatic Aberration', group: 'Stylize', def: { shift: 4 }, ranges: { shift: [1, 40, 1] } },
  glitch: { label: 'Glitch', group: 'Stylize', def: { amount: 30, seed: 11 }, ranges: { amount: [1, 100, 1] } },
  clouds: { label: 'Clouds', group: 'Render', def: { scale: 120, seed: 4, fg: '#000000', bg: '#ffffff' }, ranges: { scale: [20, 600, 1] } },
  lensFlare: { label: 'Lens Flare', group: 'Render', def: { x: 0.7, y: 0.3, brightness: 100 }, ranges: { x: [0, 1, 0.01], y: [0, 1, 0.01], brightness: [10, 300, 1] } },
}
export function applyFilter(img: Px, type: string, p: Params): void {
  const { width: w, height: h, data: d } = img
  switch (type) {
    case 'refineEdges': refineEdges(img, p); break
    case 'gaussianBlur': gaussian(img, p.radius); break
    case 'boxBlur': boxBlur(img, p.radius); break
    case 'motionBlur': motion(img, p.distance, p.angle); break
    case 'radialBlur': radial(img, p.amount, false, p.cx, p.cy); break
    case 'zoomBlur': radial(img, p.amount, true, p.cx, p.cy); break
    case 'surfaceBlur': surface(img, p.radius, p.threshold); break
    case 'lensBlur': {
      const r = p.radius, src = new Uint8ClampedArray(d), pts: [number, number][] = []; for (let j = -r; j <= r; j += Math.max(1, r / 5)) for (let i = -r; i <= r; i += Math.max(1, r / 5)) if (i * i + j * j <= r * r) pts.push([Math.round(i), Math.round(j)])
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let R = 0, G = 0, B = 0, A = 0; for (const [i, j] of pts) { const q = (Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4, al = src[q + 3]!, bright = 1 + (lum(src[q]!, src[q + 1]!, src[q + 2]!) > 220 ? 2.5 : 0), wgt = al * bright; R += src[q]! * wgt; G += src[q + 1]! * wgt; B += src[q + 2]! * wgt; A += wgt } const q = (y * w + x) * 4; d[q] = A ? R / A : 0; d[q + 1] = A ? G / A : 0; d[q + 2] = A ? B / A : 0; d[q + 3] = src[q + 3]! }
      break
    }
    case 'tiltShift': {
      const blurred: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; gaussian(blurred, p.blur)
      const a = p.angle * Math.PI / 180, nx = -Math.sin(a), ny = Math.cos(a), cx = w / 2, cy = h * p.focus, span = Math.max(w, h) * p.width
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dist = Math.abs((x - cx) * nx + (y - cy) * ny), t = smooth(span, span * 2.2, dist), q = (y * w + x) * 4; for (let k = 0; k < 4; k++) d[q + k] = d[q + k]! * (1 - t) + blurred.data[q + k]! * t }
      break
    }
    case 'sharpen': { const a = p.amount / 100 * 0.6; convolve(img, [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0]); break }
    case 'unsharp': {
      const b: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; gaussian(b, p.radius); const a = p.amount / 100
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) { const diff = d[i + c]! - b.data[i + c]!; if (Math.abs(diff) >= p.threshold) d[i + c] = d[i + c]! + diff * a }
      break
    }
    case 'highPass': { const b: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; gaussian(b, p.radius); for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = d[i + c]! - b.data[i + c]! + 128; break }
    case 'addNoise': { let s = (p.seed | 0) || 1; const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 - 0.5 }; const a = p.amount * 2.2; for (let i = 0; i < d.length; i += 4) { const n0 = rnd() * a; d[i] = d[i]! + n0; d[i + 1] = d[i + 1]! + (p.mono ? n0 : rnd() * a); d[i + 2] = d[i + 2]! + (p.mono ? n0 : rnd() * a) } break }
    case 'reduceNoise': { const b: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; surface(b, 2, 6 + p.strength * 0.4); const k = Math.min(1, p.strength / 60); for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = d[i + c]! * (1 - k) + b.data[i + c]! * k; break }
    case 'median': median(img, p.radius); break
    case 'pixelate': { const s = Math.max(2, p.size | 0); for (let by = 0; by < h; by += s) for (let bx = 0; bx < w; bx += s) { let r = 0, g = 0, b = 0, a = 0, c = 0; const ye = Math.min(h, by + s), xe = Math.min(w, bx + s); for (let y = by; y < ye; y++) for (let x = bx; x < xe; x++) { const q = (y * w + x) * 4; r += d[q]!; g += d[q + 1]!; b += d[q + 2]!; a += d[q + 3]!; c++ } for (let y = by; y < ye; y++) for (let x = bx; x < xe; x++) { const q = (y * w + x) * 4; d[q] = r / c; d[q + 1] = g / c; d[q + 2] = b / c; d[q + 3] = a / c } } break }
    case 'halftone': {
      const s = p.size, src = new Uint8ClampedArray(d); d.fill(255); for (let i = 3; i < d.length; i += 4) d[i] = 255
      const angles = [15, 75, 0], ch = [0, 1, 2]
      for (const c of ch) {
        const a = angles[c]! * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a)
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const u = x * ca + y * sa, v = -x * sa + y * ca, cu = (Math.floor(u / s) + 0.5) * s, cv = (Math.floor(v / s) + 0.5) * s, px = Math.min(w - 1, Math.max(0, Math.round(cu * ca - cv * sa))), py = Math.min(h - 1, Math.max(0, Math.round(cu * sa + cv * ca))), val = 1 - src[(py * w + px) * 4 + c]! / 255, rad = Math.sqrt(val) * s * 0.72
          if (Math.hypot(u - cu, v - cv) < rad) d[(y * w + x) * 4 + c] = 0
        }
      }
      break
    }
    case 'crystallize': {
      const s = p.size, nx = Math.ceil(w / s) + 1, ny = Math.ceil(h / s) + 1, seeds: [number, number][] = []; let st = (p.seed | 0) || 1; const rnd = () => { st = (st * 1664525 + 1013904223) >>> 0; return st / 4294967296 }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) seeds.push([(i + rnd()) * s, (j + rnd()) * s])
      const src = new Uint8ClampedArray(d), sum = new Float64Array(seeds.length * 4), cnt = new Uint32Array(seeds.length), idx = new Uint32Array(w * h)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const ci = Math.floor(x / s), cj = Math.floor(y / s); let best = 0, bd = 1e18; for (let j = Math.max(0, cj - 1); j <= Math.min(ny - 1, cj + 1); j++) for (let i = Math.max(0, ci - 1); i <= Math.min(nx - 1, ci + 1); i++) { const k = j * nx + i, dd = (seeds[k]![0] - x) ** 2 + (seeds[k]![1] - y) ** 2; if (dd < bd) { bd = dd; best = k } } idx[y * w + x] = best; const q = (y * w + x) * 4; sum[best * 4]! += src[q]!; sum[best * 4 + 1]! += src[q + 1]!; sum[best * 4 + 2]! += src[q + 2]!; sum[best * 4 + 3]! += src[q + 3]!; cnt[best]!++ }
      for (let i = 0; i < w * h; i++) { const k = idx[i]!, c = cnt[k]!; d[i * 4] = sum[k * 4]! / c; d[i * 4 + 1] = sum[k * 4 + 1]! / c; d[i * 4 + 2] = sum[k * 4 + 2]! / c; d[i * 4 + 3] = sum[k * 4 + 3]! / c }
      break
    }
    case 'twirl': { const cx = w / 2, cy = h / 2, R = Math.min(w, h) * p.radius, a = p.angle * Math.PI / 180; remap(img, (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy); if (r >= R) return null; const t = (1 - r / R) ** 2 * a, c = Math.cos(t), s = Math.sin(t); return [cx + dx * c - dy * s, cy + dx * s + dy * c] }); break }
    case 'wave': remap(img, (x, y) => [x + Math.sin(y / p.wavelength * 2 * Math.PI) * p.amplitude, y + Math.sin(x / p.wavelength * 2 * Math.PI) * p.amplitude * 0.4]); break
    case 'ripple': { const cx = w / 2, cy = h / 2; remap(img, (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) || 1, o = Math.sin(r / p.wavelength * 2 * Math.PI) * p.amplitude; return [x + dx / r * o, y + dy / r * o] }); break }
    case 'spherize': { const cx = w / 2, cy = h / 2, R = Math.min(w, h) * p.radius, k = p.amount / 100; remap(img, (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy); if (r >= R || r === 0) return null; const n = r / R, f = k >= 0 ? Math.pow(n, 1 + k * 0.9) / n : Math.pow(n, 1 / (1 - k * 0.9)) / n; return [cx + dx * f, cy + dy * f] }); break }
    case 'shear': { const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2; remap(img, (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy); if (r >= R || r === 0) return null; const o = Math.sin(r / R * p.rings * Math.PI * 2) * p.amount * 0.3 * (1 - r / R); return [x + dx / r * o, y + dy / r * o] }); break }
    case 'fisheye': { const cx = w / 2, cy = h / 2, R = Math.hypot(cx, cy), k = p.strength / 100; remap(img, (x, y) => { const dx = (x - cx) / R, dy = (y - cy) / R, r = Math.hypot(dx, dy), f = 1 + k * r * r * 0.9; return [cx + dx / f * R, cy + dy / f * R] }); break }
    case 'emboss': { const s = p.strength / 100; convolve(img, [-2 * s, -s, 0, -s, 1, s, 0, s, 2 * s], 1, 128); break }
    case 'findEdges': {
      const g: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; toGrayInPlace(g)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const at = (xx: number, yy: number) => g.data[(Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))) * 4]!; const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1), gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1), m = clamp(Math.hypot(gx, gy)), q = (y * w + x) * 4, v = p.invert ? m : 255 - m; d[q] = d[q + 1] = d[q + 2] = v }
      break
    }
    case 'oilPaint': {
      const r = p.radius, L = p.levels, src = new Uint8ClampedArray(d)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const cnt = new Uint16Array(L), sr = new Uint32Array(L), sg = new Uint32Array(L), sb = new Uint32Array(L); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const q = (Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4, bin = Math.min(L - 1, (lum(src[q]!, src[q + 1]!, src[q + 2]!) / 256 * L) | 0); cnt[bin]!++; sr[bin]! += src[q]!; sg[bin]! += src[q + 1]!; sb[bin]! += src[q + 2]! } let best = 0; for (let k = 1; k < L; k++) if (cnt[k]! > cnt[best]!) best = k; const q = (y * w + x) * 4, c = cnt[best]! || 1; d[q] = sr[best]! / c; d[q + 1] = sg[best]! / c; d[q + 2] = sb[best]! / c }
      break
    }
    case 'solarize': for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) if (d[i + c]! > p.threshold) d[i + c] = 255 - d[i + c]!; break
    case 'glow': { const b: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; gaussian(b, p.radius); const a = p.amount / 100; for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) { const s = 255 - (255 - d[i + c]!) * (255 - b.data[i + c]!) / 255; d[i + c] = d[i + c]! * (1 - a) + s * a } break }
    case 'cartoon': {
      const edge: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; applyFilter(edge, 'findEdges', { invert: false }); const sm: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; surface(sm, 4, 30)
      applyAdjust(sm, 'posterize', { levels: p.levels }); const k = p.edge / 100
      for (let i = 0; i < d.length; i += 4) { const e = edge.data[i]! / 255, f = 1 - (1 - e) * k * 2.2; for (let c = 0; c < 3; c++) d[i + c] = sm.data[i + c]! * clamp(f, 0, 1) }
      break
    }
    case 'sketch': {
      const g: Px = { data: new Uint8ClampedArray(d), width: w, height: h }; toGrayInPlace(g); const inv: Px = { data: new Uint8ClampedArray(g.data), width: w, height: h }
      for (let i = 0; i < inv.data.length; i += 4) { inv.data[i] = inv.data[i + 1] = inv.data[i + 2] = 255 - inv.data[i]! }
      gaussian(inv, p.detail)
      for (let i = 0; i < d.length; i += 4) { const a = g.data[i]!, b = inv.data[i]!, v = b >= 255 ? 255 : Math.min(255, a * 255 / (255 - b)); d[i] = d[i + 1] = d[i + 2] = v }
      break
    }
    case 'chromatic': { const src = new Uint8ClampedArray(d), s = p.shift, cx = w / 2, cy = h / 2; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (x - cx) / cx, dy = (y - cy) / cy, q = (y * w + x) * 4; const rx = Math.round(Math.min(w - 1, Math.max(0, x + dx * s))), ry = Math.round(Math.min(h - 1, Math.max(0, y + dy * s))), bx = Math.round(Math.min(w - 1, Math.max(0, x - dx * s))), by = Math.round(Math.min(h - 1, Math.max(0, y - dy * s))); d[q] = src[(ry * w + rx) * 4]!; d[q + 2] = src[(by * w + bx) * 4 + 2]! } break }
    case 'glitch': {
      const src = new Uint8ClampedArray(d); let st = (p.seed | 0) || 1; const rnd = () => { st = (st * 1664525 + 1013904223) >>> 0; return st / 4294967296 }; const bands = 4 + Math.round(p.amount / 6)
      for (let b = 0; b < bands; b++) { const y0 = Math.floor(rnd() * h), bh = Math.max(1, Math.floor(rnd() * h * 0.06)), off = Math.round((rnd() - 0.5) * w * p.amount / 250); for (let y = y0; y < Math.min(h, y0 + bh); y++) for (let x = 0; x < w; x++) { const sx = Math.min(w - 1, Math.max(0, x - off)), q = (y * w + x) * 4, sq = (y * w + sx) * 4; d[q] = src[sq]!; d[q + 1] = src[(y * w + Math.min(w - 1, sx + 6)) * 4 + 1]!; d[q + 2] = src[sq + 2]! } }
      break
    }
    case 'clouds': { const nz = noiseField(p.seed), fg = hex2rgb(p.fg), bg = hex2rgb(p.bg); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0, a = 1, f = 1 / p.scale, tot = 0; for (let o = 0; o < 5; o++) { v += nz(x * f, y * f) * a; tot += a; a *= 0.5; f *= 2 } v /= tot; const q = (y * w + x) * 4; for (let c = 0; c < 3; c++) d[q + c] = bg[c]! + (fg[c]! - bg[c]!) * v; d[q + 3] = 255 } break }
    case 'lensFlare': {
      const fx = p.x * w, fy = p.y * h, cx = w / 2, cy = h / 2, k = p.brightness / 100, sz = Math.max(w, h)
      const add = (x: number, y: number, r: number, col: [number, number, number], a: number) => { const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(w - 1, Math.ceil(x + r)), y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(h - 1, Math.ceil(y + r)); for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) { const t = 1 - Math.hypot(xx - x, yy - y) / r; if (t <= 0) continue; const q = (yy * w + xx) * 4, f = t * t * a * k; d[q] = d[q]! + col[0] * f; d[q + 1] = d[q + 1]! + col[1] * f; d[q + 2] = d[q + 2]! + col[2] * f } }
      add(fx, fy, sz * 0.22, [255, 250, 230], 1); add(fx, fy, sz * 0.05, [255, 255, 255], 1.2)
      for (let i = 1; i <= 5; i++) { const t = i / 3 - 0.2; add(fx + (cx - fx) * t * 2, fy + (cy - fy) * t * 2, sz * (0.03 + 0.02 * ((i * 7) % 4)), i % 2 ? [255, 160, 80] : [90, 160, 255], 0.35) }
      break
    }
  }
}

const SCALE_KEYS = new Set(['radius', 'distance', 'size', 'amplitude', 'wavelength', 'shift', 'detail', 'blur', 'scale', 'rings'])
export function scaleParams(p: Params, k: number): Params { const o: Params = { ...p }; for (const key of Object.keys(o)) if (SCALE_KEYS.has(key) && typeof o[key] === 'number' && key !== 'rings') o[key] = o[key] * k; return o }

/** Cut-out refinement: grow or shrink the edge, re-estimate fractional alpha in a band from colour (hair, fur), remove the old background colour from edge pixels, feather. Needs the colour that was behind the subject to still be in the transparent pixels; if it is not, only the shift, feather and colour clean-up run. */
function chan(img: Px, f: (i: number) => [number, number, number, number]): Px { const n = img.width * img.height, d = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { const v = f(i); d[i * 4] = v[0]; d[i * 4 + 1] = v[1]; d[i * 4 + 2] = v[2]; d[i * 4 + 3] = v[3] } return { width: img.width, height: img.height, data: d } as Px }
export function refineEdges(img: Px, p: Params) {
  const { width: w, height: h, data: d } = img, n = w * h, band = Math.max(1, p.band)
  let a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = d[i * 4 + 3]! / 255
  const soft = (arr: Float32Array, sigma: number) => { const t = chan(img, (i) => [arr[i]! * 255, 0, 0, 255]); gaussian(t, sigma); const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = t.data[i * 4]! / 255; return o }
  if (p.shift) { const b = soft(a, Math.abs(p.shift) / 2 + 0.3); for (let i = 0; i < n; i++) a[i] = Math.max(0, Math.min(1, p.shift > 0 ? b[i]! * 2 : b[i]! * 2 - 1)) }
  const near = soft(a, band / 2), inBand = (i: number) => near[i]! > 0.02 && near[i]! < 0.98
  // colour of the subject (FG) and of what was behind it (BG), spread into the band
  const fg = chan(img, (i) => [d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!, a[i]! > 0.97 ? 255 : 0]); gaussian(fg, band)
  const bg = chan(img, (i) => [d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!, d[i * 4 + 3]! < 8 && (d[i * 4]! + d[i * 4 + 1]! + d[i * 4 + 2]!) > 6 ? 255 : 0]); gaussian(bg, band)
  const out = new Float32Array(a)
  for (let i = 0; i < n; i++) {
    if (!inBand(i)) continue
    const q = i * 4, hasF = fg.data[q + 3]! > 12, hasB = bg.data[q + 3]! > 12
    const I = [d[q]!, d[q + 1]!, d[q + 2]!], F = [fg.data[q]!, fg.data[q + 1]!, fg.data[q + 2]!], B = [bg.data[q]!, bg.data[q + 1]!, bg.data[q + 2]!]
    let al = a[i]!
    if (hasF && hasB) {
      const dx = F[0]! - B[0]!, dy = F[1]! - B[1]!, dz = F[2]! - B[2]!, den = dx * dx + dy * dy + dz * dz
      if (den > 900) { const est = Math.max(0, Math.min(1, ((I[0]! - B[0]!) * dx + (I[1]! - B[1]!) * dy + (I[2]! - B[2]!) * dz) / den)); al = al + (est - al) * p.detail }
    }
    out[i] = al
    if (hasF && p.decontaminate > 0 && al < 0.98) { const k = p.decontaminate * (1 - al); d[q] = I[0]! + (F[0]! - I[0]!) * k; d[q + 1] = I[1]! + (F[1]! - I[1]!) * k; d[q + 2] = I[2]! + (F[2]! - I[2]!) * k }
  }
  a = out
  if (p.feather > 0) a = soft(a, p.feather / 2)
  for (let i = 0; i < n; i++) d[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, a[i]!)) * 255)
}
