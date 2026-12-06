import { useState } from 'react';
import { avatarUrl } from './api';

/** کلاس مشترک فیلدهای فرم (داخل باکس شیشه‌ای). */
export const inputCls =
  'w-full rounded-2xl border px-4 py-3 text-base outline-none transition focus:opacity-100';

/** استایل پس‌زمینه/حاشیه فیلدها بر اساس متغیرهای تم. */
export const inputStyle = {
  background: 'var(--glass-bg)',
  borderColor: 'var(--glass-border)',
  color: 'var(--text)',
} as const;

export const primaryBtnCls =
  'rounded-full px-7 py-3 font-bold text-white shadow-lg transition hover:opacity-90 disabled:opacity-50';

export const primaryBtnStyle = {
  background: 'linear-gradient(135deg, var(--accent), var(--accent-3))',
} as const;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** عکس پروفایل کاربر؛ اگر عکس نداشت حروف اول نام روی گرادیان نئونی. */
export function Avatar({
  userId,
  name,
  hasAvatar,
  avatarUpdatedAt,
  className = 'h-11 w-11 text-sm',
}: {
  userId: string;
  name: string;
  hasAvatar: boolean;
  avatarUpdatedAt?: string | null;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  if (hasAvatar && !broken) {
    return (
      <img
        src={avatarUrl(userId, avatarUpdatedAt)}
        alt={name}
        onError={() => setBroken(true)}
        className={`${className} flex-none rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${className} grid flex-none place-items-center rounded-full font-bold text-white`}
      style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
    >
      {initials(name)}
    </span>
  );
}

/** نمایش کد خطای API با متن i18n؛ network پیام اختصاصی دارد. */
export function errorText(code: string, messages: Record<string, string>, networkMessage: string): string {
  if (code === 'network') return networkMessage;
  return messages[code] ?? messages.internal ?? code;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** تبدیل ارقام لاتین به فارسی (برای شمارش معکوس دیجیتال). */
export function faDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

/** عدد دورقمی فارسی با صفر ابتدایی — مثل ساعت دیجیتال. */
export function faPad2(value: number): string {
  return faDigits(String(value).padStart(2, '0'));
}
