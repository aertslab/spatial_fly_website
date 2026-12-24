// Renders the "findings" card images on the home page from the section viewer itself.
// Usage: serve the repository (python3 -m http.server 8123), then: node scripts/render_stories.js [http://localhost:8123]
// Needs the npm package playwright, and Python with Pillow for the WebP conversion.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const base = process.argv[2] || 'http://localhost:8123';
const out = path.join(__dirname, '..', 'portal', 'data', 'stories');

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stories-'));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1150, height: 561 } });
  await page.goto(`${base}/index.html`);
  const stories = await page.evaluate(async () => {
    const [{ STORIES }, { storyUrl }] = await Promise.all([import('./portal/js/paper.js'), import('./portal/js/common.js')]);
    return STORIES.map((s) => ({ id: s.id, url: storyUrl(s) }));
  });
  for (const s of stories) {
    await page.goto(`${base}/${s.url}`, { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: '.zoom, .tip { display: none !important }' });
    await page.waitForTimeout(700);
    const png = path.join(tmp, `${s.id}.png`);
    await page.locator('#stage').screenshot({ path: png });
    execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2], quality=80)', png, path.join(out, `${s.id}.webp`)]);
    console.log(s.id);
  }
  await browser.close();
  fs.rmSync(tmp, { recursive: true });
})();
