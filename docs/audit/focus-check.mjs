import { chromium } from 'playwright';
import { createRequire } from 'node:module';
const require = createRequire('/home/user/shared-canvas/x.js');
const axePath = require.resolve('axe-core/axe.min.js');
const BASE = 'http://127.0.0.1:8787';
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
await page.fill('input[type=email]', 'owner@test.local');
await page.fill('input[type=password]', 'owner-pass-123');
await page.click('button[type=submit]');
try { await page.waitForURL((u) => !String(u).includes('/login'), { timeout: 15000 }); } catch { await page.waitForTimeout(2500); }
await page.waitForLoadState('networkidle');

// 1) مسیر ناشناس با نشست
await page.goto(BASE + '/totally-unknown-page', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const authed404 = await page.evaluate(() => document.body.innerText.includes('404'));
console.log('AUTHED_UNKNOWN_SHOWS_404=' + authed404);
await page.screenshot({ path: '/home/user/shared-canvas/docs/audit/shots/10-404-authed.png' });

// 2) axe با جزئیات کامل روی صفحه پروژه
const projId = '656dd717-aab6-434f-90b0-df263c244588';
await page.goto(BASE + '/projects/' + projId, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.addScriptTag({ path: axePath });
const viols = await page.evaluate(async () => {
  const r = await window.axe.run(document, { resultTypes: ['violations'] });
  return r.violations.map((v) => ({
    id: v.id, impact: v.impact,
    nodes: v.nodes.map((n) => ({
      target: (n.target || []).join(' ').slice(0, 140),
      html: String(n.html || '').replace(/\s+/g, ' ').slice(0, 160),
      summary: (n.failureSummary || '').replace(/\s+/g, ' ').slice(0, 220),
    })),
  }));
});
console.log(JSON.stringify(viols, null, 1));

// 3) تمرکز کیبورد روی ورودی (رندر دوباره با Tab)
await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
const focusInfo = await page.evaluate(() => {
  const el = document.activeElement;
  const cs = getComputedStyle(el);
  return { tag: el.tagName, type: el.type, outline: cs.outlineStyle + ' ' + cs.outlineWidth, border: cs.borderColor, boxShadow: cs.boxShadow.slice(0, 60), opacity: cs.opacity };
});
console.log('FOCUS_ON_INPUT=' + JSON.stringify(focusInfo));
await browser.close();
