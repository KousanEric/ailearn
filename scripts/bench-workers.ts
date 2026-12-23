// Total physics speed in Chrome with 1 to 4 workers, while the 3D view keeps drawing.
//   npm run build && node scripts/bench-workers.ts
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4180, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const n of [1, 2, 3, 4]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`http://localhost:4180/phase0.html?workers=${n}`);
    await page.waitForFunction(() => Number(document.body.dataset['t'] ?? -1) >= 1, null, { timeout: 30000 });
    await page.click('#bench');
    await page.waitForFunction(() => document.body.dataset['bench'], null, { timeout: 30000 });
    const text = (await page.locator('#facts').innerText()).replace(/\n+/g, ' ');
    console.log(n, 'workers:', text.match(/Steps per second (.*?\))/)?.[1], '|', text.match(/Display (\d+ fps)/)?.[1], '|', text.match(/reports \d+ threads/)?.[0]);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
