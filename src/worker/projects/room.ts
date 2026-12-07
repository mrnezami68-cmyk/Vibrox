/**
 * زیرگام ۴.۱ — ProjectRoom: یک Durable Object به‌ازای هر پروژه برای چت زنده.
 *
 * طراحی دریافت‌محور (see docs/STEP-04.1-REVIEW.md):
 * - نوشتن/حذف پیام فقط از REST فعلی انجام می‌شود؛ Worker بعد از ثبت در D1
 *   رویداد را با POST /broadcast به همین DO می‌دهد.
 * - مرورگر با GET + هدر Upgrade وصل می‌شود؛ احراز هویت و بررسی Origin و
 *   عضویت در Worker (روت messages.ts) انجام می‌شود و DO فقط متادیتای کاربر
 *   را از هدر اعتمادیِ همان Worker می‌گیرد.
 * - اتصال‌ها با Hibernation رسمی نگه داشته می‌شوند؛ متادیتای هر سوکت با
 *   serializeAttachment ذخیره می‌شود. منبع حقیقت پیام‌ها همچنان D1 است.
 */
import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../types';
import { upsertCanvas } from '../db/access';

/** همان سقف سند خام canvas.ts — دفاع در لایهٔ DO. */
const MAX_CANVAS_BYTES = 512 * 1024;
/** سند بزرگ‌تر از این فقط «پینگ» می‌گیرد؛ گیرنده خودش GET می‌کند. */
const CANVAS_BROADCAST_FULL_MAX = 256 * 1024;

export interface RoomUser {
  userId: string;
  name: string;
  hasAvatar: boolean;
  avatarUpdatedAt: string | null;
}

export interface RoomEvent {
  type: 'message_created' | 'message_deleted';
  message?: unknown;
  messageId?: string;
  phaseId?: string | null;
}

