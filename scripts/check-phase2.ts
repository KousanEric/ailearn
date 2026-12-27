// Phase 2 acceptance, in a real Chrome against the built page. Training here is real training.
//   npm run build && node scripts/check-phase2.ts [way of practising]
// Trains until the first test after some practice (15 simulated minutes).
// If the Node trainer has the same AI in runs/rooms, both brains must be equal, bit for bit.
import { existsSync, readFileSync } from 'node:fs';
import { type Page, chromium } from 'playwright-core';
import { preview } from 'vite';

const way = process.argv[2] ?? 'es';
const server = await preview({ preview: { port: 4182, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome' });
const problems: string[] = [];
let failures = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
};
const data = (page: Page): Promise<Record<string, string>> => page.evaluate(() => ({ ...document.body.dataset }) as Record<string, string>);
const until = (page: Page, key: string, test: string, timeout = 400000): Promise<unknown> =>
  page.waitForFunction(([k, t]) => new RegExp(t as string).test(document.body.dataset[k as string] ?? ''), [key, test], { timeout });
const text = (page: Page, id: string): Promise<string> => page.locator(`#${id}`).innerText();
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: `docs/shots/phase2-${name}.png` });

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const open = async (): Promise<Page> => {
    const page = await context.newPage();
    page.on('console', (m) => m.type() === 'error' && !/runs\/index\.json|404/.test(m.text()) && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto('http://localhost:4182/train.html');
    return page;
  };
  let page = await open();
  await page.selectOption('#strategy', way);
  if (await page.locator('#source').isVisible()) await page.selectOption('#source', 'browser');
  await until(page, 'state', '^ready$');
  await until(page, 'figure', '^true$', 60000);
  check('before the first start nothing is claimed', (await data(page)).generation === '' && (await text(page, 'rate')) === '', await text(page, 'generation'));
  await page.waitForTimeout(500);
  await shot(page, 'start');

  const t0 = Date.now();
  await page.click('#go');
  await until(page, 'generation', '^0$');
  check('generation 0 is tested first', true, `${await text(page, 'rate')}, ${((Date.now() - t0) / 1000).toFixed(1)} s after the click`);
  await until(page, 'trainedTo', '^[1-9]');

  await page.keyboard.press('Space').catch(() => {});
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  if ((await data(page)).state === 'training') await page.keyboard.press('Space');
  await until(page, 'state', '^ready$');
  await page.waitForTimeout(1500);
  const a = await data(page);
  await page.waitForTimeout(6000);
  const b = await data(page);
  check('pausing freezes every number', JSON.stringify(a) === JSON.stringify(b), `generation ${b.trainedTo}, ${b.attempts} attempts`);

  await page.click('#go');
  await until(page, 'state', '^training$');
  const before = Number((await data(page)).trainedTo);
  await page.reload();
  await until(page, 'state', '^training$');
  const after = Number((await data(page)).trainedTo);
  check('a refresh carries on from where it was', after >= before, `generation ${before} before, ${after} after`);

  const second = await open();
  if (await second.locator('#source').isVisible()) await second.selectOption('#source', 'browser');
  await until(second, 'state', '^busy$', 15000);
  check('a second tab cannot train the same AI', true, await text(second, 'state'));
  await second.close();

  await page.waitForFunction(() => Number(document.body.dataset['generation']) > 0, null, { timeout: 400000 });
  const target = Number((await data(page)).generation);
  await page.waitForTimeout(700);
  await shot(page, 'training');
  console.log('      ', (await page.locator('main').innerText()).replace(/\n+/g, ' | '));
  console.log('      ', (await page.locator('#status').innerText()).replace(/\n+/g, ' | '), '|', await text(page, 'milestone'));
  await page.click('#go');
  await until(page, 'state', '^ready$');

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ArrowLeft');
  await until(page, 'generation', '^0$', 20000);
  check('left arrow shows the test before, marked as a replay', /Replay/.test(await text(page, 'state')), await text(page, 'state'));
  await page.keyboard.press('ArrowRight');
  await until(page, 'generation', `^${target}$`, 20000);

  await page.click('#advanced');
  await page.click('#retest');
  await page.waitForFunction(() => /again/.test(document.querySelector('#retested')?.textContent ?? ''), null, { timeout: 60000 });
  check('testing the same brain again gives the same 20 results', /exactly the same/.test(await text(page, 'retested')), await text(page, 'retested'));
  await shot(page, 'advanced');

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportJson')]);
  const run = JSON.parse(readFileSync(await download.path(), 'utf8'));
  for (const g of [0, target]) {
    const file = `runs/rooms/${way}-s1/gen-${g}.json`;
    const mine = run.checkpoints.find((c: { generation: number }) => c.generation === g);
    if (!mine || !existsSync(file)) continue;
    const node = JSON.parse(readFileSync(file, 'utf8'));
    check(`generation ${g} trained in Chrome equals the Node trainer's, bit for bit`, mine.params === node.params && mine.mean === node.mean && mine.scale === node.scale);
  }

  const file = await Promise.all([page.waitForEvent('download'), page.click('#exportCsv')]);
  const table = readFileSync(await file[0].path(), 'utf8').trim().split('\n');
  check('the exported table has one line per test', table.length === 1 + run.checkpoints.length, table.at(-1));

  await page.click('#restart');
  await page.click('#restartNo');
  check('starting over asks first, and "keep" keeps', Number((await data(page)).trainedTo) >= target);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#advanced');
  await page.waitForTimeout(1200);
  const overlaps = await page.evaluate(() => {
    const box = (q: string) => (document.querySelector(q) as HTMLElement).getBoundingClientRect();
    return box('#status').top < box('footer').top;
  });
  check('on a phone the status stays inside the strip, off the figure', !overlaps);
  await shot(page, 'phone');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check('no sideways scrolling at 390 px', wide <= 390, `${wide} px`);
  await page.click('#language');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(800);
  await shot(page, 'chinese');
  await page.click('#language');
  await page.click('#advanced');
  await page.click('#restart');
  await page.click('#restartYes');
  await until(page, 'trainedTo', '^0$', 20000);
  await page.reload();
  await until(page, 'state', '^ready$');
  await until(page, 'figure', '^true$', 60000);
  check('starting over really deletes the run', (await data(page)).trainedTo === '0' && (await text(page, 'generation')) === 'Not started', `generation ${(await data(page)).trainedTo}, "${await text(page, 'generation')}"`);
  check('no errors in the browser', problems.length === 0, problems.join('; '));
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
