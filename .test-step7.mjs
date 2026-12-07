/**
 * ممیزی گام ۷ — تگ‌های رنگی + تاریخچه/unread چت پروژه + P2های بازبینی گام ۶.
 * idempotent: بعد از .test-step4.sh، .test-step5-canvas.mjs، .test-step6-ws.mjs،
 * .test-step41-ws.mjs اجرا شود (دیتابیس تازه: rm -rf .wrangler/state).
 * نیاز: wrangler dev روی 127.0.0.1:8787
 */
const BASE = 'http://127.0.0.1:8787';
const ORIGIN = BASE;
let pass = 0;
let fail = 0;

const ok = (name) => { pass += 1; console.log(`  PASS: ${name}`); };
const bad = (name, extra = '') => { fail += 1; console.log(`  FAIL: ${name}${extra ? ` (${extra})` : ''}`); };
const check = (name, expected, actual) => {
  if (String(expected) === String(actual)) ok(name);
  else bad(name, `expected=${expected} got=${actual}`);
};

function cookieFrom(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

async function api(path, { method = 'GET', body, cookie = '', origin = ORIGIN } = {}) {
  const headers = {};
  if (origin !== null) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, cookie: cookieFrom(res) };
}

async function session(email, password, name, inviteEmail) {
  let r = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  if (r.status === 200 && r.data?.ok) return r.cookie;
  if (inviteEmail) {
    const ownerCookie = await session('owner@test.local', 'owner-pass-123', 'مالک');
    const invite = await api('/api/admin/invites', { method: 'POST', body: { email: inviteEmail }, cookie: ownerCookie });
    if (invite.status === 200 && invite.data?.url) {
      const token = invite.data.url.split('/').pop();
      r = await api('/api/auth/register', { method: 'POST', body: { token, name, email: inviteEmail, password } });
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

console.log('=== گام ۷: مهاجرت‌ها ===');
const health = await fetch(BASE + '/api/health/db').then((r) => r.json());
check('migrations applied', 5, health.migrationsApplied);

console.log('=== نشست‌ها ===');
const ownerCookie = await session('owner@test.local', 'owner-pass-123', 'مالک ۷');
check('owner session', 'true', Boolean(ownerCookie));
const memberCookie = await session('member@test.local', 'member-pass-123', 'عضو ۷', 'member@test.local');
check('member session', 'true', Boolean(memberCookie));
const outsiderCookie = await session('outsider@test.local', 'outsider-pass-12', 'بیرونی ۷', 'outsider@test.local');
check('outsider session', 'true', Boolean(outsiderCookie));
const memberState = await api('/api/users/me', { cookie: memberCookie });
const memberId = memberState.data?.user?.id;
check('member id', 'true', Boolean(memberId));

console.log('=== پروژه و عضو ===');
const proj = await api('/api/projects', {
  method: 'POST',
  cookie: ownerCookie,
  body: { name: `پروژه گام ۷ ${Date.now()}`, description: 'تست تاریخچه و تگ' },
});
check('project created', '201', proj.status);
const projectId = proj.data?.project?.id;
const addm = await api(`/api/projects/${projectId}/members`, {
  method: 'POST',
  cookie: ownerCookie,
  body: { userId: memberId, role: 'member' },
});
check('member added', '201', addm.status);

console.log('=== تگ‌های رنگی (P1) ===');
const oldDoc = await api(`/api/projects/${projectId}/canvas`, {
  method: 'PUT',
  cookie: ownerCookie,
  body: { doc: { nodes: [{ id: 't1', type: 'idea', position: { x: 0, y: 0 }, data: { title: 'کارت', body: '', color: '' } }], edges: [] } },
});
check('PUT بدون tags (سند قدیمی) → 200', 200, oldDoc.status);
const oldGet = await api(`/api/projects/${projectId}/canvas`, { cookie: ownerCookie });
check('سند قدیمی → data.tags:[]', '[]', JSON.stringify(oldGet.data?.canvas?.doc?.nodes?.[0]?.data?.tags));
const tagged = await api(`/api/projects/${projectId}/canvas`, {
  method: 'PUT',
  cookie: ownerCookie,
  body: { doc: { nodes: [{ id: 't1', type: 'idea', position: { x: 0, y: 0 }, data: { title: 'کارت', body: '', color: '', tags: ['طراحی', 'مهم'] } }], edges: [] } },
});
check('PUT با tags → 200', 200, tagged.status);
const tagGet = await api(`/api/projects/${projectId}/canvas`, { cookie: ownerCookie });
check('roundtrip تگ‌ها', '["طراحی","مهم"]', JSON.stringify(tagGet.data?.canvas?.doc?.nodes?.[0]?.data?.tags));

console.log('=== ۱۲۰ پیام چت ===');
let posted = 0;
for (let i = 1; i <= 120; i += 1) {
  const r = await api(`/api/projects/${projectId}/messages`, {
    method: 'POST',
    cookie: ownerCookie,
    body: { body: `پیام ${i}` },
  });
  if (r.status === 201) posted += 1;
}
check('120/120 posted', '120/120', `${posted}/120`);

console.log('=== صفحه‌بندی تاریخچه ===');
const def = await api(`/api/projects/${projectId}/messages`, { cookie: ownerCookie });
check('پیش‌فرض ۵۰ پیام', 50, def.data?.messages?.length);
check('قدیمی‌ترینِ پنل = پیام 71', 'پیام 71', def.data?.messages?.[0]?.body);
check('جدیدترینِ پنل = پیام 120', 'پیام 120', def.data?.messages?.at(-1)?.body);
const headAt = def.data.messages[0].createdAt;
const before = await api(`/api/projects/${projectId}/messages?before=${encodeURIComponent(headAt)}`, { cookie: ownerCookie });
check('before ۵۰ پیام', 50, before.data?.messages?.length);
check('before قدیمی‌ترین = پیام 21', 'پیام 21', before.data?.messages?.[0]?.body);
check('before جدیدترین = پیام 70', 'پیام 70', before.data?.messages?.at(-1)?.body);

console.log('=== نشان خوانده‌نشده ===');
const unread1 = await api(`/api/projects/${projectId}/messages`, { cookie: memberCookie });
check('unread اولیه عضو = 120', 120, unread1.data?.unread);
const readRes = await api(`/api/projects/${projectId}/messages/read`, { method: 'POST', cookie: memberCookie });
check('mark-read → 200', 200, readRes.status);
check('mark-read ok', 'true', Boolean(readRes.data?.ok));
check('lastReadAt ثبت شد', 'true', Boolean(readRes.data?.lastReadAt));
const unread2 = await api(`/api/projects/${projectId}/messages`, { cookie: memberCookie });
check('unread بعد از read = 0', 0, unread2.data?.unread);
const fresh = await api(`/api/projects/${projectId}/messages`, {
  method: 'POST',
  cookie: ownerCookie,
  body: { body: 'پیام 121' },
});
check('پیام تازه 201', 201, fresh.status);
const unread3 = await api(`/api/projects/${projectId}/messages`, { cookie: memberCookie });
check('unread بعد از پیام تازه = 1', 1, unread3.data?.unread);

console.log('=== after (پولینگ) ===');
const tailAt = def.data.messages.at(-1).createdAt;
const after = await api(`/api/projects/${projectId}/messages?after=${encodeURIComponent(tailAt)}`, { cookie: ownerCookie });
check('after فقط پیام تازه', 1, after.data?.messages?.length);
check('after = پیام 121', 'پیام 121', after.data?.messages?.[0]?.body);

console.log('=== دسترسی ===');
const noAuth = await api(`/api/projects/${projectId}/messages`);
check('بدون نشست → 401', 401, noAuth.status);
const outsider = await api(`/api/projects/${projectId}/messages`, { cookie: outsiderCookie });
check('غیرعضو → 404', 404, outsider.status);
const readNoAuth = await api(`/api/projects/${projectId}/messages/read`, { method: 'POST' });
check('read بدون نشست → 401', 401, readNoAuth.status);
const readOutsider = await api(`/api/projects/${projectId}/messages/read`, { method: 'POST', cookie: outsiderCookie });
check('read غیرعضو → 404', 404, readOutsider.status);

console.log('=== rate-limit بوم (P2-1) ===');
const proj2 = await api('/api/projects', {
  method: 'POST',
  cookie: ownerCookie,
  body: { name: `پروژه rate ${Date.now()}`, description: 'تست سقف نوشتن' },
});
check('project2 created', '201', proj2.status);
const projectId2 = proj2.data?.project?.id;
let okWrites = 0;
for (let i = 0; i < 120; i += 1) {
  const r = await api(`/api/projects/${projectId2}/canvas`, {
    method: 'PUT',
    cookie: ownerCookie,
    body: { doc: { nodes: [], edges: [] } },
  });
  if (r.status === 200) okWrites += 1;
}
check('۱۲۰ PUT مجاز', '120/120', `${okWrites}/120`);
let limited = await api(`/api/projects/${projectId2}/canvas`, {
  method: 'PUT',
  cookie: ownerCookie,
  body: { doc: { nodes: [], edges: [] } },
});
// مقاومت در برابر عبور از مرز دقیقه: اگر پنجره ریست شد (429 نشد)، یک دور دیگر.
if (limited.status === 200) {
  for (let i = 0; i < 120; i += 1) {
    await api(`/api/projects/${projectId2}/canvas`, {
      method: 'PUT',
      cookie: ownerCookie,
      body: { doc: { nodes: [], edges: [] } },
    });
  }
  limited = await api(`/api/projects/${projectId2}/canvas`, {
    method: 'PUT',
    cookie: ownerCookie,
    body: { doc: { nodes: [], edges: [] } },
  });
}
check('PUT ۱۲۱ → 429', 429, limited.status);
check('code = rate_limited', 'rate_limited', limited.data?.error);
const afterLimit = await api(`/api/projects/${projectId2}/canvas`, { cookie: ownerCookie });
check('GET بعد از سقف → 200', 200, afterLimit.status);

console.log(`\nنتیجه: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
