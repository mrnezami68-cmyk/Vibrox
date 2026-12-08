/**
 * ممیزی گام ۸ — جستجوی متنی در پروژه + صفحهٔ تنظیمات (پشتیبان/نسخه) + PWA.
 * idempotent: بعد از بقیهٔ سوئیت‌ها با دیتابیس تازه قابل اجراست.
 * نیاز: wrangler dev روی 127.0.0.1:8787 (با build نهایی — تا PWA/PROD فعال شود).
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:8787';
const ORIGIN = BASE;
let pass = 0;
let fail = 0;

const ok = (name) => {
  pass += 1;
  console.log(`  PASS: ${name}`);
};
const bad = (name, extra = '') => {
  fail += 1;
  console.log(`  FAIL: ${name}${extra ? ` (${extra})` : ''}`);
};
const check = (name, expected, actual) => {
  if (String(expected) === String(actual)) ok(name);
  else bad(name, `expected=${expected} got=${actual}`);
};

function cookieFrom(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

async function api(path, { method = 'GET', body, cookie = '', origin = ORIGIN, raw = false } = {}) {
  const headers = {};
  if (origin !== null) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw) return { status: res.status, headers: res.headers, text: await res.text() };
  const data = await res.json().catch(() => null);
  return { status: res.status, data, cookie: cookieFrom(res) };
}

async function session(email, password, name, inviteEmail) {
  let r = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  if (r.status === 200 && r.data?.ok) return r.cookie;
  if (inviteEmail) {
    const ownerCookie = await session('owner@test.local', 'owner-pass-123', 'مالک');
    const invite = await api('/api/admin/invites', {
      method: 'POST',
      body: { email: inviteEmail },
      cookie: ownerCookie,
    });
    if (invite.status === 200 && invite.data?.url) {
      const token = invite.data.url.split('/').pop();
      r = await api('/api/auth/register', {
        method: 'POST',
        body: { token, name, email: inviteEmail, password },
      });
      if (r.status === 200) return r.cookie;
    }
    r = await api('/api/auth/login', { method: 'POST', body: { email: inviteEmail, password } });
    return r.cookie;
  }
  r = await api('/api/auth/setup', { method: 'POST', body: { name, email, password } });
  if (r.status === 200) return r.cookie;
  r = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  return r.cookie;
}

const PKG_VERSION = JSON.parse(readFileSync('package.json', 'utf8')).version;
const TOK = `tok8${Date.now()}`;
const enc = new TextEncoder();

console.log('=== گام ۸: سلامت و نسخه ===');
const health = await fetch(BASE + '/api/health').then((r) => r.json());
check('health version = package.json', PKG_VERSION, health.version);
const healthDb = await fetch(BASE + '/api/health/db').then((r) => r.json());
check('migrations unchanged', 5, healthDb.migrationsApplied);

console.log('=== نشست‌ها ===');
const ownerCookie = await session('owner@test.local', 'owner-pass-123', 'مالک ۸');
check('owner session', 'true', Boolean(ownerCookie));
const memberCookie = await session('member@test.local', 'member-pass-123', 'عضو ۸', 'member@test.local');
check('member session', 'true', Boolean(memberCookie));
const outsiderCookie = await session('outsider@test.local', 'outsider-pass-12', 'بیرونی ۸', 'outsider@test.local');
check('outsider session', 'true', Boolean(outsiderCookie));
const memberState = await api('/api/users/me', { cookie: memberCookie });
const memberId = memberState.data?.user?.id;

console.log('=== پروژه و بذر داده ===');
const proj = await api('/api/projects', {
  method: 'POST',
  cookie: ownerCookie,
  body: { name: `پروژه گام ۸ ${Date.now()}`, description: 'تست جستجو و پشتیبان' },
});
check('project created', '201', proj.status);
const projectId = proj.data?.project?.id;
const addm = await api(`/api/projects/${projectId}/members`, {
  method: 'POST',
  cookie: ownerCookie,
  body: { userId: memberId, role: 'member' },
});
check('member added', '201', addm.status);

const phaseRes = await api(`/api/projects/${projectId}/phases`, {
  method: 'POST',
  cookie: ownerCookie,
  body: { title: `${TOK} فاز`, goals: `اهداف ${TOK}`, estimatedDays: 3 },
});
check('phase created', '201', phaseRes.status);
const phaseId = phaseRes.data?.phase?.id;

const tagRes = await api(`/api/projects/${projectId}/tags`, {
  method: 'POST',
  cookie: ownerCookie,
  body: { name: `${TOK} تگ`, color: '#123456' },
});
check('tag created', '201', tagRes.status);
const tagId = tagRes.data?.tag?.id;

const msgRes = await api(`/api/projects/${projectId}/messages`, {
  method: 'POST',
  cookie: ownerCookie,
  body: { body: `پیام ${TOK} برای جستجو` },
});
check('message created', '201', msgRes.status);
const messageId = msgRes.data?.message?.id;

const cardId = `n-${TOK}`;
const canvasRes = await api(`/api/projects/${projectId}/canvas`, {
  method: 'PUT',
  cookie: ownerCookie,
  body: {
    doc: {
      nodes: [
        { id: cardId, type: 'idea', position: { x: 10, y: 20 }, data: { title: `کارت ${TOK}`, body: `بدنهٔ ${TOK}`, color: '' } },
      ],
      edges: [],
    },
  },
});
check('canvas put', '200', canvasRes.status);

// پروپوزال: عضو فاز می‌سازد (بدون canManage → پیشنهاد)
const propRes = await api(`/api/projects/${projectId}/phases`, {
  method: 'POST',
  cookie: memberCookie,
  body: { title: `${TOK} پیشنهادی`, goals: '' },
});
check('member phase → proposal', '201', propRes.status);
check('proposal pending', 'true', Boolean(propRes.data?.proposalId));

// فایل فاز (.md)
{
  const fd = new FormData();
  fd.append('file', new File([`محتوای ${TOK}`], `${TOK}.md`, { type: 'text/markdown' }));
  const fileRes = await api(`/api/projects/${projectId}/phases/${phaseId}/files`, {
    method: 'POST',
    cookie: ownerCookie,
    body: fd,
  });
  check('file uploaded', '201', fileRes.status);
}

// خروجی کل پروژه (شناسنامه + همهٔ فازها با جزئیات کامل)
const projExport = await api(`/api/projects/${projectId}/export.md`, { cookie: ownerCookie, raw: true });
check('project export 200', '200', projExport.status);
check(
  'project export has passport + phase + file content',
  'true',
  projExport.text.includes('# شناسنامه طرح') &&
    projExport.text.includes(`${TOK} فاز`) &&
    projExport.text.includes(`محتوای ${TOK}`),
);
check(
  'project export disposition attachment',
  'true',
  (projExport.headers.get('content-disposition') ?? '').includes('filename*=UTF-8'),
);

// پیام «xyzonly» برای تست escape درصد
await api(`/api/projects/${projectId}/messages`, {
  method: 'POST',
  cookie: ownerCookie,
  body: { body: 'xyzonly متن آزمایشی' },
});

console.log('=== جستجو ===');
const search = (q, cookie = ownerCookie) => api(`/api/projects/${projectId}/search?q=${encodeURIComponent(q)}`, { cookie });

const all = await search(TOK);
check('search 200', 200, all.status);
const types = new Set((all.data?.hits ?? []).map((h) => h.type));
for (const type of ['card', 'message', 'phase', 'tag', 'proposal', 'file']) {
  check(`hit type ${type}`, 'true', types.has(type));
}
const cardHit = (all.data?.hits ?? []).find((h) => h.type === 'card');
check('card nodeId', cardId, cardHit?.nodeId);
const msgHit = (all.data?.hits ?? []).find((h) => h.type === 'message');
check('message id', messageId, msgHit?.id);
const phaseHit = (all.data?.hits ?? []).find((h) => h.type === 'phase');
check('phase id', phaseId, phaseHit?.id);
const tagHit = (all.data?.hits ?? []).find((h) => h.type === 'tag');
check('tag id', tagId, tagHit?.id);
check('hits cap ≤ 30', 'true', (all.data?.hits ?? []).length <= 30);
check('snippet non-empty', 'true', Boolean(all.data?.hits?.[0]?.snippet));

const emptyQ = await search('');
check('empty q → 400', 400, emptyQ.status);

const longQ = await search('ن'.repeat(80));
check('long q → 200', 200, longQ.status);
check('query capped ≤ 40 bytes', 'true', enc.encode(longQ.data?.query ?? '').length <= 40);

const noSession = await api(`/api/projects/${projectId}/search?q=${TOK}`, { cookie: '' });
check('no session → 401', 401, noSession.status);
const outsider = await search(TOK, outsiderCookie);
check('non-member → 404', 404, outsider.status);
const asMember = await search(TOK, memberCookie);
check('member search → 200', 200, asMember.status);

const pct = await search('x%');
check('escape: x% no false match', 0, (pct.data?.hits ?? []).filter((h) => h.snippet.includes('xyz') || h.title.includes('xyz')).length === 0 ? 0 : 1);
const literal = await search('xyzonly');
check('literal xyzonly found', 'true', (literal.data?.hits ?? []).length > 0);

console.log('=== پشتیبان (فقط مدیر) ===');
const backup = await api('/api/admin/backup', { cookie: ownerCookie, raw: true });
check('backup 200', 200, backup.status);
check(
  'attachment header',
  'true',
  (backup.headers.get('content-disposition') ?? '').includes('attachment'),
);
check('filename has date', 'true', /shared-canvas-backup-\d{4}-\d{2}-\d{2}\.json/.test(backup.headers.get('content-disposition') ?? ''));
let backupJson = null;
try {
  backupJson = JSON.parse(backup.text);
} catch {
  /* در تست پایین‌تر گزارش می‌شود */
}
check('backup valid JSON', 'true', Boolean(backupJson));
check('backup service', 'shared-canvas-backup', backupJson?.service);
check('backup version', PKG_VERSION, backupJson?.version);
check('backup has projects', 'true', Array.isArray(backupJson?.data?.projects) && backupJson.data.projects.length > 0);
check('backup has users', 'true', Array.isArray(backupJson?.data?.users) && backupJson.data.users.length > 0);
check('backup has phase_files', 'true', Array.isArray(backupJson?.data?.phase_files));
check(
  'file content base64 non-empty',
  'true',
  Boolean(backupJson?.data?.phase_files?.find((f) => typeof f.content === 'string' && f.content.length > 0)),
);
check('no password_hash in output', 'false', backup.text.includes('password_hash'));
check('no token_hash in output', 'false', backup.text.includes('token_hash'));
check('no sessions key', 'false', Boolean(backupJson?.data?.sessions));
check('no login_attempts key', 'false', Boolean(backupJson?.data?.login_attempts));
check('no password_resets key', 'false', Boolean(backupJson?.data?.password_resets));

