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
  goals: string;
  need: string;
  advantage: string;
  market: string;
  challenges: string;
  risks: string;
  deadline_at: string | null;
  cost_estimate_amount: number | null;
  cost_currency: string;
  cost_note: string;
  valuation_amount: number | null;
  valuation_currency: string;
  valuation_note: string;
  valuation_at: string | null;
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

/* ---------------- پروژه‌ها، شناسنامه، اعضا (گام ۴) ---------------- */

export interface PhaseRow {
  id: string;
  project_id: string;
  title: string;
  goals: string;
  estimated_days: number | null;
  status: 'planned' | 'active' | 'done';
  sort_order: number;
  links_json: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ProposalRow {
  id: string;
  project_id: string;
  phase_id: string | null;
  type: 'create' | 'edit' | 'delete';
  proposed_by: string;
  snapshot: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  reject_reason: string | null;
  created_at: string;
}

export interface ProposalListRow extends ProposalRow {
  proposer_name: string;
  phase_title: string | null;
}

export interface TagExtRow {
  id: string;
  project_id: string;
  name: string;
  color: string | null;
  created_at: string;
  phases_count: number;
}

export interface PhaseFileMetaRow {
  id: string;
  phase_id: string;
  project_id: string;
  name: string;
  size: number;
  uploaded_by: string;
  uploaded_by_name: string;
  created_at: string;
}

export interface PhaseFileFullRow extends PhaseFileMetaRow {
  content: Uint8Array;
}

export interface MessageExtRow {
  id: string;
  project_id: string;
  phase_id: string | null;
  user_id: string;
  user_name: string;
  has_avatar: number;
  avatar_updated_at: string | null;
  body: string;
  created_at: string;
  deleted_at: string | null;
}

export interface DashboardProjectRow extends ProjectRow {
  my_role: string | null;
  phases_total: number;
  phases_done: number;
}

export interface MemberRow {
  user_id: string;
  name: string;
  email: string;
  role: string;
  joined_at: string;
  has_avatar: number;
  avatar_updated_at: string | null;
  skills: string;
  last_login_at: string | null;
  created_at: string;
  stars: number;
}

export interface ProjectFields {
  name?: string;
  description?: string;
  goals?: string;
  need?: string;
  advantage?: string;
  market?: string;
  challenges?: string;
  risks?: string;
  deadline_at?: string | null;
  cost_estimate_amount?: number | null;
  cost_currency?: string;
  cost_note?: string;
  valuation_amount?: number | null;
  valuation_currency?: string;
  valuation_note?: string;
  valuation_at?: string | null;
}

export async function createProjectWithOwner(
  db: Db,
  project: ProjectRow,
  ownerId: string,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO projects (id, name, description, status, archived_at, created_by, created_at, updated_at,
           goals, need, advantage, market, challenges, risks, deadline_at,
           cost_estimate_amount, cost_currency, cost_note,
           valuation_amount, valuation_currency, valuation_note, valuation_at)
         VALUES (?, ?, ?, 'active', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        project.id, project.name, project.description, project.created_by, project.created_at, project.updated_at,
        project.goals, project.need, project.advantage, project.market, project.challenges, project.risks,
        project.deadline_at, project.cost_estimate_amount, project.cost_currency, project.cost_note,
        project.valuation_amount, project.valuation_currency, project.valuation_note, project.valuation_at,
      ),
    db
      .prepare(`INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)`)
      .bind(project.id, ownerId, project.created_at),
  ]);
}

export async function getProjectRow(db: Db, projectId: string): Promise<ProjectRow | null> {
  return db.prepare(`SELECT * FROM projects WHERE id = ?`).bind(projectId).first<ProjectRow>();
}

