/**
 * جستجوی متنی در پروژه (گام ۸) — LIKE کنترل‌شده بدون مهاجرت.
 * سقف ورودی ۴۰ بایت UTF-8 (زیر سقف رسمی ۵۰ بایت الگوی LIKE در D1)؛
 * escape صریح کاراکترهای `%`، `_` و `\` با ESCAPE '\'.
 * عضویت از projectContext: بدون نشست 401، غیرعضو 404.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { apiError, requireAuth } from '../auth/middleware';
import { projectContext } from './guard';

export const searchRoutes = new Hono<AppEnv>();
searchRoutes.use('*', requireAuth);

const MAX_Q_BYTES = 40;
const MAX_TOTAL = 30;
const MAX_PER_TYPE = 10;

export type SearchHitType = 'card' | 'message' | 'phase' | 'tag' | 'proposal' | 'file';

export interface SearchHit {
  type: SearchHitType;
  id: string;
  title: string;
  snippet: string;
  nodeId?: string;
  phaseId?: string | null;
  createdAt?: string;
  userName?: string;
}

/** کپ امن روی مرز کاراکتر تا حداکثر ۴۰ بایت UTF-8. */
function capUtf8(input: string, maxBytes: number): string {
  const enc = new TextEncoder();
  if (enc.encode(input).length <= maxBytes) return input;
  let out = '';
  let bytes = 0;
  for (const ch of input) {
    const b = enc.encode(ch).length;
    if (bytes + b > maxBytes) break;
    out += ch;
    bytes += b;
  }
  return out;
}

function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** حدود ~۸۰ کاراکتر حول اولین تطبیق (حالت‌های بدون تطبیق: ابتدای متن). */
function snippetAround(text: string, q: string): string {
  const lowerText = text.toLowerCase();
  const idx = lowerText.indexOf(q.toLowerCase());
  if (idx < 0) return text.length > 80 ? `${text.slice(0, 80)}…` : text;
  const start = Math.max(0, idx - 38);
  const end = Math.min(text.length, idx + q.length + 42);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

/** اولین رشتهٔ داخل snapshot که پرس‌وجو را دارد؛ در صورت شکست، خودِ snapshot. */
function snapshotSnippet(snapshot: string, q: string): string {
  try {
    const obj: unknown = JSON.parse(snapshot);
    const strings: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(obj);
    const hit = strings.find((s) => s.toLowerCase().includes(q.toLowerCase()));
    if (hit) return snippetAround(hit, q);
  } catch {
    /* snapshot خراب — از متن خام استفاده می‌شود */
  }
  return snippetAround(snapshot, q);
}

interface CanvasNode {
  id: string;
  data?: { title?: string; body?: string };
}

searchRoutes.get('/:id/search', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');

  const raw = (c.req.query('q') ?? '').trim();
  if (!raw) return apiError(c, 400, 'invalid_query');
  const q = capUtf8(raw, MAX_Q_BYTES);
  if (!q) return apiError(c, 400, 'invalid_query');
  const pattern = `%${escapeLike(q)}%`;
  const db = c.env.DB;
  const hits: SearchHit[] = [];

  // ۱) کارت‌های بوم — LIKE روی سند، سپس استخراج گره‌های منطبق
  try {
    const row = await db
      .prepare('SELECT doc FROM canvases WHERE project_id = ?')
      .bind(ctx.project.id)
      .first<{ doc: string }>();
    if (row) {
      const doc = JSON.parse(row.doc) as { nodes?: CanvasNode[] };
      for (const n of doc.nodes ?? []) {
        if (hits.filter((h) => h.type === 'card').length >= MAX_PER_TYPE) break;
        const title = n.data?.title ?? '';
        const body = n.data?.body ?? '';
        const inTitle = title.toLowerCase().includes(q.toLowerCase());
        const inBody = body.toLowerCase().includes(q.toLowerCase());
        if (!inTitle && !inBody) continue;
        hits.push({
          type: 'card',
          id: n.id,
          nodeId: n.id,
          title: title || '—',
          snippet: snippetAround(inTitle ? title : body, q),
        });
      }
    }
  } catch {
    /* سند خراب — نادیده */
  }

  // ۲) پیام‌های چت (حذف‌نشده)
  {
    const rows = await db
      .prepare(
        `SELECT m.id, m.body, m.created_at, u.name AS user_name
           FROM messages m JOIN users u ON u.id = m.user_id
          WHERE m.project_id = ? AND m.deleted_at IS NULL AND m.body LIKE ? ESCAPE '\\'
          ORDER BY m.created_at DESC LIMIT ?`,
      )
      .bind(ctx.project.id, pattern, MAX_PER_TYPE)
      .all<{ id: string; body: string; created_at: string; user_name: string }>();
    for (const r of rows.results) {
      hits.push({
        type: 'message',
        id: r.id,
        title: r.user_name,
        snippet: snippetAround(r.body, q),
        createdAt: r.created_at,
        userName: r.user_name,
      });
    }
  }

  // ۳) فازها (عنوان و اهداف)
  {
    const rows = await db
      .prepare(
        `SELECT id, title, goals FROM phases
          WHERE project_id = ? AND (title LIKE ? ESCAPE '\\' OR goals LIKE ? ESCAPE '\\')
          LIMIT ?`,
      )
      .bind(ctx.project.id, pattern, pattern, MAX_PER_TYPE)
      .all<{ id: string; title: string; goals: string }>();
    for (const r of rows.results) {
      const inTitle = r.title.toLowerCase().includes(q.toLowerCase());
      hits.push({
        type: 'phase',
        id: r.id,
        phaseId: r.id,
        title: r.title,
        snippet: snippetAround(inTitle ? r.title : r.goals, q),
      });
    }
  }

  // ۴) تگ‌ها
  {
    const rows = await db
      .prepare('SELECT id, name FROM tags WHERE project_id = ? AND name LIKE ? ESCAPE \'\\\' LIMIT ?')
      .bind(ctx.project.id, pattern, MAX_PER_TYPE)
      .all<{ id: string; name: string }>();
    for (const r of rows.results) {
      hits.push({ type: 'tag', id: r.id, title: r.name, snippet: r.name });
    }
  }

  // ۵) پروپوزال‌ها (snapshot)
  {
    const rows = await db
      .prepare(
        'SELECT id, phase_id, snapshot FROM phase_change_proposals WHERE project_id = ? AND snapshot LIKE ? ESCAPE \'\\\' LIMIT ?',
      )
      .bind(ctx.project.id, pattern, MAX_PER_TYPE)
      .all<{ id: string; phase_id: string | null; snapshot: string }>();
    for (const r of rows.results) {
      hits.push({
        type: 'proposal',
        id: r.id,
        phaseId: r.phase_id,
        title: '',
        snippet: snapshotSnippet(r.snapshot, q),
      });
    }
  }

  // ۶) نام فایل‌های فاز (محتوای BLOB جستجو نمی‌شود)
  {
    const rows = await db
      .prepare('SELECT id, phase_id, name FROM phase_files WHERE project_id = ? AND name LIKE ? ESCAPE \'\\\' LIMIT ?')
      .bind(ctx.project.id, pattern, MAX_PER_TYPE)
      .all<{ id: string; phase_id: string; name: string }>();
    for (const r of rows.results) {
      hits.push({ type: 'file', id: r.id, phaseId: r.phase_id, title: r.name, snippet: r.name });
    }
  }

  return c.json({ ok: true, query: q, hits: hits.slice(0, MAX_TOTAL) });
});
