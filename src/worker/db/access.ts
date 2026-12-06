/**
 * لایه دسترسی مرکزی به دیتابیس.
 *
 * D1 سیاست RLS ندارد؛ پس تنها مسیر مجاز کوئری، همین توابع repository است.
 * همه کوئری‌های مربوط به یک پروژه باید عضویت کاربر در آن پروژه را با JOIN روی
 * project_members بررسی کنند. روت‌ها نباید مستقیم env.DB.prepare بزنند.
 * کاربران حذف‌شده (deleted_at) از همه لیست‌ها و ورودها حذف‌اند.
 */

export type Db = D1Database | D1DatabaseSession;

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: 'admin' | 'member';
  created_at: string;
  updated_at: string;
  bio: string;
  skills: string;
  avatar: Uint8Array | null;
  avatar_updated_at: string | null;
  last_login_at: string | null;
  deleted_at: string | null;
}

export interface ProjectRow {
  id: string;
  name: string;
  description: string;
  status: string;
  archived_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  duration_days: number;
}

export interface InviteRow {
  id: string;
  token_hash: string;
  email: string | null;
  created_by: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface PasswordResetRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  created_by: string;
  created_at: string;
}

export interface LoginAttemptRow {
  email: string;
  ip: string;
  failed_count: number;
  first_failed_at: string;
  locked_until: string | null;
}

/** برای کاربر غیرعضو، پروژه «یافت نشد» تلقی می‌شود (404) تا وجود پروژه‌های
 *  دیگران برای او افشا نشود. این رفتار عمدی و بخشی از مدل امنیتی است. */
export class ProjectAccessError extends Error {
  readonly status = 404;
  constructor() {
    super('Project not found');
  }
}

/* ---------------- کاربران ---------------- */

const ACTIVE = `deleted_at IS NULL`;

export async function getUserById(db: Db, userId: string): Promise<UserRow | null> {
  return db.prepare(`SELECT * FROM users WHERE id = ? AND ${ACTIVE}`).bind(userId).first<UserRow>();
}

export async function getUserByEmail(db: Db, email: string): Promise<UserRow | null> {
  return db
    .prepare(`SELECT * FROM users WHERE email = ? COLLATE NOCASE AND ${ACTIVE}`)
    .bind(email)
    .first<UserRow>();
}

export async function countActiveUsers(db: Db): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM users WHERE ${ACTIVE}`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function countActiveAdmins(db: Db): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM users WHERE ${ACTIVE} AND role = 'admin'`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function getSetting(db: Db, key: string): Promise<string | null> {
  const row = await db.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function getMaxUsers(db: Db): Promise<number> {
  const raw = await getSetting(db, 'max_users');
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 5;
}

export interface NewUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: 'admin' | 'member';
  now: string;
}

/** ساخت اولین مدیر به‌صورت اتمیک؛ فقط وقتی هیچ کاربر فعالی نیست. برمی‌گرداند ساخته شد یا نه. */
export async function createFirstAdmin(db: Db, u: NewUser): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM users WHERE ${ACTIVE})`,
    )
    .bind(u.id, u.email, u.name, u.passwordHash, u.role, u.now, u.now)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/**
 * ثبت‌نام با دعوت: اول توکن اتمیک مصرف می‌شود، بعد کاربر با چک سقف درج می‌شود.
 * اگر سقف پر بود یا ایمیل تکراری بود، دعوت آزاد می‌شود تا مصرف نشود.
 */
export async function registerWithInvite(
  db: Db,
  invite: InviteRow,
  u: NewUser,
): Promise<'ok' | 'cap' | 'email_taken' | 'invite_invalid'> {
  const now = u.now;
  const claimed = await db
    .prepare(
      `UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ? RETURNING id`,
    )
    .bind(now, invite.id, now)
    .first<{ id: string }>();
  if (!claimed) return 'invite_invalid';

  const release = async () => {
    await db.prepare(`UPDATE invites SET used_at = NULL WHERE id = ?`).bind(invite.id).run();
  };

  try {
    const result = await db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM users WHERE ${ACTIVE}) <
               (SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'max_users')`,
      )
      .bind(u.id, u.email, u.name, u.passwordHash, u.role, u.now, u.now)
      .run();
    if ((result.meta.changes ?? 0) === 0) {
      await release();
      return 'cap';
    }
  } catch (error) {
    await release();
    if (String(error).includes('UNIQUE')) return 'email_taken';
    throw error;
  }
  return 'ok';
}

