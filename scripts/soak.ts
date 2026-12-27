// Does training in the page use more and more memory, and does the picture stay smooth? Trains for real in Chrome,
// measures the page's process, and counts the pictures of five seconds every half minute.
//   npm run build && node scripts/soak.ts [minutes]
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const minutes = Number(process.argv[2] ?? 20);
// These headers only allow the page to measure its own memory exactly.
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const server = await preview({ preview: { port: 4183, strictPort: true, headers }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  await page.addInitScript(() => localStorage.setItem('choice', JSON.stringify({ kind: 'browser' })));
  await page.goto('http://localhost:4183/train.html');
  await page.waitForFunction(() => document.body.dataset['state'] === 'ready' && document.body.dataset['figure'] === 'true', null, { timeout: 60000 });
  await page.click('#go');
  const cdp = await browser.newBrowserCDPSession();
  const memory = async (): Promise<number> => {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    const pids = processInfo.filter((p) => p.type === 'renderer').map((p) => String(p.id));
    const rss = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], { encoding: 'utf8' });
    return rss.trim().split(/\s+/).reduce((s, x) => s + Number(x), 0) / 1024;
  };
  /**
   * What the page and its workers really hold on to, in MB: Chrome cleans up first and counts then. The size of the
   * process also goes up and down with rubbish that has not been collected yet, and with whatever else the computer does.
   */
  const inUse = (): Promise<number> =>
    page.evaluate(async () => {
      const measure = (performance as unknown as { measureUserAgentSpecificMemory(): Promise<{ bytes: number }> }).measureUserAgentSpecificMemory();
      return (await measure).bytes / 1024 / 1024;
    });
  /** Pictures per second, and the longest time without a new one, in milliseconds. */
  const pictures = (): Promise<{ rate: number; longest: number }> =>
    page.evaluate(
      () =>
        new Promise((done) => {
          const start = performance.now();
          let last = start;
          let count = 0;
          let longest = 0;
          const next = (): void => {
            const now = performance.now();
            count++;
            longest = Math.max(longest, now - last);
            last = now;
            if (now - start < 5000) requestAnimationFrame(next);
            else done({ rate: (1000 * count) / (now - start), longest });
          };
          requestAnimationFrame(next);
        }),
    );
  const samples: number[] = [];
  const rates: number[] = [];
  const held: number[] = [];
  for (let i = 1; i <= minutes * 2; i++) {
    await page.waitForTimeout(25000);
    const { rate, longest } = await pictures();
    rates.push(rate);
    samples.push(await memory());
    if (i % 2 === 0) held.push(await inUse());
    const d = await page.evaluate(() => ({ ...document.body.dataset }));
    console.log(`${(i / 2).toFixed(1)} min  ${samples.at(-1)?.toFixed(0)} MB, in use ${held.at(-1)?.toFixed(1) ?? '-'} MB  ${rate.toFixed(0)} pictures/s, longest pause ${longest.toFixed(0)} ms  generation ${d['trainedTo']}  attempts ${d['attempts']}  ${d['state']}`);
  }
  const third = Math.floor(samples.length / 3);
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  console.log(`in use, every minute: ${held.map((x) => x.toFixed(1)).join(' ')}`);
  console.log(`middle third ${mean(samples.slice(third, 2 * third)).toFixed(0)} MB, last third ${mean(samples.slice(2 * third)).toFixed(0)} MB; pictures/s: first third ${mean(rates.slice(0, third)).toFixed(0)}, last third ${mean(rates.slice(2 * third)).toFixed(0)}`);
} finally {
  await browser.close();
  await server.close();
}