export async function updateProjectFields(db: Db, projectId: string, fields: ProjectFields, now: string): Promise<void> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  const allowed: (keyof ProjectFields)[] = [
    'name', 'description', 'goals', 'need', 'advantage', 'market', 'challenges', 'risks',
    'deadline_at', 'cost_estimate_amount', 'cost_currency', 'cost_note',
    'valuation_amount', 'valuation_currency', 'valuation_note', 'valuation_at',
  ];
  for (const key of allowed) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = ?`);
      binds.push(fields[key]);
    }
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  binds.push(now, projectId);
  await db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
}

export async function setProjectArchived(db: Db, projectId: string, archivedAt: string | null, now: string): Promise<void> {
  await db
    .prepare(`UPDATE projects SET archived_at = ?, status = ?, updated_at = ? WHERE id = ?`)
    .bind(archivedAt, archivedAt ? 'archived' : 'active', now, projectId)
    .run();
}

export async function listProjectsForDashboard(
  db: Db,
  userId: string,
  opts: { isSiteAdmin: boolean; archived: boolean | null; q: string | null },
): Promise<DashboardProjectRow[]> {
  const conditions: string[] = [];
  const binds: unknown[] = [];
  if (opts.archived === true) conditions.push('p.archived_at IS NOT NULL');
  else if (opts.archived === false) conditions.push('p.archived_at IS NULL');
  if (opts.q) {
    conditions.push('instr(lower(p.name), lower(?)) > 0');
    binds.push(opts.q);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const join = opts.isSiteAdmin
    ? 'LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?'
    : 'INNER JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?';
  const result = await db
    .prepare(
      `SELECT p.*, pm.role AS my_role,
              (SELECT COUNT(*) FROM phases ph WHERE ph.project_id = p.id) AS phases_total,
              (SELECT COUNT(*) FROM phases ph WHERE ph.project_id = p.id AND ph.status = 'done') AS phases_done
       FROM projects p
       ${join}
       ${where}
       ORDER BY p.updated_at DESC`,
    )
    .bind(userId, ...binds)
    .all<DashboardProjectRow>();
  return result.results;
}

export interface MemberSummaryRow {
  project_id: string;
  user_id: string;
  name: string;
  has_avatar: number;
  avatar_updated_at: string | null;
}

export async function listMemberSummaries(db: Db, projectIds: string[]): Promise<MemberSummaryRow[]> {
  if (projectIds.length === 0) return [];
  const placeholders = projectIds.map(() => '?').join(', ');
  const result = await db
    .prepare(
      `SELECT pm.project_id, u.id AS user_id, u.name, (u.avatar IS NOT NULL) AS has_avatar, u.avatar_updated_at
       FROM project_members pm INNER JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id IN (${placeholders}) AND u.deleted_at IS NULL
       ORDER BY pm.joined_at ASC`,
    )
    .bind(...projectIds)
    .all<MemberSummaryRow>();
  return result.results;
}

export async function getMembership(db: Db, projectId: string, userId: string): Promise<{ role: string; joined_at: string } | null> {
  return db
    .prepare(`SELECT role, joined_at FROM project_members WHERE project_id = ? AND user_id = ?`)
    .bind(projectId, userId)
    .first<{ role: string; joined_at: string }>();
}

export async function countOwners(db: Db, projectId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM project_members WHERE project_id = ? AND role = 'owner'`)
    .bind(projectId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function listMembers(db: Db, projectId: string): Promise<MemberRow[]> {
  const result = await db
    .prepare(
      `SELECT pm.user_id, u.name, u.email, pm.role, pm.joined_at,
              (u.avatar IS NOT NULL) AS has_avatar, u.avatar_updated_at, u.skills,
              u.last_login_at, u.created_at,
              (SELECT COUNT(*) FROM user_stars s WHERE s.to_user_id = u.id) AS stars
       FROM project_members pm INNER JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ? AND u.deleted_at IS NULL
       ORDER BY CASE pm.role WHEN 'owner' THEN 0 ELSE 1 END, pm.joined_at ASC`,
    )
    .bind(projectId)
    .all<MemberRow>();
  return result.results;
}

export async function addMember(db: Db, projectId: string, userId: string, role: string, now: string): Promise<void> {
  await db
    .prepare(`INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)`)
    .bind(projectId, userId, role, now)
    .run();
}

export async function updateMemberRole(db: Db, projectId: string, userId: string, role: string): Promise<void> {
  await db.prepare(`UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?`).bind(role, projectId, userId).run();
}

export async function removeMember(db: Db, projectId: string, userId: string): Promise<void> {
  await db.prepare(`DELETE FROM project_members WHERE project_id = ? AND user_id = ?`).bind(projectId, userId).run();
}

/* ---------------- فازها ---------------- */

export async function createPhaseRow(db: Db, phase: PhaseRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO phases (id, project_id, title, goals, estimated_days, status, sort_order, links_json, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(phase.id, phase.project_id, phase.title, phase.goals, phase.estimated_days, phase.status, phase.sort_order, phase.links_json, phase.created_by, phase.created_at, phase.updated_at)
    .run();
}

export async function getPhaseRow(db: Db, phaseId: string): Promise<PhaseRow | null> {
  return db.prepare(`SELECT * FROM phases WHERE id = ?`).bind(phaseId).first<PhaseRow>();
}

export async function listPhases(db: Db, projectId: string): Promise<PhaseRow[]> {
  const result = await db
    .prepare(`SELECT * FROM phases WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC`)
    .bind(projectId)
    .all<PhaseRow>();
  return result.results;
}

export interface PhaseFieldValues {
  title?: string;
  goals?: string;
  estimated_days?: number | null;
  status?: 'planned' | 'active' | 'done';
  sort_order?: number;
  links_json?: string;
}

export async function updatePhaseRow(db: Db, phaseId: string, fields: PhaseFieldValues, now: string): Promise<void> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  const allowed: (keyof PhaseFieldValues)[] = ['title', 'goals', 'estimated_days', 'status', 'sort_order', 'links_json'];
  for (const key of allowed) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = ?`);
      binds.push(fields[key]);
    }
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  binds.push(now, phaseId);
  await db.prepare(`UPDATE phases SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
}

/** حذف آبشاری فاز: پیام‌ها، فایل‌ها، تگ‌ها، پیشنهادها و خودش — در یک بچ اتمیک. */
export async function deletePhaseCascade(db: Db, phaseId: string): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM messages WHERE phase_id = ?`).bind(phaseId),
    db.prepare(`DELETE FROM phase_files WHERE phase_id = ?`).bind(phaseId),
    db.prepare(`DELETE FROM phase_tags WHERE phase_id = ?`).bind(phaseId),
    db.prepare(`DELETE FROM phase_change_proposals WHERE phase_id = ?`).bind(phaseId),
    db.prepare(`DELETE FROM phases WHERE id = ?`).bind(phaseId),
  ]);
}

export async function setPhaseTags(db: Db, phaseId: string, tagIds: string[]): Promise<void> {
  const stmts = [db.prepare(`DELETE FROM phase_tags WHERE phase_id = ?`).bind(phaseId)];
  for (const tagId of tagIds) {
    stmts.push(db.prepare(`INSERT OR IGNORE INTO phase_tags (phase_id, tag_id) VALUES (?, ?)`).bind(phaseId, tagId));
  }
  await db.batch(stmts);
}

export interface PhaseTagJoinRow {
  phase_id: string;
  tag_id: string;
  name: string;
  color: string | null;
}

export async function listPhaseTags(db: Db, projectId: string): Promise<PhaseTagJoinRow[]> {
  const result = await db
    .prepare(
      `SELECT pt.phase_id, pt.tag_id, t.name, t.color
       FROM phase_tags pt
       INNER JOIN tags t ON t.id = pt.tag_id
       INNER JOIN phases ph ON ph.id = pt.phase_id
       WHERE ph.project_id = ?`,
    )
    .bind(projectId)
    .all<PhaseTagJoinRow>();
  return result.results;
}

/* ---------------- پیشنهادهای تغییر فاز ---------------- */

export async function createProposalRow(db: Db, proposal: ProposalRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO phase_change_proposals (id, project_id, phase_id, type, proposed_by, snapshot, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
    )
    .bind(proposal.id, proposal.project_id, proposal.phase_id, proposal.type, proposal.proposed_by, proposal.snapshot, proposal.created_at)
    .run();
}

export async function getProposalRow(db: Db, proposalId: string): Promise<ProposalRow | null> {
  return db.prepare(`SELECT * FROM phase_change_proposals WHERE id = ?`).bind(proposalId).first<ProposalRow>();
}

export async function getPendingProposalForPhase(db: Db, phaseId: string): Promise<ProposalRow | null> {
  return db
    .prepare(
      `SELECT * FROM phase_change_proposals WHERE phase_id = ? AND status = 'pending' AND type IN ('edit', 'delete') ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(phaseId)
    .first<ProposalRow>();
}