export async function updatePasswordHash(db: Db, userId: string, hash: string, now: string): Promise<void> {
  await db.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`).bind(hash, now, userId).run();
}

export async function updateLastLogin(db: Db, userId: string, now: string): Promise<void> {
  await db.prepare(`UPDATE users SET last_login_at = ? WHERE id = ?`).bind(now, userId).run();
}

export async function updateUserProfile(
  db: Db,
  userId: string,
  fields: { name?: string; bio?: string; skills?: string[] },
  now: string,
): Promise<void> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (fields.name !== undefined) { sets.push('name = ?'); binds.push(fields.name); }
  if (fields.bio !== undefined) { sets.push('bio = ?'); binds.push(fields.bio); }
  if (fields.skills !== undefined) { sets.push('skills = ?'); binds.push(JSON.stringify(fields.skills)); }
  if (sets.length === 0) return;
  sets.push('updated_at = ?'); binds.push(now);
  binds.push(userId);
  await db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ? AND ${ACTIVE}`).bind(...binds).run();
}

export async function setUserAvatar(db: Db, userId: string, blob: Uint8Array, now: string): Promise<void> {
  await db
    .prepare(`UPDATE users SET avatar = ?, avatar_updated_at = ? WHERE id = ? AND ${ACTIVE}`)
    .bind(blob, now, userId)
    .run();
}

export async function clearUserAvatar(db: Db, userId: string): Promise<void> {
  await db
    .prepare(`UPDATE users SET avatar = NULL, avatar_updated_at = NULL WHERE id = ? AND ${ACTIVE}`)
    .bind(userId)
    .run();
}

/** حذف نرم: کاربر از همه جا ناپدید می‌شود ولی ردیفش برای حفظ ارجاع محتوا می‌ماند. */
export async function softDeleteUser(db: Db, userId: string, now: string): Promise<void> {
  await db
    .prepare(
      `UPDATE users
       SET deleted_at = ?, email = ?, name = 'کاربر حذف‌شده', bio = '', skills = '[]',
           avatar = NULL, avatar_updated_at = NULL, updated_at = ?
       WHERE id = ?`,
    )
    .bind(now, `deleted:${userId}@deleted.local`, now, userId)
    .run();
}

/* ---------------- نشست‌ها ---------------- */

export async function createSessionRow(
  db: Db,
  s: { tokenHash: string; userId: string; createdAt: string; expiresAt: string; durationDays: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at, duration_days)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(s.tokenHash, s.userId, s.createdAt, s.expiresAt, s.createdAt, s.durationDays)
    .run();
}

export async function getSessionWithUser(
  db: Db,
  tokenHash: string,
): Promise<{ session: SessionRow; user: UserRow } | null> {
  const row = await db
    .prepare(
      `SELECT s.token_hash, s.user_id, s.created_at, s.expires_at, s.last_seen_at, s.duration_days,
              u.id AS u_id, u.email, u.name, u.password_hash, u.role, u.created_at AS u_created_at,
              u.updated_at, u.bio, u.skills, u.avatar, u.avatar_updated_at, u.last_login_at, u.deleted_at
       FROM sessions s INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND u.deleted_at IS NULL`,
    )
    .bind(tokenHash)
    .first<Record<string, unknown>>();
  if (!row) return null;
  const session: SessionRow = {
    token_hash: row.token_hash as string,
    user_id: row.user_id as string,
    created_at: row.created_at as string,
    expires_at: row.expires_at as string,
    last_seen_at: row.last_seen_at as string,
    duration_days: row.duration_days as number,
  };
  const user: UserRow = {
    id: row.u_id as string,
    email: row.email as string,
    name: row.name as string,
    password_hash: row.password_hash as string,
    role: row.role as 'admin' | 'member',
    created_at: row.u_created_at as string,
    updated_at: row.updated_at as string,
    bio: row.bio as string,
    skills: row.skills as string,
    avatar: row.avatar as Uint8Array | null,
    avatar_updated_at: row.avatar_updated_at as string | null,
    last_login_at: row.last_login_at as string | null,
    deleted_at: row.deleted_at as string | null,
  };
  return { session, user };
}

export async function deleteSession(db: Db, tokenHash: string): Promise<void> {
  await db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(tokenHash).run();
}

