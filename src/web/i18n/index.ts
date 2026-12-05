import { fa } from './fa';
import { en } from './en';

export { fa, en };

/** زبان پیش‌فرض رابط کاربری فارسی است؛ انگلیسی پایه چندزبانه آینده است. */
export const locale = 'fa' as const;
export const t = fa;

/** عدد فارسی با جداکننده هزارگان — مثال: ۱٬۲۳۴ */
export function toFaNumber(value: number | string): string {
  const n = typeof value === 'string' ? Number(value) : value;
  return new Intl.NumberFormat('fa-IR').format(n);
}

/** تاریخ شمسی کامل برای نمایش — ذخیره‌سازی همیشه UTC است. */
export function toFaDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('fa-IR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/** سال شمسی جاری برای فوتر. */
export function faYear(): string {
  return new Intl.DateTimeFormat('fa-IR', { year: 'numeric' }).format(new Date());
}
