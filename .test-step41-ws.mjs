/**
 * ممیزی زیرگام ۴.۱ — چت زنده WebSocket روی ProjectRoom.
 * idempotent: روی دیتابیس تازه یا بعد از .test-step4.sh اجرا می‌شود.
 * نیاز: wrangler dev روی 127.0.0.1:8787
 */
import WebSocket from 'ws';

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

function waitFor(predicate, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (predicate()) { clearInterval(timer); resolve(true); }
      else if (Date.now() - started > timeoutMs) { clearInterval(timer); resolve(false); }
    }, 25);
  });
}

/** اتصال WS؛ در شکست دستی، status کد HTTP handshake را برمی‌گرداند. */
function connectWs(path, { cookie, origin = ORIGIN } = {}) {
  return new Promise((resolve) => {
    const url = `ws://127.0.0.1:8787${path}`;
    const headers = {};
    if (origin !== null) headers.Origin = origin;
    if (cookie) headers.Cookie = cookie;
    const ws = new WebSocket(url, { headers });
    const events = [];
    const state = { ws, events, opened: false, status: null };
    ws.on('open', () => { state.opened = true; resolve(state); });
    ws.on('message', (raw) => {
      try { events.push(JSON.parse(String(raw))); } catch { /* نادیده */ }
    });
    ws.on('unexpected-response', (_req, res) => { state.status = res.statusCode; resolve(state); });
    ws.on('error', () => { if (!state.opened && state.status === null) { state.status = -1; resolve(state); } });
    setTimeout(() => { if (!state.opened && state.status === null) { state.status = -2; resolve(state); } }, 5000);
  });
}

