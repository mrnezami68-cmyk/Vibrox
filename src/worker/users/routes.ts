/**
 * روت‌های کاربران و پروفایل گام ۳: دایرکتوری اعضا، پروفایل، ویرایش پروفایل خود،
 * آپلود/دریافت عکس پروفایل (با کش ETag) و ستاره.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import {
  addStar,
  clearUserAvatar,
  countStars,
  getUserById,
  hasStar,
  listActiveUsersSummary,
  listProjectRolesForUser,
  removeStar,
  setUserAvatar,
  updateUserProfile,
} from '../db/access';
import { apiError, parseSkills, publicUser, requireAuth } from '../auth/middleware';

export const userRoutes = new Hono<AppEnv>();

const MAX_AVATAR_BYTES = 100 * 1024;
const AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  bio: z.string().max(500).optional(),
  skills: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
});

function sniffMime(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'image/webp';
  return 'image/jpeg';
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** دایرکتوری خلاصه اعضا (برای صفحه اعضا و نمایش ستاره). */
userRoutes.get('/', requireAuth, async (c) => {
  const rows = await listActiveUsersSummary(c.env.DB);
  const users = rows.map((r) => ({
    id: r.id,
    name: r.name,
    role: r.role,
    skills: parseSkills(r.skills),
    hasAvatar: r.has_avatar === 1,
    avatarUpdatedAt: r.avatar_updated_at,
    stars: r.stars,
    createdAt: r.created_at,
  }));
  return c.json({ ok: true, users });
});

userRoutes.get('/me', requireAuth, async (c) => {
  const me = c.get('user');
  const fresh = (await getUserById(c.env.DB, me.id)) ?? me;
  const stars = await countStars(c.env.DB, me.id);
  return c.json({ ok: true, user: publicUser(fresh, stars, { includeLastLogin: true }) });
});

userRoutes.put('/me', requireAuth, async (c) => {
  const me = c.get('user');
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return apiError(c, 400, 'validation');
  }
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(c, 400, 'validation');
  const now = new Date().toISOString();
  await updateUserProfile(c.env.DB, me.id, parsed.data, now);
  const fresh = await getUserById(c.env.DB, me.id);
  if (!fresh) return apiError(c, 404, 'user_not_found');
  const stars = await countStars(c.env.DB, me.id);
  return c.json({ ok: true, user: publicUser(fresh, stars, { includeLastLogin: true }) });
});

userRoutes.post('/me/avatar', requireAuth, async (c) => {
  const me = c.get('user');
  let file: File | null = null;
  try {
    const form = await c.req.formData();
    const value: unknown = form.get('avatar');
    if (value && typeof value === 'object' && 'arrayBuffer' in (value as Record<string, unknown>)) {
      file = value as File;
    }
  } catch {
    return apiError(c, 400, 'invalid_avatar');
  }
  if (!file) return apiError(c, 400, 'invalid_avatar');
  if (file.size > MAX_AVATAR_BYTES) return apiError(c, 413, 'avatar_too_large');
  if (!AVATAR_TYPES.has(file.type)) return apiError(c, 400, 'invalid_avatar');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const now = new Date().toISOString();
  await setUserAvatar(c.env.DB, me.id, bytes, now);
  return c.json({ ok: true, avatarUpdatedAt: now });
});

userRoutes.delete('/me/avatar', requireAuth, async (c) => {
  const me = c.get('user');
  await clearUserAvatar(c.env.DB, me.id);
  return c.json({ ok: true });
});

userRoutes.get('/:id/avatar', requireAuth, async (c) => {
  const id = c.req.param('id') ?? '';
  const user = await getUserById(c.env.DB, id);
  if (!user || !user.avatar) return apiError(c, 404, 'not_found');
  const bytes = user.avatar instanceof Uint8Array ? user.avatar : new Uint8Array(user.avatar as ArrayBuffer);
  const etag = `"${await sha256Hex(bytes)}"`;
  if (c.req.header('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }
  return new Response(bytes as BodyInit, {
    headers: {
      'Content-Type': sniffMime(bytes),
      ETag: etag,
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

userRoutes.get('/:id', requireAuth, async (c) => {
  const me = c.get('user');
  const id = c.req.param('id') ?? '';
  const user = await getUserById(c.env.DB, id);
  if (!user) return apiError(c, 404, 'user_not_found');
  const stars = await countStars(c.env.DB, id);
  const starredByMe = me.id !== id ? await hasStar(c.env.DB, me.id, id) : false;
  const projectRoles = await listProjectRolesForUser(c.env.DB, id);
  const includeLastLogin = me.id === id || me.role === 'admin';
  return c.json({
    ok: true,
    user: publicUser(user, stars, { includeLastLogin }),
    starredByMe,
    projectRoles,
  });
});

userRoutes.post('/:id/star', requireAuth, async (c) => {
  const me = c.get('user');
  const id = c.req.param('id') ?? '';
  if (me.id === id) return apiError(c, 400, 'cannot_star_self');
  const target = await getUserById(c.env.DB, id);
  if (!target) return apiError(c, 404, 'user_not_found');
  const now = new Date().toISOString();
  let starred: boolean;
  if (await hasStar(c.env.DB, me.id, id)) {
    await removeStar(c.env.DB, me.id, id);
    starred = false;
  } else {
    await addStar(c.env.DB, me.id, id, now);
    starred = true;
  }
  const stars = await countStars(c.env.DB, id);
  return c.json({ ok: true, starred, stars });
});
