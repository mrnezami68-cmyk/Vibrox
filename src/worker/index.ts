import { Hono } from 'hono';
import { DurableObject } from 'cloudflare:workers';

/**
 * Worker تک‌ورودی برنامه.
 * گام ۱ فقط اسکلت است: سلامت API و تعریف کلاس ProjectRoom در حد کامپایل.
 * منطق دیتابیس (گام ۲)، احراز هویت (گام ۳) و همگام‌سازی زنده (گام ۶)
 * در گام‌های خودشان پیاده می‌شوند — تغییر خارج از محدوده گام ممنوع است.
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
      { ok: false, step: 1, message: 'ProjectRoom در گام ۶ پیاده می‌شود.' },
      { status: 501 },
    );
  }
}

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) =>
  c.json({ ok: true, service: 'shared-canvas', step: 1, version: '0.1.0' }),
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

export default app;
