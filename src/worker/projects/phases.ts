/**
 * فازهای اجرایی گام ۴ + پیشنهادهای تغییر با تأیید مالک/مدیر سایت.
 * تغییر مالک/مدیر سایت مستقیم اعمال می‌شود؛ تغییر عضو عادی پیشنهاد می‌شود
 * و فقط پس از تأیید اعمال می‌گردد.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import type { PhaseFileMetaRow, PhaseRow } from '../db/access';
import {
  createPhaseRow,
  createProposalRow,
  deletePhaseCascade,
  getPendingProposalForPhase,
  getPhaseRow,
  getProposalRow,
  listPhases,
  listProjectPhaseFiles,
  listPhaseTags,
  listProposals,
  listTags,
  setPhaseTags,
  updatePhaseRow,
  updateProposalReview,
} from '../db/access';
import { apiError, requireAuth } from '../auth/middleware';
import { phaseDto, projectContext, proposalDto, type PhaseTagInfo } from './guard';

export const phasesRoutes = new Hono<AppEnv>();
phasesRoutes.use('*', requireAuth);

const linkSchema = z.object({ title: z.string().trim().min(1).max(200), url: z.string().trim().min(1).max(1000) });
const phaseFieldsSchema = z.object({
  title: z.string().trim().min(1).max(200),
  goals: z.string().max(5000).optional().default(''),
  estimatedDays: z.number().int().min(0).max(3650).nullable().optional().default(null),
  status: z.enum(['planned', 'active', 'done']).optional().default('planned'),
  sortOrder: z.number().int().min(0).max(100000).optional(),
  links: z.array(linkSchema).max(20).optional().default([]),
  tagIds: z.array(z.string().uuid()).max(20).optional().default([]),
});
// PATCH بدون دیفالت: در Zod 4 پیاده‌سازی partial روی فیلدهای default‌دار
// همچنان دیفالت را اعمال می‌کند و PUT جزئی بقیه فیلدها را می‌پاکد؛ بنابراین
// اسکیمای به‌روزرسانی کاملاً explicit و بدون default تعریف می‌شود.
const phaseUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  goals: z.string().max(5000).optional(),
  estimatedDays: z.number().int().min(0).max(3650).nullable().optional(),
  status: z.enum(['planned', 'active', 'done']).optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
  links: z.array(linkSchema).max(20).optional(),
  tagIds: z.array(z.string().uuid()).max(20).optional(),
});

type PhaseFields = z.infer<typeof phaseFieldsSchema>;

function validLinks(links: { title: string; url: string }[]): boolean {
  return links.every((l) => /^https?:\/\//i.test(l.url));
}

async function tagsAreValid(db: AppEnv['Bindings']['DB'], projectId: string, tagIds: string[]): Promise<boolean> {
  if (tagIds.length === 0) return true;
  const tags = await listTags(db, projectId);
  const ids = new Set(tags.map((t) => t.id));
  return tagIds.every((id) => ids.has(id));
}

function snapshotOf(fields: PhaseFields): string {
  return JSON.stringify({
    title: fields.title,
    goals: fields.goals,
    estimatedDays: fields.estimatedDays,
    status: fields.status,
    ...(fields.sortOrder !== undefined ? { sortOrder: fields.sortOrder } : {}),
    links: fields.links,
    tagIds: fields.tagIds,
  });
}

async function nextSortOrder(db: AppEnv['Bindings']['DB'], projectId: string): Promise<number> {
  const phases = await listPhases(db, projectId);
  return phases.reduce((m, ph) => Math.max(m, ph.sort_order), 0) + 10;
}

function fullFieldsFrom(row: PhaseRow, tagsByPhase: Map<string, PhaseTagInfo[]>): PhaseFields {
  let links: { title: string; url: string }[] = [];
  try {
    const parsed: unknown = JSON.parse(row.links_json);
    if (Array.isArray(parsed)) links = parsed as { title: string; url: string }[];
  } catch {
    links = [];
  }
  return {
    title: row.title,
    goals: row.goals,
    estimatedDays: row.estimated_days,
    status: row.status,
    sortOrder: row.sort_order,
    links,
    tagIds: (tagsByPhase.get(row.id) ?? []).map((t) => t.id),
  };
}

async function buildPhaseDtos(c: { env: AppEnv['Bindings'] }, projectId: string, viewerId: string, canManage: boolean) {
  const phases = await listPhases(c.env.DB, projectId);
  const tagRows = await listPhaseTags(c.env.DB, projectId);
  const tagsByPhase = new Map<string, PhaseTagInfo[]>();
  for (const t of tagRows) {
    const list = tagsByPhase.get(t.phase_id) ?? [];
    list.push({ id: t.tag_id, name: t.name, color: t.color });
    tagsByPhase.set(t.phase_id, list);
  }
  const pending = await listProposals(c.env.DB, projectId, { status: 'pending' });
  const pendingByPhase = new Map<string, (typeof pending)[number]>();
  for (const pr of pending) {
    if (pr.phase_id && pr.type !== 'create') pendingByPhase.set(pr.phase_id, pr);
  }
  // ممیزی PERF-UX (P-7): فایل‌های همهٔ فازها در یک کوئری به‌جای N+1.
  const fileRows = await listProjectPhaseFiles(c.env.DB, projectId);
  const filesByPhase = new Map<string, PhaseFileMetaRow[]>();
  for (const f of fileRows) {
    const list = filesByPhase.get(f.phase_id) ?? [];
    list.push(f);
    filesByPhase.set(f.phase_id, list);
  }
  const dtos = [];
  for (const phase of phases) {
    const files = filesByPhase.get(phase.id) ?? [];
    const pr = pendingByPhase.get(phase.id);
    const showPending = pr && (canManage || pr.proposed_by === viewerId);
    dtos.push(
      phaseDto(phase, tagsByPhase.get(phase.id) ?? [], {
        files,
        pendingProposal: showPending
          ? { id: pr.id, type: pr.type, proposedBy: pr.proposed_by, proposerName: pr.proposer_name, createdAt: pr.created_at }
          : null,
      }),
    );
  }
  return dtos;
}

phasesRoutes.get('/:id/phases', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  const phases = await buildPhaseDtos(c, ctx.project.id, user.id, ctx.canManage);
  return c.json({ ok: true, phases });
});

phasesRoutes.post('/:id/phases', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = phaseFieldsSchema.safeParse(body);
  if (!parsed.success || !validLinks(parsed.data.links)) return apiError(c, 400, 'validation');
  if (!(await tagsAreValid(c.env.DB, ctx.project.id, parsed.data.tagIds))) return apiError(c, 400, 'validation');
  const now = new Date().toISOString();
  if (!ctx.canManage) {
    const proposalId = crypto.randomUUID();
    await createProposalRow(c.env.DB, {
      id: proposalId,
      project_id: ctx.project.id,
      phase_id: null,
      type: 'create',
      proposed_by: user.id,
      snapshot: snapshotOf(parsed.data),
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      reject_reason: null,
      created_at: now,
    });
    return c.json({ ok: true, pending: true, proposalId }, 201);
  }
  const phase: PhaseRow = {
    id: crypto.randomUUID(),
    project_id: ctx.project.id,
    title: parsed.data.title,
    goals: parsed.data.goals,
    estimated_days: parsed.data.estimatedDays,
    status: parsed.data.status,
    sort_order: parsed.data.sortOrder ?? (await nextSortOrder(c.env.DB, ctx.project.id)),
    links_json: JSON.stringify(parsed.data.links),
    created_by: user.id,
    created_at: now,
    updated_at: now,
  };
  await createPhaseRow(c.env.DB, phase);
  if (parsed.data.tagIds.length) await setPhaseTags(c.env.DB, phase.id, parsed.data.tagIds);
  const phases = await buildPhaseDtos(c, ctx.project.id, user.id, ctx.canManage);
  return c.json({ ok: true, phase: phases.find((p) => p.id === phase.id) ?? null }, 201);
});

phasesRoutes.put('/:id/phases/:phaseId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = phaseUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const tagRows = await listPhaseTags(c.env.DB, ctx.project.id);
  const tagsByPhase = new Map<string, PhaseTagInfo[]>();
  for (const t of tagRows) {
    const list = tagsByPhase.get(t.phase_id) ?? [];
    list.push({ id: t.tag_id, name: t.name, color: t.color });
    tagsByPhase.set(t.phase_id, list);
  }
  const patch = parsed.data;
  const merged: PhaseFields = {
    ...fullFieldsFrom(phase, tagsByPhase),
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.goals !== undefined ? { goals: patch.goals } : {}),
    ...(patch.estimatedDays !== undefined ? { estimatedDays: patch.estimatedDays } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
    ...(patch.links !== undefined ? { links: patch.links } : {}),
    ...(patch.tagIds !== undefined ? { tagIds: patch.tagIds } : {}),
  };
  if (!validLinks(merged.links)) return apiError(c, 400, 'validation');
  if (!(await tagsAreValid(c.env.DB, ctx.project.id, merged.tagIds))) return apiError(c, 400, 'validation');
  const now = new Date().toISOString();
  if (!ctx.canManage) {
    if (await getPendingProposalForPhase(c.env.DB, phase.id)) return apiError(c, 409, 'proposal_pending');
    const proposalId = crypto.randomUUID();
    await createProposalRow(c.env.DB, {
      id: proposalId,
      project_id: ctx.project.id,
      phase_id: phase.id,
      type: 'edit',
      proposed_by: user.id,
      snapshot: snapshotOf(merged),
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      reject_reason: null,
      created_at: now,
    });
    return c.json({ ok: true, pending: true, proposalId });
  }
  await updatePhaseRow(
    c.env.DB,
    phase.id,
    {
      title: merged.title,
      goals: merged.goals,
      estimated_days: merged.estimatedDays,
      status: merged.status,
      sort_order: merged.sortOrder,
      links_json: JSON.stringify(merged.links),
    },
    now,
  );
  await setPhaseTags(c.env.DB, phase.id, merged.tagIds);
  const phases = await buildPhaseDtos(c, ctx.project.id, user.id, ctx.canManage);
  return c.json({ ok: true, phase: phases.find((p) => p.id === phase.id) ?? null });
});

phasesRoutes.delete('/:id/phases/:phaseId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) {
    if (await getPendingProposalForPhase(c.env.DB, phase.id)) return apiError(c, 409, 'proposal_pending');
    const proposalId = crypto.randomUUID();
    await createProposalRow(c.env.DB, {
      id: proposalId,
      project_id: ctx.project.id,
      phase_id: phase.id,
      type: 'delete',
      proposed_by: user.id,
      snapshot: '{}',
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      reject_reason: null,
      created_at: new Date().toISOString(),
    });
    return c.json({ ok: true, pending: true, proposalId });
  }
  await deletePhaseCascade(c.env.DB, phase.id);
  return c.json({ ok: true });
});

phasesRoutes.get('/:id/proposals', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  if (ctx.canManage) {
    const status = c.req.query('status');
    const rows = await listProposals(c.env.DB, ctx.project.id, {
      status: status && status !== 'all' ? status : undefined,
    });
    return c.json({ ok: true, proposals: rows.map(proposalDto) });
  }
  const rows = await listProposals(c.env.DB, ctx.project.id, { onlyUserId: user.id });
  return c.json({ ok: true, proposals: rows.map(proposalDto) });
});

const rejectSchema = z.object({ reason: z.string().max(500).optional() });

phasesRoutes.post('/:id/proposals/:pid/approve', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const user = c.get('user');
  const proposal = await getProposalRow(c.env.DB, c.req.param('pid') ?? '');
  if (!proposal || proposal.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  if (proposal.status !== 'pending') return apiError(c, 400, 'proposal_not_pending');
  const now = new Date().toISOString();

  if (proposal.type === 'delete') {
    if (!proposal.phase_id) return apiError(c, 400, 'validation');
    await deletePhaseCascade(c.env.DB, proposal.phase_id);
  } else {
    let snapshot: PhaseFields;
    try {
      snapshot = phaseFieldsSchema.parse(JSON.parse(proposal.snapshot) as unknown);
    } catch {
      return apiError(c, 400, 'validation');
    }
    if (!validLinks(snapshot.links)) return apiError(c, 400, 'validation');
    if (proposal.type === 'create') {
      const phase: PhaseRow = {
        id: crypto.randomUUID(),
        project_id: ctx.project.id,
        title: snapshot.title,
        goals: snapshot.goals,
        estimated_days: snapshot.estimatedDays,
        status: snapshot.status,
        sort_order: snapshot.sortOrder ?? (await nextSortOrder(c.env.DB, ctx.project.id)),
        links_json: JSON.stringify(snapshot.links),
        created_by: proposal.proposed_by,
        created_at: now,
        updated_at: now,
      };
      await createPhaseRow(c.env.DB, phase);
      if (snapshot.tagIds.length) await setPhaseTags(c.env.DB, phase.id, snapshot.tagIds);
    } else {
      if (!proposal.phase_id) return apiError(c, 400, 'validation');
      const phase = await getPhaseRow(c.env.DB, proposal.phase_id);
      if (!phase || phase.project_id !== ctx.project.id) {
        await updateProposalReview(c.env.DB, proposal.id, 'rejected', user.id, now, 'phase_deleted');
        return apiError(c, 404, 'not_found');
      }
      await updatePhaseRow(
        c.env.DB,
        phase.id,
        {
          title: snapshot.title,
          goals: snapshot.goals,
          estimated_days: snapshot.estimatedDays,
          status: snapshot.status,
          sort_order: snapshot.sortOrder,
          links_json: JSON.stringify(snapshot.links),
        },
        now,
      );
      await setPhaseTags(c.env.DB, phase.id, snapshot.tagIds);
    }
  }
  await updateProposalReview(c.env.DB, proposal.id, 'approved', user.id, now, null);
  const fresh = await getProposalRow(c.env.DB, proposal.id);
  const rows = await listProposals(c.env.DB, ctx.project.id, {});
  const dto = rows.find((r) => r.id === proposal.id) ?? (fresh ? { ...fresh, proposer_name: '', phase_title: null } : null);
  return c.json({ ok: true, proposal: dto ? proposalDto(dto) : null });
});

phasesRoutes.post('/:id/proposals/:pid/reject', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  if (!ctx.canManage) return apiError(c, 403, 'forbidden');
  const user = c.get('user');
  const proposal = await getProposalRow(c.env.DB, c.req.param('pid') ?? '');
  if (!proposal || proposal.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  if (proposal.status !== 'pending') return apiError(c, 400, 'proposal_not_pending');
  let body: unknown = {};
  try {
    body = (await c.req.json()) ?? {};
  } catch {
    body = {};
  }
  const parsed = rejectSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const now = new Date().toISOString();
  await updateProposalReview(c.env.DB, proposal.id, 'rejected', user.id, now, parsed.data.reason ?? null);
  const rows = await listProposals(c.env.DB, ctx.project.id, {});
  const dto = rows.find((r) => r.id === proposal.id);
  return c.json({ ok: true, proposal: dto ? proposalDto(dto) : null });
});
