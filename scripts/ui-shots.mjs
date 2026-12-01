// Visual QA helper: logs in and captures screenshots of every route.
import { chromium } from 'playwright';
const base = process.env.BASE || 'http://localhost:3111';
const out = process.env.OUT;
const width = Number(process.env.W || 1440);
const tag = process.env.TAG || 'before';
const routes = (process.env.ROUTES || '/dashboard,/movements,/inventory,/suppliers,/companies,/profit-loss,/settings,/stock-in,/quick-sell,/smart-returns,/inventory-audit,/reports,/analytics').split(',');
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
await page.goto(base + '/login');
await page.fill('input[type="text"], input[name="username"]', 'admin');
await page.fill('input[type="password"]', 'Admin@FMCG2026!');
await page.click('button[type="submit"]');
await page.waitForTimeout(1500);
for (const r of routes) {
  await page.goto(base + r);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${tag}-${width}-${r.replace(/\//g, '_')}.png`, fullPage: false });
}
console.log('console errors:', errors.length, errors.slice(0, 8));
await browser.close();
