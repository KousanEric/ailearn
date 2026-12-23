// Does training in the page use more and more memory? Trains for real in Chrome and measures the page's process.
//   npm run build && node scripts/soak.ts [minutes]
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const minutes = Number(process.argv[2] ?? 20);
const server = await preview({ preview: { port: 4183, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  await page.addInitScript(() => localStorage.setItem('choice', JSON.stringify({ kind: 'browser' })));
  await page.goto('http://localhost:4183/');
  await page.waitForFunction(() => document.body.dataset['state'] === 'ready' && document.body.dataset['figure'] === 'true', null, { timeout: 60000 });
  await page.click('#go');
  const cdp = await browser.newBrowserCDPSession();
  const memory = async (): Promise<number> => {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    const pids = processInfo.filter((p) => p.type === 'renderer').map((p) => String(p.id));
    const rss = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], { encoding: 'utf8' });
    return rss.trim().split(/\s+/).reduce((s, x) => s + Number(x), 0) / 1024;
  };
  const samples: number[] = [];
  for (let i = 1; i <= minutes * 2; i++) {
    await page.waitForTimeout(30000);
    samples.push(await memory());
    const d = await page.evaluate(() => ({ ...document.body.dataset }));
    console.log(`${(i / 2).toFixed(1)} min  ${samples.at(-1)?.toFixed(0)} MB  generation ${d['trainedTo']}  attempts ${d['attempts']}  ${d['state']}`);
  }
  const third = Math.floor(samples.length / 3);
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  console.log(`middle third ${mean(samples.slice(third, 2 * third)).toFixed(0)} MB, last third ${mean(samples.slice(2 * third)).toFixed(0)} MB`);
} finally {
  await browser.close();
  await server.close();
}
