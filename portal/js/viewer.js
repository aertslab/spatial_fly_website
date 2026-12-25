import { $, PANEL, colourOf, el, findGenes, fmt, geneUrl, label, panelIcon, panelsOf, start, withGenes } from './common.js';
import { STORIES, figName } from './paper.js';
import { rampCss, topValue } from './density.js';
import { GRID, createPane } from './pane.js';
import { DPI, exportSize, legendHeight, pngBlob, renderView } from './export.js';

const MAX_PANES = 4; // sections side by side
const FEW = 5; // up to this many genes, every gene shows its size slider and density scale
const MIN_SIZE = 0.1; // smallest spot size on the sliders and in links
const DEFAULTS = { mode: 'points', size: 1, dapi: 1 };
const DEFAULT_GENES = { head: ['para', 'ninaC', 'alrm'], body: ['Act88F', 'elav', 'alphaTry'] };

start('viewer', async (m) => {
  const byId = Object.fromEntries(m.sections.map((s) => [s.id, s]));
  const params = new URLSearchParams(location.search);
  const asked = (params.get('s') ?? '').split(',').filter(Boolean).slice(0, MAX_PANES);
  const unknown = asked.find((id) => !byId[id]);
  if (unknown) throw new Error(`There is no section called "${unknown}".`);

  const number = (key, lo, hi) => {
    const v = parseFloat(params.get(key));
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : DEFAULTS[key];
  };
  const webgl = !!document.createElement('canvas').getContext('webgl');
  const state = {
    slots: [], // {gene, on, colour, size}; the position sets the default colour
    mode: params.get('mode') === 'density' || !webgl ? 'density' : 'points',
    size: number('size', MIN_SIZE, 4), dapi: number('dapi', 0, 3),
    same: params.get('same') === '1', // all sections at the same scale
    solo: null, // gene under the pointer in the list
    get alone() { return !!state.solo || state.slots.filter((s) => s?.on && hasSpots(s)).length < 2; },
  };

  const stage = $('#stage'), status = $('#status');
  const say = (text) => { status.hidden = !text; status.textContent = text ?? ''; };

  // ---- sections on screen ----------------------------------------------------
  const panes = [], tops = new Map();
  /** Density with full colour, from all open sections together, so that their maps can be compared. */
  function topOf(gene) {
    if (!tops.has(gene)) tops.set(gene, topValue(panes.map((p) => p.values(gene)).filter(Boolean)));
    return tops.get(gene);
  }
  function addPane(section, view) {
    const pane = createPane({ m, parent: stage, state, topOf, say,
      onLead: () => { leader = pane; }, onDraw: () => { follow(pane); describeExport(); }, onMove: () => { follow(pane); writeUrl(); }, onFit: () => levelSoon(),
      onData: (gene) => { tops.delete(gene); renderSoon(); } });
    panes.push(pane);
    pane.open(section, view);
    arrange();
    sectionRows.append(sectionRow(pane));
  }
  let leader = null, levelQueued = false; // the pane the reader moved last sets the scale of the others
  function follow(pane) {
    const t = state.same && pane === leader && pane.transform();
    if (t) panes.forEach((p) => p !== pane && p.setScale(t.k));
  }
  /** After new sections or sizes: give all sections the scale of the largest one, so that each still fits. */
  function levelSoon() {
    leader = null;
    if (levelQueued) return;
    levelQueued = true;
    requestAnimationFrame(() => {
      levelQueued = false;
      const ks = panes.map((p) => p.transform()?.k).filter(Boolean);
      if (state.same) panes.forEach((p) => p.setScale(Math.min(...ks), true));
      writeUrl();
    });
  }
  function removePane(pane) {
    sectionRows.children[panes.indexOf(pane)].remove();
    panes.splice(panes.indexOf(pane), 1);
    pane.close();
    arrange();
  }
  /** Two sections next to each other, or above each other if one is a wide body section; more in two columns. */
  function arrange() {
    const wide = panes.some((p) => p.section?.panel === 'body');
    stage.dataset.columns = panes.length === 1 || (panes.length === 2 && wide) ? 1 : 2;
    stage.dataset.panes = panes.length;
  }
  const sections = () => [...new Set(panes.map((p) => p.section))];
  const hasSpots = (s) => panes.some((p) => s.gene in p.section.counts);
  const measured = (s) => panes.some((p) => panelsOf(m, s.gene).includes(p.section.panel));
  const countOf = (gene) => sections().reduce((n, s) => n + (s.counts[gene] ?? 0), 0);
  const allCounted = () => [...new Set(sections().flatMap((s) => Object.keys(s.counts)))];

  // ---- state changes ---------------------------------------------------------
  function addGene({ gene, colour, size = 1 }, i = state.slots.indexOf(null)) {
    if (state.slots.some((s) => s?.gene === gene)) return;
    if (i < 0) i = state.slots.length;
    state.slots[i] = { gene, on: true, colour: colour ?? colourOf(i), size };
  }
  function removeGene(gene) {
    state.slots[state.slots.findIndex((s) => s?.gene === gene)] = null; state.solo = null;
    say(null); render();
  }
  /** With several sections open, each one names its own missing genes. */
  function sayMissing() {
    const missing = panes.length === 1 ? state.slots.filter((s) => s && measured(s) && !hasSpots(s)).map((s) => s.gene) : [];
    say(missing.length ? `No spots in this section: ${missing.join(', ')}` : null);
  }
  /** genes: names, or {gene, colour, size}; empty entries keep a colour free. */
  function setGenes(genes) {
    state.slots = Array(genes.length).fill(null); state.solo = null;
    const list = genes.map((g) => (typeof g === 'string' ? { gene: g } : g)), strange = [];
    // Genes without spots here stay in the list, so they return in the next section.
    list.forEach((g, i) => { if (m.genes.includes(g?.gene)) addGene(g, i); else if (g?.gene) strange.push(g.gene); });
    sayMissing();
    if (strange.length) say(`Not in the gene panels: ${strange.join(', ')}`);
    render();
  }
  function changeSection(pane, next) {
    const before = pane.section.panel, listed = state.slots.filter(Boolean);
    const untouched = listed.map((s) => s.gene).join() === DEFAULT_GENES[before].join();
    pane.open(next);
    arrange();
    sayMissing();
    if (next.panel !== before && listed.length && (untouched || !listed.some((s) => panelsOf(m, s.gene).includes(next.panel)))) {
      // Nothing chosen for this panel yet: add its default genes, in colours that are still free.
      DEFAULT_GENES[next.panel].forEach((gene) => addGene({ gene }));
      if (!untouched) say(`None of your genes were measured in the ${next.panel}. Added ${DEFAULT_GENES[next.panel].join(', ')}.`);
    }
    render();
  }
  /** Open the next section of the same panel that is not on screen yet. */
  function compare() {
    const last = panes.at(-1).section, same = m.sections.filter((s) => s.panel === last.panel), at = same.indexOf(last);
    addPane([...same.slice(at + 1), ...same, ...m.sections].find((s) => !sections().includes(s)));
    sayMissing(); render();
  }
  function openStory(s) {
    state.size = s.size ?? DEFAULTS.size;
    state.mode = webgl ? 'points' : 'density';
    $('#size').value = state.size;
    panes.slice(1).forEach(removePane);
    if (s.section === panes[0].section.id) panes[0].fit(s.view);
    else { panes[0].open(byId[s.section], s.view); arrange(); }
    setGenes(s.genes);
  }
  function writeUrl() {
    while (state.slots.length && !state.slots.at(-1)) state.slots.pop();
    const genes = state.slots.map((s) => (s ? encodeURIComponent(s.gene) : ''));
    let url = `viewer.html?s=${panes.map((p) => encodeURIComponent(p.section.id)).join(',')}&g=${genes.join(',').replace(/,+$/, '')}`;
    const views = panes.map((p) => p.view()?.join(',') ?? '');
    if (views.some(Boolean)) url += `&v=${views.join(';')}`;
    const own = (f) => state.slots.map((s, i) => (s && f(s, i)) || '').join(',').replace(/,+$/, '');
    const colours = own((s, i) => s.colour !== colourOf(i) && s.colour.slice(1)), sizes = own((s) => s.size !== 1 && String(s.size));
    if (colours) url += `&c=${colours}`;
    if (sizes) url += `&gs=${sizes}`;
    if (state.same && panes.length > 1) url += '&same=1';
    for (const key of ['mode', 'size', 'dapi']) if (state[key] !== DEFAULTS[key]) url += `&${key}=${state[key]}`;
    history.replaceState(null, '', url);
  }

  // ---- side panel --------------------------------------------------------------
  const heading = el('h2', {}, 'Genes shown');
  const showAll = el('button', { class: 'button small', type: 'button', id: 'show-all', onclick: () => {
    for (const g of allCounted()) addGene({ gene: g });
    render();
  } });
  const clear = el('button', { class: 'button small', type: 'button', id: 'clear', onclick: () => setGenes([]) }, 'Clear');
  const picked = el('ul', { class: 'picked' });
  const allGenes = el('ul', { class: 'all-genes' });
  const filter = el('input', { type: 'search', placeholder: 'Filter genes', 'aria-label': 'Filter genes', oninput: () => renderAll() });
  const stories = el('ul', { class: 'stories-list' });
  const sectionRows = el('div', { class: 'section-rows' });
  function sectionRow(pane) {
    const select = el('select', { 'aria-label': 'Section', onchange: () => changeSection(pane, byId[select.value]) },
      ['head', 'body'].map((p) => el('optgroup', { label: `${PANEL[p].title} sections` },
        m.sections.filter((s) => s.panel === p).map((s) => el('option', { value: s.id }, label(s))))));
    return el('div', { class: 'section-row' }, select,
      el('button', { type: 'button', class: 'button', onclick: () => { removePane(pane); sayMissing(); render(); } }, '✕'));
  }
  const addSection = el('button', { class: 'button small', type: 'button', id: 'add-section', onclick: compare }, 'Compare a section');
  const sameScale = el('input', { type: 'checkbox', id: 'same-scale', checked: state.same, onchange: (e) => { state.same = e.target.checked; levelSoon(); } });
  const sameScaleRow = el('label', { class: 'check' }, sameScale, 'Same scale, linked zoom');
  const modeButton = (mode, text) => el('button', { type: 'button', 'data-mode': mode, disabled: mode === 'points' && !webgl,
    onclick: () => { state.mode = mode; render(); } }, text);
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Display' }, modeButton('points', 'Single mRNAs'), modeButton('density', 'Density'));
  const slider = (id, text, key, min, max) => el('label', { class: 'control' }, text, el('input', { id, type: 'range', min, max, step: 0.1, value: state[key],
    oninput: (e) => { state[key] = +e.target.value; applyDapi(); redraw(); }, onchange: () => writeUrl() }));
  const sizeControl = slider('size', 'Size of all spots', 'size', MIN_SIZE, 4);
  const densityNote = el('p', { class: 'small muted', style: 'margin-top:.75rem' });
  const exportWidth = el('select', { id: 'export-width', onchange: () => describeExport() },
    el('option', { value: 89 }, 'One column, 89 mm'), el('option', { value: 183, selected: true }, 'Two columns, 183 mm'),
    el('option', { value: 'native' }, 'Largest, up to 60 megapixels'));
  const exportNote = el('p', { class: 'small muted num', id: 'export-note' });
  const withBar = el('input', { type: 'checkbox', checked: true });
  const withLabels = el('input', { type: 'checkbox', checked: true, onchange: () => describeExport() });
  const apart = el('input', { type: 'checkbox', id: 'export-apart', onchange: () => describeExport() });
  const apartRow = el('label', { class: 'check' }, apart, 'One file per section');
  const icon = panelIcon('head'), sectionHeading = el('h1', {}, 'Section');
  const files = el('p', { class: 'small muted' });
  $('#side').append(
    el('div', { class: 'with-icon', style: 'align-items:start' }, icon, el('div', { style: 'flex:1;min-width:0' }, sectionHeading, sectionRows, addSection, sameScaleRow)),
    el('div', {}, el('h2', {}, 'Display'), seg, sizeControl, slider('dapi', 'DAPI brightness', 'dapi', 0, 3)),
    el('div', {}, heading, el('div', { class: 'gene-buttons' }, showAll, clear), picked, densityNote),
    el('div', {}, el('h2', {}, 'Add genes'), filter, allGenes),
    el('div', {}, el('h2', {}, 'Image for publication'),
      el('p', { class: 'small muted' }, 'Redraws the current view at high resolution, as a PNG.'),
      el('label', { class: 'control' }, 'Size', exportWidth), exportNote,
      el('label', { class: 'check' }, withBar, 'Scale bar'), el('label', { class: 'check' }, withLabels, 'Section and gene names'), apartRow,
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
    const listed = state.slots.filter(Boolean), shown = listed.filter(hasSpots).length, all = allCounted().length, few = shown <= FEW;
    heading.textContent = shown ? `Genes shown (${shown})` : 'Genes shown';
    showAll.textContent = `Show all ${all} genes`;
    showAll.disabled = shown === all;
    clear.disabled = !listed.length;
    picked.classList.toggle('many', !few);
    const several = panes.length > 1;
    document.title = `${sections().map(label).join(', ')}: Spatial Fly`;
    sectionHeading.textContent = several ? 'Sections' : 'Section';
    panes.forEach((p, i) => {
      const [select, remove] = sectionRows.children[i].children;
      select.value = p.section.id;
      remove.hidden = !several;
      remove.setAttribute('aria-label', `Close ${label(p.section)}`);
      p.sync(several);
    });
    sameScaleRow.hidden = apartRow.hidden = !several;
    addSection.disabled = panes.length === MAX_PANES;
    icon.src = `portal/img/${panes[0].section.panel}.png`;
    const perSection = (gene) => several && sections().map((s) => `${label(s)}: ${gene in s.counts ? fmt(s.counts[gene]) : panelsOf(m, gene).includes(s.panel) ? 'no spots' : 'not measured'}`).join('\n');
    picked.replaceChildren(...[...listed].sort((a, b) => measured(b) - measured(a)).map((s) => el('li', { class: s.on && hasSpots(s) ? '' : 'off' },
      el('input', { type: 'color', value: s.colour, 'aria-label': `Colour of ${s.gene}`, title: 'Change colour',
        oninput: (e) => { s.colour = e.target.value; redraw(); }, onchange: () => render() }),
      el('a', { class: 'gene', href: geneUrl(s.gene), title: `Compare ${s.gene} across sections`,
        onmouseenter: () => { state.solo = s.gene; redraw(); }, onmouseleave: () => { state.solo = null; redraw(); } }, s.gene),
      hasSpots(s) ? el('span', { class: 'small muted num', title: perSection(s.gene) }, panes.every((p) => p.loaded(s.gene)) ? fmt(countOf(s.gene)) : 'loading') : el('span', { class: 'small muted no-spots' }, measured(s) ? 'no spots' : 'not measured'),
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
    densityNote.replaceChildren(...state.slots.flatMap((s) => (state.mode === 'density' && few && s && panes.some((p) => p.values(s.gene)) ? [el('span', { class: 'scale', style: 'margin-bottom:.5rem' },
      el('span', { class: 'gene' }, s.gene), el('span', { class: 'ramp', style: `display:block;background:${rampCss(s.colour, state.alone)}` }),
      el('span', { class: 'ends num' }, el('span', {}, '0'), el('span', {}, `${topOf(s.gene).toPrecision(2)} or more per 5 × 5 µm`)))] : [])));
    stories.replaceChildren(...STORIES.filter((s) => panes.some((p) => p.section.panel === s.panel)).map((s) => el('li', {}, el('button', { type: 'button',
      onclick: () => openStory(s) },
      withGenes(m, s.title), el('br'), el('span', { class: 'small muted' }, figName(s.fig))))));
    files.replaceChildren(...sections().map((s) => el('span', { style: 'display:block' }, several ? `${label(s)}: ` : 'Raw files: ',
      el('a', { href: s.table, download: true }, 'transcripts'), ', ', el('a', { href: s.image, download: true }, 'DAPI image'),
      ...(s.tissuumaps ? ['. Advanced viewer: ', el('a', { href: s.tissuumaps }, 'TissUUmaps')] : []), '.')));
    writeUrl();
  }
  function renderAll() {
    const names = filter.value.trim() ? findGenes(allCounted(), filter.value) : allCounted();
    const on = new Set(state.slots.map((s) => s?.gene));
    allGenes.replaceChildren(...names.map((g) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(on.has(g)),
      onclick: () => { if (on.has(g)) removeGene(g); else { addGene({ gene: g }); render(); } } },
      el('span', { class: 'gene' }, g), el('span', { class: 'small muted num' }, fmt(countOf(g)))))));
    if (!names.length) allGenes.append(el('li', { class: 'small muted', style: 'padding:.5rem .75rem' }, panes.length > 1 ? 'No matching gene in these sections' : 'No matching gene in this section'));
  }
  const applyDapi = () => stage.style.setProperty('--dapi', state.dapi);
  const redraw = () => panes.forEach((p) => p.redraw());

  // ---- actions ---------------------------------------------------------------
  async function copyLink(e) {
    writeUrl();
    try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied'; }
    catch { e.target.textContent = 'Copy it from the address bar'; }
    setTimeout(() => { e.target.textContent = 'Copy link to this view'; }, 2500);
  }
  /** The files to save: all sections as on screen in one image, or one image per section, always at one common magnification. */
  function exportPlans() {
    const views = panes.map((p) => ({ p, t: p.transform(), x: p.root.offsetLeft, y: p.root.offsetTop, w: p.root.clientWidth, h: p.root.clientHeight }));
    if (views.some((v) => !v.t)) return null;
    const separate = apart.checked && panes.length > 1;
    // The chosen width is that of the whole image, or of the widest section.
    const full = separate ? views.reduce((a, b) => (b.w > a.w ? b : a)) : { w: stage.clientWidth, h: stage.clientHeight };
    const wanted = exportWidth.value === 'native' ? full.w / Math.min(...views.map((v) => v.t.k)) : Math.round((+exportWidth.value / 25.4) * DPI);
    const ui = exportSize(wanted, full.w / full.h).w / full.w;
    const plan = (list, w, h) => {
      const on = new Set(list.flatMap((v) => v.p.visible().map((g) => g.gene))), genes = state.slots.filter((s) => on.has(s?.gene));
      return { views: list, genes, w: Math.round(w * ui), h: Math.round(h * ui), ui, legend: withLabels.checked ? Math.round(legendHeight(genes.length, w, list.length > 1) * ui) : 0 };
    };
    return separate ? views.map((v) => plan([{ ...v, x: 0, y: 0 }], v.w, v.h)) : [plan(views, full.w, full.h)];
  }
  function describeExport() {
    const plans = exportPlans(), p = plans?.reduce((a, b) => (b.w > a.w ? b : a));
    exportNote.textContent = p ? `${plans.length > 1 ? `${plans.length} files, ${plans.some((x) => x.w !== p.w) ? 'the widest ' : 'each '}` : ''}${fmt(p.w)} × ${fmt(p.h + p.legend)} pixels, ${Math.round((p.w / DPI) * 25.4)} mm wide at ${DPI} dpi` : '';
  }
  const drawPlan = (p) => renderView({
    width: p.w, height: p.h, legend: p.legend, brightness: state.dapi, mode: state.mode, gridSize: GRID, umPerPx: m.umPerPx, ui: p.ui,
    panes: p.views.map(({ p: pane, t, x, y, w, h }) => ({
      source: pane.source, x, y, w, h, rect: { x: -t.tx / t.k, y: -t.ty / t.k, w: w / t.k, h: h / t.k },
      genes: pane.visible().map((g) => ({ ...g, point: pane.spotSize(t.k, g) * p.ui, grid: state.mode === 'density' && pane.densityMap(g, state.alone) })),
      bar: withBar.checked ? pane.scale(t.k) : null, title: withLabels.checked ? label(pane.section) : null,
    })),
    names: withLabels.checked ? p.genes : [],
  });
  async function saveImage(e) {
    const plans = exportPlans(), button = e.target;
    if (!plans) return;
    button.disabled = true;
    button.textContent = 'Drawing the image';
    try {
      for (const p of plans) {
        const ids = [...new Set(p.views.map((v) => v.p.section.id))], genes = p.genes.length > FEW ? [`${p.genes.length}-genes`] : p.genes.map((g) => g.gene).sort();
        const a = el('a', { href: URL.createObjectURL(await pngBlob(await drawPlan(p), DPI)), download: `${[...ids, ...genes].join('_')}_${p.w}px.png` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
      say(null);
    } catch (err) { console.error(err); say(err.message); }
    button.disabled = false;
    button.textContent = 'Save image';
  }

  // ---- start -------------------------------------------------------------------
  applyDapi();
  const colours = (params.get('c') ?? '').split(','), sizes = (params.get('gs') ?? '').split(',').map(Number);
  const fromUrl = (gene, i) => ({ gene, colour: /^[0-9a-f]{6}$/i.test(colours[i]) ? `#${colours[i].toLowerCase()}` : undefined,
    size: sizes[i] > 0 ? Math.min(6, Math.max(MIN_SIZE, sizes[i])) : 1 });
  const views = (params.get('v') ?? '').split(';').map((v) => v.split(',').map(Number)).map((v) => (v.length === 3 && v.every(Number.isFinite) && v[2] > 0 ? v : null));
  (asked.length ? asked : ['head_Slide3_B2-3']).forEach((id, i) => addPane(byId[id], views[i]));
  setGenes(params.has('g') ? params.get('g').split(',').map(fromUrl) : DEFAULT_GENES[panes[0].section.panel]);
  if (!webgl) say('Your browser has no WebGL, so only the density view is available.');
});
