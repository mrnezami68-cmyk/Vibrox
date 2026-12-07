/**
 * چت پروژه و فازها (گام ۴، پولینگ). سوابق ماندگارند؛ حذف نرم پیام فقط مالک
 * پروژه یا مدیر سایت. در زیرگام ۴.۱ همین مسیر با WebSocket زنده می‌شود.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import {
  countUnreadProjectMessages,
  createMessageRow,
  getMessageRow,
  getPhaseRow,
  listMessages,
  markProjectMessagesRead,
  softDeleteMessage,
} from '../db/access';
import { apiError, requireAuth } from '../auth/middleware';
import { messageDto, projectContext } from './guard';
import { encodeMeta, type RoomEvent, type RoomUser } from './room';

export const messagesRoutes = new Hono<AppEnv>();
messagesRoutes.use('*', requireAuth);

/**
 * پخش رویداد به اتاق پروژه — best-effort: شکست آن هرگز پاسخ HTTP را خراب
 * نمی‌کند و چت از مسیر پولینگ به کارش ادامه می‌دهد.
 */
async function notifyRoom(env: AppEnv['Bindings'], projectId: string, event: RoomEvent): Promise<void> {
  try {
    const stub = env.PROJECT_ROOM.get(env.PROJECT_ROOM.idFromName(projectId));
    await stub.fetch(
      new Request('https://project-room/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
      }),
    );
  } catch {
    /* فقط لاگ سکوت — بهترین تلاش */
  }
}

const createSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  phaseId: z.string().uuid().nullable().optional(),
});

messagesRoutes.get('/:id/messages', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const phaseIdParam = c.req.query('phaseId');
  let phaseId: string | null = null;
  if (phaseIdParam) {
    const phase = await getPhaseRow(c.env.DB, phaseIdParam);
    if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
    phaseId = phase.id;
  }
  const after = c.req.query('after') || null;
  const before = c.req.query('before') || null;
  // گام ۷: پیش‌فرض جدیدترین ۵۰ صفحه (پولینگ after همان ۲۰۰ قبلی).
  const defaultLimit = after ? 200 : 50;
  const limitRaw = Number.parseInt(c.req.query('limit') ?? String(defaultLimit), 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : defaultLimit;
  const rows = await listMessages(c.env.DB, ctx.project.id, phaseId, after, before, limit);
  const user = c.get('user');
  const unread =
    phaseId === null ? await countUnreadProjectMessages(c.env.DB, ctx.project.id, user.id) : undefined;
  return c.json({ ok: true, messages: rows.map(messageDto), ...(unread !== undefined ? { unread } : {}) });
});

/** گام ۷ — ثبت مطالعهٔ چت پروژه (نشان خوانده‌نشده). */
messagesRoutes.post('/:id/messages/read', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  const now = new Date().toISOString();
  await markProjectMessagesRead(c.env.DB, ctx.project.id, user.id, now);
  return c.json({ ok: true, lastReadAt: now });
});

/** زیرگام ۴.۱ — ارتقای WebSocket چت پروژه (دریافت‌محور؛ نوشتن از REST). */
messagesRoutes.get('/:id/ws', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  // csrfGuard فقط متدهای تغییردهنده را پوشش می‌دهد؛ handshake روی GET است،
  // پس Origin باید اینجا صریح و اجباری بررسی شود.
  const origin = c.req.header('Origin');
  if (!origin) return apiError(c, 403, 'csrf');
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return apiError(c, 403, 'csrf');
  }
  if (originHost !== new URL(c.req.url).host) return apiError(c, 403, 'csrf');
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return apiError(c, 400, 'validation');
  const user = c.get('user');
  const meta: RoomUser = {
    userId: user.id,
    name: user.name,
    hasAvatar: user.avatar !== null && user.avatar !== undefined,
    avatarUpdatedAt: user.avatar_updated_at,
  };
  const stub = c.env.PROJECT_ROOM.get(c.env.PROJECT_ROOM.idFromName(ctx.project.id));
  const headers = new Headers(c.req.raw.headers);
  headers.set('X-Sc-User', encodeMeta(meta));
  return stub.fetch(new Request(c.req.raw.url, { method: 'GET', headers }));
});

messagesRoutes.post('/:id/messages', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  let phaseId: string | null = null;
  if (parsed.data.phaseId) {
    const phase = await getPhaseRow(c.env.DB, parsed.data.phaseId);
    if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
    phaseId = phase.id;
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await createMessageRow(c.env.DB, {
    id,
    project_id: ctx.project.id,
    phase_id: phaseId,
    user_id: user.id,
    body: parsed.data.body,
    created_at: now,
  });
  const fresh = await getMessageRow(c.env.DB, id);
  const message = fresh ? messageDto(fresh) : null;
  if (message) await notifyRoom(c.env, ctx.project.id, { type: 'message_created', message });
  return c.json({ ok: true, message }, 201);
});

messagesRoutes.delete('/:id/messages/:mid', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const message = await getMessageRow(c.env.DB, c.req.param('mid') ?? '');
  if (!message || message.project_id !== ctx.project.id || message.deleted_at) {
    return apiError(c, 404, 'not_found');
  }
  await softDeleteMessage(c.env.DB, message.id, new Date().toISOString());
  await notifyRoom(c.env, ctx.project.id, {
    type: 'message_deleted',
    messageId: message.id,
    phaseId: message.phase_id,
  });
  return c.json({ ok: true });
});
