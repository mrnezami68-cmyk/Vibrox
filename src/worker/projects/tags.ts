/**
 * تگ‌های پروژه و تگ‌زدن فازها (گام ۴).
 * ساخت تگ و تگ‌زدن برای همه اعضا؛ ویرایش/حذف تگ فقط مالک/مدیر سایت.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import {
  createTagRow,
  deleteTagCascade,
  getPhaseRow,
  getTagRow,
  listPhaseTags,
  listTags,
  setPhaseTags,
  updateTagRow,
} from '../db/access';
import { apiError, requireAuth } from '../auth/middleware';
import { projectContext, tagDto } from './guard';

export const tagsRoutes = new Hono<AppEnv>();
tagsRoutes.use('*', requireAuth);

const tagCreateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  color: z.string().max(20).nullable().optional(),
});
const tagUpdateSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  color: z.string().max(20).nullable().optional(),
});

function isUniqueError(error: unknown): boolean {
  return String(error).includes('UNIQUE');
}

tagsRoutes.get('/:id/tags', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const tags = await listTags(c.env.DB, ctx.project.id);
  return c.json({ ok: true, tags: tags.map(tagDto) });
});

tagsRoutes.post('/:id/tags', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = tagCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const tag = {
    id: crypto.randomUUID(),
    project_id: ctx.project.id,
    name: parsed.data.name,
    color: parsed.data.color ?? null,
    created_at: new Date().toISOString(),
  };
  try {
    await createTagRow(c.env.DB, tag);
  } catch (error) {
    if (isUniqueError(error)) return apiError(c, 409, 'tag_exists');
    throw error;
  }
  const fresh = await getTagRow(c.env.DB, tag.id);
  return c.json({ ok: true, tag: fresh ? tagDto(fresh) : tag }, 201);
});

tagsRoutes.put('/:id/tags/:tagId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const tagId = c.req.param('tagId') ?? '';
  const existing = await getTagRow(c.env.DB, tagId);
  if (!existing || existing.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = tagUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  try {
    await updateTagRow(c.env.DB, tagId, parsed.data.name ?? existing.name, parsed.data.color !== undefined ? parsed.data.color : existing.color);
  } catch (error) {
    if (isUniqueError(error)) return apiError(c, 409, 'tag_exists');
    throw error;
  }
  const fresh = await getTagRow(c.env.DB, tagId);
  return c.json({ ok: true, tag: fresh ? tagDto(fresh) : null });
});

tagsRoutes.delete('/:id/tags/:tagId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const tagId = c.req.param('tagId') ?? '';
  const existing = await getTagRow(c.env.DB, tagId);
  if (!existing || existing.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  await deleteTagCascade(c.env.DB, tagId);
  return c.json({ ok: true });
});

const assignSchema = z.object({ tagId: z.string().uuid() });

async function currentTagIds(db: AppEnv['Bindings']['DB'], projectId: string, phaseId: string): Promise<string[]> {
  const rows = await listPhaseTags(db, projectId);
  return rows.filter((r) => r.phase_id === phaseId).map((r) => r.tag_id);
}

tagsRoutes.post('/:id/phases/:phaseId/tags', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const tag = await getTagRow(c.env.DB, parsed.data.tagId);
  if (!tag || tag.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  const current = await currentTagIds(c.env.DB, ctx.project.id, phase.id);
  if (!current.includes(tag.id)) await setPhaseTags(c.env.DB, phase.id, [...current, tag.id]);
  return c.json({ ok: true, tagIds: [...new Set([...current, tag.id])] });
});

tagsRoutes.delete('/:id/phases/:phaseId/tags/:tagId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  const tagId = c.req.param('tagId') ?? '';
  const current = await currentTagIds(c.env.DB, ctx.project.id, phase.id);
  await setPhaseTags(c.env.DB, phase.id, current.filter((id) => id !== tagId));
  return c.json({ ok: true, tagIds: current.filter((id) => id !== tagId) });
});