async function main() {
  console.log('=== سلامت (realtime) ===');
  const health = await api('/api/health');
  check('health realtime ws', 'ws', health.data?.realtime);
  check('health step', '4', health.data?.step);

  console.log('=== راه‌اندازی (idempotent) ===');
  let owner = await api('/api/auth/setup', {
    method: 'POST',
    body: { name: 'مالک ۴.۱', email: 'owner@test.local', password: 'owner-pass-123' },
  });
  if (owner.status === 403 && owner.data?.error === 'setup_closed') {
    owner = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'owner@test.local', password: 'owner-pass-123' },
    });
  }
  check('owner session', 'ok', owner.data?.ok && 'ok');
  const ownerCookie = owner.cookie;

  let invite = await api('/api/admin/invites', { method: 'POST', body: { email: 'member@test.local' }, cookie: ownerCookie });
  if (invite.status === 200 && invite.data?.url) {
    const token = invite.data.url.split('/').pop();
    let reg = await api('/api/auth/register', {
      method: 'POST',
      body: { token, name: 'عضو ۴.۱', email: 'member@test.local', password: 'member-pass-123' },
    });
    if (reg.status !== 200) {
      reg = await api('/api/auth/login', { method: 'POST', body: { email: 'member@test.local', password: 'member-pass-123' } });
    }
    var memberCookie = reg.cookie;
    check('member session', 'ok', reg.data?.ok && 'ok');
  } else {
    const login = await api('/api/auth/login', { method: 'POST', body: { email: 'member@test.local', password: 'member-pass-123' } });
    var memberCookie = login.cookie;
    check('member session (login)', 'ok', login.data?.ok && 'ok');
  }
  const memberState = await api('/api/users/me', { cookie: memberCookie });
  const memberId = memberState.data?.user?.id;
  check('member id', 'true', Boolean(memberId));

  // غیرعضو برای تست 404
  let invite2 = await api('/api/admin/invites', { method: 'POST', body: { email: 'outsider@test.local' }, cookie: ownerCookie });
  let outsiderCookie = '';
  if (invite2.status === 200 && invite2.data?.url) {
    const token2 = invite2.data.url.split('/').pop();
    let reg2 = await api('/api/auth/register', {
      method: 'POST',
      body: { token: token2, name: 'بیرونی', email: 'outsider@test.local', password: 'outsider-pass-12' },
    });
    if (reg2.status !== 200) {
      reg2 = await api('/api/auth/login', { method: 'POST', body: { email: 'outsider@test.local', password: 'outsider-pass-12' } });
    }
    outsiderCookie = reg2.cookie;
  } else {
    const login2 = await api('/api/auth/login', { method: 'POST', body: { email: 'outsider@test.local', password: 'outsider-pass-12' } });
    outsiderCookie = login2.cookie;
  }
  check('outsider session', 'true', Boolean(outsiderCookie));

  const proj = await api('/api/projects', {
    method: 'POST',
    cookie: ownerCookie,
    body: { name: `پروژه WS ${Date.now()}`, description: 'تست ۴.۱' },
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
    body: { title: 'فاز WS', goals: 'اهداف' },
  });
  const phaseId = phaseRes.data?.phase?.id;
  check('phase created', 'true', Boolean(phaseId));

  console.log('=== رد دسترسی handshake ===');
  const noAuth = await connectWs(`/api/projects/${projectId}/ws`, { cookie: '', origin: null });
  check('no session → 401', '401', noAuth.status);

  const noOrigin = await connectWs(`/api/projects/${projectId}/ws`, { cookie: ownerCookie, origin: null });
  check('no Origin → 403', '403', noOrigin.status);

  const badOrigin = await connectWs(`/api/projects/${projectId}/ws`, { cookie: ownerCookie, origin: 'http://evil.example' });
  check('bad Origin → 403', '403', badOrigin.status);

  const outsider = await connectWs(`/api/projects/${projectId}/ws`, { cookie: outsiderCookie });
  check('non-member → 404', '404', outsider.status);

  console.log('=== اتصال دو عضو و hello/presence ===');
  const c1 = await connectWs(`/api/projects/${projectId}/ws`, { cookie: ownerCookie });
  check('owner ws open', 'true', c1.opened);
  const c2 = await connectWs(`/api/projects/${projectId}/ws`, { cookie: memberCookie });
  check('member ws open', 'true', c2.opened);

  const hello1 = await waitFor(() => c1.events.some((e) => e.type === 'hello'));
  check('owner hello', 'true', hello1);
  const pres1 = await waitFor(() => c1.events.some((e) => e.type === 'presence' && e.users?.length >= 2));
  check('owner presence sees 2', 'true', pres1);
  const hello2 = await waitFor(() => c2.events.some((e) => e.type === 'hello' && e.users?.length >= 2));
  check('member hello sees 2', 'true', hello2);

  console.log('=== پخش پیام پروژه از REST به هر دو سوکت ===');
  const msg1 = await api(`/api/projects/${projectId}/messages`, {
    method: 'POST',
    cookie: memberCookie,
    body: { body: 'سلام از عضو' },
  });
  check('post message 201', '201', msg1.status);
  const got1a = await waitFor(() => c1.events.some((e) => e.type === 'message_created' && e.message?.id === msg1.data?.message?.id));
  const got1b = await waitFor(() => c2.events.some((e) => e.type === 'message_created' && e.message?.id === msg1.data?.message?.id));
  check('owner received', 'true', got1a);
  check('sender received (dedup client-side)', 'true', got1b);
  check('event phaseId null', 'null', String(c1.events.find((e) => e.type === 'message_created' && e.message?.id === msg1.data?.message?.id)?.message?.phaseId));

  console.log('=== پخش پیام فاز ===');
  const msg2 = await api(`/api/projects/${projectId}/messages`, {
    method: 'POST',
    cookie: ownerCookie,
    body: { body: 'پیام فاز WS', phaseId },
  });
  check('post phase message 201', '201', msg2.status);
  const got2 = await waitFor(() => c2.events.some((e) => e.type === 'message_created' && e.message?.id === msg2.data?.message?.id));
  check('member received phase msg', 'true', got2);
  const phaseEvt = c2.events.find((e) => e.type === 'message_created' && e.message?.id === msg2.data?.message?.id);
  check('event phaseId matches', phaseId, phaseEvt?.message?.phaseId);

  console.log('=== پخش حذف نرم ===');
  const del = await api(`/api/projects/${projectId}/messages/${msg1.data?.message?.id}`, {
    method: 'DELETE',
    cookie: ownerCookie,
  });
  check('delete 200', '200', del.status);
  const gotDel = await waitFor(() =>
    c1.events.some((e) => e.type === 'message_deleted' && e.messageId === msg1.data?.message?.id) &&
    c2.events.some((e) => e.type === 'message_deleted' && e.messageId === msg1.data?.message?.id),
  );
  check('both received delete', 'true', gotDel);

  console.log('=== حضور هنگام قطع ===');
  c2.ws.close();
  const presAfter = await waitFor(() =>
    c1.events.some((e) => e.type === 'presence' && Array.isArray(e.users) && !e.users.some((u) => u.userId === memberId)),
    8000,
  );
  check('presence drops leaver', 'true', presAfter);

  c1.ws.close();
  console.log('');
  console.log(`RESULT: PASS=${pass} FAIL=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('SCRIPT ERROR:', err);
  process.exit(2);
});
