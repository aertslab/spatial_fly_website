import { $, COLOURS, DATA, PANEL, el, findGenes, fmt, geneSearch, geneUrl, label, normalise, panelIcon, panelsOf, start, storyUrl, viewerUrl, withGenes } from './common.js';
import { GENE_NOTES, PAPER, STORIES, figName, figUrl } from './paper.js';
import { blur, paint, rampCss, topValue } from './density.js';

const COLOUR = COLOURS[1];
const loadImage = (src) => new Promise((ok, fail) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => fail(new Error(`Could not load ${src}`));
  img.src = src;
});

/** Read the 8-bit counts of every section from the stacked density sheet. */
async function readSheet(url) {
  const img = await loadImage(url);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return (s) => {
    const [w, h] = s.bins, px = ctx.getImageData(0, s.densityTop, w, h).data, out = new Float32Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
    return out;
  };
}

function drawMap(canvas, m, s, dapi, values, top) {
  const bin = m.densityBin[s.panel], [x0, y0, x1, y1] = s.crop.map((v) => v / bin);
  const aspect = s.panel === 'body' ? 21 / 9 : 3 / 2;
  canvas.width = 900; canvas.height = Math.round(900 / aspect);
  const k = Math.min(canvas.width / (x1 - x0), canvas.height / (y1 - y0));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(canvas.width / 2 - (k * (x0 + x1)) / 2, canvas.height / 2 - (k * (y0 + y1)) / 2);
  ctx.scale(k, k);
  const [w, h] = s.bins;
  ctx.globalAlpha = 0.3;
  ctx.drawImage(dapi, 0, 0, w, h);
  ctx.globalAlpha = 1;
  if (values) ctx.drawImage(paint(values, w, h, top, COLOUR), 0, 0);
  // 100 µm scale bar
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const len = (100 / m.umPerPx / bin) * k;
  ctx.fillStyle = '#fff';
  ctx.fillRect(canvas.width - 24 - len, canvas.height - 26, len, 5);
}

async function panelBlock(m, gene, panel) {
  const sections = m.sections.filter((s) => s.panel === panel);
  const read = await readSheet(`${DATA}/density/${panel}/${encodeURIComponent(gene)}.png`);
  const maps = sections.map((s) => (gene in s.counts ? blur(read(s), ...s.bins, 1.1) : null));
  const top = topValue(maps.filter(Boolean));
  const share = (s) => ((s.counts[gene] ?? 0) / s.total) * 1e4;
  const maxShare = Math.max(...sections.map(share));
  const binArea = (m.densityBin[panel] * m.umPerPx) ** 2;
  const perArea = (top / binArea) * 100;

  const cards = sections.map((s, i) => {
    const measured = gene in s.counts;
    const canvas = el('canvas', { role: 'img', 'aria-label': measured
      ? `Density of ${gene} in ${label(s)}, ${fmt(s.counts[gene])} transcripts` : `${gene} has no spots in the file of ${label(s)}` });
    loadImage(`${DATA}/thumbs/${s.id}_dapi.webp`).then((dapi) => drawMap(canvas, m, s, dapi, maps[i], top)).catch(console.error);
    return el('a', { class: 'card', 'data-section': s.id, href: viewerUrl(s.id, measured ? [gene] : []) }, canvas,
      el('div', { class: 'body' }, el('h3', {}, label(s)),
        measured ? [
          el('div', { class: 'row small muted num' }, el('span', {}, `${fmt(s.counts[gene])} transcripts`),
            el('span', {}, `${share(s) < 0.1 ? '<0.1' : share(s).toFixed(1)} per 10,000`)),
          el('div', { class: 'meter', 'aria-hidden': 'true' }, el('span', { style: `width:${(share(s) / maxShare) * 100}%` })),
        ] : el('p', { class: 'small muted' }, 'No spots in this section\'s file')));
  });
  return el('section', { class: 'block' },
    el('div', { class: 'panel-head' },
      el('div', { class: 'with-icon' }, panelIcon(panel), el('div', {}, el('h2', {}, `${PANEL[panel].title} sections`),
        el('p', { class: 'muted small', style: 'margin-top:.25rem' }, 'Smoothed density maps with the same colour scale for all sections. White bar: 100 µm. Lower bar: share of all transcripts detected in the section.'))),
      el('div', { class: 'scale' }, el('span', {}, 'Transcripts per 100 µm²'), el('div', { class: 'ramp', style: `background:${rampCss(COLOUR)}` }),
        el('div', { class: 'ends num' }, el('span', {}, '0'), el('span', {}, `${perArea >= 10 ? Math.round(perArea) : perArea.toPrecision(2)} or more`)))),
    el('div', { class: panel === 'body' ? 'cards wide' : 'cards' }, cards));
}

start('gene', async (m) => {
  const asked = new URLSearchParams(location.search).get('g') ?? '';
  // FlyBase symbols are case-sensitive, so prefer an exact match.
  const gene = m.genes.includes(asked) ? asked : m.genes.find((g) => g.toLowerCase() === normalise(asked));
  if (!gene) {
    const near = asked ? findGenes(m.genes, asked).slice(0, 8) : [];
    $('#main').append(el('div', { class: 'notice' }, el('h1', {}, asked ? `"${asked}" is not in the gene panels` : 'Pick a gene'),
      el('p', { class: 'muted' }, `The dataset covers ${m.genes.length} genes.`), geneSearch(m, true),
      near.length > 0 && el('div', { class: 'tags' }, near.map((g) => el('a', { class: 'tag gene', href: geneUrl(g) }, g))),
      el('a', { href: 'index.html#genes' }, 'See all genes')));
    return;
  }
  document.title = `${gene}: Spatial Fly`;
  const panels = panelsOf(m, gene), info = GENE_NOTES[gene], stories = STORIES.filter((s) => s.genes.includes(gene));
  const total = m.sections.reduce((n, s) => n + (s.counts[gene] ?? 0), 0);
  $('#main').append(el('div', { class: 'page-head' },
    el('h1', { class: 'gene' }, gene),
    el('p', { class: 'muted num' }, `${fmt(total)} transcripts detected with the ${panels.map((p) => PANEL[p].panel).join(' and the ')}`),
    info && el('p', { style: 'max-width:75ch' }, withGenes(m, info.text), ' ', info.fig && el('a', { href: figUrl(info.fig) }, `${figName(info.fig)}, eLife 2025`)),
    el('div', { class: 'tags' },
      el('a', { class: 'button', href: m.flybase[gene] ? `https://flybase.org/reports/${m.flybase[gene]}` : `https://flybase.org/search/${encodeURIComponent(gene)}` }, 'FlyBase'),
      !info?.fig && el('a', { class: 'button', href: PAPER.elife }, 'Paper'),
      stories.map((s) => el('a', { class: 'button', href: storyUrl(s) }, withGenes(m, s.title))))));
  for (const p of panels) $('#main').append(await panelBlock(m, gene, p));
});