export async function deleteUserSessions(db: Db, userId: string, exceptTokenHash?: string): Promise<void> {
  if (exceptTokenHash) {
    await db.prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?`).bind(userId, exceptTokenHash).run();
  } else {
    await db.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(userId).run();
  }
}

export async function extendSession(db: Db, tokenHash: string, expiresAt: string, lastSeenAt: string): Promise<void> {
  await db
    .prepare(`UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE token_hash = ?`)
    .bind(expiresAt, lastSeenAt, tokenHash)
    .run();
}

/* ---------------- تلاش‌های ورود ---------------- */

export async function getLoginAttempt(db: Db, email: string, ip: string): Promise<LoginAttemptRow | null> {
  return db
    .prepare(`SELECT * FROM login_attempts WHERE email = ? COLLATE NOCASE AND ip = ?`)
    .bind(email, ip)
    .first<LoginAttemptRow>();
}

export async function recordLoginFailure(db: Db, email: string, ip: string, now: string): Promise<LoginAttemptRow> {
  const WINDOW_MS = 15 * 60 * 1000;
  const existing = await getLoginAttempt(db, email, ip);
  let count: number;
  let first: string;
  if (!existing || Date.parse(now) - Date.parse(existing.first_failed_at) > WINDOW_MS) {
    count = 1;
    first = now;
  } else {
    count = existing.failed_count + 1;
    first = existing.first_failed_at;
  }
  const lockedUntil = count >= 5 ? new Date(Date.parse(now) + WINDOW_MS).toISOString() : null;
  await db
    .prepare(
      `INSERT INTO login_attempts (email, ip, failed_count, first_failed_at, locked_until)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(email, ip) DO UPDATE SET failed_count = excluded.failed_count,
         first_failed_at = excluded.first_failed_at, locked_until = excluded.locked_until`,
    )
    .bind(email, ip, count, first, lockedUntil)
    .run();
  return { email, ip, failed_count: count, first_failed_at: first, locked_until: lockedUntil };
}

export async function clearLoginAttempts(db: Db, email: string, ip: string): Promise<void> {
  await db.prepare(`DELETE FROM login_attempts WHERE email = ? COLLATE NOCASE AND ip = ?`).bind(email, ip).run();
}

/* ---------------- دعوت‌ها ---------------- */

export async function createInviteRow(db: Db, invite: InviteRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO invites (id, token_hash, email, created_by, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`,
    )
    .bind(invite.id, invite.token_hash, invite.email, invite.created_by, invite.expires_at, invite.created_at)
    .run();
}

export async function getInviteByTokenHash(db: Db, tokenHash: string): Promise<InviteRow | null> {
  return db.prepare(`SELECT * FROM invites WHERE token_hash = ?`).bind(tokenHash).first<InviteRow>();
}

export interface InviteListRow extends InviteRow {
  creator_name: string;
}

export async function listInvites(db: Db): Promise<InviteListRow[]> {
  const result = await db
    .prepare(
      `SELECT i.*, u.name AS creator_name
       FROM invites i INNER JOIN users u ON u.id = i.created_by
       ORDER BY i.created_at DESC`,
    )
    .all<InviteListRow>();
  return result.results;
}

/** فقط دعوت استفاده‌نشده حذف می‌شود؛ برمی‌گرداند حذف شد یا نه. */
export async function deleteInviteIfUnused(db: Db, inviteId: string): Promise<boolean> {
  const result = await db.prepare(`DELETE FROM invites WHERE id = ? AND used_at IS NULL`).bind(inviteId).run();
  return (result.meta.changes ?? 0) > 0;
}

/* ---------------- بازنشانی رمز ---------------- */

export async function createPasswordResetRow(db: Db, reset: PasswordResetRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO password_resets (id, user_id, token_hash, expires_at, used_at, created_by, created_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
    )
    .bind(reset.id, reset.user_id, reset.token_hash, reset.expires_at, reset.created_by, reset.created_at)
    .run();
}

export async function getPasswordResetByTokenHash(db: Db, tokenHash: string): Promise<PasswordResetRow | null> {
  return db.prepare(`SELECT * FROM password_resets WHERE token_hash = ?`).bind(tokenHash).first<PasswordResetRow>();
}

/** مصرف اتمیک توکن بازنشانی؛ فقط یک‌بار و فقط قبل از انقضا. */
export async function claimPasswordReset(db: Db, resetId: string, now: string): Promise<boolean> {
  const row = await db
    .prepare(
      `UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ? RETURNING id`,
    )
    .bind(now, resetId, now)
    .first<{ id: string }>();
  return row !== null;
}

export async function deleteUserPasswordResets(db: Db, userId: string): Promise<void> {
  await db.prepare(`DELETE FROM password_resets WHERE user_id = ?`).bind(userId).run();
}

