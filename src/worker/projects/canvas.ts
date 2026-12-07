/**
 * بوم ایده‌ها (گام ۵) — ذخیره‌سازی سند JSON هر پروژه در جدول canvases.
 * گام ۶: نوشتن از داخل ProjectRoom می‌رود (ترتیب‌دهی + پخش زنده)؛ قرارداد
 * بیرونی GET/PUT و اعتبارسنجی Zod دقیقاً همان‌اند.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import { getCanvasRow } from '../db/access';
import { apiError, requireAuth } from '../auth/middleware';
import { projectContext } from './guard';

export const canvasRoutes = new Hono<AppEnv>();
canvasRoutes.use('*', requireAuth);

/** سقف سند خام: ۵۱۲KB — نصف سقف ردیف D1 (۲MB) برای حاشیه امن. */
const MAX_CANVAS_BYTES = 512 * 1024;
const MAX_NODES = 500;
const MAX_EDGES = 1000;

const EMPTY_DOC = { nodes: [], edges: [] } as const;

const nodeSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.string().min(1).max(50),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }),
  data: z.object({
    title: z.string().max(200),
    body: z.string().max(5000),
    color: z.string().max(20),
    // گام ۷ — تگ‌های پروژه روی کارت؛ سند قدیمی بدون فیلد ← [] (سازگاری عقب‌رو).
    tags: z.array(z.string().min(1).max(100)).max(5).optional().default([]),
  }),
});

const edgeSchema = z.object({
  id: z.string().min(1).max(100),
  source: z.string().min(1).max(100),
  target: z.string().min(1).max(100),
  sourceHandle: z.string().max(100).nullable().optional(),
  targetHandle: z.string().max(100).nullable().optional(),
});

const docSchema = z.object({
  nodes: z.array(nodeSchema).max(MAX_NODES),
  edges: z.array(edgeSchema).max(MAX_EDGES),
});

const putSchema = z.object({ doc: docSchema });

function canvasDto(doc: unknown, updatedAt: string | null, updatedBy: string | null) {
  return { ok: true, canvas: { doc, updatedAt, updatedBy } };
}

canvasRoutes.get('/:id/canvas', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const row = await getCanvasRow(c.env.DB, ctx.project.id);
  if (!row) return c.json(canvasDto(EMPTY_DOC, null, null));
  let doc: unknown = EMPTY_DOC;
  try {
    const parsed: unknown = JSON.parse(row.doc);
    const validated = docSchema.safeParse(parsed);
    if (validated.success) doc = validated.data;
  } catch {
    /* سند خراب ← سند خالی برگردانده می‌شود */
  }
  return c.json(canvasDto(doc, row.updated_at, row.updated_by));
});

canvasRoutes.put('/:id/canvas', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const raw = await c.req.text();
  if (raw.length > MAX_CANVAS_BYTES) return apiError(c, 413, 'canvas_too_large');
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = putSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const user = c.get('user');
  // مسیر نوشتن گام ۶: DO ترتیبی upsert می‌کند و رویداد را می‌پخشاند.
  const stub = c.env.PROJECT_ROOM.get(c.env.PROJECT_ROOM.idFromName(ctx.project.id));
  let doRes: Response;
  try {
    doRes = await stub.fetch(
      new Request('https://project-room/canvas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doc: parsed.data.doc,
          projectId: ctx.project.id,
          userId: user.id,
          userName: user.name,
        }),
      }),
    );
  } catch {
    return apiError(c, 500, 'internal');
  }
  if (doRes.status === 413) return apiError(c, 413, 'canvas_too_large');
  if (doRes.status === 429) {
    const retryAfter = String(Math.max(1, Math.ceil((60000 - (Date.now() % 60000)) / 1000)));
    return Response.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': retryAfter } },
    );
  }
  if (!doRes.ok) return apiError(c, 500, 'internal');
  const data = (await doRes.json()) as { ok: true; canvas: { doc: unknown; updatedAt: string; updatedBy: string } };
  return c.json(data);
});
