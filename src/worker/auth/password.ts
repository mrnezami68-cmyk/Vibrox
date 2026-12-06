/**
 * هش رمز با PBKDF2-HMAC-SHA256 (WebCrypto).
 * فرمت ذخیره‌شده: pbkdf2-sha256$<iterations>$<salt b64url>$<hash b64url>
 * تعداد تکرار داخل هش است تا بعداً بدون مهاجرت قابل افزایش باشد
 * (upgrade-on-login). عدد نهایی پس از بنچمارک روی ورکر زنده انتخاب می‌شود.
 */

// انتخاب بر اساس بنچمارک واقعی (2026-12-05): روی ورکر زنده کلودفلر، زمان deriveBits
// حتی در ۲٬۰۰۰٬۰۰۰ تکرار هم در نویز شبکه گم بود (مجموع درخواست ~۴۳ تا ۷۶ms برای همه
// مقادیر)، پس ۱۰۰٬۰۰۰ تکرار با حاشیه امن بزرگ داخل بودجه CPU پلن رایگان جا می‌شود.
// اگر در متریک‌های کلودفلر Error 1102 دیده شد، این عدد به ۲۵٬۰۰۰ کاهش می‌یابد.
export const PBKDF2_ITERATIONS = 100000;

const KEY_LENGTH_BITS = 256;
const SALT_BYTES = 16;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function pbkdf2Derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    KEY_LENGTH_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await pbkdf2Derive(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(hash)}`;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;
  const iterations = Number.parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations <= 0) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64UrlToBytes(parts[2]);
    expected = base64UrlToBytes(parts[3]);
  } catch {
    return false;
  }
  const actual = await pbkdf2Derive(password, salt, iterations);
  return timingSafeEqual(actual, expected);
}

/** تعداد تکرار ذخیره‌شده در هش (برای upgrade-on-login)؛ اگر نامعتبر بود ۰. */
export function iterationsOf(stored: string): number {
  const parts = stored.split('$');
  if (parts.length !== 4) return 0;
  const n = Number.parseInt(parts[1], 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * برای ایمیل ناموجود: همان هزینه PBKDF2 را صرف می‌کند تا زمان پاسخ
 * وجود/عدم وجود حساب را لو ندهد. نتیجه دور ریخته می‌شود.
 */
export async function verifyDummy(password: string): Promise<void> {
  const salt = new Uint8Array(SALT_BYTES);
  const derived = await pbkdf2Derive(password, salt, PBKDF2_ITERATIONS);
  timingSafeEqual(derived, new Uint8Array(KEY_LENGTH_BITS / 8));
}