const backupMember = await api('/api/admin/backup', { cookie: memberCookie });
check('member backup → 403', 403, backupMember.status);
const backupNoSession = await api('/api/admin/backup', { cookie: '' });
check('no session backup → 401', 401, backupNoSession.status);

console.log('=== PWA — دارایی‌های ایستا ===');
const manifestRes = await api('/manifest.webmanifest', { origin: null, raw: true });
check('manifest 200', 200, manifestRes.status);
let manifest = null;
try {
  manifest = JSON.parse(manifestRes.text);
} catch {
  /* گزارش پایین */
}
check('manifest parsed', 'true', Boolean(manifest));
check('manifest start_url', '/', manifest?.start_url);
check('manifest display', 'standalone', manifest?.display);
check('manifest icons ≥ 3', 'true', (manifest?.icons ?? []).length >= 3);
check('manifest dir rtl', 'rtl', manifest?.dir);

for (const icon of [
  '/images/icons/icon-192.png',
  '/images/icons/icon-512.png',
  '/images/icons/icon-maskable-192.png',
  '/images/icons/icon-maskable-512.png',
  '/images/icons/icon-32.png',
  '/images/icons/apple-touch-icon.png',
]) {
  const r = await api(icon, { origin: null, raw: true });
  const png = r.text.slice(1, 4) === 'PNG';
  check(`icon ${icon.split('/').pop()} PNG`, '200-PNG', `${r.status}-${png ? 'PNG' : 'BAD'}`);
}

