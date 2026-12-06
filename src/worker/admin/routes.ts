/**
 * روت‌های مدیریت مدیر گام ۳: لیست کاربران با آخرین ورود، حذف نرم کاربر،
 * لینک بازنشانی رمز و مدیریت دعوت‌ها.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import {
  countActiveAdmins,
  createInviteRow,
  createPasswordResetRow,
  deleteInviteIfUnused,
  deleteUserPasswordResets,
  deleteUserSessions,
  getUserById,
  listActiveUsersForAdmin,
  listInvites,
  softDeleteUser,
} from '../db/access';
import { hashToken, randomToken } from '../auth/session';
import { apiError, parseSkills, requireAdmin } from '../auth/middleware';

export const adminRoutes = new Hono<AppEnv>();

const inviteCreateSchema = z.object({ email: z.email().optional() });

adminRoutes.get('/users', requireAdmin, async (c) => {
  const rows = await listActiveUsersForAdmin(c.env.DB);
  const users = rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    createdAt: r.created_at,
    lastLoginAt: r.last_login_at,
    hasAvatar: r.has_avatar === 1,
    avatarUpdatedAt: r.avatar_updated_at,
    bio: r.bio,
    skills: parseSkills(r.skills),
    stars: r.stars,
  }));
  return c.json({ ok: true, users });
});

adminRoutes.delete('/users/:id', requireAdmin, async (c) => {
  const me = c.get('user');
  const id = c.req.param('id') ?? '';
  if (id === me.id) return apiError(c, 400, 'cannot_delete_self');
  const target = await getUserById(c.env.DB, id);
  if (!target) return apiError(c, 404, 'user_not_found');
  if (target.role === 'admin' && (await countActiveAdmins(c.env.DB)) <= 1) {
    return apiError(c, 400, 'cannot_delete_last_admin');
  }
  const now = new Date().toISOString();
  await softDeleteUser(c.env.DB, id, now);
  await deleteUserSessions(c.env.DB, id);
  await deleteUserPasswordResets(c.env.DB, id);
  return c.json({ ok: true });
});

adminRoutes.post('/users/:id/password-reset-link', requireAdmin, async (c) => {
  const me = c.get('user');
  const id = c.req.param('id') ?? '';
  const target = await getUserById(c.env.DB, id);
  if (!target) return apiError(c, 404, 'user_not_found');
  const now = new Date();
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  await createPasswordResetRow(c.env.DB, {
    id: crypto.randomUUID(),
    user_id: id,
    token_hash: await hashToken(token),
    expires_at: expiresAt,
    used_at: null,
    created_by: me.id,
    created_at: now.toISOString(),
  });
  const url = `${new URL(c.req.url).origin}/reset-password/${token}`;
  return c.json({ ok: true, url, expiresAt });
});

adminRoutes.get('/invites', requireAdmin, async (c) => {
  const rows = await listInvites(c.env.DB);
  const now = Date.now();
  const invites = rows.map((r) => ({
    id: r.id,
    email: r.email,
    createdBy: r.created_by,
    creatorName: r.creator_name,
    expiresAt: r.expires_at,
    usedAt: r.used_at,
    createdAt: r.created_at,
    status: r.used_at ? 'used' : Date.parse(r.expires_at) <= now ? 'expired' : 'open',
  }));
  return c.json({ ok: true, invites });
});

adminRoutes.post('/invites', requireAdmin, async (c) => {
  const me = c.get('user');
  let body: unknown = {};
  try {
    body = (await c.req.json()) ?? {};
  } catch {
    body = {};
  }
  const parsed = inviteCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const now = new Date();
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const id = crypto.randomUUID();
  await createInviteRow(c.env.DB, {
    id,
    token_hash: await hashToken(token),
    email: parsed.data.email ?? null,
    created_by: me.id,
    expires_at: expiresAt,
    used_at: null,
    created_at: now.toISOString(),
  });
  const url = `${new URL(c.req.url).origin}/invite/${token}`;
  return c.json({ ok: true, id, url, expiresAt });
});

adminRoutes.delete('/invites/:id', requireAdmin, async (c) => {
  const id = c.req.param('id') ?? '';
  const deleted = await deleteInviteIfUnused(c.env.DB, id);
  if (!deleted) {
    const rows = await listInvites(c.env.DB);
    if (!rows.some((r) => r.id === id)) return apiError(c, 404, 'not_found');
    return apiError(c, 400, 'invite_used');
  }
  return c.json({ ok: true });
});
