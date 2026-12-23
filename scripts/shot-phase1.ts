// Opens the built phase 1 page in Chrome, takes screenshots, and repeats the 20 tests in the browser.
//   npm run build && node scripts/shot-phase1.ts level1-s1 0 60 last
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const [run = 'level1-s1', ...wanted] = process.argv.slice(2);
const server = await preview({ preview: { port: 4181, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(`http://localhost:4181/?run=${run}`);
  await page.waitForFunction(() => document.body.dataset['generation'], null, { timeout: 30000 });
  const generations: number[] = await page.evaluate(async (r) => {
    const data = await (await fetch(`./runs/${r}.json`)).json();
    return data.checkpoints.map((c: { generation: number }) => c.generation);
  }, run);
  for (const w of wanted.length ? wanted : ['0', 'last']) {
    const g = w === 'last' ? (generations.at(-1) as number) : Number(w);
    await page.evaluate((i) => {
      const s = document.querySelector('#time') as HTMLInputElement;
      s.value = String(i);
      s.dispatchEvent(new Event('input'));
    }, generations.indexOf(g));
    await page.waitForFunction((x) => document.body.dataset['generation'] === String(x), g, { timeout: 20000 });
    await page.waitForTimeout(g === 0 ? 900 : 5000);
    await page.screenshot({ path: `docs/shots/phase1-gen${g}.png` });
    console.log(`gen ${g}:`, (await page.locator('main').innerText()).replace(/\n+/g, ' | '));
    await page.click('#retest');
    await page.waitForFunction((x) => document.querySelector('#check')?.textContent?.startsWith(`Generation ${x} again`), g, { timeout: 60000 });
    console.log('   ', await page.locator('#check').innerText());
  }
  console.log('errors:', problems.length ? problems : 'none');
} finally {
  await browser.close();
  await server.close();
}
