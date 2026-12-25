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
      assert.ok(text.includes('Wnt4' in s.counts ? `${s.counts.Wnt4.toLocaleString('en-US')} transcripts` : 'No spots in this section'), `${s.id}: ${text}`);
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
    await page.waitForSelector('.tip:not([hidden])');
    assert.equal(await page.textContent('.tip'), 'Hand');
    const pixel = await page.evaluate(() => {
      const c = document.querySelector('.points'), o = document.createElement('canvas');
      o.width = c.width; o.height = c.height;
      const ctx = o.getContext('2d'); ctx.drawImage(c, 0, 0);
      return [...ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data];
    });
    assert.deepEqual(pixel, [0x3d, 0x9b, 0xff, 255]);
  },
  async 'viewer: all genes at once, with distinct colours, the same link and a legend in the image'(page) {
    const s = section('head_Slide3_B2-2'), n = Object.keys(s.counts).length;
    await page.goto(`${base}/viewer.html?s=${s.id}&g=para,ninaC`);
    await page.click('#show-all');
    await loaded(page, n);
    const colours = await page.$$eval('.picked input[type=color]', (cs) => cs.map((c) => c.value));
    assert.deepEqual(colours.slice(0, 5), ['#3d9bff', '#ff7a2e', '#00c9a0', '#ffe04a', '#e85bd0']);
    assert.equal(new Set(colours).size, n);
    const shown = await page.$$eval('.picked li > .num', (e) => e.reduce((sum, x) => sum + +x.textContent.replaceAll(',', ''), 0));
    assert.equal(shown, s.total);
    await page.click('[aria-label="Change spot size of pros"]');
    await page.locator('[aria-label="Spot size of pros"]').fill('3');
    await page.reload();
    await loaded(page, n);
    assert.deepEqual(await page.$$eval('.picked input[type=color]', (cs) => cs.map((c) => c.value)), colours);
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save-png')]);
    assert.equal(d.suggestedFilename(), `${s.id}_${n}-genes_4323px.png`);
    const png = fs.readFileSync(await d.path()), height = png.readUInt32BE(20).toLocaleString('en-US');
    assert.ok((await page.textContent('#export-note')).includes(`× ${height} pixels`), height);
    await page.click('#clear');
    await page.waitForFunction(() => /&g=(&|$)/.test(location.search));
  },
  async 'viewer: genes can be hidden, removed and added, and fast changes settle'(page) {
    await page.goto(`${base}/viewer.html?s=body_Slide3_B2&g=Act88F,Mhc,sls,elav`);
    await page.selectOption('#side select', 'body_Slide3_D1-2');
    await page.click('[aria-label="Remove Mhc"]');
    await loaded(page, 3);
    assert.equal(await page.textContent('.picked li:first-child > .num'), section('body_Slide3_D1-2').counts.Act88F.toLocaleString('en-US'));
    for (const g of ['repo', 'esg', 'Hml']) { await page.fill('#side input[type=search]', g); await page.click('.all-genes button'); }
    await loaded(page, 6);
    await page.click('[aria-label="Show sls"]');
    assert.equal(await page.getAttribute('[aria-label="Show sls"]', 'aria-pressed'), 'false');
  },
  async 'viewer: colour and size per gene are drawn, shared by link and kept across sections'(page) {
    await page.goto(`${base}/viewer.html?s=body_Slide3_D1-1&g=Act88F,Hand`);
    await loaded(page, 2);
    await page.locator('[aria-label="Colour of Hand"]').fill('#ff0000');
    await page.locator('[aria-label="Spot size of Hand"]').fill('4');
    await page.locator('[aria-label="Spot size of Act88F"]').fill('0.5');
    await page.waitForFunction(() => location.search.includes('gs=0.5,4') && location.search.includes('c=,ff0000'));
    await page.reload();
    await loaded(page, 2);
    assert.equal(await page.inputValue('[aria-label="Colour of Hand"]'), '#ff0000');
    assert.equal(await page.inputValue('[aria-label="Spot size of Hand"]'), '4');
    await page.selectOption('#side select', 'body_Slide3_B2');
    await loaded(page, 2);
    assert.equal(await page.inputValue('[aria-label="Spot size of Hand"]'), '4');
  },
  async 'viewer: a gene twice the size covers twice the width'(page) {
    const s = section('body_Slide3_D1-1'), b = fs.readFileSync(path.join(root, `portal/data/spots/${s.id}/Hand.bin`));
    const widths = [];
    for (const size of [2, 4]) {
      await page.goto(`${base}/viewer.html?s=${s.id}&g=Hand&gs=${size}&v=${b.readUInt16LE(0)},${b.readUInt16LE(2)},300`);
      await loaded(page, 1);
      await page.waitForTimeout(400);
      widths.push(await page.evaluate(() => {
        const c = document.querySelector('.points'), o = document.createElement('canvas');
        o.width = c.width; o.height = c.height;
        const ctx = o.getContext('2d'); ctx.drawImage(c, 0, 0);
        const row = ctx.getImageData(0, c.height / 2, c.width, 1).data;
        let l = c.width / 2, r = l;
        while (row[l * 4 + 3]) l--;
        while (row[r * 4 + 3]) r++;
        return r - l;
      }));
    }
    assert.ok(Math.abs(widths[1] / widths[0] - 2) < 0.15, widths.join());
  },
  async 'viewer: the high-resolution image has the promised size, 600 dpi, and looks like the screen'(page) {
    for (const mode of ['points', 'density']) {
      await page.goto(`${base}/viewer.html?s=head_Slide3_D2-2&g=pros,scro&c=,ffff00&gs=1,2&dapi=1.6&mode=${mode}`);
      await loaded(page, 2);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(600);
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save-png')]);
      assert.equal(d.suggestedFilename(), 'head_Slide3_D2-2_pros_scro_4323px.png');
      const png = fs.readFileSync(await d.path());
      assert.equal(png.readUInt32BE(16), 4323);
      assert.equal(png.toString('latin1', 37, 41), 'pHYs');
      assert.equal(png.readUInt32BE(41), 23622);
      const difference = await differenceFromScreen(page, png);
      assert.ok(difference < 3, `${mode}: mean difference ${difference}`);
    }
  },
  async 'viewer: a gene without spots in one section returns in the next'(page) {
    await page.goto(`${base}/viewer.html?s=head_Slide3_B2-3&g=Wnt4,pros&c=ff0000`);
    await loaded(page, 2);
    await page.selectOption('#side select', 'head_Slide1_A8-1');
    await loaded(page, 1);
    assert.equal(await page.textContent('.picked .no-spots'), 'no spots');
    assert.equal(new URL(page.url()).searchParams.get('g'), 'Wnt4,pros');
    await page.selectOption('#side select', 'head_Slide3_C2');
    await loaded(page, 2);
    assert.equal(await page.inputValue('[aria-label="Colour of Wnt4"]'), '#ff0000');
    // A symbol that is in neither panel is reported, not kept.
    await page.goto(`${base}/viewer.html?s=head_Slide3_C2&g=notagene,pros`);
    await loaded(page, 1);
    assert.match(await page.textContent('#status'), /notagene/);
    assert.equal(await page.locator('.picked li').count(), 1);
  },
  async 'viewer: genes keep their colour and place between body and head'(page) {
    const colour = (g) => page.inputValue(`[aria-label="Colour of ${g}"]`);
    const genes = () => new URL(page.url()).searchParams.get('g');
    await page.goto(`${base}/viewer.html?s=body_Slide3_B2&g=Act88F,Mhc,elav,repo&c=ff0000&gs=1,1,2`);
    await loaded(page, 4);
    await page.click('[aria-label="Show repo"]');
    await page.selectOption('#side select', 'head_Slide3_B2-3');
    await loaded(page, 2); // elav and repo are in both panels
    assert.equal(genes(), 'Act88F,Mhc,elav,repo');
    assert.deepEqual(await page.$$eval('.picked .no-spots', (e) => e.map((x) => x.textContent)), ['not measured', 'not measured']);
    assert.deepEqual([await colour('elav'), await colour('Act88F')], ['#00c9a0', '#ff0000']);
    assert.equal(await page.getAttribute('[aria-label="Show repo"]', 'aria-pressed'), 'false');
    await page.reload();
    await loaded(page, 2);
    await page.selectOption('#side select', 'body_Slide3_B2');
    await loaded(page, 4);
    assert.equal(genes(), 'Act88F,Mhc,elav,repo');
    assert.deepEqual([await colour('elav'), await colour('Act88F')], ['#00c9a0', '#ff0000']);
    // With no gene to show, the default genes are added, never in a colour already used.
    await page.goto(`${base}/viewer.html?s=body_Slide3_B2&g=Act88F,Mhc`);
    await loaded(page, 2);
    await page.selectOption('#side select', 'head_Slide3_B2-3');
    await loaded(page, 3);
    assert.equal(genes(), 'Act88F,Mhc,para,ninaC,alrm');
    assert.match(await page.textContent('#status'), /para, ninaC, alrm/);
    assert.equal(new Set(await page.$$eval('.picked input[type=color]', (cs) => cs.map((c) => c.value))).size, 5);
  },
  async 'viewer: smaller spots keep getting lighter in the whole-section view'(page) {
    const ink = [];
    for (const size of [1, 0.4, 0.2]) {
      await page.goto(`${base}/viewer.html?s=body_Slide3_D1-1&g=Hand&size=${size}`);
      await loaded(page, 1);
      await page.waitForTimeout(400);
      assert.equal(await page.inputValue('#size'), String(size));
      ink.push(await page.evaluate(() => {
        const c = document.querySelector('.points'), o = document.createElement('canvas');
        o.width = c.width; o.height = c.height;
        const ctx = o.getContext('2d'); ctx.drawImage(c, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height).data.reduce((n, v, i) => n + (i % 4 === 3 ? v : 0), 0);
      }));
    }
    assert.ok(ink[2] > 0 && ink[1] < ink[0] * 0.7 && ink[2] < ink[1] * 0.7, ink.join());
  },
  async 'viewer: sections side by side share the genes and keep their own view'(page) {
    const [a, b] = ['head_Slide3_B2-3', 'body_Slide3_B2'].map(section);
    const ink = () => page.$$eval('.points', (cs) => cs.map((c) => {
      const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
      const ctx = o.getContext('2d'); ctx.drawImage(c, 0, 0);
      const px = ctx.getImageData(0, 0, c.width, c.height).data; let red = 0, any = 0;
      for (let i = 0; i < px.length; i += 4) { any += px[i + 3] > 0; red += px[i] > 200 && px[i + 1] < 30 && px[i + 2] < 30 && px[i + 3] > 200; }
      return { red, any };
    }));
    await page.goto(`${base}/viewer.html?s=${a.id}&g=elav,Act88F,para&v=3900,1500,2000`);
    await loaded(page, 2);
    await page.click('#add-section');
    await page.locator('#side select').nth(1).selectOption(b.id);
    await loaded(page, 3);
    assert.equal(await page.textContent('.picked li:first-child > .num'), (a.counts.elav + b.counts.elav).toLocaleString('en-US'));
    const captions = await page.$$eval('.caption', (e) => e.map((x) => x.textContent));
    assert.match(captions[0], /Head Slide3_B2-3Not measured: Act88F/);
    assert.match(captions[1], /Body Slide3_B2Not measured: para/);
    await page.locator('[aria-label="Colour of elav"]').fill('#ff0000');
    await page.waitForTimeout(500);
    for (const n of await ink()) assert.ok(n.red > 20 && n.any >= n.red, JSON.stringify(n));
    // Zooming one section leaves the other alone, and the link restores both.
    const views = () => new URL(page.url()).searchParams.get('v').split(';').map((v) => v.split(',').map(Number));
    const before = await views();
    await page.locator('[aria-label="Zoom in"]').nth(1).click();
    await page.waitForFunction((w) => +new URLSearchParams(location.search).get('v').split(';')[1].split(',')[2] < w * 0.7, before[1][2]);
    const after = await views();
    assert.deepEqual(after[0], before[0]);
    await page.reload();
    await loaded(page, 3);
    await page.waitForTimeout(500);
    (await views()).flat().forEach((v, i) => assert.ok(Math.abs(v - after.flat()[i]) <= 5, `${after} ${v}`));
    assert.equal(new URL(page.url()).searchParams.get('s'), `${a.id},${b.id}`);
    // A smaller window keeps the same part in sight, and the way back gives the same view.
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: 1300, height: 800 });
    await page.waitForTimeout(400);
    (await views()).flat().forEach((v, i) => assert.ok(Math.abs(v - after.flat()[i]) <= 5, `${after} ${v}`));
    // Up to four sections, and back to one.
    await page.click('#add-section'); await page.click('#add-section');
    assert.equal(await page.locator('.pane').count(), 4);
    assert.ok(await page.isDisabled('#add-section'));
    for (let i = 0; i < 3; i++) await page.locator('.section-row button').first().click();
    assert.equal(await page.locator('.pane').count(), 1);
    assert.equal(await page.locator('.section-row button').isVisible(), false);
  },
  async 'viewer: density maps side by side use one scale per gene'(page) {
    const top = async (ids) => {
      await page.goto(`${base}/viewer.html?s=${ids}&g=pros&mode=density`);
      await loaded(page, 1);
      await page.waitForSelector('.scale .ends');
      return parseFloat(await page.textContent('.scale .ends span:last-child'));
    };
    const [a, b] = ['head_Slide3_B2-3', 'head_Slide1_A8-1'];
    const alone = [await top(a), await top(b)], both = await top(`${a},${b}`);
    assert.notEqual(alone[0], alone[1]);
    assert.ok(both >= Math.min(...alone) && both <= Math.max(...alone), `${alone} ${both}`);
    assert.equal(await top(`${b},${a}`), both);
  },
  async 'viewer: the saved image holds all sections as on screen'(page) {
    for (const [ids, mode] of [['head_Slide3_D2-2,head_Slide3_C2', 'points'], ['head_Slide3_D2-2,body_Slide3_B2,head_Slide3_C2', 'density']]) {
      await page.goto(`${base}/viewer.html?s=${ids}&g=pros,elav,repo&dapi=1.6&mode=${mode}`);
      await loaded(page, 3);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(600);
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save-png')]);
      assert.equal(d.suggestedFilename(), `${ids.replaceAll(',', '_')}_elav_pros_repo_4323px.png`);
      const difference = await differenceFromScreen(page, fs.readFileSync(await d.path()));
      assert.ok(difference < 3, `${mode}: mean difference ${difference}`);
    }
  },
  async 'viewer: same scale shows equal lengths equally long, also after zooming one section'(page) {
    // CSS pixels per image pixel of each section, from the link and the size on screen.
    const scales = () => page.evaluate(() => {
      const w = [...document.querySelectorAll('.pane')].map((p) => p.clientWidth);
      return new URLSearchParams(location.search).get('v').split(';').map((v, i) => w[i] / v.split(',')[2]);
    });
    const equal = (k) => k.every((x) => Math.abs(x / k[0] - 1) < 0.005);
    const settle = () => page.waitForTimeout(1200);
    await page.goto(`${base}/viewer.html?s=head_Slide3_B2-3&g=elav`);
    await loaded(page, 1);
    assert.equal(await page.isVisible('#same-scale'), false);
    await page.goto(`${base}/viewer.html?s=head_Slide3_B2-3,body_Slide3_B2,head_Slide3_C2&g=elav`);
    await loaded(page, 1); await settle();
    const own = await scales();
    assert.ok(!equal(own), own.join());
    await page.check('#same-scale'); await settle();
    const level = await scales();
    assert.ok(equal(level) && Math.abs(level[0] / Math.min(...own) - 1) < 0.005, `${own} ${level}`);
    await page.locator('[aria-label="Zoom in"]').nth(1).click(); await settle();
    const closer = await scales();
    assert.ok(equal(closer) && Math.abs(closer[0] / level[0] - 1.6) < 0.02, `${level} ${closer}`);
    const box = await page.locator('.pane').first().boundingBox(); // drag the small head: nothing may jump
    await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 230, box.y + 215, { steps: 4 }); await page.mouse.up();
    await settle();
    const dragged = await scales();
    assert.ok(equal([...closer, ...dragged]), `${closer} ${dragged}`);
    await page.reload(); await loaded(page, 1); await settle();
    assert.ok(await page.isChecked('#same-scale'));
    assert.ok(equal([...closer, ...await scales()]), `${closer} ${await scales()}`);
    await page.locator('#side select').first().selectOption('body_Slide3_D1-1');
    await loaded(page, 1); await settle();
    assert.ok(equal(await scales()));
    await page.uncheck('#same-scale');
    await page.locator('[aria-label="Zoom in"]').nth(1).click(); await settle();
    assert.ok(!equal(await scales()));
  },
  async 'viewer: sections can be saved as separate files with one magnification'(page) {
    const ids = ['head_Slide3_D2-2', 'body_Slide3_B2', 'head_Slide3_C2'];
    await page.goto(`${base}/viewer.html?s=${ids.join()}&g=pros,Act88F&same=1`);
    await loaded(page, 2);
    await page.waitForTimeout(1000);
    await page.check('#export-apart');
    assert.match(await page.textContent('#export-note'), /^3 files, the widest 4,323 × /);
    const files = [];
    page.on('download', (d) => files.push(d));
    await page.click('#save-png');
    await page.waitForFunction(() => document.querySelector('#save-png').textContent === 'Save image' && !document.querySelector('#save-png').disabled);
    for (let i = 0; i < 40 && files.length < 3; i++) await page.waitForTimeout(100);
    const css = await page.$$eval('.pane', (ps) => ps.map((p) => p.clientWidth));
    const widths = await Promise.all(files.map(async (d) => fs.readFileSync(await d.path()).readUInt32BE(16)));
    assert.deepEqual(files.map((d) => d.suggestedFilename()), [`${ids[0]}_pros_${widths[0]}px.png`, `${ids[1]}_Act88F_${widths[1]}px.png`, `${ids[2]}_pros_${widths[2]}px.png`]);
    widths.forEach((w, i) => assert.ok(Math.abs(w / css[i] - widths[2] / css[2]) < 0.01, `${widths} ${css}`));
    if (process.env.SHOTS) for (const [i, d] of files.entries()) await d.saveAs(`${process.env.SHOTS}/file${i}.png`);
  },
  async 'gene: ey and sens carry the Slide1 warning'(page) {
    for (const g of ['ey', 'sens']) {
      await page.goto(`${base}/gene.html?g=${g}`);
      await page.waitForSelector('.page-head');
      assert.match(await page.textContent('.page-head'), /do not read this as absence of expression/);
      assert.equal(await page.locator('.page-head a[href*="undefined"]').count(), 0);
    }
  },
  async 'viewer: missing genes and unknown sections are explained'(page) {
    await page.goto(`${base}/viewer.html?s=head_Slide1_A8-1&g=Wnt4,pros`);
    await loaded(page, 1);
    assert.match(await page.textContent('#status'), /No spots in this section: Wnt4/);
    await page.goto(`${base}/viewer.html?s=nope`);
    await page.waitForSelector('[role=alert]');
  },
  async 'phone: no page scrolls sideways'(page) {
    await page.setViewportSize({ width: 375, height: 800 });
    for (const p of ['index.html', 'gene.html?g=elav', 'downloads.html', 'viewer.html', 'viewer.html?s=head_Slide3_B2-3,body_Slide3_B2']) {
      await page.goto(`${base}/${p}`);
      await page.waitForSelector('.site-header');
      await page.waitForTimeout(500);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p);
    }
  },
};

