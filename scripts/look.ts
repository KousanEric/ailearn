// Several close looks at one figure, on one sheet (for work on the pictures):
//   node scripts/look.ts sheet.png "ai=es-s101&frame=0" "1.1,-1,1.35 0.1,0,1.22" "..."
import { chromium } from 'playwright-core';

const [file = 'sheet.png', query = '', ...views] = process.argv.slice(2);
// Drawn by the processor: this computer's graphics driver has crashed under load.
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
page.on('pageerror', (e) => console.log(e.message));
page.on('console', (m) => (m.type() === 'log' || (m.type() === 'error' && !m.text().includes('404'))) && console.log(m.text()));
await page.goto(`http://localhost:5180/look.html?${query}&still=1`);
await page.waitForFunction(() => 'look' in window, null, { timeout: 170000 });
const shots: string[] = [];
for (const v of views) {
  const [from, at] = v.split(' ').map((p) => p.split(',').map(Number));
  await page.evaluate(([a, b]) => (window as unknown as { look(a: unknown, b: unknown): void }).look(a, b), [from, at]);
  shots.push((await page.screenshot()).toString('base64'));
}
const columns = Math.ceil(Math.sqrt(shots.length));
await page.setViewportSize({ width: columns * 700, height: Math.ceil(shots.length / columns) * 700 });
await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${columns},700px)">${shots.map((s) => `<img src="data:image/png;base64,${s}">`).join('')}`);
await page.screenshot({ path: file });
await browser.close();
