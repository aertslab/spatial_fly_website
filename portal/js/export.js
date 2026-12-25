// Draws a view of a section again at any resolution, from the DAPI tiles and the mRNA positions.
import { PointLayer } from './points.js';

export const DPI = 600;
export const MAX_PIXELS = 60e6; // larger canvases fail in some browsers
const BLOCK = 2048; // WebGL draws the spots in blocks, because its canvas size is limited

const COLUMN = 118, ROW = 21; // legend below the image, in CSS pixels
const columns = (w) => Math.max(1, Math.floor((w - 24) / COLUMN));
/** Height of the gene legend below an image `w` CSS pixels wide. Up to ten genes are named inside the image instead, unless `below`. */
export const legendHeight = (n, w, below) => (n > 10 || (below && n) ? Math.ceil(n / columns(w)) * ROW + 24 : 0);

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** Pixel size of an export `width` pixels wide with the shape of the view, reduced if it is too large. */
export function exportSize(width, aspect) {
  const w = Math.round(Math.min(width, Math.sqrt(MAX_PIXELS * aspect)));
  return { w, h: Math.round(w / aspect) };
}

/** Put the visible DAPI tiles of the best fitting pyramid level on one canvas. */
async function drawDapi(ctx, source, rect, k, brightness) {
  if (!brightness) return;
  let level = source.maxLevel;
  while (level > source.minLevel && source.getLevelScale(level - 1) >= 0.75 * k) level--;
  const s = source.getLevelScale(level), size = 256, n = source.getNumTiles(level);
  const x0 = Math.max(0, Math.floor((rect.x * s) / size)), x1 = Math.min(n.x - 1, Math.floor(((rect.x + rect.w) * s) / size));
  const y0 = Math.max(0, Math.floor((rect.y * s) / size)), y1 = Math.min(n.y - 1, Math.floor(((rect.y + rect.h) * s) / size));
  if (x1 < x0 || y1 < y0) return;
  const sheet = canvas((x1 - x0 + 1) * size, (y1 - y0 + 1) * size), sheetCtx = sheet.getContext('2d');
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const [x, y] = job, img = new Image();
      img.src = source.getTileUrl(level, x, y);
      try { await img.decode(); } catch { throw new Error('Part of the DAPI image could not be loaded.'); }
      sheetCtx.drawImage(img, (x - x0) * size, (y - y0) * size);
    }
  }));
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.globalCompositeOperation = 'lighter'; // adding the image b times multiplies its brightness by b
  for (let b = brightness; b > 0.001; b--) {
    ctx.globalAlpha = Math.min(b, 1);
    ctx.drawImage(sheet, ((x0 * size) / s - rect.x) * k, ((y0 * size) / s - rect.y) * k, (sheet.width / s) * k, (sheet.height / s) * k);
  }
  ctx.restore();
}

function drawSpots(ctx, genes, rect, k, w, h) {
  const layer = new PointLayer(canvas(1, 1));
  if (!layer.ok) throw new Error('Your browser could not draw the mRNA spots.');
  for (let x = 0; x < w; x += BLOCK) for (let y = 0; y < h; y += BLOCK) {
    const bw = Math.min(BLOCK, w - x), bh = Math.min(BLOCK, h - y);
    layer.resize(bw, bh, 1);
    layer.draw(genes, { k, tx: -rect.x * k - x, ty: -rect.y * k - y });
    ctx.drawImage(layer.canvas, x, y);
  }
  layer.gl.getExtension('WEBGL_lose_context')?.loseContext();
}

/**
 * panes: [{source, x, y, w, h, rect, genes, bar, title}], place and size in CSS pixels; rect: view in image pixels {x, y, w, h};
 * genes: [{gene, xy, colour, point, grid}], `point` in output pixels; bar: {um, text} or null; names: genes to name; ui: output pixels per CSS pixel.
 */
export async function renderView({ panes, width, height, legend, brightness, mode, gridSize, umPerPx, names, ui }) {
  const out = canvas(width, height + legend), ctx = out.getContext('2d');
  if (!ctx) throw new Error('This image is too large for your browser. Choose a smaller size.');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height + legend);
  if (panes.length > 1) { ctx.fillStyle = '#3a4454'; ctx.fillRect(0, 0, width, height); } // shows as a line between the sections
  for (const p of panes) {
    const x = Math.round(p.x * ui), y = Math.round(p.y * ui), w = Math.round((p.x + p.w) * ui) - x, h = Math.round((p.y + p.h) * ui) - y, k = w / p.rect.w;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    await drawDapi(ctx, p.source, p.rect, k, brightness);
    if (mode === 'points') drawSpots(ctx, p.genes, p.rect, k, w, h);
    else {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.imageSmoothingQuality = 'high';
      ctx.transform(k * gridSize, 0, 0, k * gridSize, -p.rect.x * k, -p.rect.y * k);
      for (const g of p.genes) ctx.drawImage(g.grid, 0, 0);
      ctx.restore();
    }
    ctx.scale(ui, ui);
    textStyle(ctx, ui);
    if (p.bar) {
      const len = ((p.bar.um / umPerPx) * k) / ui;
      ctx.textAlign = 'center';
      ctx.fillRect(p.w - 18 - len, p.h - 20, len, 3);
      ctx.fillText(p.bar.text, p.w - 18 - len / 2, p.h - 28);
    }
    ctx.textAlign = 'left';
    if (p.title) ctx.fillText(p.title, 16, 26);
    ctx.restore();
  }
  ctx.scale(ui, ui);
  textStyle(ctx, ui);
  ctx.font = 'italic 14px Arial, sans-serif';
  const n = columns(width / ui);
  names.forEach((g, i) => {
    const x = legend ? (i % n) * COLUMN : 0, y = legend ? height / ui + 24 + ROW * Math.floor(i / n) : 48 + ROW * i;
    ctx.fillStyle = g.colour;
    ctx.beginPath(); ctx.arc(x + 21, y - 5, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(g.gene, x + 33, y);
  });
  return out;
}
function textStyle(ctx, ui) {
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 4 * ui;
  ctx.fillStyle = '#fff';
  ctx.font = '14px Arial, sans-serif';
}

function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
/** PNG file that opens at the given print resolution. */
export async function pngBlob(out, dpi) {
  const blob = await new Promise((ok) => out.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('This image is too large for your browser. Choose a smaller size.');
  const chunk = new DataView(new ArrayBuffer(21)), perMetre = Math.round(dpi / 0.0254);
  chunk.setUint32(0, 9);
  [...'pHYs'].forEach((c, i) => chunk.setUint8(4 + i, c.charCodeAt(0)));
  chunk.setUint32(8, perMetre); chunk.setUint32(12, perMetre); chunk.setUint8(16, 1);
  chunk.setUint32(17, crc32(new Uint8Array(chunk.buffer, 4, 13)));
  const head = 33; // PNG signature and IHDR; pHYs has to come before the image data
  return new Blob([blob.slice(0, head), chunk.buffer, blob.slice(head)], { type: 'image/png' });
}
