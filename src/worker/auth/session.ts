/**
 * نشست: توکن تصادفی ۳۲ بایتی، در DB فقط هش SHA-256 آن ذخیره می‌شود.
 * کوکی HttpOnly + Secure + SameSite=Lax. مدت از انتخاب کاربر (۱/۳/۷/۳۰ روز)
 * می‌آید و با فعالیت کشویی تمدید می‌شود؛ انقضا فقط یعنی ورود دوباره با رمز.
 */

export const SESSION_COOKIE = 'sc_session';
export const SESSION_DURATIONS = [1, 3, 7, 30] as const;
export type SessionDurationDays = (typeof SESSION_DURATIONS)[number];
export const DEFAULT_SESSION_DAYS: SessionDurationDays = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** توکن تصادفی برای نشست/دعوت/بازنشانی. */
export function randomToken(): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** هش SHA-256 یک توکن برای ذخیره در DB (hex). */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildSessionCookie(rawToken: string, durationDays: number): string {
  const maxAge = durationDays * 24 * 60 * 60;
  return `${SESSION_COOKIE}=${rawToken}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

export function readSessionCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=') || null;
  }
  return null;
}
