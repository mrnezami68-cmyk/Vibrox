/**
 * روت‌های احراز هویت گام ۳: setup (اولین مدیر)، login/logout، ثبت‌نام با دعوت،
 * بازنشانی رمز با لینک مدیر و تغییر رمز توسط خود کاربر.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import {
  clearLoginAttempts,
  countActiveUsers,
  countStars,
  createFirstAdmin,
  claimPasswordReset,
  deleteUserPasswordResets,
  deleteUserSessions,
  getInviteByTokenHash,
  getLoginAttempt,
  getPasswordResetByTokenHash,
  getUserByEmail,
  getUserById,
  recordLoginFailure,
  registerWithInvite,
  updateLastLogin,
  updatePasswordHash,
  createSessionRow,
  deleteSession,
} from '../db/access';
import { hashPassword, iterationsOf, PBKDF2_ITERATIONS, verifyDummy, verifyPassword } from './password';
import {
  addDays,
  buildSessionCookie,
  clearSessionCookie,
  DEFAULT_SESSION_DAYS,
  hashToken,
  randomToken,
  SESSION_DURATIONS,
  type SessionDurationDays,
} from './session';
import { apiError, publicUser, requireAuth } from './middleware';

const emailSchema = z.email();
const passwordSchema = z.string().min(10).max(200);
const nameSchema = z.string().trim().min(1).max(80);
const rememberDaysSchema = z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(30)]);

const setupSchema = z.object({ name: nameSchema, email: emailSchema, password: passwordSchema });
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
  rememberDays: rememberDaysSchema.optional(),
});
const registerSchema = z.object({
  token: z.string().min(10).max(500),
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  rememberDays: rememberDaysSchema.optional(),
});
const resetSchema = z.object({ token: z.string().min(10).max(500), password: passwordSchema });
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const authRoutes = new Hono<AppEnv>();

async function bodyJson(c: Context<AppEnv, any>) {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

async function startSession(
  c: Context<AppEnv, any>,
  userId: string,
  days: SessionDurationDays,
): Promise<void> {
  const now = new Date();
  const token = randomToken();
  const tokenHash = await hashToken(token);
  await createSessionRow(c.env.DB, {
    tokenHash,
    userId,
    createdAt: now.toISOString(),
    expiresAt: addDays(now, days).toISOString(),
    durationDays: days,
  });
  c.header('Set-Cookie', buildSessionCookie(token, days));
}

function clientIp(c: Context<AppEnv, any>): string {
  return c.req.header('CF-Connecting-IP') ?? 'unknown';
}

authRoutes.get('/state', async (c) => {
  const setupNeeded = (await countActiveUsers(c.env.DB)) === 0;
  const user = c.get('user');
  if (!user) return c.json({ ok: true, setupNeeded, user: null });
  const stars = await countStars(c.env.DB, user.id);
  return c.json({ ok: true, setupNeeded, user: publicUser(user, stars, { includeLastLogin: true }) });
});

authRoutes.post('/setup', async (c) => {
  const parsed = setupSchema.safeParse(await bodyJson(c));
  if (!parsed.success) return apiError(c, 400, 'validation');
  const { name, email, password } = parsed.data;
  if ((await countActiveUsers(c.env.DB)) > 0) return apiError(c, 403, 'setup_closed');
  const now = new Date().toISOString();
  const created = await createFirstAdmin(c.env.DB, {
    id: crypto.randomUUID(),
    email,
    name,
    passwordHash: await hashPassword(password),
    role: 'admin',
    now,
  });
  if (!created) return apiError(c, 403, 'setup_closed');
  const user = await getUserByEmail(c.env.DB, email);
  if (!user) return apiError(c, 500, 'internal');
  await startSession(c, user.id, DEFAULT_SESSION_DAYS);
  return c.json({ ok: true, user: publicUser(user, 0, { includeLastLogin: true }) });
});

authRoutes.post('/login', async (c) => {
  const parsed = loginSchema.safeParse(await bodyJson(c));
  if (!parsed.success) return apiError(c, 400, 'validation');
  const { email, password } = parsed.data;
  const days = parsed.data.rememberDays ?? DEFAULT_SESSION_DAYS;
  const now = new Date();
  const nowIso = now.toISOString();
  const ip = clientIp(c);

  const attempt = await getLoginAttempt(c.env.DB, email, ip);
  if (attempt?.locked_until && Date.parse(attempt.locked_until) > now.getTime()) {
    return apiError(c, 429, 'too_many_attempts');
  }

  const user = await getUserByEmail(c.env.DB, email);
  let valid = false;
  if (user) {
    valid = await verifyPassword(password, user.password_hash);
  } else {
    await verifyDummy(password);
  }
  if (!user || !valid) {
    await recordLoginFailure(c.env.DB, email, ip, nowIso);
    return apiError(c, 401, 'invalid_credentials');
  }

  await clearLoginAttempts(c.env.DB, email, ip);
  await updateLastLogin(c.env.DB, user.id, nowIso);
  // ارتقای تعداد تکرار هش هنگام ورود موفق
  if (iterationsOf(user.password_hash) < PBKDF2_ITERATIONS) {
    await updatePasswordHash(c.env.DB, user.id, await hashPassword(password), nowIso);
  }
  await startSession(c, user.id, days as SessionDurationDays);
  const stars = await countStars(c.env.DB, user.id);
  return c.json({
    ok: true,
    user: publicUser(user, stars, { includeLastLogin: true, lastLoginOverride: nowIso }),
  });
});

authRoutes.post('/logout', requireAuth, async (c) => {
  const session = c.get('session');
  if (session) await deleteSession(c.env.DB, session.token_hash);
  c.header('Set-Cookie', clearSessionCookie());
  return c.json({ ok: true });
});

authRoutes.get('/invite-preview', async (c) => {
  const token = c.req.query('token');
  if (!token) return c.json({ ok: true, valid: false });
  const invite = await getInviteByTokenHash(c.env.DB, await hashToken(token));
  const now = Date.now();
  const valid = !!invite && !invite.used_at && Date.parse(invite.expires_at) > now;
  if (!valid || !invite) return c.json({ ok: true, valid: false });
  const inviter = await getUserById(c.env.DB, invite.created_by);
  return c.json({ ok: true, valid: true, expiresAt: invite.expires_at, inviterName: inviter?.name ?? null });
});

authRoutes.post('/register', async (c) => {
  const parsed = registerSchema.safeParse(await bodyJson(c));
  if (!parsed.success) return apiError(c, 400, 'validation');
  const { token, name, email, password } = parsed.data;
  const days = parsed.data.rememberDays ?? DEFAULT_SESSION_DAYS;
  const now = new Date().toISOString();
  const invite = await getInviteByTokenHash(c.env.DB, await hashToken(token));
  if (!invite || invite.used_at || Date.parse(invite.expires_at) <= Date.now()) {
    return apiError(c, 401, 'invite_invalid');
  }
  const result = await registerWithInvite(c.env.DB, invite, {
    id: crypto.randomUUID(),
    email,
    name,
    passwordHash: await hashPassword(password),
    role: 'member',
    now,
  });
  if (result === 'cap') return apiError(c, 403, 'capacity_full');
  if (result === 'email_taken') return apiError(c, 409, 'email_taken');
  if (result !== 'ok') return apiError(c, 401, 'invite_invalid');
  const user = await getUserByEmail(c.env.DB, email);
  if (!user) return apiError(c, 500, 'internal');
  await updateLastLogin(c.env.DB, user.id, now);
  await startSession(c, user.id, days as SessionDurationDays);
  return c.json({
    ok: true,
    user: publicUser(user, 0, { includeLastLogin: true, lastLoginOverride: now }),
  });
});

authRoutes.post('/reset-password', async (c) => {
  const parsed = resetSchema.safeParse(await bodyJson(c));
  if (!parsed.success) return apiError(c, 400, 'validation');
  const { token, password } = parsed.data;
  const now = new Date().toISOString();
  const reset = await getPasswordResetByTokenHash(c.env.DB, await hashToken(token));
  if (!reset) return apiError(c, 401, 'invalid_token');
  const user = await getUserById(c.env.DB, reset.user_id);
  if (!user) return apiError(c, 401, 'invalid_token');
  const claimed = await claimPasswordReset(c.env.DB, reset.id, now);
  if (!claimed) return apiError(c, 401, 'invalid_token');
  await updatePasswordHash(c.env.DB, user.id, await hashPassword(password), now);
  await deleteUserSessions(c.env.DB, user.id);
  await deleteUserPasswordResets(c.env.DB, user.id);
  return c.json({ ok: true });
});

authRoutes.post('/change-password', requireAuth, async (c) => {
  const parsed = changePasswordSchema.safeParse(await bodyJson(c));
  if (!parsed.success) return apiError(c, 400, 'validation');
  const user = c.get('user');
  const session = c.get('session');
  const valid = await verifyPassword(parsed.data.currentPassword, user.password_hash);
  if (!valid) return apiError(c, 401, 'invalid_current_password');
  const now = new Date().toISOString();
  await updatePasswordHash(c.env.DB, user.id, await hashPassword(parsed.data.newPassword), now);
  await deleteUserSessions(c.env.DB, user.id, session?.token_hash);
  return c.json({ ok: true });
});

