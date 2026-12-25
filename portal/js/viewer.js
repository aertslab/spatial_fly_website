/* global OpenSeadragon */
import { $, DATA, PANEL, colourOf, el, findGenes, fmt, geneUrl, label, panelIcon, panelsOf, start, withGenes } from './common.js';
import { STORIES, figName } from './paper.js';
import { blur, paint, rampCss, topValue } from './density.js';
import { PointLayer } from './points.js';
import { DPI, exportSize, legendHeight, pngBlob, renderView } from './export.js';

const GRID = 36; // density square in pixels: the ~5 µm grid of the paper
const FEW = 5; // up to this many genes, every gene shows its size slider and density scale
const MIN_SIZE = 0.1; // smallest spot size on the sliders and in links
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
    slots: [], // {gene, on, colour, size, xy, grid}; the position sets the default colour
    mode: params.get('mode') === 'density' ? 'density' : 'points',
    size: number('size', MIN_SIZE, 4), dapi: number('dapi', 0, 3),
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
    return state.slots.map((s, i) => s && { ...s, slot: i })
      .filter((s) => s?.xy && (state.solo ? s.gene === state.solo : s.on)).sort((a, b) => b.xy.length - a.xy.length);
  }
  const spotSize = (k, gene) => Math.max(0.3, Math.min(Math.max(5 * k, 1.3), 26) * state.size * gene.size);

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
    if (!t) return points.draw([], { k: 1, tx: 0, ty: 0 });
    points.draw(state.mode === 'points' ? visible().map((g) => ({ ...g, point: spotSize(t.k, g) })) : [], t);
    if (state.mode === 'density') drawDensity(ctx, t, ratio);
    drawScalebar(t.k);
    describeExport();
  }
  let queued = false;
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

  function scale(k) {
    const target = 130 / k * m.umPerPx, p = 10 ** Math.floor(Math.log10(target));
    const um = [5, 2, 1].map((f) => f * p).find((v) => v <= target);
    return { um, width: um / m.umPerPx * k, text: um >= 1000 ? `${um / 1000} mm` : `${um} µm` };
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
      slot.grid = { top, tinted: paint(values, w, h, top, slot.colour), flat: paint(values, w, h, top, slot.colour, false) };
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
    renderSoon();
  }
  const hasSpots = (s) => s.gene in state.section.counts;
  const measured = (s) => panelsOf(m, s.gene).includes(state.section.panel);
  function addGene({ gene, colour, size = 1, on = true }, i = state.slots.indexOf(null)) {
    if (state.slots.some((s) => s?.gene === gene)) return;
    if (i < 0) i = state.slots.length;
    const slot = { gene, on, colour: colour ?? colourOf(i), size };
    state.slots[i] = slot;
    if (hasSpots(slot)) load(slot);
  }
  function removeGene(gene) {
    const i = state.slots.findIndex((s) => s?.gene === gene);
    points.drop(state.slots[i]?.xy);
    state.slots[i] = null; state.solo = null;
    say(null); render();
  }
  /** genes: names, or {gene, colour, size, on}; empty entries keep a colour free. */
  function setGenes(genes) {
    state.slots.forEach((s) => points.drop(s?.xy));
    state.slots = Array(genes.length).fill(null); state.solo = null;
    const missing = [];
    genes.map((g) => (typeof g === 'string' ? { gene: g } : g)).forEach((g, i) => {
      if (!g?.gene) return;
      const known = m.genes.includes(g.gene);
      if (!known || (measured(g) && !hasSpots(g))) missing.push(g.gene);
      // A gene without spots here, or of the other panel, stays in the list, so it returns in the next section.
      if (known) addGene(g, i);
    });
    say(missing.length ? `No spots in this section: ${missing.join(', ')}` : null);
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
    while (state.slots.length && !state.slots.at(-1)) state.slots.pop();
    const genes = state.slots.map((s) => (s ? encodeURIComponent(s.gene) : ''));
    let url = `viewer.html?s=${encodeURIComponent(state.section.id)}&g=${genes.join(',').replace(/,+$/, '')}`;
    const v = currentView() ?? pendingView; // keep the asked view while the image loads
    if (v) url += `&v=${v.join(',')}`;
    const own = (f) => state.slots.map((s, i) => (s && f(s, i)) || '').join(',').replace(/,+$/, '');
    const colours = own((s, i) => s.colour !== colourOf(i) && s.colour.slice(1)), sizes = own((s) => s.size !== 1 && String(s.size));
    if (colours) url += `&c=${colours}`;
    if (sizes) url += `&gs=${sizes}`;
    for (const key of ['mode', 'size', 'dapi']) if (state[key] !== DEFAULTS[key]) url += `&${key}=${state[key]}`;
    history.replaceState(null, '', url);
  }

  // ---- side panel --------------------------------------------------------------
  const heading = el('h2', {}, 'Genes shown');
  const showAll = el('button', { class: 'button small', type: 'button', id: 'show-all', onclick: () => {
    for (const g of Object.keys(state.section.counts)) addGene({ gene: g });
    render();
  } });
  const clear = el('button', { class: 'button small', type: 'button', id: 'clear', onclick: () => setGenes([]) }, 'Clear');
  const picked = el('ul', { class: 'picked' });
  const allGenes = el('ul', { class: 'all-genes' });
  const filter = el('input', { type: 'search', placeholder: 'Filter genes', 'aria-label': 'Filter genes', oninput: () => renderAll() });
  const stories = el('ul', { class: 'stories-list' });
  const select = el('select', { 'aria-label': 'Section', onchange: () => {
    const next = byId[select.value], panel = state.section.panel, listed = state.slots.filter(Boolean);
    const untouched = listed.map((s) => s.gene).join() === DEFAULT_GENES[panel].join();
    openSection(next, state.slots.map((s) => s && { gene: s.gene, colour: s.colour, size: s.size, on: s.on }));
    if (next.panel === panel || !listed.length || (!untouched && listed.some(measured))) return;
    // Nothing chosen for this panel yet: add its default genes, in colours that are still free.
    DEFAULT_GENES[next.panel].forEach((gene) => addGene({ gene }));
    if (!untouched) say(`None of your genes were measured in the ${next.panel}. Added ${DEFAULT_GENES[next.panel].join(', ')}.`);
    render();
  } }, ['head', 'body'].map((p) => el('optgroup', { label: `${PANEL[p].title} sections` },
    m.sections.filter((s) => s.panel === p).map((s) => el('option', { value: s.id }, label(s))))));
  const modeButton = (mode, text) => el('button', { type: 'button', 'data-mode': mode, disabled: mode === 'points' && !points.ok,
    onclick: () => { state.mode = mode; render(); } }, text);
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Display' }, modeButton('points', 'Single mRNAs'), modeButton('density', 'Density'));
  const slider = (id, text, key, min, max) => el('label', { class: 'control' }, text, el('input', { id, type: 'range', min, max, step: 0.1, value: state[key],
    oninput: (e) => { state[key] = +e.target.value; applyDapi(); redraw(); }, onchange: writeUrl }));
  const sizeControl = slider('size', 'Size of all spots', 'size', MIN_SIZE, 4);
  const densityNote = el('p', { class: 'small muted', style: 'margin-top:.75rem' });
  const exportWidth = el('select', { id: 'export-width', onchange: () => describeExport() },
    el('option', { value: 89 }, 'One column, 89 mm'), el('option', { value: 183, selected: true }, 'Two columns, 183 mm'),
    el('option', { value: 'native' }, 'Largest, up to 60 megapixels'));
  const exportNote = el('p', { class: 'small muted num', id: 'export-note' });
  const withBar = el('input', { type: 'checkbox', checked: true });
  const withLabels = el('input', { type: 'checkbox', checked: true, onchange: () => describeExport() });
  const icon = panelIcon(state.section.panel);
  const files = el('p', { class: 'small muted' });
  $('#side').append(
    el('div', { class: 'with-icon' }, icon, el('div', { style: 'flex:1;min-width:0' }, el('h1', {}, 'Section'), el('div', { style: 'margin-top:.5rem' }, select))),
    el('div', {}, el('h2', {}, 'Display'), seg, sizeControl, slider('dapi', 'DAPI brightness', 'dapi', 0, 3)),
    el('div', {}, heading, el('div', { class: 'gene-buttons' }, showAll, clear), picked, densityNote),
    el('div', {}, el('h2', {}, 'Add genes'), filter, allGenes),
    el('div', {}, el('h2', {}, 'Image for publication'),
      el('p', { class: 'small muted' }, 'Redraws the current view at high resolution, as a PNG.'),
      el('label', { class: 'control' }, 'Size', exportWidth), exportNote,
      el('label', { class: 'check' }, withBar, 'Scale bar'), el('label', { class: 'check' }, withLabels, 'Section and gene names'),
      el('button', { class: 'button primary', type: 'button', id: 'save-png', onclick: saveImage }, 'Save image')),
    el('button', { class: 'button', type: 'button', id: 'copy-link', onclick: copyLink }, 'Copy link to this view'),
    el('div', {}, el('h2', {}, 'Findings from the paper'), stories), files);

  function geneSize(s) {
    const value = el('output', { class: 'small muted num' }, `${s.size.toFixed(1)}×`);
    return el('label', { class: 'gene-size' }, el('span', { class: 'small muted' }, 'Size'),
      el('input', { type: 'range', min: MIN_SIZE, max: 6, step: 0.1, value: s.size, 'aria-label': `Spot size of ${s.gene}`,
        oninput: (e) => { s.size = +e.target.value; value.textContent = `${s.size.toFixed(1)}×`; redraw(); }, onchange: writeUrl }), value);
  }
  let renderQueued = false;
  /** Many genes finish loading at once; draw the panel once per frame. */
  function renderSoon() {
    if (!renderQueued) { renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); }
  }
  function render() {
    const listed = state.slots.filter(Boolean), shown = listed.filter(hasSpots).length, all = Object.keys(state.section.counts).length, few = shown <= FEW;
    heading.textContent = shown ? `Genes shown (${shown})` : 'Genes shown';
    showAll.textContent = `Show all ${all} genes`;
    showAll.disabled = shown === all;
    clear.disabled = !listed.length;
    picked.classList.toggle('many', !few);
    select.value = state.section.id;
    icon.src = `portal/img/${state.section.panel}.png`;
    picked.replaceChildren(...[...listed].sort((a, b) => measured(b) - measured(a)).map((s) => el('li', { class: s.on && hasSpots(s) ? '' : 'off' },
      el('input', { type: 'color', value: s.colour, 'aria-label': `Colour of ${s.gene}`, title: 'Change colour',
        oninput: (e) => { s.colour = e.target.value; s.grid = null; redraw(); }, onchange: () => render() }),
      el('a', { class: 'gene', href: geneUrl(s.gene), title: `Compare ${s.gene} across sections`,
        onmouseenter: () => { state.solo = s.gene; redraw(); }, onmouseleave: () => { state.solo = null; redraw(); } }, s.gene),
      hasSpots(s) ? el('span', { class: 'small muted num' }, s.xy ? fmt(s.xy.length / 2) : 'loading') : el('span', { class: 'small muted no-spots' }, measured(s) ? 'no spots' : 'not measured'),
      hasSpots(s) && el('button', { type: 'button', 'aria-pressed': String(s.on), 'aria-label': `Show ${s.gene}`, onclick: () => { s.on = !s.on; state.solo = null; render(); } }, s.on ? 'Hide' : 'Show'),
      el('button', { type: 'button', 'aria-label': `Remove ${s.gene}`, onclick: () => removeGene(s.gene) }, '✕'),
      state.mode === 'points' && !few && hasSpots(s) && el('button', { type: 'button', class: 'size-button', 'aria-expanded': String(!!s.open), 'aria-label': `Change spot size of ${s.gene}`,
        onclick: () => { s.open = !s.open; render(); } }, 'Size'),
      state.mode === 'points' && (few || s.open) && hasSpots(s) && geneSize(s))));
    if (!picked.children.length) picked.append(el('li', { class: 'muted', style: 'display:block;padding:.5rem .75rem' }, 'Add a gene from the list below.'));
    renderAll();
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
    sizeControl.hidden = state.mode !== 'points';
    densityNote.hidden = state.mode !== 'density';
    densityNote.replaceChildren(...state.slots.flatMap((s, i) => (state.mode === 'density' && few && s?.xy ? [el('span', { class: 'scale', style: 'margin-bottom:.5rem' },
      el('span', { class: 'gene' }, s.gene), el('span', { class: 'ramp', style: `display:block;background:${rampCss(s.colour, visible().length < 2)}` }),
      el('span', { class: 'ends num' }, el('span', {}, '0'), el('span', {}, `${gridOf(i).top.toPrecision(2)} or more per 5 × 5 µm`)))] : [])));
    stories.replaceChildren(...STORIES.filter((s) => s.panel === state.section.panel).map((s) => el('li', {}, el('button', { type: 'button',
      onclick: () => openStory(s) },
      withGenes(m, s.title), el('br'), el('span', { class: 'small muted' }, figName(s.fig))))));
    const s = state.section;
    files.replaceChildren('Raw files: ', el('a', { href: s.table, download: true }, 'transcripts'), ', ', el('a', { href: s.image, download: true }, 'DAPI image'),
      ...(s.tissuumaps ? ['. Advanced viewer: ', el('a', { href: s.tissuumaps }, 'TissUUmaps')] : []), '.');
    writeUrl(); redraw();
  }
  function renderAll() {
    const names = filter.value.trim() ? findGenes(Object.keys(state.section.counts), filter.value) : Object.keys(state.section.counts);
    const on = new Set(state.slots.map((s) => s?.gene));
    allGenes.replaceChildren(...names.map((g) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(on.has(g)),
      onclick: () => { if (on.has(g)) removeGene(g); else { addGene({ gene: g }); render(); } } },
      el('span', { class: 'gene' }, g), el('span', { class: 'small muted num' }, fmt(state.section.counts[g]))))));
    if (!names.length) allGenes.append(el('li', { class: 'small muted', style: 'padding:.5rem .75rem' }, 'No matching gene in this section'));
  }
  const applyDapi = () => { $('#osd').style.filter = `brightness(${state.dapi})`; };

  // ---- actions ---------------------------------------------------------------
  async function copyLink(e) {
    writeUrl();
    try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied'; }
    catch { e.target.textContent = 'Copy it from the address bar'; }
    setTimeout(() => { e.target.textContent = 'Copy link to this view'; }, 2500);
  }
  /** The view as shown, in image pixels, and the pixel size of the export the user picked. */
  function exportPlan() {
    const t = transform();
    if (!t) return null;
    const w = stage.clientWidth, h = stage.clientHeight, rect = { x: -t.tx / t.k, y: -t.ty / t.k, w: w / t.k, h: h / t.k };
    const wanted = exportWidth.value === 'native' ? rect.w : Math.round((+exportWidth.value / 25.4) * DPI);
    const size = exportSize(wanted, w / h), ui = size.w / w;
    const legend = withLabels.checked ? Math.round(legendHeight(visible().length, w) * ui) : 0;
    return { t, rect, ...size, ui, legend };
  }
  function describeExport() {
    const p = exportPlan();
    exportNote.textContent = p ? `${fmt(p.w)} × ${fmt(p.h + p.legend)} pixels, ${Math.round((p.w / DPI) * 25.4)} mm wide at ${DPI} dpi` : '';
  }
  async function saveImage(e) {
    const p = exportPlan(), button = e.target;
    if (!p) return;
    button.disabled = true;
    button.textContent = 'Drawing the image';
    try {
      const shown = visible(), bar = scale(p.t.k);
      const out = await renderView({
        source: osd.world.getItemAt(0).source, rect: p.rect, width: p.w, height: p.h, legend: p.legend, brightness: state.dapi, mode: state.mode,
        genes: shown.map((g) => ({ ...g, point: spotSize(p.t.k, g) * p.ui, grid: state.mode === 'density' && gridOf(g.slot)[shown.length > 1 ? 'flat' : 'tinted'] })),
        gridSize: GRID, umPerPx: m.umPerPx, ui: p.ui, bar: withBar.checked ? bar : null,
        labels: withLabels.checked ? { title: label(state.section), genes: [...shown].sort((a, b) => a.slot - b.slot) } : null,
      });
      const a = el('a', { href: URL.createObjectURL(await pngBlob(out, DPI)), download: `${[state.section.id, ...(shown.length > FEW ? [`${shown.length}-genes`] : shown.map((g) => g.gene).sort())].join('_')}_${p.w}px.png` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      say(null);
    } catch (err) { console.error(err); say(err.message); }
    button.disabled = false;
    button.textContent = 'Save image';
  }

  // ---- pointer: name the nearest mRNA ----------------------------------------
  const tip = $('#tip');
  let pointer = null;
  function showTip() {
    const t = transform();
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
  const colours = (params.get('c') ?? '').split(','), sizes = (params.get('gs') ?? '').split(',').map(Number);
  const fromUrl = (gene, i) => ({ gene, colour: /^[0-9a-f]{6}$/i.test(colours[i]) ? `#${colours[i].toLowerCase()}` : undefined,
    size: sizes[i] > 0 ? Math.min(6, Math.max(MIN_SIZE, sizes[i])) : 1 });
  openSection(state.section, params.has('g') ? params.get('g').split(',').map(fromUrl) : DEFAULT_GENES[state.section.panel], pendingView);
});