/** Mean difference between a saved image and the sections on screen, both reduced to a coarse grid. A legend below is left out. */
const differenceFromScreen = (page, png) => page.evaluate(async (data) => {
  const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
  const stage = document.querySelector('#stage'), w = stage.clientWidth, h = stage.clientHeight;
  const coarse = (paint) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); paint(ctx);
    const px = ctx.getImageData(0, 0, w, h).data, sums = new Float64Array(40 * 30 * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let j = 0; j < 3; j++) sums[(((y * 30 / h) | 0) * 40 + ((x * 40 / w) | 0)) * 3 + j] += px[(y * w + x) * 4 + j];
    return sums.map((v) => v / ((w * h) / 1200));
  };
  const density = location.search.includes('density');
  const a = coarse((ctx) => ctx.drawImage(img, 0, 0, w, (img.height * w) / img.width));
  const b = coarse((ctx) => {
    for (const pane of document.querySelectorAll('.pane')) {
      const at = [pane.offsetLeft, pane.offsetTop, pane.clientWidth, pane.clientHeight];
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'brightness(1.6)'; ctx.drawImage(pane.querySelector('.osd canvas'), ...at); ctx.filter = 'none';
      ctx.globalCompositeOperation = density ? 'screen' : 'source-over';
      ctx.drawImage(pane.querySelector(density ? '.density' : '.points'), ...at);
    }
  });
  return a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
}, png.toString('base64'));

function checkLocal(urls) {
  for (const u of new Set(urls.filter((x) => x.startsWith(base)))) {
    const file = decodeURIComponent(new URL(u).pathname);
    assert.ok(fs.existsSync(path.join(root, file)), `missing: ${file}`);
  }
}
const loaded = (page, n) => page.waitForFunction((k) => {
  const c = [...document.querySelectorAll('.picked li > .num')];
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
