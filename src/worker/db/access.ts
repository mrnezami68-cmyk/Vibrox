/**
 * لایه دسترسی مرکزی به دیتابیس.
 *
 * D1 سیاست RLS ندارد؛ پس تنها مسیر مجاز کوئری، همین توابع repository است.
 * همه کوئری‌های مربوط به یک پروژه باید عضویت کاربر در آن پروژه را با JOIN روی
 * project_members بررسی کنند. روت‌ها نباید مستقیم env.DB.prepare بزنند.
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

/**
 * برای کاربر غیرعضو، پروژه «یافت نشد» تلقی می‌شود (404) تا وجود پروژه‌های
 * دیگران برای او افشا نشود. این رفتار عمدی و بخشی از مدل امنیتی است.
 */
export class ProjectAccessError extends Error {
  readonly status = 404;
  constructor() {
    super('Project not found');
  }
}

export async function getUserById(db: Db, userId: string): Promise<UserRow | null> {
  return db.prepare(`SELECT * FROM users WHERE id = ?`).bind(userId).first<UserRow>();
}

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
