import { $, DATA, PANEL, el, fmt, geneSearch, geneUrl, label, markerLegend, panelsOf, start, storyUrl, viewerUrl, withGenes } from './common.js';
import { PAPER, STORIES, figName } from './paper.js';

start('home', (m) => {
  $('#search').append(geneSearch(m, true));
  $('#examples').append(...['Act88F', 'sls', 'alrm', 'Pdf', 'pros'].map((g) => el('a', { class: 'tag gene', href: geneUrl(g) }, g)));
  $('#hero-legend').append(markerLegend('body'));
  $('#total').textContent = `${(m.sections.reduce((n, s) => n + s.total, 0) / 1e6).toFixed(1)} million`;

  $('#stories').append(...STORIES.map((s) => el('a', { class: 'card', href: storyUrl(s) },
    el('img', { src: `${DATA}/stories/${s.id}.webp`, alt: '', loading: 'lazy', width: 800, height: 500 }),
    el('div', { class: 'body' }, el('h3', {}, withGenes(m, s.title)), el('p', { class: 'small muted' }, withGenes(m, s.text)),
      el('p', { class: 'small muted' }, `${PANEL[s.panel].title}. See ${figName(s.fig)}.`)))));

  for (const panel of ['head', 'body']) {
    $(`#${panel}-legend`).append(markerLegend(panel));
    $(`#${panel}-sections`).append(...m.sections.filter((s) => s.panel === panel).map((s) => el('a', { class: 'card', href: viewerUrl(s.id) },
      el('img', { src: `${DATA}/thumbs/${s.id}.webp`, alt: `${PANEL[panel].plane} section`, loading: 'lazy' }),
      el('div', { class: 'body' }, el('h3', {}, label(s)), el('p', { class: 'small muted num' }, `${fmt(s.total)} transcripts`)))));
    const genes = m.genes.filter((g) => panelsOf(m, g).includes(panel));
    $(`#${panel}-genes`).append(...genes.map((g) => el('a', { class: 'tag gene', href: geneUrl(g) }, g)));
  }

  $('#citation').textContent = PAPER.citation;
  $('#copy').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(PAPER.citation); e.target.textContent = 'Citation copied'; }
    catch { getSelection().selectAllChildren($('#citation')); e.target.textContent = 'Press Ctrl+C to copy'; }
  });
  // The header is added after load, so anchors need a second jump.
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
});
