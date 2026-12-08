/**
 * کلاینت API فرانت. خطاها به‌صورت ApiError با کد (error) از سرور برمی‌گردند
 * تا در کامپوننت‌ها با متن‌های i18n نمایش داده شوند.
 */

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
  bio: string;
  skills: string[];
  hasAvatar: boolean;
  avatarUpdatedAt: string | null;
  stars: number;
  createdAt: string;
  lastLoginAt?: string | null;
}

export interface UserSummary {
  id: string;
  name: string;
  role: 'admin' | 'member';
  skills: string[];
  hasAvatar: boolean;
  avatarUpdatedAt: string | null;
  stars: number;
  createdAt: string;
}

export interface AdminUser extends UserSummary {
  email: string;
  lastLoginAt: string | null;
  bio: string;
}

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

export interface InviteInfo {
  id: string;
  email: string | null;
  createdBy: string;
  creatorName: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
  status: 'open' | 'used' | 'expired';
}

export interface ProjectRole {
  project_id: string;
  project_name: string;
  role: string;
}

export interface ProjectPassport {
  goals: string;
  need: string;
  advantage: string;
  market: string;
  challenges: string;
  risks: string;
}

export interface ProjectMemberFull {
  userId: string;
  name: string;
  email: string;
  role: string;
  joinedAt: string;
  hasAvatar: boolean;
  avatarUpdatedAt: string | null;
  skills: string[];
  stars: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  status: string;
  archivedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  passport: ProjectPassport;
  deadlineAt: string | null;
  costEstimate: { amount: number | null; currency: string; note: string };
  valuation: { amount: number | null; currency: string; note: string; at: string | null };
  myRole: string;
  progress: number;
  phasesTotal: number;
  phasesDone: number;
  members?: ProjectMemberFull[];
  memberSummaries?: { userId: string; name: string; hasAvatar: boolean; avatarUpdatedAt: string | null }[];
}

export interface PhaseLink {
  title: string;
  url: string;
}

export interface PhaseTagInfo {
  id: string;
  name: string;
  color: string | null;
}

export interface PhaseFileInfo {
  id: string;
  phaseId: string;
  name: string;
  size: number;
  uploadedBy: string;
  uploadedByName: string;
  createdAt: string;
}

