import { Hono } from 'hono';
import { DurableObject } from 'cloudflare:workers';
import { ensureMigrations } from './db/migrations';
import type { AppEnv } from './types';
import { csrfGuard, loadUser } from './auth/middleware';
import { authRoutes } from './auth/routes';
import { userRoutes } from './users/routes';
import { adminRoutes } from './admin/routes';
import { pbkdf2Derive } from './auth/password';

/**
 * Worker تک‌ورودی برنامه.
 * گام ۳: احراز هویت داخلی و مدیریت کاربران روی مهاجرت توکار و لایه دسترسی مرکزی.
 * پروژه‌ها در گام ۴ و همگام‌سازی زنده در گام ۶ می‌آیند.
 */

/** یک شیء به‌ازای هر پروژه — پیاده‌سازی کامل در گام ۶. */
export class ProjectRoom extends DurableObject {
  async fetch(_request: Request): Promise<Response> {
    return Response.json(
      { ok: false, step: 3, message: 'ProjectRoom در گام ۶ پیاده می‌شود.' },
      { status: 501 },
    );
  }
}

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

app.get('/api/health', (c) =>
  c.json({ ok: true, service: 'shared-canvas', step: 3, version: '0.1.0' }),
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
  return c.json({ ok: true, step: 3, migrationsApplied });
});

// TEMP-BENCH-START (موقت برای بنچمارک PBKDF2 روی ورکر زنده — قبل از انتشار نهایی حذف می‌شود)
app.get('/api/_bench/pbkdf2', async (c) => {
  const iterations = Math.min(2_000_000, Math.max(1, Number.parseInt(c.req.query('iterations') ?? '10000', 10) || 10000));
  const salt = new Uint8Array(16);
  const t0 = performance.now();
  await pbkdf2Derive('benchmark-password', salt, iterations);
  const ms = performance.now() - t0;
  return c.json({ ok: true, iterations, ms: Math.round(ms * 10) / 10 });
});
// TEMP-BENCH-END

export default app;
