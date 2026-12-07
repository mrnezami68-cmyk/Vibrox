/**
 * گام ۷ (P2-2 بازبینی گام ۶) — قاعدهٔ خالص اعمال سند دور.
 * منطق در CanvasPage فقط از همین تابع می‌گذرد تا با تست واحد جدول حقیقت
 * هر ترتیب ممکن (echo زود/دیر، dirty، کهنه، تساوی) پوشش داده شود.
 */
export function shouldApplyRemote(
  remoteUpdatedAt: string,
  lastAppliedAt: string,
  dirty: boolean,
  saving: boolean,
): boolean {
  if (dirty || saving) return false;
  if (!remoteUpdatedAt) return false;
  if (remoteUpdatedAt <= lastAppliedAt) return false;
  return true;
}
