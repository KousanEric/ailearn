// Screenshot of a page from the development server:
//   node scripts/shot.ts rooms.html out.png 1440x900 "shown>=6"      (waits until document.body.dataset.shown >= 6)
//   ... "figure=true"   (waits until it is exactly this)
//   ... zh              in Chinese
//   ... en view-row     presses the button with this id first, then takes the picture
//   ... en view-row 12  waits so many seconds before the picture
import { chromium } from 'playwright-core';

const [path = '', file = 'shot.png', size = '1440x900', wait = '', lang = 'en', press = '', after = ''] = process.argv.slice(2);
const [width = 1440, height = 900] = size.split('x').map(Number);
// Drawn by the processor: this computer's graphics driver has crashed under load.
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width, height } });
const problems: string[] = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
await page.addInitScript((l) => localStorage.setItem('choice', JSON.stringify({ lang: l })), lang);
await page.goto(`${process.env["SITE"] ?? "http://localhost:5180"}/${path}`, { timeout: 170000 });
const [key, least] = wait.split(/>?=/);
if (key) await page.waitForFunction(([k, n, min]) => { const v = document.body.dataset[k as string]; return min ? Number(v) >= Number(n) : v === n; }, [key, least, wait.includes('>=')] as const, { timeout: 170000 }).catch((e: Error) => problems.push(e.message));
if (press) await page.locator(`#${press}`).click({ timeout: 60000 });
await page.waitForTimeout(after ? Number(after) * 1000 : path.includes('still') && !path.startsWith('rooms') ? 21000 : 1500);
await page.screenshot({ path: file, fullPage: true, timeout: 120000 });
const wide = await page.evaluate(() => document.documentElement.scrollWidth);
console.log(`${file}: page is ${wide} px wide,`, problems.length ? problems : 'no errors');
await browser.close();
