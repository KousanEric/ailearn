// Screenshot of a page from the development server:
//   node scripts/shot.ts rooms.html out.png 1440x900 "shown>=6"      (waits until document.body.dataset.shown >= 6)
import { chromium } from 'playwright-core';

const [path = '', file = 'shot.png', size = '1440x900', wait = ''] = process.argv.slice(2);
const [width = 1440, height = 900] = size.split('x').map(Number);
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width, height } });
const problems: string[] = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
await page.goto(`http://localhost:5180/${path}`);
const [key, least] = wait.split('>=');
if (key) await page.waitForFunction(([k, n]) => Number(document.body.dataset[k as string]) >= Number(n), [key, least], { timeout: 45000 }).catch((e: Error) => problems.push(e.message));
await page.waitForTimeout(1500);
await page.screenshot({ path: file, fullPage: true });
const wide = await page.evaluate(() => document.documentElement.scrollWidth);
console.log(`${file}: page is ${wide} px wide,`, problems.length ? problems : 'no errors');
await browser.close();