export async function listProposals(
  db: Db,
  projectId: string,
  opts: { onlyUserId?: string; status?: string },
): Promise<ProposalListRow[]> {
  const conditions = ['pr.project_id = ?'];
  const binds: unknown[] = [projectId];
  if (opts.onlyUserId) {
    conditions.push('pr.proposed_by = ?');
    binds.push(opts.onlyUserId);
  }
  if (opts.status) {
    conditions.push('pr.status = ?');
    binds.push(opts.status);
  }
  const result = await db
    .prepare(
      `SELECT pr.*, u.name AS proposer_name, ph.title AS phase_title
       FROM phase_change_proposals pr
       INNER JOIN users u ON u.id = pr.proposed_by
       LEFT JOIN phases ph ON ph.id = pr.phase_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY CASE pr.status WHEN 'pending' THEN 0 ELSE 1 END, pr.created_at DESC
       LIMIT 100`,
    )
    .bind(...binds)
    .all<ProposalListRow>();
  return result.results;
}

export async function updateProposalReview(
  db: Db,
  proposalId: string,
  status: 'approved' | 'rejected',
  reviewedBy: string,
  reviewedAt: string,
  rejectReason: string | null,
): Promise<void> {
  await db
    .prepare(`UPDATE phase_change_proposals SET status = ?, reviewed_by = ?, reviewed_at = ?, reject_reason = ? WHERE id = ?`)
    .bind(status, reviewedBy, reviewedAt, rejectReason, proposalId)
    .run();
}

