// Opens the built page in the installed Chrome, takes screenshots and measures speed.
//   npm run build && node scripts/shot-phase0.ts
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4179, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  const facts = async (label: string): Promise<void> =>
    console.log(label, ((await page.locator('#facts').innerText()) as string).replace(/\n+/g, ' | '));
  const until = (t: number): Promise<unknown> =>
    page.waitForFunction((x) => Number(document.body.dataset['t'] ?? -1) >= x, t, { timeout: 40000 });
  await page.goto('http://localhost:4179/phase0.html');
  await until(1);
  await until(9.9);
  await page.waitForTimeout(300);
  await facts('after 10 s:');
  await page.screenshot({ path: 'docs/shots/phase0-sit.png' });
  await page.click('#drop');
  await page.waitForTimeout(150);
  await page.waitForFunction(() => Number(document.body.dataset['t']) < 2);
  await until(0.5);
  await page.screenshot({ path: 'docs/shots/phase0-drop15.png' });
  await until(2.9);
  await page.click('#drop');
  await page.waitForTimeout(150);
  await page.waitForFunction(() => Number(document.body.dataset['t']) < 2);
  await until(2.9);
  await page.screenshot({ path: 'docs/shots/phase0-drop18.png' });
  await page.click('#bench');
  await page.waitForFunction(() => document.body.dataset['bench'], null, { timeout: 30000 });
  await facts('bench:');
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl?.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  });
  console.log('gpu:', gpu, '\nerrors:', problems.length ? problems : 'none');
} finally {
  await browser.close();
  await server.close();
}
