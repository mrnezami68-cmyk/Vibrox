/**
 * چک‌لیست لایه ۳b — آزمون دستی UX (نسخهٔ خودکار روی محیط زنده/لوکال)
 * هر ۸ بند: PASS / FAIL با جزئیات واقعی → checklist3b-result.json
 */
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire('/home/user/shared-canvas/x.js');
const axePath = require.resolve('axe-core/axe.min.js');
const BASE = 'http://127.0.0.1:8787';
const OUT = '/home/user/shared-canvas/docs/audit';

const results = {};
const record = (key, status, details) => {
  results[key] = { status, details };
  console.log(`[${status}] ${key} — ${typeof details === 'string' ? details : JSON.stringify(details)}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });

async function newCtx(viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage();
  return { ctx, page };
}

async function login(page) {
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', 'owner@test.local');
  await page.fill('input[type=password]', 'owner-pass-123');
  await page.click('button[type=submit]');
  try {
    await page.waitForURL((u) => !String(u).includes('/login'), { timeout: 15000 });
  } catch {
    await page.waitForTimeout(2500);
  }
  await page.waitForLoadState('networkidle');
}

async function firstProjectId(page) {
  return page.evaluate(async () => {
    const r = await fetch('/api/projects?limit=5', { headers: { Accept: 'application/json' } });
    const d = await r.json();
    return d.projects?.[0]?.id ?? null;
  });
}

async function runAxe(page) {
  await page.addScriptTag({ path: axePath });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => `${v.id} x${v.nodes.length}`);
  });
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

// ───────────────────────── ۱) سرعت واقعی ─────────────────────────
async function item1() {
  const { ctx, page } = await newCtx();
  const t = {};
  let t0 = Date.now();
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
  t['cold_login_ms'] = Date.now() - t0;

  await page.fill('input[type=email]', 'owner@test.local');
  await page.fill('input[type=password]', 'owner-pass-123');
  t0 = Date.now();
  await page.click('button[type=submit]');
  await page.waitForSelector('main h1', { timeout: 15000 });
  t['login_to_dashboard_ms'] = Date.now() - t0;

  t0 = Date.now();
  await page.click('article a[href^="/projects/"]');
  await page.waitForSelector('main h1', { timeout: 15000 });
  t['dashboard_to_project_ms'] = Date.now() - t0;

  t0 = Date.now();
  await page.click('a[href$="/canvas"]');
  await page.waitForSelector('main h1', { timeout: 15000 });
  t['project_to_canvas_ms'] = Date.now() - t0;

  t0 = Date.now();
  await page.goBack();
  await page.waitForSelector('main h1', { timeout: 15000 });
  t['back_ms'] = Date.now() - t0;

  const worst = Math.max(...Object.values(t));
  await ctx.close();
  record('1-speed', worst < 2000 ? 'PASS' : 'FAIL', { ...t, note: 'لوکال؛ شبکهٔ واقعی کاربر جداگانه سنجیده می‌شود' });
}

// ───────────────────────── ۲) تم روشن/تیره ─────────────────────────
async function item2() {
  const violations = {};
  // صفحهٔ ورود (بدون نشست)
  {
    const { ctx, page } = await newCtx();
    await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
    for (const theme of ['dark', 'light']) {
      await page.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme);
      await page.waitForTimeout(300);
      violations[`login-${theme}`] = await runAxe(page);
    }
    await ctx.close();
  }
  // داشبورد/پروژه/بوم (با نشست)
  {
    const { ctx, page } = await newCtx();
    await login(page);
    const pid = await firstProjectId(page);
    const pages = [
      ['dashboard', '/'],
      ['project', `/projects/${pid}`],
      ['canvas', `/projects/${pid}/canvas`],
    ];
    for (const [name, path] of pages) {
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      await page.waitForTimeout(900);
      for (const theme of ['dark', 'light']) {
        await page.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme);
        await page.waitForTimeout(300);
        violations[`${name}-${theme}`] = await runAxe(page);
      }
    }
    // موبایل: داشبورد + پروژه هر دو تم
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [name, path] of pages.slice(0, 2)) {
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      await page.waitForTimeout(700);
      for (const theme of ['dark', 'light']) {
        await page.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme);
        await page.waitForTimeout(250);
        violations[`${name}-mobile-${theme}`] = await runAxe(page);
      }
    }
    await ctx.close();
  }
  const total = Object.values(violations).reduce((s, v) => s + v.length, 0);
  const bad = Object.fromEntries(Object.entries(violations).filter(([, v]) => v.length));
  record('2-themes', total === 0 ? 'PASS' : 'FAIL', { checks: Object.keys(violations).length, total_violations: total, bad });
}

// ───────────────────────── ۳) موبایل و تبلت ─────────────────────────
async function item3() {
  const out = { viewports: {}, menu: null };
  const { ctx, page } = await newCtx({ width: 390, height: 844 });
  await login(page);
  const pid = await firstProjectId(page);
  for (const [name, path] of [
    ['dashboard', '/'],
    ['project', `/projects/${pid}`],
    ['canvas', `/projects/${pid}/canvas`],
  ]) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    out.viewports[`390-${name}`] = await overflow(page);
  }
  // منوی همبرگری
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const burger = page.locator('header button[aria-expanded]:not([aria-haspopup])').first();
  await burger.click();
  await page.waitForTimeout(300);
  const panelVisible = await page.locator('.glass-menu').first().isVisible().catch(() => false);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const stillOpenAfterEsc = await page.locator('.glass-menu').first().isVisible().catch(() => false);
  out.menu = { opens: panelVisible, escape_closes: panelVisible ? !stillOpenAfterEsc : null };

  // تبلت 768
  await page.setViewportSize({ width: 768, height: 1024 });
  for (const [name, path] of [
    ['dashboard', '/'],
    ['project', `/projects/${pid}`],
    ['canvas', `/projects/${pid}/canvas`],
  ]) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    out.viewports[`768-${name}`] = await overflow(page);
  }
  await ctx.close();
  const overflowBad = Object.entries(out.viewports).filter(([, v]) => v > 0);
  const status = overflowBad.length === 0 && out.menu.opens ? 'PASS' : 'FAIL';
  record('3-mobile-tablet', status, { ...out, overflowBad });
}

// ───────────────────────── ۴) قطع اینترنت / WS ─────────────────────────
async function item4() {
  const { ctx, page } = await newCtx();
  await ctx.addInitScript(() => {
    const Orig = window.WebSocket;
    window.__sockets = [];
    window.WebSocket = class extends Orig {
      constructor(...args) {
        super(...args);
        window.__sockets.push(this);
      }
    };
  });
  await login(page);
  const pid = await firstProjectId(page);
  await page.goto(BASE + `/projects/${pid}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  // پیام مبنا پیش از قطع
  const input = page.locator('input[placeholder="پیام بنویسید…"]');
  const chatForm = page.locator('form').filter({ has: page.locator('input[placeholder="پیام بنویسید…"]') });
  await input.fill('پیش از قطع اتصال');
  await chatForm.locator('button[type=submit]').click();
  await page.waitForTimeout(800);
  const beforeOk = await page.getByText('پیش از قطع اتصال').count();

  // قطع شبکه: آفلاین مرورگر + بستن دستی سوکت‌های زنده (اتصال WS با آفلاین Playwright قطع نمی‌شود)
  const pollAttempts = new Set();
  page.on('requestfailed', (r) => {
    if (r.url().includes('/messages') && r.method() === 'GET') pollAttempts.add(r);
  });
  await ctx.setOffline(true);
  await page.evaluate(() => {
    for (const sock of window.__sockets ?? []) {
      try {
        sock.close(4000, 'offline-test');
      } catch {
        /* نادیده */
      }
      // در حالت آفلاین handshake بسته‌شدن کامل نمی‌شود؛ رویداد close را
      // همان‌طور که مرورگر هنگام قطع واقعی می‌فرستد شلیک می‌کنیم.
      try {
        sock.dispatchEvent(new CloseEvent('close', { code: 4000, reason: 'offline-test' }));
      } catch {
        /* نادیده */
      }
    }
  });
  const offlineAt = Date.now();
  await page.waitForTimeout(9000);

  // وضعیت نمایش‌داده‌شده هنگام قطع
  const statusText = await page
    .evaluate(() => {
      const spans = [...document.querySelectorAll('.glass-pill span')];
      const dot = spans.find((s) => s.className.includes('h-2 w-2'));
      return dot?.nextElementSibling?.textContent?.trim() ?? '';
    })
    .catch(() => '');
  const pollsDuringOffline = pollAttempts.size;

  // برقراری مجدد
  await ctx.setOffline(false);
  let reconnectedMs = null;
  try {
    await page.waitForFunction(() => document.body.innerText.includes('آنلاین'), null, { timeout: 25000 });
    reconnectedMs = Date.now() - offlineAt - 9000;
  } catch {
    reconnectedMs = null;
  }

  // عدم گم‌شدن اطلاعات: ارسال پیام پس از وصل + باقی‌ماندن پیام قبلی
  await input.fill('پس از وصل شدن');
  await chatForm.locator('button[type=submit]').click();
  await page.waitForTimeout(1000);
  const afterCount = await page.getByText('پس از وصل شدن').count();
  const beforeStill = await page.getByText('پیش از قطع اتصال').count();

  await ctx.close();
  const parts = {
    offline_status_text: statusText || '(خالی)',
    polling_attempts_during_offline: pollsDuringOffline,
    reconnect_ms: reconnectedMs,
    message_before_kept: beforeOk > 0 && beforeStill > 0,
    message_after_sent: afterCount > 0,
  };
  const status =
    parts.polling_attempts_during_offline >= 2 &&
    reconnectedMs !== null &&
    parts.message_before_kept &&
    parts.message_after_sent &&
    statusText.length > 0
      ? 'PASS'
      : 'FAIL';
  record('4-offline-ws', status, parts);
}

// ───────────────────────── ۵) کیبورد و Focus ─────────────────────────
async function item5() {
  const out = {};
  // ورود: ترتیب Tab + وضوح فیکوس + Enter
  {
    const { ctx, page } = await newCtx();
    await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
    await page.waitForSelector('button[type=submit]');
    await page.waitForTimeout(400);
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = getComputedStyle(el);
      return { tag: el.tagName, outline: cs.outlineStyle + ' ' + cs.outlineWidth, visible: cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px' };
    });
    out.tab_first_focus = first;
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const third = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = getComputedStyle(el);
      return { tag: el.tagName, visible: cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px' };
    });
    out.tab_focus_visible = third.visible;
    // Enter در فیلد رمز → ارسال فرم
    await page.fill('input[type=email]', 'owner@test.local');
    await page.focus('input[type=password]');
    await page.fill('input[type=password]', 'owner-pass-123');
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    try {
      await page.waitForURL((u) => !String(u).includes('/login'), { timeout: 10000 });
      out.enter_submits = true;
    } catch {
      out.enter_submits = false;
    }
    await ctx.close();
  }
  // منوی کاربر: Escape
  {
    const { ctx, page } = await newCtx();
    await login(page);
    const userBtn = page.locator('header button[aria-haspopup="menu"]').first();
    await userBtn.click();
    await page.waitForTimeout(250);
    const opened = await page.locator('[role=menu]').first().isVisible().catch(() => false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const closed = !(await page.locator('[role=menu]').first().isVisible().catch(() => false));
    out.user_menu = { opened, escape_closes: opened ? closed : null };
    await ctx.close();
  }
  // منوی موبایل: Escape
  {
    const { ctx, page } = await newCtx({ width: 390, height: 844 });
    await login(page);
    const burger = page.locator('header button[aria-expanded]:not([aria-haspopup])').first();
    await burger.click();
    await page.waitForTimeout(250);
    const opened = await page.locator('.glass-menu').first().isVisible().catch(() => false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const closed = !(await page.locator('.glass-menu').first().isVisible().catch(() => false));
    out.mobile_menu = { opened, escape_closes: opened ? closed : null };
    await ctx.close();
  }
  const ok =
    out.tab_focus_visible &&
    out.enter_submits &&
    out.user_menu?.escape_closes &&
    out.mobile_menu?.escape_closes;
  record('5-keyboard-focus', ok ? 'PASS' : 'FAIL', out);
}

// ───────────────────────── ۶) خطای 429 ─────────────────────────
async function item6() {
  const { ctx, page } = await newCtx();
  await login(page);
  const pid = await firstProjectId(page);
  await page.goto(BASE + `/projects/${pid}/canvas`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  // تزریق 429 روی PUT بعدی
  let intercepted = 0;
  let putAttempts = 0;
  const canvasMatcher = (url) => url.pathname.endsWith('/canvas');
  await page.route(
    canvasMatcher,
    async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      intercepted += 1;
      putAttempts += 1;
      if (intercepted <= 2) {
        return route.fulfill({
          status: 429,
          contentType: 'application/json',
          headers: { 'Retry-After': '60' },
          body: JSON.stringify({ ok: false, error: 'rate_limited' }),
        });
      }
      return route.continue();
    },
  );

  // ایجاد تغییر حتمی: دوکلیک در نقطهٔ خالی (ساخت کارت) یا جابه‌جایی کارت موجود
  const spots = [[640, 400], [760, 460], [520, 540], [860, 340]];
  let changed = false;
  for (const [x, y] of spots) {
    const before = await page.locator('.react-flow__node').count();
    await page.mouse.dblclick(x, y);
    await page.waitForTimeout(600);
    const after = await page.locator('.react-flow__node').count();
    if (after > before) { changed = true; break; }
  }
  if (!changed) {
    const node = page.locator('.react-flow__node').first();
    if ((await node.count()) > 0) {
      const box = await node.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 24, box.y + box.height / 2 + 18, { steps: 6 });
        await page.mouse.up();
        changed = true;
      }
    }
  }
  await page.waitForTimeout(2500);
  const retryBtn = page.getByRole('button', { name: /تلاش دوباره|تلاش مجدد/ }).first();
  let hasRetry = 0;
  try {
    await retryBtn.waitFor({ timeout: 8000 });
    hasRetry = 1;
  } catch {
    hasRetry = 0;
  }
  const chipText = await page.evaluate(() => {
    const el = [...document.querySelectorAll('span')].find(
      (s) => s.textContent?.includes('خطا') || s.textContent?.includes('محدودیت') || s.textContent?.includes('زیاد است'),
    );
    return el?.textContent?.trim() ?? '';
  });

  // برداشتن محدودیت → تلاش مجدد
  await page.unroute(canvasMatcher);
  if (hasRetry) await retryBtn.click();
  await page.waitForTimeout(3000);
  const recovered = await page.evaluate(() => document.body.innerText.includes('ذخیره شد') || document.body.innerText.includes('✓'));

  // سطح API: انفجار 125 PUT → حداقل یک 429 با متن rate_limited
  const burst = await page.evaluate(async () => {
    const pid = location.pathname.split('/')[2];
    const doc = { doc: { nodes: [], edges: [] } };
    let limited = 0;
    let ok = 0;
    const results = await Promise.all(
      Array.from({ length: 125 }, () =>
        fetch(`/api/projects/${pid}/canvas`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(doc),
        }).then((r) => r.status),
      ),
    );
    for (const s of results) {
      if (s === 429) limited += 1;
      if (s === 200) ok += 1;
    }
    // نمونه‌گیری هدر Retry-After از پاسخ 429 واقعی سرور
    const sample = await fetch(`/api/projects/${pid}/canvas`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(doc),
    });
    return { limited, ok, sample_status: sample.status, retry_after: sample.headers.get('Retry-After') };
  });
  await ctx.close();
  const parts = {
    api_429_count: burst.limited,
    server_retry_after: burst.retry_after,
    sample_status: burst.sample_status,
    ui_put_attempts: putAttempts,
    ui_change_made: changed,
    ui_chip_text: chipText || '(نامشخص)',
    retry_button: hasRetry > 0,
    retry_recovers: recovered,
    specific_rate_message: chipText.includes('محدودیت') || chipText.includes('زیاد است'),
  };
  const status =
    parts.api_429_count > 0 &&
    parts.retry_button &&
    parts.retry_recovers &&
    parts.specific_rate_message &&
    parts.server_retry_after
      ? 'PASS'
      : 'FAIL';
  record('6-rate-429', status, parts);
}