/* ---------------- تگ‌ها ---------------- */

export async function createTagRow(db: Db, tag: { id: string; project_id: string; name: string; color: string | null; created_at: string }): Promise<void> {
  await db
    .prepare(`INSERT INTO tags (id, project_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(tag.id, tag.project_id, tag.name, tag.color, tag.created_at)
    .run();
}

export async function listTags(db: Db, projectId: string): Promise<TagExtRow[]> {
  const result = await db
    .prepare(
      `SELECT t.*, (SELECT COUNT(*) FROM phase_tags pt WHERE pt.tag_id = t.id) AS phases_count
       FROM tags t WHERE t.project_id = ? ORDER BY t.name COLLATE NOCASE ASC`,
    )
    .bind(projectId)
    .all<TagExtRow>();
  return result.results;
}

export async function getTagRow(db: Db, tagId: string): Promise<TagExtRow | null> {
  const row = await db
    .prepare(
      `SELECT t.*, (SELECT COUNT(*) FROM phase_tags pt WHERE pt.tag_id = t.id) AS phases_count FROM tags t WHERE t.id = ?`,
    )
    .bind(tagId)
    .first<TagExtRow>();
  return row;
}

export async function updateTagRow(db: Db, tagId: string, name: string, color: string | null): Promise<void> {
  await db.prepare(`UPDATE tags SET name = ?, color = ? WHERE id = ?`).bind(name, color, tagId).run();
}

export async function deleteTagCascade(db: Db, tagId: string): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM phase_tags WHERE tag_id = ?`).bind(tagId),
    db.prepare(`DELETE FROM card_tags WHERE tag_id = ?`).bind(tagId),
    db.prepare(`DELETE FROM tags WHERE id = ?`).bind(tagId),
  ]);
}

