/**
 * روت‌های پروژه گام ۴: ساخت/لیست (داشبورد)/جزئیات، شناسنامه، بایگانی، اعضا و خروجی MD شناسنامه.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import type { ProjectRow } from '../db/access';
import {
  addMember,
  countOwners,
  createProjectWithOwner,
  getMembership,
  getProjectRow,
  getUserById,
  listMembers,
  listMemberSummaries,
  listPhases,
  listProjectsForDashboard,
  removeMember,
  setProjectArchived,
  updateMemberRole,
  updateProjectFields,
  type ProjectFields,
} from '../db/access';
import { apiError, requireAuth } from '../auth/middleware';
import { dashboardDto, memberDto, projectContext, projectDto } from './guard';
import { buildPhaseMarkdown } from './files';

export const projectsRoutes = new Hono<AppEnv>();
projectsRoutes.use('*', requireAuth);

const text5000 = z.string().max(5000).optional();
const amountSchema = z.number().min(0).max(1e15).nullable().optional();

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  goals: text5000,
  need: text5000,
  advantage: text5000,
  market: text5000,
  challenges: text5000,
  risks: text5000,
  deadlineAt: z.string().max(40).nullable().optional(),
  costEstimateAmount: amountSchema,
  costCurrency: z.string().max(30).optional(),
  costNote: z.string().max(1000).optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  goals: text5000,
  need: text5000,
  advantage: text5000,
  market: text5000,
  challenges: text5000,
  risks: text5000,
  deadlineAt: z.string().max(40).nullable().optional(),
  costEstimateAmount: amountSchema,
  costCurrency: z.string().max(30).optional(),
  costNote: z.string().max(1000).optional(),
  valuationAmount: amountSchema,
  valuationCurrency: z.string().max(30).optional(),
  valuationNote: z.string().max(1000).optional(),
});

function normalizeDeadline(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function toProjectFields(data: z.infer<typeof updateSchema>): ProjectFields {
  const fields: ProjectFields = {};
  if (data.name !== undefined) fields.name = data.name;
  if (data.description !== undefined) fields.description = data.description;
  if (data.goals !== undefined) fields.goals = data.goals;
  if (data.need !== undefined) fields.need = data.need;
  if (data.advantage !== undefined) fields.advantage = data.advantage;
  if (data.market !== undefined) fields.market = data.market;
  if (data.challenges !== undefined) fields.challenges = data.challenges;
  if (data.risks !== undefined) fields.risks = data.risks;
  const deadline = normalizeDeadline(data.deadlineAt);
  if (deadline !== undefined) fields.deadline_at = deadline;
  if (data.costEstimateAmount !== undefined) fields.cost_estimate_amount = data.costEstimateAmount;
  if (data.costCurrency !== undefined) fields.cost_currency = data.costCurrency;
  if (data.costNote !== undefined) fields.cost_note = data.costNote;
  if (data.valuationAmount !== undefined) fields.valuation_amount = data.valuationAmount;
  if (data.valuationCurrency !== undefined) fields.valuation_currency = data.valuationCurrency;
  if (data.valuationNote !== undefined) fields.valuation_note = data.valuationNote;
  return fields;
}

async function countsFor(db: AppEnv['Bindings']['DB'], projectId: string) {
  const phases = await listPhases(db, projectId);
  return { phasesTotal: phases.length, phasesDone: phases.filter((p) => p.status === 'done').length };
}

projectsRoutes.post('/', async (c) => {
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const user = c.get('user');
  const now = new Date().toISOString();
  const deadline = normalizeDeadline(parsed.data.deadlineAt);
  const project: ProjectRow = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    description: parsed.data.description ?? '',
    status: 'active',
    archived_at: null,
    created_by: user.id,
    created_at: now,
    updated_at: now,
    goals: parsed.data.goals ?? '',
    need: parsed.data.need ?? '',
    advantage: parsed.data.advantage ?? '',
    market: parsed.data.market ?? '',
    challenges: parsed.data.challenges ?? '',
    risks: parsed.data.risks ?? '',
    deadline_at: deadline ?? null,
    cost_estimate_amount: parsed.data.costEstimateAmount ?? null,
    cost_currency: parsed.data.costCurrency ?? '',
    cost_note: parsed.data.costNote ?? '',
    valuation_amount: null,
    valuation_currency: '',
    valuation_note: '',
    valuation_at: null,
  };
  await createProjectWithOwner(c.env.DB, project, user.id);
  return c.json({ ok: true, project: projectDto(project, 'owner', { phasesTotal: 0, phasesDone: 0 }) }, 201);
});

projectsRoutes.get('/', async (c) => {
  const user = c.get('user');
  const statusParam = c.req.query('status');
  const archived = statusParam === 'archived' ? true : statusParam === 'all' ? null : false;
  const q = c.req.query('q')?.trim() || null;
  const rows = await listProjectsForDashboard(c.env.DB, user.id, {
    isSiteAdmin: user.role === 'admin',
    archived,
    q,
  });
  const summaries = await listMemberSummaries(c.env.DB, rows.map((r) => r.id));
  const byProject = new Map<string, { userId: string; name: string; hasAvatar: boolean; avatarUpdatedAt: string | null }[]>();
  for (const s of summaries) {
    const list = byProject.get(s.project_id) ?? [];
    list.push({ userId: s.user_id, name: s.name, hasAvatar: s.has_avatar === 1, avatarUpdatedAt: s.avatar_updated_at });
    byProject.set(s.project_id, list);
  }
  return c.json({ ok: true, projects: rows.map((r) => dashboardDto(r, byProject.get(r.id) ?? [])) });
});

projectsRoutes.get('/:id', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const members = await listMembers(c.env.DB, ctx.project.id);
  const counts = await countsFor(c.env.DB, ctx.project.id);
  return c.json({ ok: true, project: projectDto(ctx.project, ctx.myRole, { ...counts, members }) });
});

projectsRoutes.put('/:id', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const now = new Date().toISOString();
  const fields = toProjectFields(parsed.data);
  // تاریخ ثبت ارزش‌گذاری = لحظه آخرین تغییر واقعی مبلغ (پاک‌کردن ← حذف تاریخ)
  if (fields.valuation_amount !== undefined && fields.valuation_amount !== ctx.project.valuation_amount) {
    fields.valuation_at = fields.valuation_amount === null ? null : now;
  }
  await updateProjectFields(c.env.DB, ctx.project.id, fields, now);
  const fresh = await getProjectRow(c.env.DB, ctx.project.id);
  if (!fresh) return apiError(c, 404, 'not_found');
  const members = await listMembers(c.env.DB, ctx.project.id);
  const counts = await countsFor(c.env.DB, ctx.project.id);
  return c.json({ ok: true, project: projectDto(fresh, ctx.myRole, { ...counts, members }) });
});

projectsRoutes.post('/:id/archive', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const now = new Date().toISOString();
  await setProjectArchived(c.env.DB, ctx.project.id, now, now);
  const fresh = await getProjectRow(c.env.DB, ctx.project.id);
  if (!fresh) return apiError(c, 404, 'not_found');
  return c.json({ ok: true, project: projectDto(fresh, ctx.myRole) });
});

projectsRoutes.post('/:id/unarchive', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const now = new Date().toISOString();
  await setProjectArchived(c.env.DB, ctx.project.id, null, now);
  const fresh = await getProjectRow(c.env.DB, ctx.project.id);
  if (!fresh) return apiError(c, 404, 'not_found');
  return c.json({ ok: true, project: projectDto(fresh, ctx.myRole) });
});

projectsRoutes.get('/:id/members', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const members = await listMembers(c.env.DB, ctx.project.id);
  return c.json({ ok: true, members: members.map(memberDto) });
});

const memberCreateSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(['owner', 'member']).default('member'),
});
const memberRoleSchema = z.object({ role: z.enum(['owner', 'member']) });

projectsRoutes.post('/:id/members', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = memberCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const target = await getUserById(c.env.DB, parsed.data.userId);
  if (!target) return apiError(c, 404, 'user_not_found');
  const existing = await getMembership(c.env.DB, ctx.project.id, target.id);
  if (existing) return apiError(c, 409, 'already_member');
  await addMember(c.env.DB, ctx.project.id, target.id, parsed.data.role, new Date().toISOString());
  const members = await listMembers(c.env.DB, ctx.project.id);
  return c.json({ ok: true, members: members.map(memberDto) }, 201);
});

projectsRoutes.put('/:id/members/:userId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const targetId = c.req.param('userId') ?? '';
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = memberRoleSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const membership = await getMembership(c.env.DB, ctx.project.id, targetId);
  if (!membership) return apiError(c, 404, 'user_not_found');
  if (membership.role === 'owner' && parsed.data.role === 'member' && (await countOwners(c.env.DB, ctx.project.id)) <= 1) {
    return apiError(c, 400, 'last_owner');
  }
  await updateMemberRole(c.env.DB, ctx.project.id, targetId, parsed.data.role);
  const members = await listMembers(c.env.DB, ctx.project.id);
  return c.json({ ok: true, members: members.map(memberDto) });
});

projectsRoutes.delete('/:id/members/:userId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const targetId = c.req.param('userId') ?? '';
  const membership = await getMembership(c.env.DB, ctx.project.id, targetId);
  if (!membership) return apiError(c, 404, 'user_not_found');
  if (membership.role === 'owner' && (await countOwners(c.env.DB, ctx.project.id)) <= 1) {
    return apiError(c, 400, 'last_owner');
  }
  await removeMember(c.env.DB, ctx.project.id, targetId);
  const members = await listMembers(c.env.DB, ctx.project.id);
  return c.json({ ok: true, members: members.map(memberDto) });
});

function escapeMd(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function downloadResponse(markdown: string, filenameBase: string): Response {
  const safe = filenameBase.replace(/[\\/:*?"<>|\r\n]+/g, '-').trim() || 'export';
  const encoded = encodeURIComponent(`${safe}.md`);
  return new Response(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="export.md"; filename*=UTF-8''${encoded}`,
    },
  });
}

function buildPassportLines(
  p: ProjectRow,
  members: Awaited<ReturnType<typeof listMembers>>,
  phases: Awaited<ReturnType<typeof listPhases>>,
): string[] {
  return [
    `# شناسنامه طرح: ${escapeMd(p.name)}`,
    '',
    p.description ? `${escapeMd(p.description)}` : '',
    '',
    '## اهداف اولیه',
    escapeMd(p.goals) || '-',
    '',
    '## نیاز',
    escapeMd(p.need) || '-',
    '',
    '## مزیت رقابتی ما',
    escapeMd(p.advantage) || '-',
    '',
    '## بازار هدف',
    escapeMd(p.market) || '-',
    '',
    '## چالش‌ها',
    escapeMd(p.challenges) || '-',
    '',
    '## ریسک‌ها',
    escapeMd(p.risks) || '-',
    '',
    '## برآورد هزینه',
    p.cost_estimate_amount !== null ? `${p.cost_estimate_amount} ${p.cost_currency}`.trim() : '-',
    p.cost_note ? escapeMd(p.cost_note) : '',
    '',
    '## ددلاین',
    p.deadline_at ?? '-',
    '',
    '## ارزش‌گذاری نهایی',
    p.valuation_amount !== null ? `${p.valuation_amount} ${p.valuation_currency}`.trim() : '-',
    p.valuation_note ? escapeMd(p.valuation_note) : '',
    p.valuation_at ? `تاریخ ثبت: ${p.valuation_at}` : '',
    '',
    '## اعضا',
    ...members.map((m) => `- ${m.name} (${m.role})`),
    '',
    '## فازهای اجرایی',
    ...(phases.length ? phases.map((ph) => `- ${ph.title} — ${ph.status}`) : ['- (فازی تعریف نشده است)']),
    '',
  ];
}

projectsRoutes.get('/:id/passport.md', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const p = ctx.project;
  const members = await listMembers(c.env.DB, p.id);
  const phases = await listPhases(c.env.DB, p.id);
  return downloadResponse(buildPassportLines(p, members, phases).join('\n'), `passport-${p.name}`);
});

/** خروجی یکجای کل پروژه: شناسنامه + همهٔ فازها با جزئیات کامل (شامل فایل‌ها و گفتگو). */
projectsRoutes.get('/:id/export.md', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const p = ctx.project;
  const members = await listMembers(c.env.DB, p.id);
  const phases = await listPhases(c.env.DB, p.id);
  const parts = [buildPassportLines(p, members, phases).join('\n')];
  for (const phase of phases) {
    parts.push(await buildPhaseMarkdown(c.env.DB, p, phase));
  }
  return downloadResponse(parts.join('\n\n---\n\n'), p.name);
});
