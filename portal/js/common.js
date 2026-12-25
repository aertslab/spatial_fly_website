import { PAPER } from './paper.js';

export const DATA = 'portal/data';
export const COLOURS = ['#3d9bff', '#ff7a2e', '#00c9a0', '#ffe04a', '#e85bd0'];
/** Default colour of the i-th gene: the five above, then hues spread as evenly as possible. */
export function colourOf(i) {
  if (i < COLOURS.length) return COLOURS[i];
  const n = i - COLOURS.length, h = (n * 137.508 + 100) % 360, l = [0.62, 0.75, 0.5][n % 3], a = 0.85 * Math.min(l, 1 - l);
  const channel = (k) => { const x = (k + h / 30) % 12; return l - a * Math.max(-1, Math.min(x - 3, 9 - x, 1)); };
  return `#${[0, 8, 4].map((k) => Math.round(channel(k) * 255).toString(16).padStart(2, '0')).join('')}`;
}
export const MARKERS = { // genes painted on the section previews (see scripts/build_portal_data.py)
  head: [['para', 0], ['ninaC', 1], ['alrm', 2], ['moody, Indy', 4]],
  body: [['Act88F', 0], ['elav, Syt1', 1], ['alphaTry, betaTry', 2], ['AkhR', 3], ['TpnC41C', 4]],
};
export const PANEL = {
  head: { title: 'Head', plane: 'coronal', panel: '100-gene head panel' },
  body: { title: 'Body', plane: 'sagittal', panel: '50-gene body panel' },
};

