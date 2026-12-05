import { Hono } from 'hono';
import { DurableObject } from 'cloudflare:workers';
import { ensureMigrations } from './db/migrations';

/**
 * Worker تک‌ورودی برنامه.
 * گام ۲: مهاجرت توکار دیتابیس + لایه دسترسی مرکزی (بدون فیچر محصولی).
 * احراز هویت در گام ۳، پروژه‌ها در گام ۴ و همگام‌سازی زنده در گام ۶ می‌آیند.
 */
interface Env {
  DB: D1Database;
  PROJECT_ROOM: DurableObjectNamespace;
  ASSETS: Fetcher;
}

/** یک شیء به‌ازای هر پروژه — پیاده‌سازی کامل در گام ۶. */
export class ProjectRoom extends DurableObject {
  async fetch(_request: Request): Promise<Response> {
    return Response.json(
      { ok: false, step: 2, message: 'ProjectRoom در گام ۶ پیاده می‌شود.' },
      { status: 501 },
    );
  }
}

const app = new Hono<{ Bindings: Env }>();

// همه مسیرهای API اول مهاجرت‌های دیتابیس را مطمئن می‌شوند (یک‌بار در هر isolate).
app.use('/api/*', async (c, next) => {
  await ensureMigrations(c.env.DB);
  await next();
});

app.get('/api/health', (c) =>
  c.json({ ok: true, service: 'shared-canvas', step: 2, version: '0.1.0' }),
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
  return c.json({ ok: true, step: 2, migrationsApplied });
});

export default app;
