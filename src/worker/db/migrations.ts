/**
 * مهاجرت توکار دیتابیس — بدون ترمینال و مستقل از مسیر استقرار.
 * هر مهاجرت یک بچ اتمیک است: همه DDLها + درج رکورد نسخه در یک batch اجرا می‌شوند؛
 * اگر وسط کار خطایی رخ دهد، کل مهاجرت rollback می‌شود. در رقابت دو isolate،
 * کلید یکتای نسخه در _migrations مانع اجرای دوباره می‌شود و بازنده دوباره می‌خواند.
 */

export interface Migration {
  version: string;
  name: string;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: '001',
    name: 'init_mvp_schema',
    statements: [
      `CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`,
      `CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      )`,
      `CREATE TABLE invites (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        email TEXT,
        created_by TEXT NOT NULL REFERENCES users(id),
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        archived_at TEXT,
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE project_members (
        project_id TEXT NOT NULL REFERENCES projects(id),
        user_id TEXT NOT NULL REFERENCES users(id),
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
        joined_at TEXT NOT NULL,
        PRIMARY KEY (project_id, user_id)
      )`,
      `CREATE TABLE cards (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        type TEXT NOT NULL DEFAULT 'idea' CHECK (type IN ('idea', 'question', 'decision', 'link', 'task')),
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        color TEXT,
        x REAL NOT NULL DEFAULT 0,
        y REAL NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE links (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        from_card_id TEXT NOT NULL REFERENCES cards(id),
        to_card_id TEXT NOT NULL REFERENCES cards(id),
        label TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, from_card_id, to_card_id, label)
      )`,
      `CREATE TABLE tags (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        name TEXT NOT NULL,
        color TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (project_id, name COLLATE NOCASE)
      )`,
      `CREATE TABLE card_tags (
        card_id TEXT NOT NULL REFERENCES cards(id),
        tag_id TEXT NOT NULL REFERENCES tags(id),
        PRIMARY KEY (card_id, tag_id)
      )`,
      `CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        card_id TEXT REFERENCES cards(id),
        user_id TEXT NOT NULL REFERENCES users(id),
        body TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_sessions_user ON sessions(user_id, expires_at)`,
      `CREATE INDEX idx_invites_expiry ON invites(expires_at)`,
      `CREATE INDEX idx_projects_created_by ON projects(created_by)`,
      `CREATE INDEX idx_project_members_user ON project_members(user_id)`,
      `CREATE INDEX idx_cards_project_updated ON cards(project_id, updated_at)`,
      `CREATE INDEX idx_cards_project_type ON cards(project_id, type)`,
      `CREATE INDEX idx_links_project ON links(project_id)`,
      `CREATE INDEX idx_links_from ON links(from_card_id)`,
      `CREATE INDEX idx_links_to ON links(to_card_id)`,
      `CREATE INDEX idx_tags_project ON tags(project_id)`,
      `CREATE INDEX idx_card_tags_tag ON card_tags(tag_id)`,
      `CREATE INDEX idx_messages_project_created ON messages(project_id, created_at)`,
      `CREATE INDEX idx_messages_card ON messages(card_id)`,
    ],
  },
  {
    version: '002',
    name: 'auth_users_profiles',
    statements: [
      `ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE users ADD COLUMN skills TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE users ADD COLUMN avatar BLOB`,
      `ALTER TABLE users ADD COLUMN avatar_updated_at TEXT`,
      `ALTER TABLE users ADD COLUMN last_login_at TEXT`,
      `ALTER TABLE users ADD COLUMN deleted_at TEXT`,
      `ALTER TABLE sessions ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 7`,
      `CREATE TABLE login_attempts (
        email TEXT NOT NULL COLLATE NOCASE,
        ip TEXT NOT NULL,
        failed_count INTEGER NOT NULL DEFAULT 0,
        first_failed_at TEXT NOT NULL,
        locked_until TEXT,
        PRIMARY KEY (email, ip)
      )`,
      `CREATE TABLE password_resets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE user_stars (
        from_user_id TEXT NOT NULL REFERENCES users(id),
        to_user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        PRIMARY KEY (from_user_id, to_user_id)
      )`,
      `CREATE INDEX idx_users_active ON users(deleted_at, role)`,
      `CREATE INDEX idx_password_resets_expiry ON password_resets(expires_at)`,
      `CREATE INDEX idx_user_stars_to ON user_stars(to_user_id)`,
      `INSERT OR IGNORE INTO settings (key, value) VALUES ('max_users', '5')`,
    ],
  },
];

async function appliedVersions(db: D1Database): Promise<Set<string>> {
  const rows = await db.prepare(`SELECT version FROM _migrations`).all<{ version: string }>();
  return new Set(rows.results.map((r) => r.version));
}

/** همه مهاجرت‌های مانده را به‌ترتیب اجرا می‌کند؛ خروجی: تعداد مهاجرت‌های اجراشده روی دیتابیس. */
export async function runMigrations(db: D1Database): Promise<number> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS _migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )`,
    )
    .run();

  const applied = await appliedVersions(db);

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;

    const statements = migration.statements.map((sql) => db.prepare(sql));
    statements.push(
      db
        .prepare(`INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)`)
        .bind(migration.version, migration.name, new Date().toISOString()),
    );

    try {
      await db.batch(statements);
      applied.add(migration.version);
    } catch (error) {
      // رقابت هم‌زمان: اگر isolate دیگری همین نسخه را ثبت کرده، ادامه می‌دهیم؛ وگرنه خطا واقعی است.
      const nowApplied = await appliedVersions(db);
      if (!nowApplied.has(migration.version)) throw error;
    }
  }

  return (await appliedVersions(db)).size;
}

let migrationsPromise: Promise<number> | null = null;

/**
 * اجرای مهاجرت حداکثر یک‌بار در هر isolate؛ درخواست‌های بعدی از کش همان isolate می‌گیرند.
 * در صورت خطا کش پاک می‌شود تا درخواست بعدی دوباره تلاش کند.
 */
export function ensureMigrations(db: D1Database): Promise<number> {
  if (!migrationsPromise) {
    migrationsPromise = runMigrations(db).catch((error) => {
      migrationsPromise = null;
      throw error;
    });
  }
  return migrationsPromise;
}
