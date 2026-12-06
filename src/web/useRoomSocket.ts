/**
 * گام ۶ — اتصال WebSocket اتاق پروژه برای بوم ایده‌ها.
 *
 * ChatPanel دست‌نخورده و الگوی بازاتصال پله‌ای خودش را دارد؛ این هوک فقط
 * مصرف‌کنندهٔ جدید (CanvasPage) دارد. رویدادهای چت از همان سوکت می‌آیند و
 * برای این مصرف‌کننده بی‌ربط‌اند (فیلتر نوع)؛ presence از hello/presence
 * همین اتصال می‌آید.
 */
import { useEffect, useRef, useState } from 'react';
import { projectWsUrl } from './api';
import type { RoomUser } from './api';

export type RoomSocketEvent =
  | {
      type: 'canvas_updated';
      canvas: { doc: unknown; updatedAt: string; updatedBy: string };
      actor?: { userId: string; name: string };
    }
  | { type: 'canvas_changed'; updatedAt: string; actor?: { userId: string; name: string } };

export function useRoomSocket(
  projectId: string,
  onCanvasEvent: (event: RoomSocketEvent) => void,
): { live: boolean; online: RoomUser[] } {
  const [live, setLive] = useState(false);
  const [online, setOnline] = useState<RoomUser[]>([]);
  const handlerRef = useRef(onCanvasEvent);
  handlerRef.current = onCanvasEvent;

  useEffect(() => {
    let disposed = false;
    let retry = 0;
    let timer: number | undefined;
    let ws: WebSocket | null = null;
    const delays = [1000, 2000, 5000, 10000, 30000];

    const schedule = () => {
      if (disposed) return;
      timer = window.setTimeout(connect, delays[Math.min(retry, delays.length - 1)]);
      retry += 1;
    };

    const connect = () => {
      if (disposed) return;
      try {
        ws = new WebSocket(projectWsUrl(projectId));
      } catch {
        schedule();
        return;
      }
      const socket = ws;
      ws.onopen = () => {
        retry = 0;
        setLive(true);
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (typeof parsed !== 'object' || parsed === null) return;
        const event = parsed as { type?: unknown; users?: unknown; canvas?: unknown; updatedAt?: unknown };
        if (event.type === 'hello' || event.type === 'presence') {
          if (Array.isArray(event.users)) setOnline(event.users as RoomUser[]);
          return;
        }
        if (
          (event.type === 'canvas_updated' && typeof event.canvas === 'object' && event.canvas !== null) ||
          (event.type === 'canvas_changed' && typeof event.updatedAt === 'string')
        ) {
          handlerRef.current(parsed as RoomSocketEvent);
        }
        /* message_created / message_deleted برای بوم بی‌ربط‌اند */
      };
      ws.onclose = () => {
        setLive(false);
        if (!disposed) schedule();
      };
      ws.onerror = () => {
        /* onclose ادامه می‌دهد */
      };
      void socket;
    };

    connect();
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
      setLive(false);
      setOnline([]);
    };
  }, [projectId]);

  return { live, online };
}
