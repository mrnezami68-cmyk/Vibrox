/**
 * گارد و DTOهای پروژه (گام ۴).
 * دسترسی پروژه: عضویت (owner/member) یا مدیر سایت. غیرعضو همه‌جا 404 می‌گیرد.
 * canManage یعنی مالک پروژه یا مدیر سایت (تغییرات مستقیم، تأیید پیشنهادها).
 */
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import type {
  DashboardProjectRow,
  MemberRow,
  MessageExtRow,
  PhaseFileMetaRow,
  PhaseRow,
  ProjectRow,
  ProposalListRow,
  TagExtRow,
} from '../db/access';
import { getMembership, getProjectRow } from '../db/access';
import { parseSkills } from '../auth/middleware';

export interface ProjectContext {
  project: ProjectRow;
  myRole: 'owner' | 'member' | 'site-admin';
  canManage: boolean;
  isSiteAdmin: boolean;
}

export async function projectContext(c: Context<AppEnv, any>, projectId: string): Promise<ProjectContext | null> {
  const user = c.get('user');
  const project = await getProjectRow(c.env.DB, projectId);
  if (!project) return null;
  const isSiteAdmin = user.role === 'admin';
  const membership = await getMembership(c.env.DB, projectId, user.id);
  if (!membership && !isSiteAdmin) return null;
  const myRole = (membership?.role as 'owner' | 'member') ?? 'site-admin';
  return {
    project,
    myRole,
    canManage: myRole === 'owner' || isSiteAdmin,
    isSiteAdmin,
  };
}

export function progressOf(total: number, done: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100);
}

export function projectDto(
  row: ProjectRow,
  myRole: string,
  opts?: { phasesTotal?: number; phasesDone?: number; members?: MemberRow[] },
) {
  const total = opts?.phasesTotal ?? 0;
  const done = opts?.phasesDone ?? 0;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    archivedAt: row.archived_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    passport: {
      goals: row.goals,
      need: row.need,
      advantage: row.advantage,
      market: row.market,
      challenges: row.challenges,
      risks: row.risks,
    },
    deadlineAt: row.deadline_at,
    costEstimate: {
      amount: row.cost_estimate_amount,
      currency: row.cost_currency,
      note: row.cost_note,
    },
    valuation: {
      amount: row.valuation_amount,
      currency: row.valuation_currency,
      note: row.valuation_note,
      at: row.valuation_at,
    },
    myRole,
    progress: progressOf(total, done),
    phasesTotal: total,
    phasesDone: done,
    ...(opts?.members ? { members: opts.members.map(memberDto) } : {}),
  };
}

export function memberDto(row: MemberRow) {
  return {
    userId: row.user_id,
    name: row.name,
    email: row.email,
    role: row.role,
    joinedAt: row.joined_at,
    hasAvatar: row.has_avatar === 1,
    avatarUpdatedAt: row.avatar_updated_at,
    skills: parseSkills(row.skills),
    stars: row.stars,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

export interface PhaseTagInfo {
  id: string;
  name: string;
  color: string | null;
}

export function phaseDto(
  row: PhaseRow,
  tags: PhaseTagInfo[],
  opts?: {
    files?: PhaseFileMetaRow[];
    pendingProposal?: { id: string; type: string; proposedBy: string; proposerName: string; createdAt: string } | null;
  },
) {
  let links: { title: string; url: string }[] = [];
  try {
    const parsed: unknown = JSON.parse(row.links_json);
    if (Array.isArray(parsed)) {
      links = parsed.filter(
        (x): x is { title: string; url: string } =>
          typeof x === 'object' && x !== null && typeof (x as { title?: unknown }).title === 'string' && typeof (x as { url?: unknown }).url === 'string',
      );
    }
  } catch {
    links = [];
  }
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    goals: row.goals,
    estimatedDays: row.estimated_days,
    status: row.status,
    sortOrder: row.sort_order,
    links,
    tags,
    files: (opts?.files ?? []).map(fileDto),
    pendingProposal: opts?.pendingProposal ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function proposalDto(row: ProposalListRow) {
  let snapshot: unknown = {};
  try {
    snapshot = JSON.parse(row.snapshot) as unknown;
  } catch {
    snapshot = {};
  }
  return {
    id: row.id,
    projectId: row.project_id,
    phaseId: row.phase_id,
    phaseTitle: row.phase_title,
    type: row.type,
    proposedBy: row.proposed_by,
    proposerName: row.proposer_name,
    snapshot,
    status: row.status,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    rejectReason: row.reject_reason,
    createdAt: row.created_at,
  };
}

export function tagDto(row: TagExtRow) {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    color: row.color,
    phasesCount: row.phases_count,
    createdAt: row.created_at,
  };
}

export function fileDto(row: PhaseFileMetaRow) {
  return {
    id: row.id,
    phaseId: row.phase_id,
    name: row.name,
    size: row.size,
    uploadedBy: row.uploaded_by,
    uploadedByName: row.uploaded_by_name,
    createdAt: row.created_at,
  };
}

export function messageDto(row: MessageExtRow) {
  return {
    id: row.id,
    projectId: row.project_id,
    phaseId: row.phase_id,
    userId: row.user_id,
    userName: row.user_name,
    hasAvatar: row.has_avatar === 1,
    avatarUpdatedAt: row.avatar_updated_at,
    body: row.deleted_at ? '' : row.body,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
  };
}

export function dashboardDto(row: DashboardProjectRow, memberSummaries: { userId: string; name: string; hasAvatar: boolean; avatarUpdatedAt: string | null }[]) {
  const myRole = row.my_role ?? 'site-admin';
  return {
    ...projectDto(row, myRole, { phasesTotal: row.phases_total, phasesDone: row.phases_done }),
    memberSummaries,
  };
}
