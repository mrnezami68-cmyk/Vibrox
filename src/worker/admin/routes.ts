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
import { APP_VERSION } from '../version';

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

/**
 * گام ۸ — دانلود پشتیبان کامل داده با یک کلیک (فقط مدیر).
 * allowlist صریح: بدون password_hash، بدون token_hash، بدون نشست‌ها/تلاش‌های
 * ورود/بازنشانی رمز و بدون جدول‌های بدون استفاده.
 */
/** BLOB از D1 با instanceof قابل تشخیص نیست؛ از SQL با hex() می‌خوانیم و اینجا decode می‌کنیم. */
function hexToBase64(hex: string): string {
  let bin = '';
  for (let i = 0; i + 1 < hex.length; i += 2) bin += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16));
  return btoa(bin);
}

adminRoutes.get('/backup', requireAdmin, async (c) => {
  const db = c.env.DB;
  const all = async <T>(sql: string, ...binds: unknown[]): Promise<T[]> =>
    (await db.prepare(sql).bind(...binds).all<T>()).results;

  const users = await all<{ id: string; email: string; name: string; role: string; created_at: string; updated_at: string }>(
    'SELECT id, email, name, role, created_at, updated_at FROM users',
  );
  const invites = await all(
    'SELECT id, email, created_by, expires_at, used_at, created_at FROM invites',
  );
  const projects = await all('SELECT * FROM projects');
  const projectMembers = await all('SELECT * FROM project_members');
  const phases = await all('SELECT * FROM phases');
  const phaseTags = await all('SELECT * FROM phase_tags');
  const tags = await all('SELECT * FROM tags');
  const cardTags = await all('SELECT * FROM card_tags');
  const canvases = await all('SELECT * FROM canvases');
  const messages = await all('SELECT * FROM messages');
  const proposals = await all('SELECT * FROM phase_change_proposals');
  const files = await all<{ id: string; phase_id: string; project_id: string; name: string; size: number; content_hex: string; uploaded_by: string; created_at: string }>(
    'SELECT id, phase_id, project_id, name, size, hex(content) AS content_hex, uploaded_by, created_at FROM phase_files',
  );
  const userStars = await all('SELECT * FROM user_stars');
  const settings = await all('SELECT * FROM settings');

  const payload = {
    service: 'shared-canvas-backup',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      users,
      invites,
      projects,
      project_members: projectMembers,
      phases,
      phase_tags: phaseTags,
      tags,
      card_tags: cardTags,
      canvases,
      messages,
      phase_change_proposals: proposals,
      phase_files: files.map((f) => ({
        id: f.id,
        phase_id: f.phase_id,
        project_id: f.project_id,
        name: f.name,
        size: f.size,
        content: hexToBase64(f.content_hex ?? ''),
        uploaded_by: f.uploaded_by,
        created_at: f.created_at,
      })),
      user_stars: userStars,
      settings,
    },
  };

  const date = new Date().toISOString().slice(0, 10);
  return c.body(JSON.stringify(payload, null, 2), 200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="shared-canvas-backup-${date}.json"`,
  });
});