/** Create an element: el('a', {href, class}, ...children). Strings are added as text, never HTML. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
/** Text with the gene symbols of the panels in italics, as children for el(). */
export const withGenes = (m, text) => text.split(/([\w-]+)/).map((word) => (m.genes.includes(word) ? el('i', {}, word) : word));
export const $ = (sel) => document.querySelector(sel);
export const fmt = (n) => n.toLocaleString('en-US');
export const fmtBytes = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} kB`);
export const label = (s) => `${PANEL[s.panel].title} ${s.name}`;
export const geneUrl = (g) => `gene.html?g=${encodeURIComponent(g)}`;
export const viewerUrl = (id, genes = [], view, size) => {
  let url = `viewer.html?s=${encodeURIComponent(id)}`;
  if (genes.length) url += `&g=${genes.map(encodeURIComponent).join(',')}`;
  if (view) url += `&v=${view.map(Math.round).join(',')}`;
  if (size) url += `&size=${size}`;
  return url;
};
export const storyUrl = (s) => viewerUrl(s.section, s.genes, s.view, s.size);

export async function loadManifest() {
  const r = await fetch(`${DATA}/manifest.json`);
  if (!r.ok) throw new Error(`The section list could not be loaded (HTTP ${r.status}).`);
  return r.json();
}

const GREEK = { α: 'alpha', β: 'beta', ζ: 'zeta', η: 'eta' };
export const normalise = (s) => s.trim().toLowerCase().replace(/[αβζη]/g, (c) => GREEK[c]);
/** Genes matching a query: exact first, then prefix, then substring. */
export function findGenes(genes, query) {
  const q = normalise(query);
  const rank = (g) => { const n = g.toLowerCase(); return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3; };
  return genes.filter((g) => rank(g) < 3).sort((a, b) => rank(a) - rank(b));
}
export const panelsOf = (m, g) => ['head', 'body'].filter((p) => m.sections.some((s) => s.panel === p && g in s.counts));

/** Fly Cell Atlas icon of a panel. Decorative: the panel name is always next to it. */
export const panelIcon = (panel) => el('img', { class: 'panel-icon', src: `portal/img/${panel}.png`, alt: '', width: 100, height: 70 });

let searchId = 0;
export function geneSearch(m, big = false) {
  const id = `genes-${searchId++}`;
  let hits = [], active = -1;
  const list = el('ul', { id, role: 'listbox', 'aria-label': 'Genes', hidden: true });
  const input = el('input', { type: 'text', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list',
    'aria-label': 'Find a gene', placeholder: big ? 'Find a gene, for example Act88F' : 'Find a gene', autocomplete: 'off', spellcheck: 'false' });
  const go = (g) => { location.href = geneUrl(g); };
  const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = (i) => {
    active = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', j === i));
    if (i >= 0) { input.setAttribute('aria-activedescendant', `${id}-${i}`); list.children[i].scrollIntoView({ block: 'nearest' }); }
  };
  const update = () => {
    if (!input.value.trim()) return close();
    hits = findGenes(m.genes, input.value).slice(0, 30);
    list.replaceChildren(...(hits.length ? hits.map((g, i) => el('li', { role: 'option', id: `${id}-${i}`, onmousedown: (e) => { e.preventDefault(); go(g); } },
      el('span', { class: 'gene' }, g), el('span', { class: 'muted small' }, panelsOf(m, g).join(' + '))))
      : [el('li', { class: 'none' }, `"${input.value.trim()}" is not in the gene panels`)]));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(hits.length ? 0 : -1);
  };
  input.addEventListener('input', update);
  input.addEventListener('focus', update);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    if (list.hidden || !hits.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); mark((active + 1) % hits.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); mark((active + hits.length - 1) % hits.length); }
    if (e.key === 'Enter' && active >= 0) { e.preventDefault(); go(hits[active]); }
  });
  return el('div', { class: big ? 'search big' : 'search' }, input, list);
}

export function shell(m, page) {
  const link = (href, text, key) => el('a', { href, 'aria-current': key === page && 'page' }, text);
  document.body.prepend(
    el('a', { class: 'skip', href: '#main' }, 'Skip to content'),
    el('header', { class: 'site-header' }, el('div', { class: 'bar' },
      el('a', { class: 'brand', href: 'index.html' }, el('img', { src: 'portal/img/logo.png', alt: '', width: 40, height: 40 }), 'Spatial Fly'),
      el('nav', { 'aria-label': 'Main' }, link('index.html#sections', 'Sections', 'sections'), link('index.html#genes', 'Genes', 'gene'),
        link('downloads.html', 'Downloads', 'downloads'), link('index.html#paper', 'Paper', 'paper')),
      geneSearch(m))));
  if (page === 'viewer') return;
  const item = (href, text) => el('li', {}, el('a', { href }, text));
  document.body.append(el('footer', { class: 'site-footer' }, el('div', { class: 'wrap' },
    el('div', {}, el('p', {}, 'Data from ', el('a', { href: PAPER.doi }, 'Janssens et al., eLife 2025'),
      '. Please cite the paper when you use it.')),
    el('div', {}, el('h2', {}, 'Labs'), el('ul', {}, item('https://aertslab.org/', 'Aerts lab'), item('http://muscledynamics.org/', 'Schnorrer lab'))),
    el('div', {}, el('h2', {}, 'Built with'), el('ul', {}, item('https://openseadragon.github.io/', 'OpenSeadragon'), item('https://tissuumaps.github.io/', 'TissUUmaps'), item('https://flycellatlas.org/', 'Fly Cell Atlas icons'))))));
}

export function markerLegend(panel) {
  return el('div', { class: 'legend' }, MARKERS[panel].map(([g, c]) =>
    el('span', {}, el('i', { class: 'dot', style: `background:${COLOURS[c]}` }), el('span', { class: 'gene' }, g))),
    el('span', {}, el('i', { class: 'dot', style: 'background:#777' }), 'DAPI'));
}

/** Run a page, and tell the reader if it cannot start. */
export async function start(page, run) {
  try {
    const m = await loadManifest();
    shell(m, page);
    await run(m);
  } catch (e) {
    console.error(e);
    $('#main').replaceChildren(el('div', { class: 'wrap notice', role: 'alert' }, el('h1', {}, 'This page could not load'),
      el('p', {}, e.message), el('a', { class: 'button', href: 'index.html' }, 'Go to the home page')));
  }
}
