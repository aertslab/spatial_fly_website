/* global OpenSeadragon */
import { $, COLOURS, DATA, PANEL, el, findGenes, fmt, geneUrl, label, panelIcon, start } from './common.js';
import { STORIES, figName } from './paper.js';
import { blur, paint, rampCss, topValue } from './density.js';
import { PointLayer } from './points.js';

const GRID = 36; // density square in pixels: the ~5 µm grid of the paper
const MAX_GENES = COLOURS.length;
const DEFAULTS = { mode: 'points', size: 1, dapi: 1 };
const DEFAULT_GENES = { head: ['para', 'ninaC', 'alrm'], body: ['Act88F', 'elav', 'alphaTry'] };

start('viewer', async (m) => {
  const byId = Object.fromEntries(m.sections.map((s) => [s.id, s]));
  const params = new URLSearchParams(location.search);
  const asked = params.get('s');
  if (asked && !byId[asked]) throw new Error(`There is no section called "${asked}".`);

  const number = (key, lo, hi) => {
    const v = parseFloat(params.get(key));
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : DEFAULTS[key];
  };
  const state = {
    section: byId[asked] ?? byId['head_Slide3_B2-3'],
    slots: Array(MAX_GENES).fill(null), // one entry per colour: {gene, on, xy, grid}
    mode: params.get('mode') === 'density' ? 'density' : 'points',
    size: number('size', 0.4, 4), dapi: number('dapi', 0, 3),
    solo: null, // gene under the pointer in the list
  };
  let pendingView = params.get('v')?.split(',').map(Number);
  if (pendingView?.length !== 3 || !pendingView.every(Number.isFinite) || pendingView[2] <= 0) pendingView = null;

  const stage = $('#stage'), status = $('#status');
  const say = (text) => { status.hidden = !text; status.textContent = text ?? ''; };

  const osd = OpenSeadragon({
    element: $('#osd'), showNavigationControl: false, maxZoomPixelRatio: 12, minZoomImageRatio: 0.6, visibilityRatio: 0.3,
    animationTime: 0.5, gestureSettingsMouse: { clickToZoom: false, dblClickToZoom: true }, crossOriginPolicy: false,
    imageLoaderLimit: 8,
  });
  const points = new PointLayer($('#points'));
  const densityCanvas = $('#density');
  if (!points.ok) { state.mode = 'density'; say('Your browser has no WebGL, so only the density view is available.'); }

  // ---- drawing -------------------------------------------------------------
  /** Image pixel -> CSS pixel of the stage: css = image * k + (tx, ty). */
  function transform() {
    if (!osd.world.getItemCount()) return null;
    const vp = osd.viewport, item = osd.world.getItemAt(0);
    const at = (x, y) => vp.pixelFromPoint(item.imageToViewportCoordinates(x, y, true), true);
    const a = at(0, 0), b = at(state.section.width, 0);
    return { k: (b.x - a.x) / state.section.width, tx: a.x, ty: a.y };
  }
  /** Loaded, visible genes; most abundant first so rare genes stay on top. */
  function visible() {
    return state.slots.map((s, i) => s && { ...s, slot: i, colour: COLOURS[i] })
      .filter((s) => s?.xy && (state.solo ? s.gene === state.solo : s.on)).sort((a, b) => b.xy.length - a.xy.length);
  }
  const spotSize = (k) => Math.min(Math.max(5 * k, 1.3), 26) * state.size;

  function drawDensity(ctx, t, ratio) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'screen';
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(t.k * GRID * ratio, 0, 0, t.k * GRID * ratio, t.tx * ratio, t.ty * ratio);
    const genes = visible();
    for (const g of genes) ctx.drawImage(genes.length > 1 ? gridOf(g.slot).flat : gridOf(g.slot).tinted, 0, 0);
  }
  function draw() {
    const t = transform(), ratio = window.devicePixelRatio || 1, w = stage.clientWidth, h = stage.clientHeight;
    const ctx = densityCanvas.getContext('2d');
    densityCanvas.width = Math.round(w * ratio); densityCanvas.height = Math.round(h * ratio);
    points.resize(w, h, ratio);
    if (!t) return points.draw([], { k: 1, tx: 0, ty: 0 }, 1);
    points.draw(state.mode === 'points' ? visible() : [], t, spotSize(t.k));
    if (state.mode === 'density') drawDensity(ctx, t, ratio);
    drawScalebar(t.k);
  }
  let queued = false;
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

  function scale(k) {
    const target = 130 / k * m.umPerPx, p = 10 ** Math.floor(Math.log10(target));
    const um = [5, 2, 1].map((f) => f * p).find((v) => v <= target);
    return { width: um / m.umPerPx * k, text: um >= 1000 ? `${um / 1000} mm` : `${um} µm` };
  }
  function drawScalebar(k) {
    const s = scale(k);
    $('#scalebar').replaceChildren(s.text, el('i', { style: `width:${s.width}px` }));
  }

  /** Smoothed counts per GRID square for one gene, computed once. */
  function gridOf(i) {
    const slot = state.slots[i];
    if (!slot.grid) {
      const w = Math.ceil(state.section.width / GRID), h = Math.ceil(state.section.height / GRID), counts = new Float32Array(w * h);
      for (let j = 0; j < slot.xy.length; j += 2) counts[((slot.xy[j + 1] / GRID) | 0) * w + ((slot.xy[j] / GRID) | 0)]++;
      const values = blur(counts, w, h, 0.9), top = topValue([values]);
      slot.grid = { top, tinted: paint(values, w, h, top, COLOURS[i]), flat: paint(values, w, h, top, COLOURS[i], false) };
    }
    return slot.grid;
  }

  // ---- state changes ---------------------------------------------------------
  async function load(slot) {
    const section = state.section;
    try {
      const r = await fetch(`${DATA}/spots/${section.id}/${encodeURIComponent(slot.gene)}.bin`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const xy = new Uint16Array(await r.arrayBuffer());
      if (section !== state.section || !state.slots.includes(slot)) return; // removed while loading
      slot.xy = xy;
    } catch (e) {
      console.error(e);
      if (section === state.section && state.slots.includes(slot)) say(`${slot.gene} could not be loaded. Remove it and try again.`);
    }
    render();
  }
  function addGene(gene, i = state.slots.indexOf(null)) {
    if (state.slots.some((s) => s?.gene === gene) || !(gene in state.section.counts)) return;
    if (i < 0) return say(`Up to ${MAX_GENES} genes can be shown. Remove one first.`);
    const slot = { gene, on: true };
    state.slots[i] = slot;
    load(slot);
  }
  function removeGene(gene) {
    const i = state.slots.findIndex((s) => s?.gene === gene);
    points.drop(state.slots[i]?.xy);
    state.slots[i] = null; state.solo = null;
    say(null); render();
  }
  function setGenes(genes) {
    state.slots.forEach((s) => points.drop(s?.xy));
    state.slots.fill(null); state.solo = null;
    const missing = [];
    genes.slice(0, MAX_GENES).forEach((g, i) => { if (g) (g in state.section.counts ? addGene(g, i) : missing.push(g)); });
    say(missing.length ? `Not in this section: ${missing.join(', ')}` : null);
    render();
  }
  function openSection(section, genes, view) {
    state.section = section;
    pendingView = view ?? null;
    setGenes(genes);
    osd.close();
    osd.open(section.dzi);
    document.title = `${label(section)}: Spatial Fly`;
  }
  function openStory(s) {
    state.size = s.size ?? DEFAULTS.size;
    state.mode = points.ok ? 'points' : 'density';
    $('#size').value = state.size;
    if (s.section !== state.section.id) return openSection(byId[s.section], s.genes, s.view);
    setGenes(s.genes);
    pendingView = s.view ?? null;
    fit();
  }
  function fit(immediately) {
    const item = osd.world.getItemAt(0);
    if (!item) return;
    let rect;
    if (pendingView) {
      const [x, y, w] = pendingView, h = (w * stage.clientHeight) / stage.clientWidth;
      rect = item.imageToViewportRectangle(x - w / 2, y - h / 2, w, h);
    } else {
      const [x0, y0, x1, y1] = state.section.crop;
      rect = item.imageToViewportRectangle(x0, y0, x1 - x0, y1 - y0);
    }
    pendingView = null;
    osd.viewport.fitBounds(rect, immediately);
  }
  function currentView() {
    const t = transform();
    return t && [(stage.clientWidth / 2 - t.tx) / t.k, (stage.clientHeight / 2 - t.ty) / t.k, stage.clientWidth / t.k].map(Math.round);
  }
  function writeUrl() {
    const genes = state.slots.map((s) => (s ? encodeURIComponent(s.gene) : ''));
    let url = `viewer.html?s=${encodeURIComponent(state.section.id)}&g=${genes.join(',').replace(/,+$/, '')}`;
    const v = currentView();
    if (v) url += `&v=${v.join(',')}`;
    for (const key of ['mode', 'size', 'dapi']) if (state[key] !== DEFAULTS[key]) url += `&${key}=${state[key]}`;
    history.replaceState(null, '', url);
  }

  // ---- side panel --------------------------------------------------------------
  const picked = el('ul', { class: 'picked' });
  const allGenes = el('ul', { class: 'all-genes' });
  const filter = el('input', { type: 'search', placeholder: 'Filter genes', 'aria-label': 'Filter genes', oninput: () => renderAll() });
  const stories = el('ul', { class: 'stories-list' });
  const select = el('select', { 'aria-label': 'Section', onchange: () => {
    const next = byId[select.value], same = next.panel === state.section.panel;
    openSection(next, same ? state.slots.map((s) => s?.gene) : DEFAULT_GENES[next.panel]);
  } }, ['head', 'body'].map((p) => el('optgroup', { label: `${PANEL[p].title} sections` },
    m.sections.filter((s) => s.panel === p).map((s) => el('option', { value: s.id }, label(s))))));
  const modeButton = (mode, text) => el('button', { type: 'button', 'data-mode': mode, disabled: mode === 'points' && !points.ok,
    onclick: () => { state.mode = mode; render(); } }, text);
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Display' }, modeButton('points', 'Single mRNAs'), modeButton('density', 'Density'));
  const slider = (id, text, key, min, max) => el('label', { class: 'control' }, text, el('input', { id, type: 'range', min, max, step: 0.1, value: state[key],
    oninput: (e) => { state[key] = +e.target.value; applyDapi(); redraw(); }, onchange: writeUrl }));
  const sizeControl = slider('size', 'Spot size', 'size', 0.4, 4);
  const densityNote = el('p', { class: 'small muted', style: 'margin-top:.7rem' });
  const icon = panelIcon(state.section.panel);
  const files = el('p', { class: 'small muted' });
  $('#side').append(
    el('div', { class: 'with-icon' }, icon, el('div', { style: 'flex:1;min-width:0' }, el('h1', {}, 'Section'), el('div', { style: 'margin-top:.4rem' }, select))),
    el('div', {}, el('h2', {}, 'Genes shown'), picked),
    el('div', {}, el('h2', {}, 'Add genes'), filter, allGenes),
    el('div', {}, el('h2', {}, 'Display'), seg, sizeControl, densityNote, slider('dapi', 'DAPI', 'dapi', 0, 3)),
    el('div', { class: 'actions' },
      el('button', { class: 'button', type: 'button', id: 'copy-link', onclick: copyLink }, 'Copy link'),
      el('button', { class: 'button', type: 'button', id: 'save-png', onclick: savePng }, 'Save PNG')),
    el('div', {}, el('h2', {}, 'Findings from the paper'), stories), files);

  function render() {
    select.value = state.section.id;
    icon.src = `portal/img/${state.section.panel}.png`;
    picked.replaceChildren(...state.slots.map((s, i) => s && el('li', { class: s.on ? '' : 'off',
      onmouseenter: () => { state.solo = s.gene; redraw(); }, onmouseleave: () => { state.solo = null; redraw(); } },
      el('i', { class: 'dot', style: `background:${COLOURS[i]}` }),
      el('a', { class: 'gene', href: geneUrl(s.gene), title: `Compare ${s.gene} across sections` }, s.gene),
      el('span', { class: 'small muted num' }, s.xy ? fmt(s.xy.length / 2) : 'loading'),
      el('button', { type: 'button', 'aria-pressed': String(s.on), 'aria-label': `Show ${s.gene}`, onclick: () => { s.on = !s.on; state.solo = null; render(); } }, s.on ? 'Hide' : 'Show'),
      el('button', { type: 'button', 'aria-label': `Remove ${s.gene}`, onclick: () => removeGene(s.gene) }, '✕'))).filter(Boolean));
    if (!picked.children.length) picked.append(el('li', { class: 'muted', style: 'display:block;padding:.5rem .7rem' }, 'Add a gene from the list below.'));
    renderAll();
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
    sizeControl.hidden = state.mode !== 'points';
    densityNote.hidden = state.mode !== 'density';
    densityNote.replaceChildren(...state.slots.flatMap((s, i) => (state.mode === 'density' && s?.xy ? [el('span', { class: 'scale', style: 'margin-bottom:.5rem' },
      el('span', { class: 'gene' }, s.gene), el('span', { class: 'ramp', style: `display:block;background:${rampCss(COLOURS[i], visible().length < 2)}` }),
      el('span', { class: 'ends num' }, el('span', {}, '0'), el('span', {}, `${gridOf(i).top.toPrecision(2)} or more per 5 × 5 µm`)))] : [])));
    stories.replaceChildren(...STORIES.filter((s) => s.panel === state.section.panel).map((s) => el('li', {}, el('button', { type: 'button',
      onclick: () => openStory(s) },
      s.title, el('br'), el('span', { class: 'small muted' }, figName(s.fig))))));
    const s = state.section;
    files.replaceChildren('Raw files: ', el('a', { href: s.table, download: true }, 'transcripts'), ', ', el('a', { href: s.image, download: true }, 'DAPI image'),
      ...(s.tissuumaps ? ['. Advanced viewer: ', el('a', { href: s.tissuumaps }, 'TissUUmaps')] : []), '.');
    writeUrl(); redraw();
  }
  function renderAll() {
    const names = filter.value.trim() ? findGenes(Object.keys(state.section.counts), filter.value) : Object.keys(state.section.counts);
    const on = new Set(state.slots.map((s) => s?.gene));
    allGenes.replaceChildren(...names.map((g) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(on.has(g)),
      onclick: () => { if (on.has(g)) removeGene(g); else { addGene(g); render(); } } },
      el('span', { class: 'gene' }, g), el('span', { class: 'small muted num' }, fmt(state.section.counts[g]))))));
    if (!names.length) allGenes.append(el('li', { class: 'small muted', style: 'padding:.5rem .8rem' }, 'No matching gene in this section'));
  }
  const applyDapi = () => { $('#osd').style.filter = `brightness(${state.dapi})`; };

  // ---- actions ---------------------------------------------------------------
  async function copyLink(e) {
    writeUrl();
    try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied'; }
    catch { e.target.textContent = 'Copy it from the address bar'; }
    setTimeout(() => { e.target.textContent = 'Copy link'; }, 2500);
  }
  function savePng() {
    draw();
    const ratio = window.devicePixelRatio || 1, t = transform();
    if (!t) return;
    const out = el('canvas'), ctx = out.getContext('2d');
    out.width = densityCanvas.width; out.height = densityCanvas.height;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(osd.drawer.canvas, 0, 0, out.width, out.height);
    const img = ctx.getImageData(0, 0, out.width, out.height); // canvas filters are not available in every browser
    for (let i = 0; i < img.data.length; i++) if (i % 4 !== 3) img.data[i] *= state.dapi;
    ctx.putImageData(img, 0, 0);
    ctx.globalCompositeOperation = state.mode === 'density' ? 'screen' : 'source-over';
    ctx.drawImage(state.mode === 'density' ? densityCanvas : points.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.scale(ratio, ratio);
    const w = stage.clientWidth, h = stage.clientHeight, bar = scale(t.k);
    ctx.shadowColor = '#000'; ctx.shadowBlur = 4;
    ctx.fillStyle = '#fff'; ctx.font = '14px Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillRect(w - 18 - bar.width, h - 20, bar.width, 3);
    ctx.fillText(bar.text, w - 18 - bar.width / 2, h - 28);
    ctx.textAlign = 'left'; ctx.fillText(label(state.section), 16, 26);
    ctx.font = 'italic 14px Arial, sans-serif';
    state.slots.forEach((s, i) => s?.on && (y => {
      ctx.fillStyle = COLOURS[i]; ctx.beginPath(); ctx.arc(21, y - 5, 5, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(s.gene, 33, y);
    })(48 + 21 * state.slots.slice(0, i).filter((o) => o?.on).length));
    out.toBlob((blob) => {
      const a = el('a', { href: URL.createObjectURL(blob), download: `${state.section.id}_${state.slots.filter((s) => s?.on).map((s) => s.gene).join('-')}.png` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    });
  }

  // ---- pointer: name the nearest mRNA ----------------------------------------
  const tip = $('#tip');
  let pointer = null;
  function showTip() {
    const t = transform();
    if (!pointer || !t || state.mode !== 'points') { tip.hidden = true; return; }
    const x = (pointer.x - t.tx) / t.k, y = (pointer.y - t.ty) / t.k;
    let best = Math.max(6, spotSize(t.k) / 2) / t.k, hit = null;
    best *= best;
    for (const g of visible()) for (let i = 0; i < g.xy.length; i += 2) {
      const dx = g.xy[i] - x, dy = g.xy[i + 1] - y, d = dx * dx + dy * dy;
      if (d <= best) { best = d; hit = g; }
    }
    tip.hidden = !hit;
    if (hit) { tip.textContent = hit.gene; tip.style.left = `${pointer.x + 14}px`; tip.style.top = `${pointer.y + 10}px`; }
  }
  let tipQueued = false;
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    pointer = e.buttons || e.target.closest('button') ? null : { x: e.clientX - r.left, y: e.clientY - r.top };
    if (!tipQueued) { tipQueued = true; requestAnimationFrame(() => { tipQueued = false; showTip(); }); }
  });
  stage.addEventListener('pointerleave', () => { pointer = null; tip.hidden = true; });

  // ---- start -------------------------------------------------------------------
  osd.addHandler('open', () => { fit(true); redraw(); });
  osd.addHandler('open-failed', () => say('The DAPI image could not be loaded.'));
  osd.addHandler('update-viewport', redraw);
  osd.addHandler('animation-finish', writeUrl);
  new ResizeObserver(redraw).observe(stage);
  $('#zoom-in').onclick = () => osd.viewport.zoomBy(1.6);
  $('#zoom-out').onclick = () => osd.viewport.zoomBy(1 / 1.6);
  $('#zoom-fit').onclick = () => fit();
  applyDapi();
  openSection(state.section, params.has('g') ? params.get('g').split(',') : DEFAULT_GENES[state.section.panel], pendingView);
});
