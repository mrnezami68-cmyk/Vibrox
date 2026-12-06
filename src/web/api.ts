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
};

export type ApiErrorCode = keyof typeof import('./i18n/fa').fa.apiErrors | 'network';