/* ---------------- فایل‌های فاز ---------------- */

export async function createPhaseFileRow(
  db: Db,
  file: { id: string; phase_id: string; project_id: string; name: string; size: number; content: Uint8Array; uploaded_by: string; created_at: string },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO phase_files (id, phase_id, project_id, name, size, content, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(file.id, file.phase_id, file.project_id, file.name, file.size, file.content, file.uploaded_by, file.created_at)
    .run();
}

export async function listPhaseFiles(db: Db, phaseId: string): Promise<PhaseFileMetaRow[]> {
  const result = await db
    .prepare(
      `SELECT f.id, f.phase_id, f.project_id, f.name, f.size, f.uploaded_by, u.name AS uploaded_by_name, f.created_at
       FROM phase_files f INNER JOIN users u ON u.id = f.uploaded_by
       WHERE f.phase_id = ?
       ORDER BY f.created_at ASC`,
    )
    .bind(phaseId)
    .all<PhaseFileMetaRow>();
  return result.results;
}

/** ممیزی PERF-UX (P-7): همهٔ فایل‌های فازهای یک پروژه در یک کوئری — جایگزین N+1. */
export async function listProjectPhaseFiles(db: Db, projectId: string): Promise<PhaseFileMetaRow[]> {
  const result = await db
    .prepare(
      `SELECT f.id, f.phase_id, f.project_id, f.name, f.size, f.uploaded_by, u.name AS uploaded_by_name, f.created_at
       FROM phase_files f INNER JOIN users u ON u.id = f.uploaded_by
       WHERE f.project_id = ?
       ORDER BY f.created_at ASC`,
    )
    .bind(projectId)
    .all<PhaseFileMetaRow>();
  return result.results;
}

/** محتوای همهٔ فایل‌های یک فاز در یک کوئری — برای خروجی MD (بدون N+1). */
export async function listPhaseFilesWithContent(db: Db, phaseId: string): Promise<PhaseFileFullRow[]> {
  const result = await db
    .prepare(
      `SELECT f.id, f.phase_id, f.project_id, f.name, f.size, f.uploaded_by, u.name AS uploaded_by_name, f.created_at, f.content
       FROM phase_files f INNER JOIN users u ON u.id = f.uploaded_by
       WHERE f.phase_id = ?
       ORDER BY f.created_at ASC`,
    )
    .bind(phaseId)
    .all<PhaseFileFullRow>();
  return result.results;
}

export async function getPhaseFileRow(db: Db, fileId: string): Promise<PhaseFileFullRow | null> {
  const row = await db
    .prepare(
      `SELECT f.id, f.phase_id, f.project_id, f.name, f.size, f.uploaded_by, u.name AS uploaded_by_name, f.created_at, f.content
       FROM phase_files f INNER JOIN users u ON u.id = f.uploaded_by
       WHERE f.id = ?`,
    )
    .bind(fileId)
    .first<PhaseFileFullRow>();
  return row;
}

export async function deletePhaseFileRow(db: Db, fileId: string): Promise<void> {
  await db.prepare(`DELETE FROM phase_files WHERE id = ?`).bind(fileId).run();
}

/* ---------------- پیام‌ها ---------------- */

export async function listMessages(
  db: Db,
  projectId: string,
  phaseId: string | null,
  after: string | null,
  before: string | null,
  limit: number,
): Promise<MessageExtRow[]> {
  const conditions = ['m.project_id = ?'];
  const binds: unknown[] = [projectId];
  if (phaseId) {
    conditions.push('m.phase_id = ?');
    binds.push(phaseId);
  } else {
    conditions.push('m.phase_id IS NULL');
  }
  if (after) {
    conditions.push('m.created_at > ?');
    binds.push(after);
  }
  if (before) {
    conditions.push('m.created_at < ?');
    binds.push(before);
  }
  // گام ۷: بدون after ← جدیدترین‌ها اول (DESC) و برعکس‌چینی برای نمایش؛
  // with after ← همان رفتار قدیمی ASC (پولینگ).
  const order = after ? 'm.created_at ASC, m.id ASC' : 'm.created_at DESC, m.id DESC';
  const result = await db
    .prepare(
      `SELECT m.id, m.project_id, m.phase_id, m.user_id, u.name AS user_name,
              (u.avatar IS NOT NULL) AS has_avatar, u.avatar_updated_at,
              m.body, m.created_at, m.deleted_at
       FROM messages m INNER JOIN users u ON u.id = m.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${order}
       LIMIT ?`,
    )
    .bind(...binds, limit)
    .all<MessageExtRow>();
  const rows = result.results;
  return after ? rows : rows.reverse();
}

/** گام ۷ — نشان خوانده‌نشدهٔ چت پروژه: پیام‌های بعد از آخرین مطالعه (یا عضویت). */
export async function countUnreadProjectMessages(
  db: Db,
  projectId: string,
  userId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM messages m
       INNER JOIN project_members pm ON pm.project_id = m.project_id AND pm.user_id = ?
       WHERE m.project_id = ? AND m.phase_id IS NULL AND m.deleted_at IS NULL
         AND m.created_at > COALESCE(pm.last_read_at, pm.joined_at)`,
    )
    .bind(userId, projectId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** گام ۷ — ثبت مطالعهٔ کاربر روی چت پروژه. */
export async function markProjectMessagesRead(
  db: Db,
  projectId: string,
  userId: string,
  now: string,
): Promise<void> {
  await db
    .prepare(`UPDATE project_members SET last_read_at = ? WHERE project_id = ? AND user_id = ?`)
    .bind(now, projectId, userId)
    .run();
}

export async function createMessageRow(
  db: Db,
  msg: { id: string; project_id: string; phase_id: string | null; user_id: string; body: string; created_at: string },
): Promise<void> {
  await db
    .prepare(`INSERT INTO messages (id, project_id, phase_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(msg.id, msg.project_id, msg.phase_id, msg.user_id, msg.body, msg.created_at)
    .run();
}

export async function getMessageRow(db: Db, messageId: string): Promise<MessageExtRow | null> {
  const row = await db
    .prepare(
      `SELECT m.id, m.project_id, m.phase_id, m.user_id, u.name AS user_name,
              (u.avatar IS NOT NULL) AS has_avatar, u.avatar_updated_at,
              m.body, m.created_at, m.deleted_at
       FROM messages m INNER JOIN users u ON u.id = m.user_id
       WHERE m.id = ?`,
    )
    .bind(messageId)
    .first<MessageExtRow>();
  return row;
}

export async function softDeleteMessage(db: Db, messageId: string, now: string): Promise<void> {
  await db.prepare(`UPDATE messages SET deleted_at = ? WHERE id = ?`).bind(now, messageId).run();
}


export interface CanvasRow {
  project_id: string;
  doc: string;
  updated_at: string;
  updated_by: string;
}

/** سند بوم پروژه — تا اولین ذخیره ردیفی وجود ندارد (null). */
export async function getCanvasRow(db: Db, projectId: string): Promise<CanvasRow | null> {
  return db
    .prepare(`SELECT project_id, doc, updated_at, updated_by FROM canvases WHERE project_id = ?`)
    .bind(projectId)
    .first<CanvasRow>();
}

export async function upsertCanvas(db: Db, row: CanvasRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO canvases (project_id, doc, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
         doc = excluded.doc, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .bind(row.project_id, row.doc, row.updated_at, row.updated_by)
    .run();
}
