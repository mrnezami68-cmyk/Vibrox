/**
 * چت پروژه و فازها (گام ۴، پولینگ). سوابق ماندگارند؛ حذف نرم پیام فقط مالک
 * پروژه یا مدیر سایت. در زیرگام ۴.۱ همین مسیر با WebSocket زنده می‌شود.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import { createMessageRow, getMessageRow, getPhaseRow, listMessages, softDeleteMessage } from '../db/access';
import { apiError, requireAuth } from '../auth/middleware';
import { messageDto, projectContext } from './guard';

export const messagesRoutes = new Hono<AppEnv>();
messagesRoutes.use('*', requireAuth);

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
  const limitRaw = Number.parseInt(c.req.query('limit') ?? '200', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 200;
  const rows = await listMessages(c.env.DB, ctx.project.id, phaseId, after, limit);
  return c.json({ ok: true, messages: rows.map(messageDto) });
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
  return c.json({ ok: true, message: fresh ? messageDto(fresh) : null }, 201);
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
  return c.json({ ok: true });
});
