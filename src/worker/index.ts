import { Hono } from 'hono';
import { ensureMigrations } from './db/migrations';
import type { AppEnv } from './types';
import { csrfGuard, loadUser } from './auth/middleware';
import { authRoutes } from './auth/routes';
import { APP_VERSION } from './version';
import { userRoutes } from './users/routes';
import { adminRoutes } from './admin/routes';
import { projectsRoutes } from './projects/routes';
import { phasesRoutes } from './projects/phases';
import { tagsRoutes } from './projects/tags';
import { filesRoutes } from './projects/files';
import { messagesRoutes } from './projects/messages';
import { ProjectRoom } from './projects/room';
import { canvasRoutes } from './projects/canvas';
import { searchRoutes } from './projects/search';

/**
 * Worker تک‌ورودی برنامه.
 * گام ۳: احراز هویت داخلی و مدیریت کاربران روی مهاجرت توکار و لایه دسترسی مرکزی.
 * پروژه‌ها در گام ۴ و همگام‌سازی زنده در گام ۶ می‌آیند.
 */

// کلاس Durable Object از زیرگام ۴.۱ در room.ts پیاده شده و از entry بازصادر
// می‌شود تا wrangler آن را با نام ProjectRoom پیدا کند.
export { ProjectRoom };

const app = new Hono<AppEnv>();

// همه مسیرهای API اول مهاجرت‌های دیتابیس را مطمئن می‌شوند (یک‌بار در هر isolate).
app.use('/api/*', async (c, next) => {
  await ensureMigrations(c.env.DB);
  await next();
});

// پاسخ‌های JSON پیش‌فرض بدون کش مرورگر (به‌جز عکس پروفایل که خودش هدر کش می‌گذارد).
app.use('/api/*', async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});

app.use('/api/*', csrfGuard);
app.use('/api/*', loadUser);

app.route('/api/auth', authRoutes);
app.route('/api/users', userRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/projects', projectsRoutes);
app.route('/api/projects', phasesRoutes);
app.route('/api/projects', tagsRoutes);
app.route('/api/projects', filesRoutes);
app.route('/api/projects', messagesRoutes);
app.route('/api/projects', canvasRoutes);
app.route('/api/projects', searchRoutes);

app.get('/api/health', (c) =>
  c.json({ ok: true, service: 'shared-canvas', step: 4, realtime: 'ws', version: APP_VERSION }),
);

app.get('/api/health/bindings', (c) =>
  c.json({
    ok: true,
    bindings: {
      DB: Boolean(c.env.DB),
      PROJECT_ROOM: Boolean(c.env.PROJECT_ROOM),
      ASSETS: Boolean(c.env.ASSETS),
    },
  }),
);

/** فقط تعداد مهاجرت‌های اجراشده را برمی‌گرداند؛ هیچ داده کاربری را افشا نمی‌کند. */
app.get('/api/health/db', async (c) => {
  const migrationsApplied = await ensureMigrations(c.env.DB);
  return c.json({ ok: true, step: 4, migrationsApplied });
});


export default app;
