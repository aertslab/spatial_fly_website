// Smoothed transcript density, shared by the gene page and the viewer.

/** Separable Gaussian blur of a w x h Float32Array. */
export function blur(src, w, h, sigma) {
  const r = Math.ceil(3 * sigma), k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b);
  const pass = (a, stepLen, lines, len, lineStep) => {
    const out = new Float32Array(a.length);
    for (let l = 0; l < lines; l++) for (let i = 0; i < len; i++) {
      const v = a[l * lineStep + i * stepLen];
      if (!v) continue;
      for (let j = -r; j <= r; j++) {
        const t = i + j;
        if (t >= 0 && t < len) out[l * lineStep + t * stepLen] += (v * k[j + r]) / sum;
      }
    }
    return out;
  };
  return pass(pass(src, 1, h, w, w), w, w, h, 1);
}

/** The value that gets full colour: the 99.5th percentile of non-empty bins. */
export function topValue(arrays) {
  const v = [];
  for (const a of arrays) for (const x of a) if (x > 0.02) v.push(x);
  if (!v.length) return 1;
  v.sort((a, b) => a - b);
  return v[Math.floor((v.length - 1) * 0.995)];
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/**
 * One-hue ramp on black: transparent -> colour -> light tint. `t` in 0..1, returns [r, g, b, alpha 0..1].
 * Without `tint` it stops at the pure colour, so overlapping genes keep their hue.
 */
export function ramp(hex, t, tint = true) {
  const c = rgb(hex);
  if (!tint) return [...c, t * 0.9];
  return t < 0.6 ? [...c, t / 0.6] : [...mix(c, [255, 255, 255], ((t - 0.6) / 0.4) * 0.7), 1];
}
export const scaled = (v, top) => Math.sqrt(Math.min(v / top, 1));
export function rampCss(hex, tint = true) {
  const stops = [];
  for (let i = 0; i <= 10; i++) {
    const [r, g, b, a] = ramp(hex, scaled(i / 10, 1), tint);
    stops.push(`rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)}) ${i * 10}%`);
  }
  return `linear-gradient(90deg, ${stops.join(',')}), #000`;
}

/** Paint density values on a new canvas, one pixel per bin. */
export function paint(values, w, h, top, hex, tint = true) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(w, h);
  for (let i = 0; i < values.length; i++) {
    if (values[i] < 0.01) continue;
    const [r, g, b, a] = ramp(hex, scaled(values[i], top), tint);
    img.data.set([r, g, b, a * 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