// ───────────────────────── ۷) خروجی PNG ─────────────────────────
async function item7() {
  const { ctx, page } = await newCtx();
  await login(page);
  const pid = await firstProjectId(page);
  await page.goto(BASE + `/projects/${pid}/canvas`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  if ((await page.locator('.react-flow__node').count()) === 0) {
    await page.mouse.dblclick(640, 400);
    await page.waitForTimeout(700);
  }
  await page.getByRole('button', { name: /خروجی/ }).first().click();
  await page.waitForTimeout(300);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByRole('menuitem', { name: /PNG/ }).click(),
  ]);
  const path = `${OUT}/export-test.png`;
  await download.saveAs(path);
  const buf = fs.readFileSync(path);
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  await ctx.close();
  const parts = { file: 'docs/audit/export-test.png', bytes: buf.length, width, height, png_signature: isPng };
  const status = isPng && width > 100 && height > 100 && buf.length > 5000 ? 'PASS' : 'FAIL';
  record('7-png-export', status, parts);
}

// ───────────────────────── ۸) خطای 404 ─────────────────────────
async function item8() {
  const { ctx, page } = await newCtx();
  await login(page);
  const pid = await firstProjectId(page);
  await page.goto(BASE + `/projects/${pid}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  await page.goto(BASE + '/this-page-does-not-exist', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const h1 = await page.locator('h1').first().innerText().catch(() => '');
  const hasBack = (await page.getByText(/بازگشت به برنامه|بازگشت/).count()) > 0;
  const headerOk = (await page.locator('header').count()) > 0;
  const footerOk = (await page.locator('footer').count()) > 0;

  await page.goBack();
  await page.waitForTimeout(900);
  const backUrl = page.url();
  const backIsProject = backUrl.includes(`/projects/${pid}`);

  await ctx.close();
  const parts = { h1: h1.trim(), back_link: hasBack, header_footer: headerOk && footerOk, browser_back: backIsProject };
  const status = h1.includes('404') && hasBack && headerOk && footerOk && backIsProject ? 'PASS' : 'FAIL';
  record('8-not-found', status, parts);
}

// ───────────────────────── اجرا ─────────────────────────
const items = [
  ['1-speed', item1],
  ['2-themes', item2],
  ['3-mobile-tablet', item3],
  ['4-offline-ws', item4],
  ['5-keyboard-focus', item5],
  ['6-rate-429', item6],
  ['7-png-export', item7],
  ['8-not-found', item8],
];
for (const [key, fn] of items) {
  try {
    await fn();
  } catch (err) {
    record(key, 'FAIL', 'exception: ' + String(err).slice(0, 300));
  }
}
await browser.close();

fs.writeFileSync(`${OUT}/checklist3b-result.json`, JSON.stringify(results, null, 2));
const summary = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.status]));
console.log('\nSUMMARY:', JSON.stringify(summary));
console.log('written docs/audit/checklist3b-result.json');
