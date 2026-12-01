// Read-only screen audit. Run against a disposable data directory.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const base = process.env.BASE || 'http://localhost:3112';
const out = process.env.OUT || path.join(process.env.TEMP || '/tmp', 'v-inventory-phase1-qa');
await mkdir(out, { recursive: true });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'msedge' });
const page = await browser.newPage();
const errors = [];
const networkFailures = [];
page.on('response', response => {
  if (response.status() >= 400 && !(response.status() === 401 && response.url().endsWith('/api/auth/me'))) networkFailures.push({ url: response.url(), status: response.status() });
});
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
await page.goto(`${base}/login`);
await page.locator('input[type="text"]').fill('admin');
await page.locator('input[type="password"]').fill(process.env.QA_PASSWORD || 'Admin@FMCG2026!');
await page.locator('button[type="submit"]').click();
await page.waitForURL(url => !url.pathname.includes('login'));
// An anonymous session probe returning 401 on the login screen is expected.
errors.length = 0;
const routes = ['/dashboard', '/companies', '/inventory', '/products/new', '/stock-in', '/quick-sell', '/smart-returns', '/profit-loss', '/movements', '/suppliers', '/inventory-audit', '/settings', '/settings?tab=users', '/settings?tab=sheets', '/settings?tab=backup'];
const products = await page.evaluate(async () => (await (await fetch('/api/inventory/products')).json()).products);
if (products?.[0]) routes.push(`/products/${products[0].id}`, `/products/${products[0].id}/edit`);
const results = [];
for (const width of [1440, 768, 375]) {
  await page.setViewportSize({ width, height: 900 });
  for (const route of routes) {
    await page.goto(base + route);
    await page.locator('main').waitFor();
    await page.waitForTimeout(250);
    const result = await page.evaluate(() => ({
      rtl: document.querySelector('[dir="rtl"]') !== null,
      pageOverflow: document.documentElement.scrollWidth > innerWidth,
      mainOverflow: document.querySelector('main').scrollWidth > document.querySelector('main').clientWidth,
      headings: [...document.querySelectorAll('main h1')].map(el => el.textContent),
      overflowing: [...document.querySelectorAll('main *')].filter(el => {
        const r = el.getBoundingClientRect();
        return r.width && (r.right > innerWidth + 1 || r.left < -1) && !el.closest('.overflow-x-auto');
      }).slice(0, 5).map(el => ({ tag: el.tagName, class: el.className, text: el.textContent.slice(0, 55) })),
    }));
    results.push({ width, route, ...result });
    await page.screenshot({ path: path.join(out, `${width}-${route.replace(/[^a-z0-9]/gi, '_')}.png`) });
  }
}
await page.goto(`${base}/settings?tab=backup`);
const reset = page.getByRole('button', { name: /إعادة.*ضبط|استعادة.*تجريبية|إعادة.*تهيئة/ });
if (await reset.count()) {
  await reset.first().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.keyboard.press('Tab');
  if (!await dialog.evaluate(el => el.contains(document.activeElement))) errors.push('Confirmation focus escaped');
  await page.keyboard.press('Escape');
  if (await dialog.count()) errors.push('Confirmation Escape did not dismiss');
}
await page.setViewportSize({ width: 375, height: 900 });
await page.goto(`${base}/dashboard`);
await page.getByRole('button', { name: 'تبديل القائمة الجانبية' }).click();
const sidebar = page.getByRole('dialog', { name: 'القائمة الجانبية' });
await sidebar.waitFor();
await page.keyboard.press('Escape');
if (await sidebar.isVisible()) errors.push('Mobile sidebar Escape failed');
await page.getByRole('button', { name: 'التنبيهات', exact: true }).click();
if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push('Alerts overflow on mobile');
await page.keyboard.press('Escape');
await page.goto(`${base}/settings`);
await page.getByRole('tab', { name: 'النسخ الاحتياطي', exact: true }).click();
await page.getByRole('button', { name: 'تبديل القائمة الجانبية' }).click();
await page.getByRole('navigation', { name: 'التنقل الرئيسي' }).getByRole('button', { name: 'الإعدادات', exact: true }).click();
if (!await page.getByRole('tab', { name: 'النسخ الاحتياطي', exact: true }).isVisible()) errors.push('Settings navigation failed');
await page.request.post(`${base}/api/auth/logout`);
await page.goto(`${base}/login`);
await page.locator('input[type="text"]').fill('viewer');
await page.locator('input[type="password"]').fill('Viewer@2026!');
await page.locator('button[type="submit"]').click();
await page.waitForURL(url => !url.pathname.includes('login'));
for (const route of ['/quick-sell', '/smart-returns', '/stock-in', '/products/new']) {
  await page.goto(base + route);
  await page.getByRole('heading', { name: 'صلاحية قراءة فقط' }).waitFor();
}
await page.goto(`${base}/inventory-audit`);
if (await page.getByRole('button', { name: 'إنشاء أول محضر جرد' }).isVisible()) errors.push('Viewer can create audit');
await writeFile(path.join(out, 'report.json'), JSON.stringify({ results, errors, networkFailures }, null, 2));
console.log(JSON.stringify({ screens: results.length, issues: results.filter(r => r.pageOverflow || r.mainOverflow || r.overflowing.length), errors, networkFailures, out }, null, 2));
await browser.close();
