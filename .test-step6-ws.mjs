/**
 * ممیزی گام ۶ — همگام‌سازی زندهٔ بوم روی ProjectRoom.
 * idempotent: بعد از .test-step4.sh و .test-step5-canvas.mjs اجرا می‌شود.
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

function smallDoc(tag) {
  return {
    nodes: [
      { id: `n_${tag}_1`, type: 'idea', position: { x: 10, y: 20 }, data: { title: `کارت ${tag}`, body: 'متن', color: '#8B2CFF' } },
      { id: `n_${tag}_2`, type: 'idea', position: { x: 300, y: 200 }, data: { title: '', body: '', color: '' } },
    ],
    edges: [{ id: `e_${tag}`, source: `n_${tag}_1`, target: `n_${tag}_2` }],
  };
}

async function main() {
  console.log('=== سلامت ===');
  const health = await api('/api/health');
  check('health realtime ws', 'ws', health.data?.realtime);

  console.log('=== راه‌اندازی (idempotent) ===');
  let owner = await api('/api/auth/setup', {
    method: 'POST',
    body: { name: 'مالک ۶', email: 'owner@test.local', password: 'owner-pass-123' },
  });
  if (owner.status === 403 && owner.data?.error === 'setup_closed') {
    owner = await api('/api/auth/login', { method: 'POST', body: { email: 'owner@test.local', password: 'owner-pass-123' } });
  }
  check('owner session', 'ok', owner.data?.ok && 'ok');
  const ownerCookie = owner.cookie;

  let invite = await api('/api/admin/invites', { method: 'POST', body: { email: 'member@test.local' }, cookie: ownerCookie });
  let memberCookie = '';
  if (invite.status === 200 && invite.data?.url) {
    const token = invite.data.url.split('/').pop();
    let reg = await api('/api/auth/register', {
      method: 'POST',
      body: { token, name: 'عضو ۶', email: 'member@test.local', password: 'member-pass-123' },
    });
    if (reg.status !== 200) {
      reg = await api('/api/auth/login', { method: 'POST', body: { email: 'member@test.local', password: 'member-pass-123' } });
    }
    memberCookie = reg.cookie;
  } else {
    const login = await api('/api/auth/login', { method: 'POST', body: { email: 'member@test.local', password: 'member-pass-123' } });
    memberCookie = login.cookie;
  }
  check('member session', 'ok', memberCookie !== '' ? 'ok' : 'no');

  const memberState = await api('/api/users/me', { cookie: memberCookie });
  const memberId = memberState.data?.user?.id;
  check('member id', 'true', Boolean(memberId));

  const proj = await api('/api/projects', {
    method: 'POST',
    cookie: ownerCookie,
    body: { name: `پروژه گام ۶ ${Date.now()}`, description: 'تست همگام‌سازی بوم' },
  });
  check('project created', '201', proj.status);
  const projectId = proj.data?.project?.id;

  const addm = await api(`/api/projects/${projectId}/members`, {
    method: 'POST',
    cookie: ownerCookie,
    body: { userId: memberId, role: 'member' },
  });
  check('member added', '201', addm.status);

  console.log('=== دو کلاینت WS ===');
  const A = await connectWs(`/api/projects/${projectId}/ws`, { cookie: ownerCookie });
  check('A opened', 'true', A.opened);
  const B = await connectWs(`/api/projects/${projectId}/ws`, { cookie: memberCookie });
  check('B opened', 'true', B.opened);
  const helloB = await waitFor(() => B.events.some((e) => e.type === 'hello'));
  check('B hello', 'true', helloB);
  const presenceA = await waitFor(() =>
    A.events.some((e) => e.type === 'presence' && Array.isArray(e.users) && e.users.some((u) => u.userId === memberId)),
  );
  check('A sees B in presence', 'true', presenceA);

  console.log('=== PUT کوچک ← رویداد canvas_updated با سند کامل ===');
  const doc1 = smallDoc('s6a');
  const put1 = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: ownerCookie, body: { doc: doc1 } });
  check('put1 200', '200', put1.status);
  check('put1 updatedAt string', 'true', typeof put1.data?.canvas?.updatedAt === 'string');
  const gotB = await waitFor(() =>
    B.events.some((e) => e.type === 'canvas_updated' && e.canvas?.doc?.nodes?.[0]?.id === 'n_s6a_1'),
  );
  check('B received canvas_updated with doc', 'true', gotB);
  const gotAEcho = await waitFor(() => A.events.some((e) => e.type === 'canvas_updated'));
  check('A received broadcast (client must ignore own by ts)', 'true', gotAEcho);

  console.log('=== PUT دوم ← updatedAt افزایش سخت‌گیرانه ===');
  const doc2 = smallDoc('s6b');
  const put2 = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: ownerCookie, body: { doc: doc2 } });
  check('put2 200', '200', put2.status);
  check(
    'updatedAt strictly increasing',
    'true',
    String(put2.data?.canvas?.updatedAt) > String(put1.data?.canvas?.updatedAt),
  );
  const gotB2 = await waitFor(() =>
    B.events.some((e) => e.type === 'canvas_updated' && e.canvas?.doc?.nodes?.[0]?.id === 'n_s6b_1'),
  );
  check('B received second canvas_updated', 'true', gotB2);

  console.log('=== سند بزرگ (>۲۵۶KB) ← پینگ canvas_changed بدون doc ===');
  const bigDoc = {
    nodes: Array.from({ length: 60 }, (_, i) => ({
      id: `big_${i}`,
      type: 'idea',
      position: { x: i * 10, y: i * 10 },
      data: { title: `کارت ${i}`, body: 'ب'.repeat(4500), color: '' },
    })),
    edges: [],
  };
  const bigRaw = JSON.stringify({ doc: bigDoc });
  check('big doc > 256KB', 'true', bigRaw.length > 256 * 1024);
  const putBig = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: ownerCookie, body: { doc: bigDoc } });
  check('putBig 200', '200', putBig.status);
  const gotPing = await waitFor(() =>
    B.events.some((e) => e.type === 'canvas_changed' && typeof e.updatedAt === 'string' && e.canvas === undefined),
  );
  check('B received canvas_changed ping (no doc)', 'true', gotPing);

  console.log('=== GET بعد از پینگ همان سند بزرگ را می‌بیند ===');
  const readBack = await api(`/api/projects/${projectId}/canvas`, { cookie: ownerCookie });
  check('get nodes 60', '60', readBack.data?.canvas?.doc?.nodes?.length);

  console.log('=== غیرعضو و نشست ===');
  const noSession = await api(`/api/projects/${projectId}/canvas`, { cookie: '' });
  check('no session 401', '401', noSession.status);
  const noOrigin = await api(`/api/projects/${projectId}/canvas`, {
    method: 'PUT', cookie: ownerCookie, origin: null, body: { doc: doc1 },
  });
  check('no Origin 403', '403', noOrigin.status);

  A.ws.close();
  B.ws.close();
  console.log('');
  console.log(`RESULT: PASS=${pass} FAIL=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('SCRIPT ERROR:', err);
  process.exit(2);
});
