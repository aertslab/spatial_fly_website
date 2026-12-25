import { $, PANEL, el, fmt, fmtBytes, label, start, viewerUrl } from './common.js';

start('downloads', (m) => {
  for (const panel of ['head', 'body']) {
    const rows = m.sections.filter((s) => s.panel === panel).map((s) => el('tr', {},
      el('td', {}, el('a', { href: viewerUrl(s.id) }, label(s))),
      el('td', { class: 'num' }, fmt(s.total)),
      el('td', { class: 'num' }, `${fmt(s.width)} × ${fmt(s.height)}`),
      el('td', {}, el('a', { href: s.table, download: true, 'aria-label': `CSV transcript table of ${label(s)}` }, 'CSV'), ` ${fmtBytes(s.tableBytes)}`),
      el('td', {}, el('a', { href: s.image, download: true, 'aria-label': `TIFF.GZ DAPI image of ${label(s)}` }, 'TIFF.GZ'), ` ${fmtBytes(s.imageBytes)}`)));
    $(`#${panel}`).append(el('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': `${PANEL[panel].title} files` },
      el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Section'), el('th', { class: 'num' }, 'Transcripts'),
        el('th', { class: 'num' }, 'Size in pixels'), el('th', {}, 'Transcript table'), el('th', {}, 'DAPI image'))), el('tbody', {}, rows))));
  }
});
