/**
 * چک‌های دستی مرورگر (۵ بند) — تگ/فیلتر بوم، badge خوانده‌نشده بین دو تب،
 * «قبلی‌تر» با حفظ اسکرول، نام ذخیره‌کننده بعد از flush، خروجی PNG چندکارته.
 * اجرا روی پروژهٔ تازهٔ موقت (در پایان بایگانی می‌شود).
 * خروجی: manual-checks-result.json
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:8787';
const OUT = '/home/user/shared-canvas/docs/audit';
const results = {};
const record = (key, status, details) => {
  results[key] = { status, details };
  console.log(`[${status}] ${key} — ${typeof details === 'string' ? details : JSON.stringify(details)}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const page = await ctx.newPage();
let PROJECT = null;

async function login(p) {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await p.fill('input[type=email]', 'owner@test.local');
  await p.fill('input[type=password]', 'owner-pass-123');
  await p.click('button[type=submit]');
  try {
    await p.waitForURL((u) => !String(u).includes('/login'), { timeout: 15000 });
  } catch {
    await p.waitForTimeout(2500);
  }
  await p.waitForLoadState('networkidle');
}

async function createNode(p, x, y) {
  const before = await p.locator('.react-flow__node').count();
  await p.mouse.dblclick(x, y);
  await p.waitForTimeout(700);
  return (await p.locator('.react-flow__node').count()) > before;
}

// ── ۱) تگ/فیلتر روی بوم ─────────────────────────
async function m1() {
  const tagName = `برچسب ${Date.now() % 100000}`;
  await page.evaluate(
    async ({ id, name }) => {
      await fetch(`/api/projects/${id}/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, color: '#f000d8' }),
      });
    },
    { id: PROJECT, name: tagName },
  );

  await page.goto(`${BASE}/projects/${PROJECT}/canvas`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  // ساخت دو کارت با تأیید شمارش (پروژهٔ تازه → بوم خالی)
  const spots = [
    [560, 340],
    [820, 520],
    [680, 630],
    [950, 380],
  ];
  for (const [x, y] of spots) {
    if ((await page.locator('.react-flow__node').count()) >= 2) break;
    await createNode(page, x, y);
  }
  const total = await page.locator('.react-flow__node').count();
  if (total < 2) return record('m1-tag-filter', 'FAIL', `ساخت کارت ناموفق — total=${total}`);

  // اعمال تگ روی کارت اول از پنل ویرایش
  const node1 = page.locator('.react-flow__node').first();
  await node1.click();
  await page.waitForTimeout(400);
  const panel = page.locator('div.glass.export-hide').first();
  await panel.locator('button', { hasText: tagName }).first().click();
  await page.waitForTimeout(500);
  const chipOnCard = (await node1.locator('span', { hasText: tagName }).count()) > 0;

  // بستن پنل؛ فیلتر با چیپ نوار بوم (نام یکتا → فقط همین تگ)
  await panel.getByRole('button', { name: '✕' }).click();
  await page.waitForTimeout(300);
  await page.locator('button', { hasText: tagName }).first().click();
  await page.waitForTimeout(600);

  let visibleFiltered = 0;
  const n = await page.locator('.react-flow__node').count();
  for (let i = 0; i < n; i++) if (await page.locator('.react-flow__node').nth(i).isVisible()) visibleFiltered++;

  // بازگشت با «همه»
  await page.locator('button', { hasText: 'همه' }).first().click();
  await page.waitForTimeout(500);
  let visibleAll = 0;
  const n2 = await page.locator('.react-flow__node').count();
  for (let i = 0; i < n2; i++) if (await page.locator('.react-flow__node').nth(i).isVisible()) visibleAll++;

  const parts = {
    tag: tagName,
    cards_total: n2,
    chip_on_card: chipOnCard,
    visible_with_filter: visibleFiltered,
    visible_after_all: visibleAll,
  };
  const status = chipOnCard && visibleFiltered === 1 && visibleAll === n2 && n2 >= 2 ? 'PASS' : 'FAIL';
  record('m1-tag-filter', status, parts);
}

// ── ۲) badge خوانده‌نشده بین دو تب ─────────────────
async function m2() {
  const pageB = await ctx.newPage();
  await page.goto(`${BASE}/projects/${PROJECT}`, { waitUntil: 'networkidle' });
  await pageB.goto(`${BASE}/projects/${PROJECT}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await pageB.waitForTimeout(1200);

  // تب B: چت از دید خارج شود
  await pageB.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const chatInViewB = await pageB.evaluate(() => {
    const el = [...document.querySelectorAll('h3')].find((h) => h.textContent?.includes('گفت‌وگو'))?.closest('div.glass-pill');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.top < window.innerHeight && r.bottom > 0;
  });
  if (chatInViewB === null) {
    await pageB.close();
    return record('m2-unread-badge', 'FAIL', 'کانتینر چت پیدا نشد');
  }

  // تب A: ارسال پیام
  const input = page.locator('input[placeholder="پیام بنویسید…"]');
  await input.fill('پیام بین دو تب');
  await page.locator('form').filter({ has: input }).locator('button[type=submit]').click();

  // تب B: ظهور badge
  let badgeAppeared = false;
  try {
    await pageB.getByText('خوانده‌نشده').first().waitFor({ timeout: 8000 });
    badgeAppeared = true;
  } catch {
    badgeAppeared = false;
  }

  // تب B: با آمدن چت به دید، badge پاک شود
  let badgeCleared = false;
  if (badgeAppeared) {
    await pageB.evaluate(() => {
      const el = [...document.querySelectorAll('h3')].find((h) => h.textContent?.includes('گفت‌وگو'))?.closest('div.glass-pill');
      el?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    try {
      await pageB.getByText('خوانده‌نشده').first().waitFor({ state: 'hidden', timeout: 6000 });
      badgeCleared = true;
    } catch {
      badgeCleared = false;
    }
  }

  const parts = { chat_out_of_view_initially: !chatInViewB, badge_appeared: badgeAppeared, badge_cleared_on_view: badgeCleared };
  await pageB.close();
  record('m2-unread-badge', badgeAppeared && badgeCleared ? 'PASS' : 'FAIL', parts);
}

// ── ۳) «قبلی‌تر» با حفظ اسکرول ─────────────────────
async function m3() {
  // ۶۰ پیام بذر روی پروژهٔ تازه
  await page.evaluate(async (id) => {
    for (let i = 1; i <= 60; i++) {
      await fetch(`/api/projects/${id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: `پیام شماره ${i}` }),
      });
    }
  }, PROJECT);

  await page.goto(`${BASE}/projects/${PROJECT}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  const olderBtn = page.getByRole('button', { name: /پیام‌های قبلی‌تر/ });
  await olderBtn.waitFor({ timeout: 8000 });

  // اسکرول فوری چت به بالا (بدون smooth) و ثبت موقعیت مارکر نسبت به کانتینر
  const measure = () =>
    page.evaluate(() => {
      const marker = [...document.querySelectorAll('p,span,div')].find(
        (e) => e.childElementCount === 0 && e.textContent?.trim() === 'پیام شماره 11',
      );
      const scrollEl = marker?.closest('div.silk-scroll');
      if (!scrollEl || !marker) return null;
      const c = scrollEl.getBoundingClientRect();
      const m = marker.getBoundingClientRect();
      return { offset: m.top - c.top, scrollTop: scrollEl.scrollTop, scrollHeight: scrollEl.scrollHeight };
    });

  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('پیام‌های قبلی‌تر'));
    const el = btn?.closest('div.silk-scroll');
    if (el) {
      el.style.scrollBehavior = 'auto';
      el.scrollTop = 0;
      el.style.scrollBehavior = '';
    }
  });
  await page.waitForTimeout(400);
  const before = await measure();

  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('پیام‌های قبلی‌تر'));
    btn?.click();
  });

  // انتظار تا بارگذاری + تثبیت کامل اسکرول (حداکثر ۴ ثانیه)
  let after = null;
  const settled = async () => {
    const t0 = Date.now();
    let prev = null;
    while (Date.now() - t0 < 4000) {
      const cur = await measure();
      if (cur && prev && cur.offset === prev.offset && cur.scrollTop === prev.scrollTop) return cur;
      prev = cur;
      await page.waitForTimeout(150);
    }
    return prev;
  };
  const hasOlderLoaded = await page
    .getByText('پیام شماره 10', { exact: false })
    .first()
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  after = await settled();

  const drift = before && after ? Math.abs(after.offset - before.offset) : null;
  const parts = {
    older_loaded: hasOlderLoaded,
    offset_before: before?.offset ?? null,
    offset_after: after?.offset ?? null,
    drift_px: drift,
    scrollTop_before: before?.scrollTop ?? null,
    scrollTop_after: after?.scrollTop ?? null,
  };
  record('m3-prev-scroll', hasOlderLoaded && drift !== null && drift <= 2 ? 'PASS' : 'FAIL', parts);
}

// ── ۴) نام ذخیره‌کننده بعد از flush ────────────────
async function m4() {
  await page.goto(`${BASE}/projects/${PROJECT}/canvas`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  let made = false;
  for (const [x, y] of [[700, 420], [500, 600], [950, 600], [620, 280]]) {
    if (await createNode(page, x, y)) {
      made = true;
      break;
    }
  }
  if (!made) return record('m4-saver-name', 'FAIL', 'کارت ساخته نشد (تغییری ثبت نشد)');

  let savedWithName = false;
  try {
    await page.getByText(/ذخیره شد\s*—\s*مالک پروژه/).waitFor({ timeout: 6000 });
    savedWithName = true;
  } catch {
    savedWithName = false;
  }

  let idleWithName = false;
  try {
    await page.getByText(/آخرین ذخیره.*مالک پروژه/).waitFor({ timeout: 6000 });
    idleWithName = true;
  } catch {
    idleWithName = false;
  }

  record('m4-saver-name', savedWithName && idleWithName ? 'PASS' : 'FAIL', {
    saved_chip_with_name: savedWithName,
    idle_chip_with_name: idleWithName,
  });
}

// ── ۵) خروجی PNG با چند کارت ──────────────────────
async function m5() {
  await page.goto(`${BASE}/projects/${PROJECT}/canvas`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  const spots = [
    [560, 360],
    [760, 430],
    [640, 540],
    [860, 330],
  ];
  for (const [x, y] of spots) await createNode(page, x, y);
  const cardCount = await page.locator('.react-flow__node').count();

  await page.getByRole('button', { name: /خروجی/ }).first().click();
  await page.waitForTimeout(300);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByRole('menuitem', { name: /PNG/ }).click(),
  ]);
  const path = `${OUT}/export-test-multi.png`;
  await download.saveAs(path);
  const buf = fs.readFileSync(path);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);

  record('m5-png-multi', cardCount >= 2 && buf.length > 10000 && width > 200 ? 'PASS' : 'FAIL', {
    file: 'docs/audit/export-test-multi.png',
    cards: cardCount,
    bytes: buf.length,
    width,
    height,
  });
}

// ── اجرا ──────────────────────────────────────────
try {
  await login(page);
  PROJECT = await page.evaluate(async () => {
    const r = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'پروژه چک دستی موقت' }),
    });
    const d = await r.json();
    return d.project?.id ?? null;
  });
  if (!PROJECT) throw new Error('پروژهٔ موقت ساخته نشد');
  console.log('project:', PROJECT);

  await m1();
  await m2();
  await m3();
  await m4();
  await m5();

  // بایگانی پروژهٔ موقت تا در لیست‌های بعدی دیده نشود
  await page.evaluate(
    async (id) => {
      await fetch(`/api/projects/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archivedAt: new Date().toISOString() }),
      });
    },
    PROJECT,
  );
} catch (err) {
  console.error('FATAL:', err);
} finally {
  await browser.close();
}

fs.writeFileSync(`${OUT}/manual-checks-result.json`, JSON.stringify(results, null, 2));
console.log('\nSUMMARY:', JSON.stringify(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.status]))));
console.log('written docs/audit/manual-checks-result.json');