function decodeMeta(header: string | null): RoomUser | null {
  if (!header) return null;
  try {
    const bytes = Uint8Array.from(atob(header), (ch) => ch.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const meta = parsed as Record<string, unknown>;
    if (typeof meta.userId !== 'string' || typeof meta.name !== 'string') return null;
    return {
      userId: meta.userId,
      name: meta.name,
      hasAvatar: meta.hasAvatar === true,
      avatarUpdatedAt: typeof meta.avatarUpdatedAt === 'string' ? meta.avatarUpdatedAt : null,
    };
  } catch {
    return null;
  }
}

export function encodeMeta(meta: RoomUser): string {
  const bytes = new TextEncoder().encode(JSON.stringify(meta));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function readMeta(ws: WebSocket): RoomUser | null {
  try {
    const raw = ws.deserializeAttachment() as unknown;
    if (typeof raw !== 'object' || raw === null) return null;
    const meta = raw as Record<string, unknown>;
    if (typeof meta.userId !== 'string' || typeof meta.name !== 'string') return null;
    return {
      userId: meta.userId,
      name: meta.name,
      hasAvatar: meta.hasAvatar === true,
      avatarUpdatedAt: typeof meta.avatarUpdatedAt === 'string' ? meta.avatarUpdatedAt : null,
    };
  } catch {
    return null;
  }
}

export class ProjectRoom extends DurableObject<Env> {
  /**
   * گام ۶ — نوشتن بوم ترتیبی می‌شود: زنجیرهٔ promise داخل DO جلوی درهم‌تنیدگی
   * دو PUT هم‌زمان (در نقاط await) را می‌گیرد تا ترتیب upsert = ترتیب broadcast
   * بماند و کلاینت‌ها از D1 عقب نیفتند.
   */
  private canvasWriteChain: Promise<unknown> = Promise.resolve();
  /** آخرین updatedAt صادرشده برای بوم — افزایش تک‌میلی‌ثانیه‌ای حتی در یک میلی‌ثانیه. */
  private canvasLastTs = '';
  /** گام ۷ (P2) — سقف نوشتن بوم: ۱۲۰ PUT در دقیقه به‌ازای هر کاربر در همین اتاق. */
  private canvasRate = new Map<string, { window: number; count: number }>();

  /** فهرست یکتای کاربران متصل (حضور) از روی سوکت‌های زنده. */
  private presenceUsers(exclude?: WebSocket): RoomUser[] {
    const seen = new Map<string, RoomUser>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      const meta = readMeta(ws);
      if (meta && !seen.has(meta.userId)) seen.set(meta.userId, meta);
    }
    return [...seen.values()];
  }

  private send(ws: WebSocket, payload: unknown): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* سوکت در حال بسته‌شدن — نادیده */
    }
  }

  private broadcast(payload: unknown): void {
    for (const ws of this.ctx.getWebSockets()) this.send(ws, payload);
  }

  /**
   * اطلاع حضور به گیرندگان؛ `listExclude` فقط از فهرست کنار می‌رود (کاربرِ
   * در حال خروج) و `recipientExclude` فقط از گیرندگان (کاربر تازه‌وارد که
   * hello خودش را گرفته). کاربر تازه باید در فهرستِ ارسالی به بقیه باشد.
   */
  private notifyPresence(listExclude: WebSocket | undefined, recipientExclude: WebSocket | undefined): void {
    const users = this.presenceUsers(listExclude);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === recipientExclude) continue;
      this.send(ws, { type: 'presence', users });
    }
  }

  /** افزایش سخت‌گیرانهٔ updatedAt (حتی چند نوشته در یک میلی‌ثانیه) تا مقایسهٔ
   * `>` سمت کلاینت همیشه معنادار بماند. */
  private nextCanvasTs(): string {
    let iso = new Date().toISOString();
    if (iso <= this.canvasLastTs) iso = new Date(Date.parse(this.canvasLastTs) + 1).toISOString();
    this.canvasLastTs = iso;
    return iso;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // گام ۶ — مسیر نوشتن بوم: REST (با اعتبارسنجی Zod) اینجا را صدا می‌زند؛
    // DO ترتیبی upsert می‌کند و رویداد را به همهٔ اتاق (خودِ فرستنده هم)
    // می‌پخشاند؛ قاعدهٔ اعمال سمت کلاینت جلوی echo را می‌گیرد.
    if (request.method === 'POST' && url.pathname === '/canvas') {
      let body: { doc?: unknown; projectId?: unknown; userId?: unknown; userName?: unknown };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return Response.json({ ok: false, error: 'validation' }, { status: 400 });
      }
      if (
        !body ||
        typeof body.doc !== 'object' ||
        body.doc === null ||
        typeof body.projectId !== 'string' ||
        typeof body.userId !== 'string'
      ) {
        return Response.json({ ok: false, error: 'validation' }, { status: 400 });
      }
      const docStr = JSON.stringify(body.doc);
      if (docStr.length > MAX_CANVAS_BYTES) {
        return Response.json({ ok: false, error: 'canvas_too_large' }, { status: 413 });
      }
      // P2-1: نرخ نوشتن — پنجرهٔ ثابت ۶۰ ثانیه؛ ۱۲۰ = دو برابر بدترین حالت
      // مشروع (debounce یک‌ثانیه‌ای ≈ ۶۰/دقیقه).
      const rateWindow = Math.floor(Date.now() / 60000);
      const rateKey = body.userId as string;
      const rateRec = this.canvasRate.get(rateKey);
      if (rateRec && rateRec.window === rateWindow && rateRec.count >= 120) {
        const retryAfter = String(Math.max(1, Math.ceil((60000 - (Date.now() % 60000)) / 1000)));
        return Response.json(
          { ok: false, error: 'rate_limited' },
          { status: 429, headers: { 'Retry-After': retryAfter } },
        );
      }
      if (!rateRec || rateRec.window !== rateWindow) this.canvasRate.set(rateKey, { window: rateWindow, count: 1 });
      else rateRec.count += 1;
      const run = this.canvasWriteChain.then(async (): Promise<Response> => {
        const updatedAt = this.nextCanvasTs();
        await upsertCanvas(this.env.DB, {
          project_id: body.projectId as string,
          doc: docStr,
          updated_at: updatedAt,
          updated_by: body.userId as string,
        });
        const actor = { userId: body.userId as string, name: typeof body.userName === 'string' ? body.userName : '' };
        const canvas = { doc: body.doc, updatedAt, updatedBy: body.userId as string };
        if (docStr.length <= CANVAS_BROADCAST_FULL_MAX) {
          this.broadcast({ type: 'canvas_updated', canvas, actor });
        } else {
          this.broadcast({ type: 'canvas_changed', updatedAt, actor });
        }
        return Response.json({ ok: true, canvas });
      });
      this.canvasWriteChain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    }

    // Worker (پس از ثبت/حذف موفق در D1) رویداد را برای پخش می‌فرستد.
    if (request.method === 'POST' && url.pathname === '/broadcast') {
      let event: RoomEvent;
      try {
        event = (await request.json()) as RoomEvent;
      } catch {
        return Response.json({ ok: false }, { status: 400 });
      }
      if (event?.type !== 'message_created' && event?.type !== 'message_deleted') {
        return Response.json({ ok: false }, { status: 400 });
      }
      this.broadcast(event);
      return Response.json({ ok: true });
    }

    // ارتقای WebSocket — متادیتای کاربر از هدر اعتمادی Worker می‌آید.
    if (request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const meta = decodeMeta(request.headers.get('X-Sc-User'));
      if (!meta) return new Response('unauthorized', { status: 401 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
      server.serializeAttachment({ ...meta, joinedAt: Date.now() });
      this.ctx.acceptWebSocket(server);
      // خوش‌آمد با فهرست حضور فعلی، سپس اطلاع به بقیه اعضای اتاق.
      this.send(server, { type: 'hello', users: this.presenceUsers() });
      this.notifyPresence(undefined, server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('not found', { status: 404 });
  }

  /** در ۴.۱ سوکت فقط دریافت می‌کند؛ داده کلاینت برای آینده (نشان تایپ) نادیده گرفته می‌شود. */
  async webSocketMessage(ws: WebSocket, _message: string | ArrayBuffer): Promise<void> {
    void ws;
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    // سوکت بسته‌شده نه در فهرست باشد و نه گیرنده؛ بقیه خبردار می‌شوند.
    this.notifyPresence(ws, ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.notifyPresence(ws, ws);
  }
}
