// Browser checks. Serve the repository, then: node tests/portal.spec.js [http://localhost:8123]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const base = process.argv[2] || 'http://localhost:8123';
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'portal/data/manifest.json')));
const section = (id) => manifest.sections.find((s) => s.id === id);

const tests = {
  async 'home: every local link and image exists, cards are named after their target'(page) {
    await page.goto(`${base}/index.html`);
    await page.waitForSelector('#body-genes a');
    const urls = await page.evaluate(() => [...document.querySelectorAll('a[href], img[src]')].map((n) => n.href || n.src));
    checkLocal(urls);
    const cards = await page.$$eval('#head-sections a, #body-sections a', (as) => as.map((a) => [a.querySelector('h3').textContent, new URL(a.href).searchParams.get('s')]));
    assert.equal(cards.length, 18);
    for (const [title, id] of cards) assert.equal(title.replace(' ', '_').toLowerCase(), id.toLowerCase());
  },
  async 'downloads: files exist and belong to the section in their row'(page) {
    await page.goto(`${base}/downloads.html`);
    await page.waitForSelector('#body tbody tr');
    const rows = await page.$$eval('tbody tr', (trs) => trs.map((tr) => [...tr.querySelectorAll('a')].map((a) => a.href)));
    assert.equal(rows.length, 18);
    for (const [view, table, image] of rows) {
      const s = section(new URL(view).searchParams.get('s'));
      for (const url of [table, image]) assert.ok(path.basename(url).includes(`${s.name}_`), `${url} is not ${s.id}`);
    }
    checkLocal(rows.flat());
  },
  async 'gene: counts match, absent genes are marked, both panels shown'(page) {
    await page.goto(`${base}/gene.html?g=Wnt4`);
    await page.waitForSelector('[data-section=body_Slide3_D2-2]');
    for (const s of manifest.sections) {
      const text = await page.textContent(`[data-section="${s.id}"]`);
      assert.ok(text.includes('Wnt4' in s.counts ? `${s.counts.Wnt4.toLocaleString('en-US')} transcripts` : 'Not in this section'), `${s.id}: ${text}`);
    }
  },
  async 'gene: symbols are matched without case or Greek letters; unknown genes are explained'(page) {
    await page.goto(`${base}/gene.html?g=${encodeURIComponent('αtry')}`);
    assert.equal(await page.textContent('h1'), 'alphaTry');
    await page.goto(`${base}/gene.html?g=notagene`);
    assert.match(await page.textContent('h1'), /not in the gene panels/);
  },
  async 'search: keyboard picks a gene'(page) {
    await page.goto(`${base}/index.html`);
    await page.fill('#search input', 'act88');
    await page.keyboard.press('Enter');
    await page.waitForURL(/gene\.html\?g=Act88F/);
  },
  async 'viewer: the URL restores genes, colours, view and settings'(page) {
    const url = `${base}/viewer.html?s=head_Slide3_B2-3&g=Ilp2,,Pdf&v=3900,1500,1000&mode=density&size=2&dapi=0.5`;
    await page.goto(url);
    await loaded(page, 2);
    await page.waitForFunction(() => location.search.includes('dapi'));
    const q = new URL(page.url()).searchParams;
    assert.equal(q.get('g'), 'Ilp2,,Pdf');
    assert.deepEqual([q.get('mode'), q.get('size'), q.get('dapi')], ['density', '2', '0.5']);
    q.get('v').split(',').forEach((v, i) => assert.ok(Math.abs(v - [3900, 1500, 1000][i]) <= 3, q.get('v')));
  },
  async 'viewer: a spot is drawn where the table puts it'(page) {
    const s = section('body_Slide3_D1-1'), b = fs.readFileSync(path.join(root, `portal/data/spots/${s.id}/Hand.bin`));
    const [x, y] = [b.readUInt16LE(0), b.readUInt16LE(2)];
    await page.goto(`${base}/viewer.html?s=${s.id}&g=Hand&v=${x},${y},300&dapi=0`);
    await loaded(page, 1);
    const box = await page.locator('#stage').boundingBox();
    await page.mouse.move(box.x + box.width / 2 - 3, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForSelector('#tip:not([hidden])');
    assert.equal(await page.textContent('#tip'), 'Hand');
    const pixel = await page.evaluate(() => {
      const c = document.querySelector('#points'), o = document.createElement('canvas');
      o.width = c.width; o.height = c.height;
      const ctx = o.getContext('2d'); ctx.drawImage(c, 0, 0);
      return [...ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data];
    });
    assert.deepEqual(pixel, [0x3d, 0x9b, 0xff, 255]);
  },
  async 'viewer: genes can be hidden, removed, added up to five, and fast changes settle'(page) {
    await page.goto(`${base}/viewer.html?s=body_Slide3_B2&g=Act88F,Mhc,sls,elav`);
    await page.selectOption('#side select', 'body_Slide3_D1-2');
    await page.click('[aria-label="Remove Mhc"]');
    await loaded(page, 3);
    assert.equal(await page.textContent('.picked li:first-child .num'), section('body_Slide3_D1-2').counts.Act88F.toLocaleString('en-US'));
    for (const g of ['repo', 'esg', 'Hml']) { await page.fill('#side input[type=search]', g); await page.click('.all-genes button'); }
    assert.match(await page.textContent('#status'), /Up to 5 genes/);
    await loaded(page, 5);
    await page.click('[aria-label="Show sls"]');
    assert.equal(await page.getAttribute('[aria-label="Show sls"]', 'aria-pressed'), 'false');
  },
  async 'viewer: PNG export'(page) {
    await page.goto(`${base}/viewer.html?s=head_Slide3_D2-2&g=pros,scro`);
    await loaded(page, 2);
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save-png')]);
    assert.equal(d.suggestedFilename(), 'head_Slide3_D2-2_pros-scro.png');
    assert.ok(fs.statSync(await d.path()).size > 50000);
  },
  async 'viewer: missing genes and unknown sections are explained'(page) {
    await page.goto(`${base}/viewer.html?s=head_Slide1_A8-1&g=Wnt4,pros`);
    await loaded(page, 1);
    assert.match(await page.textContent('#status'), /Not in this section: Wnt4/);
    await page.goto(`${base}/viewer.html?s=nope`);
    await page.waitForSelector('[role=alert]');
  },
  async 'phone: no page scrolls sideways'(page) {
    await page.setViewportSize({ width: 375, height: 800 });
    for (const p of ['index.html', 'gene.html?g=elav', 'downloads.html', 'viewer.html']) {
      await page.goto(`${base}/${p}`);
      await page.waitForSelector('.site-header');
      await page.waitForTimeout(500);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p);
    }
  },
};

function checkLocal(urls) {
  for (const u of new Set(urls.filter((x) => x.startsWith(base)))) {
    const file = decodeURIComponent(new URL(u).pathname);
    assert.ok(fs.existsSync(path.join(root, file)), `missing: ${file}`);
  }
}
const loaded = (page, n) => page.waitForFunction((k) => {
  const c = [...document.querySelectorAll('.picked li .num')];
  return c.length === k && c.every((e) => e.textContent !== 'loading');
}, n);

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const queue = Object.entries(tests);
  await Promise.all([1, 2, 3].map(async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const page = await browser.newPage({ viewport: { width: 1300, height: 800 } }), errors = [];
      page.setDefaultTimeout(20000);
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
      try { await t[1](page); assert.deepEqual(errors, []); console.log(`ok    ${t[0]}`); }
      catch (e) { failed++; console.log(`FAIL  ${t[0]}\n      ${e.message.split('\n').slice(0, 6).join('\n      ')}`); }
      await page.close();
    }
  }));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
