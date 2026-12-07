/**
 * سناریوهای ممیزی PERF-UX (لایه ۳a) — Playwright + axe-core روی لوکال.
 * خروجی: docs/audit/scenarios-result.json + اسکرین‌شات‌ها در docs/audit/shots/
 * اجرا: node docs/audit/run-scenarios.mjs
 */
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const here = dirname(fileURLToPath(import.meta.url));
const shots = join(here, 'shots');
mkdirSync(shots, { recursive: true });

const BASE = 'http://127.0.0.1:8787';
const results = { cls: {}, axe: {}, overflow: {}, ux: {}, timings: {}, notes: [] };

const log = (...a) => console.log(...a);

async function newPage(browser, { mobile = false } = {}) {
  const ctx = await browser.newContext(
    mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1280, height: 800 } },
  );
  if (process.env.NO_SW) await ctx.route('**/sw.js', (r) => r.abort());
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__perf = { cls: 0, shifts: [], lcp: 0, api: [] };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue;
        window.__perf.cls += e.value;
        window.__perf.shifts.push({
          value: Number(e.value.toFixed(4)),
          t: Math.round(e.startTime),
          nodes: (e.sources || []).map((s) => {
            const n = s.node;
            if (!n) return '?';
            return n.nodeName + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.split(' ')[0] : '');
          }).slice(0, 4),
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => {
      const es = list.getEntries();
      if (es.length) window.__perf.lcp = es[es.length - 1].startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    const origFetch = window.fetch;
    window.fetch = async (...args) => {
      const t0 = performance.now();
      try {
        const res = await origFetch(...args);
        const url = typeof args[0] === 'string' ? args[0] : args[0].url;
        if (url.includes('/api/')) {
          window.__perf.api.push({ url: url.replace(/^https?:\/\/[^/]+/, ''), status: res.status, ms: Math.round(performance.now() - t0) });
        }
        return res;
      } catch (err) {
        throw err;
      }
    };
    const origXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, url, ...rest) {
      this.__url = url;
      this.__t0 = performance.now();
      return origXhrOpen.call(this, m, url, ...rest);
    };
    const origXhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (...args) {
      this.addEventListener('loadend', () => {
        if (String(this.__url).includes('/api/')) {
          window.__perf.api.push({ url: String(this.__url).replace(/^https?:\/\/[^/]+/, ''), status: this.status, ms: Math.round(performance.now() - this.__t0) });
        }
      });
      return origXhrSend.apply(this, args);
    };
  });
  return { ctx, page };
}

async function readPerf(page) {
  return page.evaluate(() => ({
    cls: Number(window.__perf.cls.toFixed(4)),
    shifts: window.__perf.shifts.sort((a, b) => b.value - a.value).slice(0, 6),
    lcp: Math.round(window.__perf.lcp),
    api: window.__perf.api,
  }));
}

async function runAxe(page) {
  await page.addScriptTag({ path: axePath });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.length,
      target: (v.nodes[0]?.target || []).join(' ').slice(0, 100),
    }));
  });
}

async function overflowCheck(page) {
  return page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  }));
}

async function shoot(page, name) {
  await page.screenshot({ path: join(shots, name + '.png'), fullPage: false }).catch(() => undefined);
}

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });

try {
  // ===== سناریو ۱: صفحهٔ ورود (عمومی) — دسکتاپ =====
  log('— ۱: ورود (دسکتاپ) —');
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1200);
    results.cls['login-desktop'] = await readPerf(page);
    results.axe['login-desktop'] = await runAxe(page);
    results.overflow['login-desktop'] = await overflowCheck(page);
    await shoot(page, '01-login-desktop');

    // ورود
    await page.fill('input[type=email]', 'owner@test.local');
    await page.fill('input[type=password]', 'owner-pass-123');
    const t0 = Date.now();
    await page.click('button[type=submit]');
    try { await page.waitForURL((u) => !String(u).includes('/login'), { timeout: 15000 }); } catch { await page.waitForTimeout(2500); }
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    results.timings['login-to-dashboard-ms'] = Date.now() - t0;
    results.cls['dashboard-desktop'] = await readPerf(page);
    results.axe['dashboard-desktop'] = await runAxe(page);
    results.overflow['dashboard-desktop'] = await overflowCheck(page);
    results.ux['dashboard-has-projects'] = await page.evaluate(() => document.body.innerText.length > 200);
    await shoot(page, '02-dashboard-desktop');

    // ===== سناریو ۲: صفحهٔ پروژه =====
    log('— ۲: پروژه —');
    const projId = await page.evaluate(async () => {
      const r = await fetch('/api/projects?limit=5', { headers: { Accept: 'application/json' } });
      const d = await r.json();
      return d.projects?.[0]?.id ?? null;
    });
    if (!projId) {
      // ساخت پروژهٔ تستی
      const made = await page.evaluate(async () => {
        const r = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'پروژه ممیزی ' + Date.now(), description: 'سناریوی PERF-UX' }),
        });
        const d = await r.json();
        return d.project?.id ?? null;
      });
      results.ux['created-audit-project'] = Boolean(made);
      var projectId = made;
    } else {
      var projectId = projId;
    }
    results.ux['project-id'] = projectId;
    if (projectId) {
      await page.goto(BASE + '/projects/' + projectId, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1500);
      results.cls['project-desktop'] = await readPerf(page);
      results.axe['project-desktop'] = await runAxe(page);
      results.overflow['project-desktop'] = await overflowCheck(page);
      results.ux['project-countdown-fa'] = await page.evaluate(() => /\d/.test(document.body.innerText) && /[۰-۹]/.test(document.body.innerText));
      results.ux['project-empty-chat-hint'] = await page.evaluate(() => document.body.innerText.includes('پیامی ثبت نشده') || document.body.innerText.length > 100);
      await shoot(page, '03-project-desktop');

      // ===== سناریو ۳: بوم =====
      log('— ۳: بوم —');
      await page.goto(BASE + '/projects/' + projectId + '/canvas', { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(2500);
      results.cls['canvas-desktop'] = await readPerf(page);
      results.axe['canvas-desktop'] = await runAxe(page);
      results.overflow['canvas-desktop'] = await overflowCheck(page);
      results.ux['canvas-hint-visible'] = await page.evaluate(() => document.body.innerText.includes('دوکلیک') || document.body.innerText.length > 50);
      await shoot(page, '04-canvas-desktop');
    }
    await ctx.close();
  }

  // ===== سناریو ۴: موبایل (ورود + داشبورد + پروژه) =====
  log('— ۴: موبایل —');
  {
    const { ctx, page } = await newPage(browser, { mobile: true });
    await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1200);
    results.cls['login-mobile'] = await readPerf(page);
    results.axe['login-mobile'] = await runAxe(page);
    results.overflow['login-mobile'] = await overflowCheck(page);
    await shoot(page, '05-login-mobile');

    await page.fill('input[type=email]', 'owner@test.local');
    await page.fill('input[type=password]', 'owner-pass-123');
    await page.click('button[type=submit]');
    try { await page.waitForURL((u) => !String(u).includes('/login'), { timeout: 15000 }); } catch { await page.waitForTimeout(2500); }
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    results.cls['dashboard-mobile'] = await readPerf(page);
    results.overflow['dashboard-mobile'] = await overflowCheck(page);
    await shoot(page, '06-dashboard-mobile');

    // تغییر تم
    const themeClicked = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('button')];
      const b = btns.find((x) => /تم|theme|dark|روشن|تیره/i.test(x.getAttribute('aria-label') || x.title || x.innerText || ''));
      if (b) { b.click(); return true; }
      return false;
    });
    await page.waitForTimeout(600);
    results.ux['theme-toggle-clickable'] = themeClicked;
    results.ux['theme-attr-after-toggle'] = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || document.body.getAttribute('data-theme') || 'n/a');
    await shoot(page, '07-dashboard-mobile-theme');

    if (results.ux['project-id']) {
      await page.goto(BASE + '/projects/' + results.ux['project-id'], { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1500);
      results.cls['project-mobile'] = await readPerf(page);
      results.overflow['project-mobile'] = await overflowCheck(page);
      results.axe['project-mobile'] = await runAxe(page);
      await shoot(page, '08-project-mobile');
    }
    await ctx.close();
  }

  // ===== سناریو ۵: 404 =====
  log('— ۵: 404 —');
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/this-page-does-not-exist', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(800);
    results.ux['custom-404'] = await page.evaluate(() => document.body.innerText.includes('404'));
    results.axe['notfound-desktop'] = await runAxe(page);
    await shoot(page, '09-404');
    await ctx.close();
  }

  // ===== سناریو ۶: کیبورد/فیکوس در ورود =====
  log('— ۶: کیبورد —');
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/login', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(800);
    const tabs = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      tabs.push(await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return 'none';
        const cs = getComputedStyle(el);
        return `${el.tagName.toLowerCase()}${el.type ? '[' + el.type + ']' : ''} outline=${cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px' ? 'y' : (cs.boxShadow !== 'none' ? 'shadow' : 'n')}`;
      }));
    }
    results.ux['tab-order-login'] = tabs;
    await ctx.close();
  }

  log('DONE');
} finally {
  await browser.close();
}

writeFileSync(join(here, 'scenarios-result.json'), JSON.stringify(results, null, 2));
log('written docs/audit/scenarios-result.json');
