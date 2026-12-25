/* global OpenSeadragon */
// One section on screen: the DAPI image with its mRNA spots or density maps, zoom buttons, scale bar and pointer label.
import { DATA, el, fmt, label, panelsOf } from './common.js';
import { blur, paint } from './density.js';
import { PointLayer } from './points.js';

export const GRID = 36; // density square in pixels: the ~5 µm grid of the paper

/**
 * state: shared by all panes {slots, mode, size, solo}; topOf(gene): density value with full colour, the same in all panes;
 * onData(gene): spots were loaded or dropped; onLead: the reader moves this pane; onDraw, onMove: the view was drawn, or came to rest;
 * onFit: the view was set because of a new section or pane size; say(text): message for the reader.
 */
export function createPane({ m, parent, state, topOf, onData, onLead, onDraw, onMove, onFit, say }) {
  const osdBox = el('div', { class: 'osd' }), densityCanvas = el('canvas', { class: 'overlay density' }), pointCanvas = el('canvas', { class: 'overlay points' });
  const tip = el('div', { class: 'tip gene', hidden: true }), scalebar = el('div', { class: 'scalebar' }), caption = el('div', { class: 'caption', hidden: true });
  const zoomButton = (text, name, onclick) => el('button', { class: 'button', type: 'button', 'aria-label': name, title: name, onclick }, text);
  const root = el('div', { class: 'pane', role: 'group' }, osdBox, densityCanvas, pointCanvas, el('div', { class: 'zoom' },
    zoomButton('+', 'Zoom in', () => zoom(1.6)), zoomButton('−', 'Zoom out', () => zoom(1 / 1.6)),
    zoomButton('⤢', 'Show whole section', () => { onLead(); fit(); })), caption, tip, scalebar);
  parent.append(root);

  const osd = OpenSeadragon({
    element: osdBox, showNavigationControl: false, maxZoomPixelRatio: 12, minZoomImageRatio: 0.6, visibilityRatio: 0.3,
    animationTime: 0.5, gestureSettingsMouse: { clickToZoom: false, dblClickToZoom: true }, crossOriginPolicy: false,
    imageLoaderLimit: 8, autoResize: false, // see resized()
  });
  const points = new PointLayer(pointCanvas);
  const spots = new Map(); // gene -> {xy, values, painted}; without xy while loading
  let section = null, pendingView = null, closed = false;
  let frame = null; // part of the image to keep in sight when the pane changes size; none after the reader moved

  // ---- drawing -------------------------------------------------------------
  /** Image pixel -> CSS pixel of the pane: css = image * k + (tx, ty). */
  function transform() {
    if (!osd.world.getItemCount()) return null;
    const vp = osd.viewport, item = osd.world.getItemAt(0);
    const at = (x, y) => vp.pixelFromPoint(item.imageToViewportCoordinates(x, y, true), true);
    const a = at(0, 0), b = at(section.width, 0);
    return { k: (b.x - a.x) / section.width, tx: a.x, ty: a.y };
  }
  /** Loaded, visible genes; most abundant first so rare genes stay on top. */
  function visible() {
    return state.slots.filter((s) => s && spots.get(s.gene)?.xy && (state.solo ? s.gene === state.solo : s.on))
      .map((s) => ({ ...s, xy: spots.get(s.gene).xy })).sort((a, b) => b.xy.length - a.xy.length);
  }
  const spotSize = (k, gene) => Math.max(0.3, Math.min(Math.max(5 * k, 1.3), 26) * state.size * gene.size);

  /** Smoothed counts per GRID square for one gene, computed once. */
  function values(gene) {
    const g = spots.get(gene);
    if (!g?.xy) return null;
    if (!g.values) {
      const w = Math.ceil(section.width / GRID), h = Math.ceil(section.height / GRID), counts = new Float32Array(w * h);
      for (let j = 0; j < g.xy.length; j += 2) counts[((g.xy[j + 1] / GRID) | 0) * w + ((g.xy[j] / GRID) | 0)]++;
      g.values = blur(counts, w, h, 0.9);
    }
    return g.values;
  }
  /** Density map of a visible gene. Alone it runs to a light tint; next to other genes it keeps its hue. */
  function densityMap({ gene, colour }, alone) {
    const g = spots.get(gene), top = topOf(gene), key = `${colour} ${top}`;
    if (g.painted?.key !== key) {
      const w = Math.ceil(section.width / GRID), h = Math.ceil(section.height / GRID);
      g.painted = { key, tinted: paint(values(gene), w, h, top, colour), flat: paint(values(gene), w, h, top, colour, false) };
    }
    return alone ? g.painted.tinted : g.painted.flat;
  }
  function draw() {
    if (closed) return;
    const t = transform(), ratio = window.devicePixelRatio || 1, w = root.clientWidth, h = root.clientHeight;
    densityCanvas.width = Math.round(w * ratio); densityCanvas.height = Math.round(h * ratio);
    points.resize(w, h, ratio);
    if (!t) return points.draw([], { k: 1, tx: 0, ty: 0 });
    const genes = visible();
    points.draw(state.mode === 'points' ? genes.map((g) => ({ ...g, point: spotSize(t.k, g) })) : [], t);
    if (state.mode === 'density') {
      const ctx = densityCanvas.getContext('2d');
      ctx.globalCompositeOperation = 'screen';
      ctx.imageSmoothingQuality = 'high';
      ctx.setTransform(t.k * GRID * ratio, 0, 0, t.k * GRID * ratio, t.tx * ratio, t.ty * ratio);
      for (const g of genes) ctx.drawImage(densityMap(g, state.alone), 0, 0);
    }
    const s = scale(t.k);
    scalebar.replaceChildren(s.text, el('i', { style: `width:${s.width}px` }));
    onDraw();
  }
  let queued = false;
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

  function scale(k) {
    const target = Math.min(130, root.clientWidth / 4) / k * m.umPerPx, p = 10 ** Math.floor(Math.log10(target));
    const um = [5, 2, 1].map((f) => f * p).find((v) => v <= target);
    return { um, width: um / m.umPerPx * k, text: um >= 1000 ? `${um / 1000} mm` : `${um} µm` };
  }

  // ---- content ---------------------------------------------------------------
  function drop(gene) {
    points.drop(spots.get(gene)?.xy);
    spots.delete(gene);
    onData(gene);
  }
  async function load(gene) {
    const entry = {};
    spots.set(gene, entry);
    try {
      const r = await fetch(`${DATA}/spots/${section.id}/${encodeURIComponent(gene)}.bin`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const xy = new Uint16Array(await r.arrayBuffer());
      if (spots.get(gene) !== entry) return; // removed, or another section, while loading
      entry.xy = xy;
      onData(gene);
    } catch (e) {
      console.error(e);
      if (spots.get(gene) === entry) say(`${gene} could not be loaded. Remove it and try again.`);
    }
  }
  /** Load the genes that are new in the list, forget those that left it, and draw. `many`: name the section in the pane. */
  function sync(many) {
    const genes = state.slots.filter(Boolean).map((s) => s.gene);
    for (const g of [...spots.keys()]) if (!genes.includes(g)) drop(g);
    for (const g of genes) if (g in section.counts && !spots.has(g)) load(g);
    const absent = genes.filter((g) => !(g in section.counts)), inPanel = (g) => panelsOf(m, g).includes(section.panel);
    const line = (text, list) => list.length > 0 && el('div', { class: 'small muted' }, `${text}: ${list.length > 4 ? `${fmt(list.length)} genes` : list.join(', ')}`);
    caption.hidden = !many;
    caption.replaceChildren(...[label(section), line('Not measured', absent.filter((g) => !inPanel(g))), line('No spots', absent.filter(inPanel))].filter(Boolean));
    redraw();
  }
  /** view: [x, y, width] in image pixels, or nothing for the whole section. */
  function open(next, view) {
    for (const g of [...spots.keys()]) drop(g);
    section = next;
    pendingView = view ?? null; frame = null;
    root.setAttribute('aria-label', label(section));
    osd.close();
    osd.open(section.dzi);
  }
  function fit(view, immediately) {
    pendingView = view ?? pendingView;
    if (!osd.world.getItemCount()) return;
    resized();
    if (pendingView) {
      const [x, y, w] = pendingView, h = (w * root.clientHeight) / root.clientWidth;
      frame = [x - w / 2, y - h / 2, w, h];
    } else {
      const [x0, y0, x1, y1] = section.crop;
      frame = [x0, y0, x1 - x0, y1 - y0];
    }
    pendingView = null;
    showFrame(immediately);
  }
  const showFrame = (immediately) => osd.viewport.fitBounds(osd.world.getItemAt(0).imageToViewportRectangle(...frame), immediately);
  function moved() { frame = null; onLead(); }
  function zoom(factor) { moved(); osd.viewport.zoomBy(factor); }
  /** Show the image at k CSS pixels per image pixel, around the same centre. */
  function setScale(k, keepFrame) {
    const t = transform();
    if (!t || Math.abs(t.k / k - 1) < 1e-6) return;
    if (!keepFrame) frame = null;
    osd.viewport.minZoomImageRatio = 0.05; // a head at the scale of a body is small
    osd.viewport.zoomTo((osd.viewport.getZoom(true) * k) / t.k, null, true);
  }
  /** Keep the same part of the image in sight when the pane gets another size. */
  function resized() {
    const w = root.clientWidth, h = root.clientHeight, old = osd.viewport?.getContainerSize();
    if (closed || !old || (old.x === w && old.y === h)) return;
    const t = transform();
    if (t && !frame) frame = [-t.tx / t.k, -t.ty / t.k, old.x / t.k, old.y / t.k];
    osd.viewport.resize(new OpenSeadragon.Point(w, h));
    if (t && frame) { showFrame(true); onFit(); }
  }
  /** The view as [x, y, width]; the asked view while the image loads. */
  function view() {
    const t = transform();
    return t ? [(root.clientWidth / 2 - t.tx) / t.k, (root.clientHeight / 2 - t.ty) / t.k, root.clientWidth / t.k].map(Math.round) : pendingView;
  }
  function close() {
    closed = true;
    for (const g of [...spots.keys()]) drop(g);
    resize.disconnect();
    osd.destroy();
    points.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    root.remove();
  }

  // ---- pointer: name the nearest mRNA ----------------------------------------
  let pointer = null;
  function showTip() {
    const t = !closed && transform();
    if (!pointer || !t || state.mode !== 'points') { tip.hidden = true; return; }
    const x = (pointer.x - t.tx) / t.k, y = (pointer.y - t.ty) / t.k;
    let best = 1, hit = null; // squared distance, relative to the reach of each gene's spots
    for (const g of visible()) {
      const reach = (Math.max(6, spotSize(t.k, g) / 2) / t.k) ** 2;
      for (let i = 0; i < g.xy.length; i += 2) {
        const dx = g.xy[i] - x, dy = g.xy[i + 1] - y, d = (dx * dx + dy * dy) / reach;
        if (d <= best) { best = d; hit = g; }
      }
    }
    tip.hidden = !hit;
    if (hit) { tip.textContent = hit.gene; tip.style.left = `${pointer.x + 14}px`; tip.style.top = `${pointer.y + 10}px`; }
  }
  let tipQueued = false;
  root.addEventListener('pointermove', (e) => {
    const r = root.getBoundingClientRect();
    pointer = e.buttons || e.target.closest('button') ? null : { x: e.clientX - r.left, y: e.clientY - r.top };
    if (!tipQueued) { tipQueued = true; requestAnimationFrame(() => { tipQueued = false; showTip(); }); }
  });
  root.addEventListener('pointerleave', () => { pointer = null; tip.hidden = true; });

  osd.addHandler('open', () => { fit(null, true); onFit(); redraw(); });
  for (const move of ['drag', 'scroll', 'pinch', 'double-click', 'key']) osd.addHandler(`canvas-${move}`, moved);
  osd.addHandler('open-failed', () => say('The DAPI image could not be loaded.'));
  osd.addHandler('update-viewport', redraw);
  osd.addHandler('animation-finish', onMove);
  const resize = new ResizeObserver(() => { resized(); redraw(); });
  resize.observe(root);

  return {
    root, get section() { return section; }, get source() { return osd.world.getItemAt(0)?.source; },
    open, close, sync, fit, setScale, view, redraw, transform, visible, spotSize, scale, values, densityMap,
    loaded: (gene) => !(gene in section.counts) || !!spots.get(gene)?.xy,
  };
}