/* ---------------- ستاره‌ها ---------------- */

export async function hasStar(db: Db, fromUserId: string, toUserId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS ok FROM user_stars WHERE from_user_id = ? AND to_user_id = ?`)
    .bind(fromUserId, toUserId)
    .first<{ ok: number }>();
  return row !== null;
}

export async function addStar(db: Db, fromUserId: string, toUserId: string, now: string): Promise<void> {
  await db
    .prepare(`INSERT OR IGNORE INTO user_stars (from_user_id, to_user_id, created_at) VALUES (?, ?, ?)`)
    .bind(fromUserId, toUserId, now)
    .run();
}

export async function removeStar(db: Db, fromUserId: string, toUserId: string): Promise<void> {
  await db.prepare(`DELETE FROM user_stars WHERE from_user_id = ? AND to_user_id = ?`).bind(fromUserId, toUserId).run();
}

export async function countStars(db: Db, userId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM user_stars WHERE to_user_id = ?`)
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/* ---------------- لیست‌ها و پروفایل ---------------- */

export interface UserListRow {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'member';
  created_at: string;
  last_login_at: string | null;
  has_avatar: number;
  avatar_updated_at: string | null;
  bio: string;
  skills: string;
  stars: number;
}

const USER_LIST_SELECT = `
  SELECT u.id, u.email, u.name, u.role, u.created_at, u.last_login_at,
         (u.avatar IS NOT NULL) AS has_avatar, u.avatar_updated_at, u.bio, u.skills,
         (SELECT COUNT(*) FROM user_stars s WHERE s.to_user_id = u.id) AS stars
  FROM users u
  WHERE u.deleted_at IS NULL`;

export async function listActiveUsersForAdmin(db: Db): Promise<UserListRow[]> {
  const result = await db
    .prepare(`${USER_LIST_SELECT} ORDER BY CASE u.role WHEN 'admin' THEN 0 ELSE 1 END, u.created_at ASC`)
    .all<UserListRow>();
  return result.results;
}

export async function listActiveUsersSummary(db: Db): Promise<UserListRow[]> {
  const result = await db
    .prepare(`${USER_LIST_SELECT} ORDER BY u.name COLLATE NOCASE ASC`)
    .all<UserListRow>();
  return result.results;
}

export interface ProjectRoleRow {
  project_id: string;
  project_name: string;
  role: string;
}

export async function listProjectRolesForUser(db: Db, userId: string): Promise<ProjectRoleRow[]> {
  const result = await db
    .prepare(
      `SELECT pm.project_id, p.name AS project_name, pm.role
       FROM project_members pm INNER JOIN projects p ON p.id = pm.project_id
       WHERE pm.user_id = ?
       ORDER BY p.updated_at DESC`,
    )
    .bind(userId)
    .all<ProjectRoleRow>();
  return result.results;
}

/* ---------------- پروژه‌ها (گام ۲) ---------------- */

/** پروژه فقط وقتی برگردانده می‌شود که کاربر عضو آن باشد؛ وگرنه null. */
export async function getProjectForUser(
  db: Db,
  userId: string,
  projectId: string,
): Promise<ProjectRow | null> {
  return db
    .prepare(
      `SELECT p.*
       FROM projects p
       INNER JOIN project_members pm ON pm.project_id = p.id
       WHERE p.id = ? AND pm.user_id = ?`,
    )
    .bind(projectId, userId)
    .first<ProjectRow>();
}

/** مثل getProjectForUser، ولی برای غیرعضو ProjectAccessError (404) پرتاب می‌کند. */
export async function requireProjectForUser(
  db: Db,
  userId: string,
  projectId: string,
): Promise<ProjectRow> {
  const project = await getProjectForUser(db, userId, projectId);
  if (!project) throw new ProjectAccessError();
  return project;
}

export async function isProjectMember(
  db: Db,
  userId: string,
  projectId: string,
): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS ok FROM project_members WHERE project_id = ? AND user_id = ?`)
    .bind(projectId, userId)
    .first<{ ok: number }>();
  return row !== null;
}

/** همه پروژه‌هایی که کاربر عضو آنهاست، از جدیدترین به‌روزرسانی. */
export async function listProjectsForUser(db: Db, userId: string): Promise<ProjectRow[]> {
  const result = await db
    .prepare(
      `SELECT p.*
       FROM projects p
       INNER JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ?
       ORDER BY p.updated_at DESC`,
    )
    .bind(userId)
    .all<ProjectRow>();
  return result.results;
}