const sw = await api('/sw.js', { origin: null, raw: true });
check('sw.js 200', 200, sw.status);
check('sw has cache prefix', 'true', sw.text.includes('sc-shell-'));
check('sw version injected', 'true', sw.text.includes(`'${PKG_VERSION}'`));
check('sw no-cache header', 'true', (sw.headers.get('cache-control') ?? '').includes('no-cache'));

const indexHtml = await api('/', { origin: null, raw: true });
check('index links manifest', 'true', indexHtml.text.includes('/manifest.webmanifest'));
check('index links sw registration assets', 'true', indexHtml.text.includes('icon-192.png'));

const manifestNoCache = await api('/manifest.webmanifest', { origin: null, raw: true });
check('manifest no-cache header', 'true', (manifestNoCache.headers.get('cache-control') ?? '').includes('no-cache'));

console.log('=== PWA — مرورگر (SW، جستجوی UI، تنظیمات، آفلاین) ===');
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const page = await ctx.newPage();
try {
  // ورود
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', 'owner@test.local');
  await page.fill('input[type=password]', 'owner-pass-123');
  await page.click('button[type=submit]');
  try {
    await page.waitForURL((u) => !String(u).includes('/login'), { timeout: 15000 });
  } catch {
    await page.waitForTimeout(1500); // ناوبری ممکن است با جایگزینی مسیر قطع شود
  }

  // صفحهٔ پروژهٔ تستی
  await page.goto(`${BASE}/projects/${projectId}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // ثبت Service Worker
  let swRegistered = false;
  for (let i = 0; i < 20; i += 1) {
    swRegistered = await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => Boolean(r)));
    if (swRegistered) break;
    await page.waitForTimeout(250);
  }
  check('service worker registered', 'true', swRegistered);

  // جستجو در UI → کلیک روی نتیجهٔ کارت → بوم با focus
  const input = page.getByPlaceholder('جستجو در پروژه…');
  check('search input visible', 'true', (await input.count()) > 0);
  check('project export-all button', 'true', (await page.locator('[data-export-all]').count()) > 0);
  await input.fill(TOK);
  await page.waitForTimeout(700); // debounce + پاسخ
  const cardResult = page.locator('button', { hasText: 'کارت بوم' }).first();
  check('card result in panel', 'true', (await cardResult.count()) > 0);
  await cardResult.click();
  await page.waitForURL(/\/canvas\?focus=/, { timeout: 8000 });
  check('canvas url has focus', 'true', page.url().includes(`focus=${encodeURIComponent(cardId)}`));
  await page.waitForTimeout(1200);
  const selectedCard = page.locator('.react-flow__node').first();
  check('canvas has nodes', 'true', (await page.locator('.react-flow__node').count()) > 0);
  check('focus edit panel open', 'true', (await page.locator('div.glass.export-hide').count()) > 0);
  void selectedCard;

  // صفحهٔ تنظیمات
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
  check('settings title', 'true', (await page.locator('h1', { hasText: 'تنظیمات' }).count()) > 0);
  await page.getByRole('button', { name: 'پشتیبان و نسخه' }).click();
  await page.waitForTimeout(400);
  check('version shown', 'true', (await page.getByText(PKG_VERSION, { exact: true }).count()) > 0);

  // دانلود پشتیبان
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: /دانلود پشتیبان کامل/ }).click(),
  ]);
  const dlPath = '/tmp/step8-backup.json';
  await download.saveAs(dlPath);
  const dlText = readFileSync(dlPath, 'utf8');
  const dlJson = JSON.parse(dlText);
  check('downloaded backup service', 'shared-canvas-backup', dlJson.service);
  check('downloaded backup no password_hash', 'false', dlText.includes('password_hash'));

  // مسیر قدیمی /admin همچنان کار می‌کند
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  check('legacy /admin renders settings', 'true', (await page.locator('h1', { hasText: 'تنظیمات' }).count()) > 0);

  // آفلاین: پوسته از SW بارگذاری می‌شود
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await ctx.setOffline(true);
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
  let mounted = false;
  try {
    await page.waitForFunction(
      () => (document.querySelector('#root')?.childElementCount ?? 0) > 0,
      undefined,
      { timeout: 8000 },
    );
    mounted = true;
  } catch {
    mounted = false;
  }
  check('offline shell mounted', 'true', mounted);
  await ctx.setOffline(false);

  // ————— دکمهٔ نصب PWA با شبیه‌سازی iPad/Safari (راهنمای iOS) —————
  {
    const ipadCtx = await browser.newContext({
      viewport: { width: 1100, height: 800 },
      userAgent:
        'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });
    try {
      // ایمیل پایدار (نه تایم‌استمپ) تا هر اجرا کاربر جدید نسازد و ظرفیت max_users=5 پر نشود
      const installEmail = 'install-test@example.com';
      await session(installEmail, 'Install1234!', 'نصب ۸', installEmail);
      const ip = await ipadCtx.newPage();
      await ip.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await ip.fill('input[type=email]', installEmail);
      await ip.fill('input[type=password]', 'Install1234!');
      await ip.click('button[type=submit]');
      await ip.waitForTimeout(1500);

      const btn = ip.locator('[data-install-button]');
      await btn.first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
      check('install button visible on iOS', 'true', (await btn.count()) > 0);

      if ((await btn.count()) > 0) {
        await btn.first().click();
        const dialog = ip.locator('[role="dialog"][aria-modal="true"]');
        await dialog.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
        check('install guide dialog opens', 'true', (await dialog.count()) > 0);
        const stepCount = await ip
          .locator('[role="dialog"]')
          .getByText('افزودن به صفحه اصلی')
          .count();
        check('iOS guide step shown', 'true', stepCount > 0);
        await ip.keyboard.press('Escape');
        await ip.waitForTimeout(300);
        check(
          'guide closes with Escape',
          '0',
          String(await ip.locator('[role="dialog"][aria-modal="true"]').count()),
        );
      }

      // آیتم «نصب» در منوی کاربر (عرض ۱۱۰۰ → منوی دسکتاپ فعال است)
      const menuBtn = ip.locator('header button[aria-haspopup="menu"]');
      check('user menu button present', 'true', (await menuBtn.count()) > 0);
      if ((await menuBtn.count()) > 0) {
        await menuBtn.first().click();
        await ip.waitForTimeout(400);
        const menuItem = await ip
          .getByRole('menu')
          .getByText('نصب روی این دستگاه')
          .count();
        check('install item in user menu', 'true', menuItem > 0);
        await ip.keyboard.press('Escape');
      }

      // دکمه در فوتر داشبورد
      await ip.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      const footerBtn = await ip.locator('footer [data-install-button]').count();
      check('footer install button', 'true', footerBtn > 0);

      // پاک‌سازی کاربر تست نصب — ظرفیت کاربر را برای اجرای بعدی آزاد می‌کند
      const usersNow = await api('/api/users', { cookie: ownerCookie });
      const installUser = (usersNow.data?.users ?? []).find((u) => u.name === 'نصب ۸');
      if (installUser) await api(`/api/admin/users/${installUser.id}`, { method: 'DELETE', cookie: ownerCookie });
    } catch (err) {
      bad('install block', String(err).slice(0, 160));
    } finally {
      await ipadCtx.close();
    }
  }
} catch (err) {
  bad('browser block', String(err).slice(0, 160));
} finally {
  await browser.close();
}

console.log(`\nنتیجه: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