export interface Phase {
  id: string;
  projectId: string;
  title: string;
  goals: string;
  estimatedDays: number | null;
  status: 'planned' | 'active' | 'done';
  sortOrder: number;
  links: PhaseLink[];
  tags: PhaseTagInfo[];
  files: PhaseFileInfo[];
  pendingProposal: { id: string; type: string; proposedBy: string; proposerName: string; createdAt: string } | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PhaseInput {
  title: string;
  goals?: string;
  estimatedDays?: number | null;
  status?: 'planned' | 'active' | 'done';
  sortOrder?: number;
  links?: PhaseLink[];
  tagIds?: string[];
}

export interface Proposal {
  id: string;
  projectId: string;
  phaseId: string | null;
  phaseTitle: string | null;
  type: 'create' | 'edit' | 'delete';
  proposedBy: string;
  proposerName: string;
  snapshot: Partial<PhaseInput>;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectReason: string | null;
  createdAt: string;
}

export interface ProjectTag {
  id: string;
  projectId: string;
  name: string;
  color: string | null;
  phasesCount: number;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  projectId: string;
  phaseId: string | null;
  userId: string;
  userName: string;
  hasAvatar: boolean;
  avatarUpdatedAt: string | null;
  body: string;
  deletedAt: string | null;
  createdAt: string;
}

export interface CanvasDoc {
  nodes: {
    id: string;
    type: string;
    position: { x: number; y: number };
    data: { title: string; body: string; color: string; tags?: string[] };
  }[];
  edges: {
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }[];
}

export interface CanvasState {
  doc: CanvasDoc;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface RoomUser {
  userId: string;
  name: string;
  hasAvatar: boolean;
  avatarUpdatedAt: string | null;
}

/** آدرس WebSocket همان پروژه — wss روی https و ws روی localhost. */
export function projectWsUrl(projectId: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/api/projects/${projectId}/ws`;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      ...init,
    });
  } catch {
    throw new ApiError('network', 0);
  }
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    // ممیزی PERF-UX (R-5): انقضای نشست در میانهٔ کار ← هدایت با حفظ مسیر
    if (
      response.status === 401 &&
      !window.location.pathname.startsWith('/login') &&
      !window.location.pathname.startsWith('/setup') &&
      !window.location.pathname.startsWith('/invite') &&
      !window.location.pathname.startsWith('/reset-password')
    ) {
      window.location.replace('/login?next=' + encodeURIComponent(window.location.pathname + window.location.search));
    }
    throw new ApiError(data?.error ?? 'internal', response.status);
  }
  return data as T;
}

function postJson<T>(path: string, body: unknown): Promise<T> {
  return apiJson<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

export function avatarUrl(userId: string, updatedAt?: string | null): string {
  return `/api/users/${userId}/avatar${updatedAt ? `?v=${encodeURIComponent(updatedAt)}` : ''}`;
}

export const api = {
  state: () =>
    apiJson<{ ok: true; setupNeeded: boolean; user: PublicUser | null }>('/api/auth/state'),
  setup: (body: { name: string; email: string; password: string }) =>
    postJson<{ ok: true; user: PublicUser }>('/api/auth/setup', body),
  login: (body: { email: string; password: string; rememberDays?: number }) =>
    postJson<{ ok: true; user: PublicUser }>('/api/auth/login', body),
  logout: () => postJson<{ ok: true }>('/api/auth/logout', {}),
  register: (body: { token: string; name: string; email: string; password: string; rememberDays?: number }) =>
    postJson<{ ok: true; user: PublicUser }>('/api/auth/register', body),
  invitePreview: (token: string) =>
    apiJson<{ ok: true; valid: boolean; expiresAt?: string; inviterName?: string | null }>(
      `/api/auth/invite-preview?token=${encodeURIComponent(token)}`,
    ),
  resetPassword: (body: { token: string; password: string }) =>
    postJson<{ ok: true }>('/api/auth/reset-password', body),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    postJson<{ ok: true }>('/api/auth/change-password', body),
  me: () => apiJson<{ ok: true; user: PublicUser }>('/api/users/me'),
  updateMe: (body: { name?: string; bio?: string; skills?: string[] }) =>
    apiJson<{ ok: true; user: PublicUser }>('/api/users/me', { method: 'PUT', body: JSON.stringify(body) }),
  uploadAvatar: async (file: File) => {
    const form = new FormData();
    form.append('avatar', file);
    let response: Response;
    try {
      response = await fetch('/api/users/me/avatar', { method: 'POST', credentials: 'same-origin', body: form });
    } catch {
      throw new ApiError('network', 0);
    }
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) throw new ApiError(data?.error ?? 'internal', response.status);
    return data as { ok: true; avatarUpdatedAt: string };
  },
  deleteAvatar: () => apiJson<{ ok: true }>('/api/users/me/avatar', { method: 'DELETE' }),
  listUsers: () => apiJson<{ ok: true; users: UserSummary[] }>('/api/users'),
  getUser: (id: string) =>
    apiJson<{ ok: true; user: PublicUser; starredByMe: boolean; projectRoles: ProjectRole[] }>(
      `/api/users/${id}`,
    ),
  star: (id: string) => postJson<{ ok: true; starred: boolean; stars: number }>(`/api/users/${id}/star`, {}),
  adminUsers: () => apiJson<{ ok: true; users: AdminUser[] }>('/api/admin/users'),
  adminDeleteUser: (id: string) =>
    apiJson<{ ok: true }>(`/api/admin/users/${id}`, { method: 'DELETE' }),
  adminResetLink: (id: string) =>
    postJson<{ ok: true; url: string; expiresAt: string }>(`/api/admin/users/${id}/password-reset-link`, {}),
  adminInvites: () => apiJson<{ ok: true; invites: InviteInfo[] }>('/api/admin/invites'),
  adminCreateInvite: (email?: string) =>
    postJson<{ ok: true; id: string; url: string; expiresAt: string }>('/api/admin/invites', {
      ...(email ? { email } : {}),
    }),
  adminDeleteInvite: (id: string) =>
    apiJson<{ ok: true }>(`/api/admin/invites/${id}`, { method: 'DELETE' }),
  /** گام ۸ — پشتیبان کامل داده (فقط مدیر) */
  adminBackup: async (): Promise<Blob> => {
    const res = await fetch('/api/admin/backup', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('backup_failed');
    return res.blob();
  },
  /** گام ۸ — جستجوی متنی در پروژه */
  search: (projectId: string, q: string) =>
    apiJson<{ ok: true; query: string; hits: SearchHit[] }>(
      `/api/projects/${projectId}/search?q=${encodeURIComponent(q)}`,
    ),
  health: () =>
    apiJson<{ ok: true; service: string; step: number; realtime: string; version: string }>('/api/health'),
  listProjects: (opts?: { status?: string; q?: string }) => {
    const params = new URLSearchParams();
    if (opts?.status) params.set('status', opts.status);
    if (opts?.q) params.set('q', opts.q);
    const qs = params.toString();
    return apiJson<{ ok: true; projects: Project[] }>(`/api/projects${qs ? `?${qs}` : ''}`);
  },
  createProject: (body: Record<string, unknown>) =>
    postJson<{ ok: true; project: Project }>('/api/projects', body),
  getProject: (id: string) => apiJson<{ ok: true; project: Project }>(`/api/projects/${id}`),
  updateProject: (id: string, body: Record<string, unknown>) =>
    apiJson<{ ok: true; project: Project }>(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  archiveProject: (id: string) =>
    postJson<{ ok: true; project: Project }>(`/api/projects/${id}/archive`, {}),
  unarchiveProject: (id: string) =>
    postJson<{ ok: true; project: Project }>(`/api/projects/${id}/unarchive`, {}),
  projectMembers: (id: string) =>
    apiJson<{ ok: true; members: ProjectMemberFull[] }>(`/api/projects/${id}/members`),
  addProjectMember: (id: string, body: { userId: string; role: 'owner' | 'member' }) =>
    postJson<{ ok: true; members: ProjectMemberFull[] }>(`/api/projects/${id}/members`, body),
  updateProjectMemberRole: (id: string, userId: string, role: 'owner' | 'member') =>
    apiJson<{ ok: true; members: ProjectMemberFull[] }>(`/api/projects/${id}/members/${userId}`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    }),
  removeProjectMember: (id: string, userId: string) =>
    apiJson<{ ok: true; members: ProjectMemberFull[] }>(`/api/projects/${id}/members/${userId}`, { method: 'DELETE' }),
  listPhases: (projectId: string) =>
    apiJson<{ ok: true; phases: Phase[] }>(`/api/projects/${projectId}/phases`),
  createPhase: (projectId: string, body: PhaseInput) =>
    postJson<{ ok: true; phase?: Phase; pending?: boolean; proposalId?: string }>(`/api/projects/${projectId}/phases`, body),
  updatePhase: (projectId: string, phaseId: string, body: Partial<PhaseInput>) =>
    apiJson<{ ok: true; phase?: Phase; pending?: boolean; proposalId?: string }>(
      `/api/projects/${projectId}/phases/${phaseId}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  deletePhase: (projectId: string, phaseId: string) =>
    apiJson<{ ok: true; pending?: boolean }>(`/api/projects/${projectId}/phases/${phaseId}`, { method: 'DELETE' }),
  listProposals: (projectId: string, status?: string) =>
    apiJson<{ ok: true; proposals: Proposal[] }>(`/api/projects/${projectId}/proposals${status ? `?status=${status}` : ''}`),
  approveProposal: (projectId: string, proposalId: string) =>
    postJson<{ ok: true; proposal: Proposal | null }>(`/api/projects/${projectId}/proposals/${proposalId}/approve`, {}),
  rejectProposal: (projectId: string, proposalId: string, reason?: string) =>
    postJson<{ ok: true; proposal: Proposal | null }>(`/api/projects/${projectId}/proposals/${proposalId}/reject`, reason ? { reason } : {}),
  listTags: (projectId: string) =>
    apiJson<{ ok: true; tags: ProjectTag[] }>(`/api/projects/${projectId}/tags`),
  createTag: (projectId: string, body: { name: string; color?: string | null }) =>
    postJson<{ ok: true; tag: ProjectTag }>(`/api/projects/${projectId}/tags`, body),
  deleteTag: (projectId: string, tagId: string) =>
    apiJson<{ ok: true }>(`/api/projects/${projectId}/tags/${tagId}`, { method: 'DELETE' }),
  assignPhaseTag: (projectId: string, phaseId: string, tagId: string) =>
    postJson<{ ok: true; tagIds: string[] }>(`/api/projects/${projectId}/phases/${phaseId}/tags`, { tagId }),
  unassignPhaseTag: (projectId: string, phaseId: string, tagId: string) =>
    apiJson<{ ok: true; tagIds: string[] }>(`/api/projects/${projectId}/phases/${phaseId}/tags/${tagId}`, { method: 'DELETE' }),
  listPhaseFiles: (projectId: string, phaseId: string) =>
    apiJson<{ ok: true; files: PhaseFileInfo[] }>(`/api/projects/${projectId}/phases/${phaseId}/files`),
  uploadPhaseFile: async (projectId: string, phaseId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    let response: Response;
    try {
      response = await fetch(`/api/projects/${projectId}/phases/${phaseId}/files`, {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      });
    } catch {
      throw new ApiError('network', 0);
    }
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) throw new ApiError(data?.error ?? 'internal', response.status);
    return data as { ok: true; file: PhaseFileInfo };
  },
  deletePhaseFile: (projectId: string, phaseId: string, fileId: string) =>
    apiJson<{ ok: true }>(`/api/projects/${projectId}/phases/${phaseId}/files/${fileId}`, { method: 'DELETE' }),
  listMessages: (
    projectId: string,
    phaseId: string | null,
    opts?: { after?: string; before?: string; limit?: number },
  ) => {
    const params = new URLSearchParams();
    if (phaseId) params.set('phaseId', phaseId);
    if (opts?.after) params.set('after', opts.after);
    if (opts?.before) params.set('before', opts.before);
    if (opts?.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return apiJson<{ ok: true; messages: ChatMessage[]; unread?: number }>(
      `/api/projects/${projectId}/messages${qs ? `?${qs}` : ''}`,
    );
  },
  markMessagesRead: (projectId: string) =>
    apiJson<{ ok: true; lastReadAt: string }>(`/api/projects/${projectId}/messages/read`, {
      method: 'POST',
    }),
  postMessage: (projectId: string, body: { body: string; phaseId?: string | null }) =>
    postJson<{ ok: true; message: ChatMessage | null }>(`/api/projects/${projectId}/messages`, body),
  deleteMessage: (projectId: string, messageId: string) =>
    apiJson<{ ok: true }>(`/api/projects/${projectId}/messages/${messageId}`, { method: 'DELETE' }),
  passportUrl: (projectId: string) => `/api/projects/${projectId}/passport.md`,
  projectExportUrl: (projectId: string) => `/api/projects/${projectId}/export.md`,
  phaseExportUrl: (projectId: string, phaseId: string) =>
    `/api/projects/${projectId}/phases/${phaseId}/export.md`,
  phaseFileDownloadUrl: (projectId: string, phaseId: string, fileId: string) =>
    `/api/projects/${projectId}/phases/${phaseId}/files/${fileId}/download`,
  getCanvas: (projectId: string) =>
    apiJson<{ ok: true; canvas: CanvasState }>(`/api/projects/${projectId}/canvas`),
  putCanvas: (projectId: string, doc: CanvasDoc) =>
    apiJson<{ ok: true; canvas: CanvasState }>(`/api/projects/${projectId}/canvas`, {
      method: 'PUT',
      body: JSON.stringify({ doc }),
    }),
};

export type ApiErrorCode = keyof typeof import('./i18n/fa').fa.apiErrors | 'network';
