/**
 * ممیزی گام ۵ — API بوم ایده‌ها (مهاجرت 004، GET/PUT، سقف‌ها، دسترسی).
 * idempotent: روی دیتابیس تازه یا بعد از سایر تست‌ها اجرا می‌شود.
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
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, cookie: cookieFrom(res) };
}

async function main() {
  console.log('=== سلامت و مهاجرت ===');
  const health = await api('/api/health');
  check('health step', '4', health.data?.step);

  const db = await api('/api/health/db');
  check('migrationsApplied 4', '4', db.data?.migrationsApplied);

  console.log('=== راه‌اندازی (idempotent) ===');
  let owner = await api('/api/auth/setup', {
    method: 'POST',
    body: { name: 'مالک ۵', email: 'owner@test.local', password: 'owner-pass-123' },
  });
  if (owner.status === 403) {
    owner = await api('/api/auth/login', { method: 'POST', body: { email: 'owner@test.local', password: 'owner-pass-123' } });
  }
  check('owner session', 'ok', owner.data?.ok && 'ok');
  const ownerCookie = owner.cookie;

  const invite = await api('/api/admin/invites', { method: 'POST', body: { email: 'member@test.local' }, cookie: ownerCookie });
  let memberCookie = '';
  if (invite.status === 200 && invite.data?.url) {
    const token = invite.data.url.split('/').pop();
    let reg = await api('/api/auth/register', {
      method: 'POST',
      body: { token, name: 'عضو ۵', email: 'member@test.local', password: 'member-pass-123' },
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

  const invite2 = await api('/api/admin/invites', { method: 'POST', body: { email: 'outsider@test.local' }, cookie: ownerCookie });
  let outsiderCookie = '';
  if (invite2.status === 200 && invite2.data?.url) {
    const token2 = invite2.data.url.split('/').pop();
    let reg2 = await api('/api/auth/register', {
      method: 'POST',
      body: { token: token2, name: 'بیرونی ۵', email: 'outsider@test.local', password: 'outsider-pass-12' },
    });
    if (reg2.status !== 200) {
      reg2 = await api('/api/auth/login', { method: 'POST', body: { email: 'outsider@test.local', password: 'outsider-pass-12' } });
    }
    outsiderCookie = reg2.cookie;
  } else {
    const login2 = await api('/api/auth/login', { method: 'POST', body: { email: 'outsider@test.local', password: 'outsider-pass-12' } });
    outsiderCookie = login2.cookie;
  }
  check('outsider session', 'ok', outsiderCookie !== '' ? 'ok' : 'no');

  const memberState = await api('/api/users/me', { cookie: memberCookie });
  const memberId = memberState.data?.user?.id;

  const proj = await api('/api/projects', {
    method: 'POST',
    cookie: ownerCookie,
    body: { name: `پروژه بوم ${Date.now()}`, description: 'تست گام ۵' },
  });
  const projectId = proj.data?.project?.id;
  check('project created', '201', proj.status);

  const addm = await api(`/api/projects/${projectId}/members`, {
    method: 'POST',
    cookie: ownerCookie,
    body: { userId: memberId, role: 'member' },
  });
  check('member added', '201', addm.status);

  console.log('=== GET اولیه (سند خالی) ===');
  const first = await api(`/api/projects/${projectId}/canvas`, { cookie: ownerCookie });
  check('get 200', '200', first.status);
  check('empty nodes', '0', first.data?.canvas?.doc?.nodes?.length);
  check('empty edges', '0', first.data?.canvas?.doc?.edges?.length);
  check('updatedAt null', 'null', String(first.data?.canvas?.updatedAt));

  console.log('=== PUT سند معتبر + بازخوانی ===');
  const doc = {
    nodes: [
      { id: 'n1', type: 'idea', position: { x: 100, y: 80 }, data: { title: 'ایده اول', body: 'توضیح کوتاه', color: '#8B2CFF' } },
      { id: 'n2', type: 'idea', position: { x: 420, y: 220 }, data: { title: 'ایده دوم', body: '', color: '' } },
    ],
    edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
  };
  const put = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: ownerCookie, body: { doc } });
  check('put 200', '200', put.status);
  check('put updatedAt set', 'true', Boolean(put.data?.canvas?.updatedAt));
  const reread = await api(`/api/projects/${projectId}/canvas`, { cookie: ownerCookie });
  check('reread nodes', '2', reread.data?.canvas?.doc?.nodes?.length);
  check('reread title', 'ایده اول', reread.data?.canvas?.doc?.nodes?.[0]?.data?.title);
  check('reread edge', 'e1', reread.data?.canvas?.doc?.edges?.[0]?.id);

  console.log('=== PUT توسط عضو عادی ===');
  const putMember = await api(`/api/projects/${projectId}/canvas`, {
    method: 'PUT',
    cookie: memberCookie,
    body: { doc: { nodes: [...doc.nodes, { id: 'n3', type: 'idea', position: { x: 0, y: 0 }, data: { title: 'سوم', body: '', color: '' } }], edges: doc.edges } },
  });
  check('member put 200', '200', putMember.status);

  console.log('=== رد اعتبارسنجی ===');
  const manyNodes = Array.from({ length: 501 }, (_, i) => ({
    id: `x${i}`, type: 'idea', position: { x: i, y: i }, data: { title: 't', body: '', color: '' },
  }));
  const tooMany = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: ownerCookie, body: { doc: { nodes: manyNodes, edges: [] } } });
  check('501 nodes → 400', '400', tooMany.status);

  const badPos = await api(`/api/projects/${projectId}/canvas`, {
    method: 'PUT',
    cookie: ownerCookie,
    body: { doc: { nodes: [{ id: 'b1', type: 'idea', position: { x: 'abc', y: 0 }, data: { title: '', body: '', color: '' } }], edges: [] } },
  });
  check('bad position → 400', '400', badPos.status);

  const huge = await api(`/api/projects/${projectId}/canvas`, {
    method: 'PUT',
    cookie: ownerCookie,
    body: JSON.stringify({ doc: { nodes: [{ id: 'h1', type: 'idea', position: { x: 0, y: 0 }, data: { title: 'x', body: 'a'.repeat(600000), color: '' } }], edges: [] } }),
  });
  check('oversize → 413', '413', huge.status);

  const malformed = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: ownerCookie, body: '{not json' });
  check('malformed → 400', '400', malformed.status);

  console.log('=== دسترسی غیرعضو ===');
  const outsiderGet = await api(`/api/projects/${projectId}/canvas`, { cookie: outsiderCookie });
  check('outsider GET → 404', '404', outsiderGet.status);
  const outsiderPut = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: outsiderCookie, body: { doc } });
  check('outsider PUT → 404', '404', outsiderPut.status);
  const noSession = await api(`/api/projects/${projectId}/canvas`, { cookie: '' });
  check('no session → 401', '401', noSession.status);
  const noOrigin = await api(`/api/projects/${projectId}/canvas`, { method: 'PUT', cookie: ownerCookie, origin: null, body: { doc } });
  check('PUT no Origin → 403', '403', noOrigin.status);

  console.log('=== دست‌نخورده‌بودن داده پس از ردشدن‌ها ===');
  const final = await api(`/api/projects/${projectId}/canvas`, { cookie: ownerCookie });
  check('final nodes 3', '3', final.data?.canvas?.doc?.nodes?.length);

  console.log('');
  console.log(`RESULT: PASS=${pass} FAIL=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('SCRIPT ERROR:', err);
  process.exit(2);
});
