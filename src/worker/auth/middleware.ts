/**
 * میان‌افزارهای احراز هویت:
 * - loadUser: خواندن کوکی نشست، یافتن کاربر، تمدید کشویی نشست.
 * - requireAuth / requireAdmin: دروازه دسترسی روت‌ها.
 * - csrfGuard: بررسی Origin روی درخواست‌های تغییردهنده (به‌همراه SameSite=Lax).
 */
import type { Context, Next } from 'hono';
import type { AppEnv } from '../types';
import type { UserRow } from '../db/access';
import { getSessionWithUser, extendSession, deleteSession } from '../db/access';
import { addDays, buildSessionCookie, hashToken, readSessionCookie } from './session';

export function apiError(c: Context<AppEnv>, status: number, code: string) {
  return c.json({ ok: false, error: code }, status as 400);
}

export function parseSkills(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** DTO امن کاربر برای پاسخ API — هرگز password_hash یا خود BLOB عکس برنمی‌گردد. */
export function publicUser(
  row: UserRow,
  stars: number,
  opts?: { includeLastLogin?: boolean; lastLoginOverride?: string | null },
) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    bio: row.bio,
    skills: parseSkills(row.skills),
    hasAvatar: row.avatar !== null && row.avatar !== undefined,
    avatarUpdatedAt: row.avatar_updated_at,
    stars,
    createdAt: row.created_at,
    ...(opts?.includeLastLogin
      ? { lastLoginAt: opts.lastLoginOverride !== undefined ? opts.lastLoginOverride : row.last_login_at }
      : {}),
  };
}

export async function loadUser(c: Context<AppEnv>, next: Next) {
  const rawToken = readSessionCookie(c.req.header('Cookie') ?? null);
  if (rawToken) {
    const tokenHash = await hashToken(rawToken);
    const found = await getSessionWithUser(c.env.DB, tokenHash);
    if (found) {
      const now = new Date();
      const expiresMs = Date.parse(found.session.expires_at);
      if (expiresMs > now.getTime()) {
        c.set('user', found.user);
        c.set('session', found.session);
        c.set('rawToken', rawToken);
        // تمدید کشویی: وقتی کمتر از نصف مدت باقی مانده، کامل تمدید می‌شود.
        const durationMs = found.session.duration_days * 24 * 60 * 60 * 1000;
        if (expiresMs - now.getTime() < durationMs / 2) {
          const newExpiry = addDays(now, found.session.duration_days).toISOString();
          await extendSession(c.env.DB, tokenHash, newExpiry, now.toISOString());
          c.header('Set-Cookie', buildSessionCookie(rawToken, found.session.duration_days));
        }
      } else {
        // نشست منقضی: پاک‌سازی تا جدول تمیز بماند؛ کاربر فقط دوباره وارد می‌شود.
        await deleteSession(c.env.DB, tokenHash);
      }
    }
  }
  await next();
}

export async function requireAuth(c: Context<AppEnv>, next: Next) {
  if (!c.get('user')) return apiError(c, 401, 'unauthorized');
  await next();
}

export async function requireAdmin(c: Context<AppEnv>, next: Next) {
  const user = c.get('user');
  if (!user) return apiError(c, 401, 'unauthorized');
  if (user.role !== 'admin') return apiError(c, 403, 'forbidden');
  await next();
}

/** روی POST/PUT/PATCH/DELETE هاست Origin باید با هاست درخواست برابر باشد. */
export async function csrfGuard(c: Context<AppEnv>, next: Next) {
  const method = c.req.method.toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    const origin = c.req.header('Origin');
    if (!origin) return apiError(c, 403, 'csrf');
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return apiError(c, 403, 'csrf');
    }
    if (originHost !== new URL(c.req.url).host) return apiError(c, 403, 'csrf');
  }
  await next();
}
