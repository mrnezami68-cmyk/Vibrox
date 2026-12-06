# بررسی گام ۴ — پروژه‌ها، شناسنامه طرح، فازهای اجرایی و چت فاز (+ زیرگام ۴.۱ چت زنده)

> وضعیت: بررسی انجام شده، منتظر تأیید نهایی کاربر برای اجرا.
> پیش‌نیازها: گام ۳ (احراز هویت و مدیریت کاربران) کامل و زنده است.

## هدف گام ۴

ساخت «پروژه/طرح» به‌عنوان پرونده اصلی کار: شناسنامه طرح (اهداف اولیه، نیاز،
مزیت رقابتی، بازار هدف، چالش‌ها، ریسک‌ها، برآورد هزینه و ددلاین پویا)، مدیریت
اعضای پروژه با نقش مالک/عضو، فازهای اجرایی اختیاری با اهداف و مدت پیش‌بینی
اجرا، تگ و لینک خارجی و فایل MD برای هر فاز، چت اختصاصی هر فاز (ماندگار)،
شمارش معکوس دیجیتال ددلاین و درصد پیشرفت خودکار.

**زیرگام ۴.۱** (بلافاصله بعد از ۴، طبق درخواست کاربر «اگر شد»): چت زنده واقعی
با WebSocket و Durable Object (`ProjectRoom`) — جایگزینی پولینگ با پخش لحظه‌ای
و presence. همگام‌سازی زنده بوم در گام ۶ روی همان زیرساخت سوار می‌شود.

خارج از گام ۴: بوم آزاد کارت‌ها (گام ۵)، تگ/چت روی کارت‌های بوم (گام ۷)،
خروجی‌های دیگر (گام ۸). خروجی MD شناسنامه در ۴.۱ به‌صورت یک endpoint کوچک
دانلود اضافه می‌شود (چون مکانیزم دانلود فایل MD در ۴ وجود دارد).

## تصمیم‌های گرفته‌شده (پاسخ کاربر، 2026-12-05)

1. هر پنج پیشنهاد بررسی (درصد پیشرفت خودکار، آواتار اعضا روی کارت پروژه،
   ترتیب فازها با دکمه بالا/پایین، فیلتر و جستجوی لیست پروژه‌ها، خروجی MD
   شناسنامه) تأیید شد؛ خروجی MD شناسنامه در زیرگام ۴.۱ می‌آید.
2. **فازها جدول جدا** (`phases`) — نه کارت بوم.
3. **چت زنده در زیرگام ۴.۱** اجرا شود اگر شدنی بود؛ گام ۴ با پولینگ شروع می‌کند.
4. **حذف پیام چت نرم** است و فقط مالک پروژه یا مدیر سایت می‌تواند انجام دهد.
5. **فایل MD در D1** با سقف ۱ مگابایت (بدون R2)؛ آپلود برای همه اعضا، حذف فقط
   بارگذار، مالک پروژه یا مدیر سایت.
6. **ساخت و ویرایش فاز برای همه اعضا آزاد است، اما تغییر عضو عادی فقط با
   تأیید مالک پروژه یا مدیر سایت اعمال می‌شود.** تغییرات مالک/مدیر سایت
   مستقیم اعمال می‌شوند. (طراحی پایین)
7. **درصد پیشرفت پروژه خودکار** از روی فازهای انجام‌شده محاسبه می‌شود.
8. **برآورد هزینه پروژه** در شناسنامه طرح می‌آید (مبلغ + واحد پول + توضیح).
9. **ارزش‌گذاری نهایی طرح** را مدیر پروژه (مالک) در پایان طرح ثبت می‌کند
   (مبلغ + واحد پول + توضیح + تاریخ ثبت).
10. صفحه خانه پس از ورود **داشبورد پروژه‌ها** می‌شود و ویترین گام ۱ حذف می‌گردد.

## مهاجرت ۰۰۳ (اسکیما)

```sql
ALTER TABLE projects ADD COLUMN goals TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN need TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN advantage TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN market TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN challenges TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN risks TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN deadline_at TEXT;
ALTER TABLE projects ADD COLUMN cost_estimate_amount REAL;
ALTER TABLE projects ADD COLUMN cost_currency TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN cost_note TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN valuation_amount REAL;
ALTER TABLE projects ADD COLUMN valuation_currency TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN valuation_note TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN valuation_at TEXT;

CREATE TABLE phases (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  goals TEXT NOT NULL DEFAULT '',
  estimated_days INTEGER,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'done')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  links_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE phase_tags (
  phase_id TEXT NOT NULL REFERENCES phases(id),
  tag_id TEXT NOT NULL REFERENCES tags(id),
  PRIMARY KEY (phase_id, tag_id)
);

CREATE TABLE phase_files (
  id TEXT PRIMARY KEY,
  phase_id TEXT NOT NULL REFERENCES phases(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  content BLOB NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE phase_change_proposals (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  phase_id TEXT REFERENCES phases(id),
  type TEXT NOT NULL CHECK (type IN ('create', 'edit', 'delete')),
  proposed_by TEXT NOT NULL REFERENCES users(id),
  snapshot TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  reject_reason TEXT,
  created_at TEXT NOT NULL
);

ALTER TABLE messages ADD COLUMN phase_id TEXT REFERENCES phases(id);
ALTER TABLE messages ADD COLUMN deleted_at TEXT;

CREATE INDEX idx_phases_project_order ON phases(project_id, sort_order, created_at);
CREATE INDEX idx_phase_tags_tag ON phase_tags(tag_id);
CREATE INDEX idx_phase_files_phase ON phase_files(phase_id, created_at);
CREATE INDEX idx_proposals_project_status ON phase_change_proposals(project_id, status);
CREATE INDEX idx_messages_phase_created ON messages(phase_id, created_at);
```

نکات:
- `links_json` آرایه JSON از `{title, url}` است (لینک خارجی مثل گیت‌هاب/کلودفلر).
- اسنپ‌شات پیشنهاد تغییر JSON است:
  `{title, goals, estimatedDays, status, sortOrder, links[], tagIds[]}`.
  برای `reorder` فقط `{sortOrder}` با `phase_id` مشخص ثبت می‌شود و مثل edit رفتار می‌کند.
- برای هر فاز حداکثر **یک پیشنهاد در انتظار تأیید** (edit/delete/reorder)؛
  پیشنهاد دوم برای همان فاز تا تعیین تکلیف اولی با خطای `proposal_pending` رد می‌شود.
  پیشنهادهای `create` محدودیتی ندارند.
- پیشرفت پروژه = فازهای `done` ÷ کل فازهای پروژه (فقط فازهای تأییدشده در جدول `phases` هستند).

## شناسنامه طرح

فیلدها: اهداف اولیه، نیاز، مزیت رقابتی، بازار هدف، چالش‌ها، ریسک‌ها (متن)،
برآورد هزینه (مبلغ عددی + واحد پول آزاد مثل تومان/یورو + توضیح)، ددلاین
(`deadline_at` به وقت UTC؛ در فرم با ورودی تاریخ‌وقت محلی وارد و به UTC تبدیل
می‌شود)، و بخش ارزش‌گذاری نهایی (فقط مالک پروژه: مبلغ + واحد + توضیح؛ تاریخ
ثبت خودکار). ویرایش شناسنامه و ددلاین: مالک پروژه یا مدیر سایت. همه اعضای
پروژه شناسنامه را می‌بینند.

## فازها و سازوکار تأیید تغییرات

- **مالک پروژه یا مدیر سایت:** ساخت/ویرایش/حذف/جابه‌جایی فاز مستقیم اعمال می‌شود.
- **عضو عادی:** هر ساخت/ویرایش/حذف/جابه‌جایی یک **پیشنهاد تغییر** می‌سازد و تا
  تأیید مالک/مدیر سایت هیچ تغییری در فاز اعمال نمی‌شود:
  - ساخت فاز پیشنهادی: فاز هنوز در لیست اعضا نیست؛ در این‌باکس تأییدها دیده می‌شود.
  - ویرایش پیشنهادی: اعضا مقدار فعلی (تأییدشده) را می‌بینند؛ پیشنهاددهنده و
    مالک/مدیر سایت اسنپ‌شات پیشنهادی را هم می‌بینند («در انتظار تأیید»).
  - حذف پیشنهادی: با تأیید، فاز و چت و فایل‌ها و تگ‌هایش حذف می‌شوند.
  - جابه‌جایی (ترتیب) پیشنهادی: فقط `sortOrder` همان فاز در اسنپ‌شات است.
- مالک/مدیر سایت از بخش «پیشنهادهای در انتظار تأیید» روی صفحه پروژه، هر
  پیشنهاد را **تأیید** (اعمال فوری اسنپ‌شات) یا **رد** (با دلیل اختیاری) می‌کند.
  پیشنهاددهنده وضعیت را روی کارت فاز می‌بیند.
- تگ‌زدن روی فاز، لینک خارجی و آپلود فایل و پیام چت **بدون تأیید** و فوری‌اند
  (لایه همکاری روزمره)؛ فقط خودِ فاز (عنوان/اهداف/مدت/وضعیت/ترتیب/حذف) تأییدی است.
- وضعیت فاز: `planned` شروع‌نشده، `active` در حال انجام، `done` انجام‌شده.
  درصد پیشرفت از همین وضعیت حساب می‌شود.

## چت فاز و چت کلی پروژه

- پیام‌ها در جدول `messages` با `phase_id` (یا NULL برای چت کلی پروژه) ذخیره می‌شوند؛
  در گام ۴ دریافت با پولینگ (`GET ...?after=<iso>` برای پیام‌های تازه‌تر).
- سوابق **ماندگار** است؛ حذف فقط مالک پروژه/مدیر سایت و به‌صورت نرم
  (`deleted_at`) — در UI به‌جای متن پیام «این پیام حذف شده است» نمایش داده می‌شود.
- در زیرگام ۴.۱: اتصال WebSocket به `ProjectRoom` همان پروژه (احراز هویت با
  کوکی نشست + بررسی عضویت در D1 + بررسی Origin قبل از پذیرش اتصال)، ارسال
  پیام از REST (ذخیره در D1) و پخش آنی به همه اعضای آنلاین از طریق DO، و
  نمایش اعضای آنلاین (presence). پولینگ به‌عنوان پشتیبان قطع اتصال می‌ماند.

## شمارش معکوس دیجیتال ددلاین

- روی صفحه پروژه و چیپ کوچک روی کارت پروژه در داشبورد: **روز : ساعت : دقیقه**
  با ارقام فارسی، فونت مونو و `tabular-nums`، به‌روزرسانی هر ثانیه.
  مثال: ددلاین ۱۰ روزه پس از یک دقیقه ← «۹ روز و ۲۳ ساعت و ۵۹ دقیقه».
- اگر ددلاین گذشته باشد: نمایش حالت تأخیر (روز/ساعت/دقیقه تأخیر با رنگ هشدار).
- کمتر از ۲۴ ساعت مانده: رنگ شمارشگر به صورتی نئونی هشدار تغییر می‌کند.
- ددلاین از شناسنامه قابل تغییر است (مالک/مدیر سایت) و شمارشگر بلافاصله با مقدار جدید همگام می‌شود.

## API گام ۴

| مسیر | دسترسی | کار |
|---|---|---|
| `POST /api/projects` | واردشده | ساخت پروژه (+ شناسنامه و ددلاین اولیه)؛ سازنده مالک می‌شود |
| `GET /api/projects` | واردشده | پروژه‌های من (با نقش، پیشرفت، شمارش معکوس، آواتار اعضا) + فیلتر `?status=active\|archived` و `?q=` |
| `GET /api/projects/:id` | عضو (غیرعضو 404) | شناسنامه کامل + نقش من + پیشرفت |
| `PUT /api/projects/:id` | مالک/مدیر سایت | ویرایش شناسنامه، هزینه، ددلاین، ارزش‌گذاری |
| `POST /api/projects/:id/archive` | مالک/مدیر سایت | بایگانی پروژه |
| `POST /api/projects/:id/unarchive` | مالک/مدیر سایت | برگرداندن از بایگانی |
| `GET /api/projects/:id/members` | عضو | اعضای پروژه با نقش و خلاصه کاربر |
| `POST /api/projects/:id/members` | مالک/مدیر سایت | افزودن عضو (`userId`, `role`) |
| `PUT /api/projects/:id/members/:userId` | مالک/مدیر سایت | تغییر نقش عضو |
| `DELETE /api/projects/:id/members/:userId` | مالک/مدیر سایت | حذف عضو (مالک قابل حذف نیست) |
| `GET /api/projects/:id/phases` | عضو | فازها با تگ‌ها، لینک‌ها، فایل‌ها، وضعیت پیشنهاد من |
| `POST /api/projects/:id/phases` | عضو | ساخت فاز (مالک/مدیر: مستقیم؛ عضو: پیشنهاد `create`) |
| `PUT /api/projects/:id/phases/:phaseId` | عضو | ویرایش فاز (عضو: پیشنهاد `edit`) |
| `DELETE /api/projects/:id/phases/:phaseId` | عضو | حذف فاز (عضو: پیشنهاد `delete`) |
| `GET /api/projects/:id/proposals` | مالک/مدیر + پیشنهادهای خودم | این‌باکس تأییدها |
| `POST /api/projects/:id/proposals/:pid/approve` | مالک/مدیر سایت | اعمال اسنپ‌شات |
| `POST /api/projects/:id/proposals/:pid/reject` | مالک/مدیر سایت | رد با دلیل اختیاری |
| `GET/POST /api/projects/:id/tags` | عضو (ساخت) / مالک (حذف) | تگ‌های پروژه |
| `PUT/DELETE /api/projects/:id/tags/:tagId` | مالک/مدیر سایت | ویرایش/حذف تگ |
| `POST/DELETE /api/projects/:id/phases/:phaseId/tags` | عضو | تگ‌زدن/برداشتن تگ از فاز |
| `POST /api/projects/:id/phases/:phaseId/files` | عضو | آپلود MD (حداکثر ۱MB) |
| `GET /api/projects/:id/phases/:phaseId/files` | عضو | لیست فایل‌ها (فراداده) |
| `GET /api/projects/:id/phases/:phaseId/files/:fileId/download` | عضو | دانلود فایل MD |
| `DELETE /api/projects/:id/phases/:phaseId/files/:fileId` | بارگذار/مالک/مدیر سایت | حذف فایل |
| `GET /api/projects/:id/messages?phaseId=&after=` | عضو | پیام‌های چت کلی یا فاز (پولینگ) |
| `POST /api/projects/:id/messages` | عضو | ارسال پیام (`phaseId` اختیاری) |
| `DELETE /api/projects/:id/messages/:mid` | مالک/مدیر سایت | حذف نرم پیام |
| `GET /api/projects/:id/passport.md` | عضو | دانلود شناسنامه به‌صورت Markdown (زیرگام ۴.۱) |

همه کوئری‌ها از لایه دسترسی مرکزی با فیلتر عضویت؛ غیرعضو همه‌جا 404 می‌گیرد.

## فرانت گام ۴

- **داشبورد** `/`: لیست پروژه‌های من (کارت: نام، نقش من، نوار پیشرفت، چیپ
  شمارش معکوس، آواتار اعضا، وضعیت فعال/بایگانی) + فیلتر وضعیت و جستجو +
  دکمه «پروژه تازه» (فرم نام + شناسنامه + ددلاین). ویترین گام ۱ حذف می‌شود.
- **صفحه پروژه** `/projects/:id`: سربرگ (نام، نقش من، وضعیت)، شمارش معکوس
  دیجیتال بزرگ، کارت شناسنامه (همه فیلدها + برآورد هزینه + بخش ارزش‌گذاری
  مالک)، کارت اعضا (افزودن/تغییر نقش/حذف برای مالک)، این‌باکس «پیشنهادهای در
  انتظار تأیید» (برای مالک/مدیر؛ و وضعیت پیشنهادهای خودم برای عضو)، لیست
  فازها (کارت هر فاز: عنوان، اهداف، مدت پیش‌بینی، وضعیت، دکمه‌های بالا/پایین،
  تگ‌ها، لینک‌های خارجی، فایل‌های MD با آپلود/دانلود/حذف، دکمه چت فاز)، و
  بخش چت کلی پروژه. چت هر فاز پنل بازشونده داخل کارت فاز است (در ۴.۱ با
  WebSocket زنده می‌شود).
- همه متن‌ها i18n فارسی/انگلیسی؛ اعداد و تاریخ فارسی؛ ددلاین با ورودی
  `datetime-local` و تبدیل به UTC.

## زیرگام ۴.۱ — چت زنده (ProjectRoom)

- `ProjectRoom` (Durable Object، از قبل در `wrangler.jsonc` تعریف شده) با
  `acceptWebSocket` و Hibernation: هنگام اتصال، کوکی نشست از هدر خوانده،
  هش آن در D1 بررسی و عضویت کاربر در پروژه تأیید می‌شود؛ Origin هم بررسی
  می‌شود. غیرعضو/بدون نشست اتصال رد می‌شود (همان مدل امنیتی گام ۶).
- ارسال پیام همچنان REST است (اعتبارسنجی + ذخیره D1) و بعد از ذخیره، از
  طریق DO به همه اتصال‌های همان پروژه پخش می‌شود؛ گیرنده‌ها پیام را بدون
  پولینگ می‌بینند. رویدادهای حذف نرم پیام هم پخش می‌شود.
- Presence: لیست اعضای آنلاین با WebSocket attachment نگهداری و پخش می‌شود.
- فرانت: اتصال خودکار، تلاش مجدد هنگام قطع، و پولینگ پشتیبان هر ۱۵ ثانیه
  برای پیام‌های جاافتاده.

## تست‌های ممیزی گام ۴ (+ ۴.۱)

- پروژه: ساخت (مالک خودکار)، دیدن فقط پروژه‌های خودم، غیرعضو 404 روی همه مسیرها.
- شناسنامه/هزینه/ارزش‌گذاری/ددلاین: فقط مالک/مدیر سایت ویرایش؛ شمارش معکوس
  روی داشبورد و صفحه پروژه (گذشته/نزدیک/عادی) درست محاسبه شود.
- اعضا: افزودن/تغییر نقش/حذف توسط مالک؛ حذف مالک رد شود؛ عضو حذف‌شده دیگر به پروژه دسترسی ندارد.
- فازها: ساخت مستقیم مالک؛ ساخت/ویرایش/حذف/جابه‌جایی عضو ← پیشنهاد؛ اعمال فقط پس از تأیید؛ رد با دلیل؛ پیشنهاد دوم هم‌زمان روی یک فاز رد شود؛ درصد پیشرفت با تغییر وضعیت‌ها.
- تگ و لینک و فایل: تگ‌زدن فاز، لینک خارجی، آپلود MD (رد غیر MD و بیش از ۱MB)، دانلود توسط عضو، حذف فایل فقط مجازها.
- چت: ارسال/دریافت پولینگ، حذف نرم فقط مالک/مدیر سایت (عضو 403)، ماندگاری پیام‌ها.
- ۴.۱: اتصال WebSocket عضو موفق، غیرعضو/بدون نشست رد، پیام در لحظه به عضو دیگر می‌رسد، presence درست، قطع اتصال و اتصال مجدد.
- typecheck/build سبز + چک زنده پس از هر دو انتشار.

## ریسک‌ها و نکات

- حجم گام ۴ بزرگ است؛ ترتیب اجرا داخل گام: مهاجرت ۰۰۳ ← API پروژه/اعضا/شناسنامه ←
  فازها و پیشنهادها ← تگ/لینک/فایل ← چت پولینگ ← فرانت ← شمارش معکوس؛ بعد ۴.۱.
- فایل MD در D1 با سقف ۱MB: با سقف ۵ کاربر و فایل‌های متنی، مصرف ناچیز می‌ماند
  (سقف ردیف D1 برابر ۲MB است). برای فایل‌های بزرگ‌تر در آینده R2 بررسی می‌شود.
- پولینگ چت در گام ۴ موقت است و در ۴.۱ با WebSocket جایگزین می‌شود؛ API پیام‌ها ثابت می‌ماند.

## نتیجه بررسی

گام ۴ روی اسکیمای موجود و مهاجرت ۰۰۳، بدون منبع جدید Cloudflare، قابل اجراست.
اجرای آن (و بلافاصله زیرگام ۴.۱) پس از تأیید کاربر آغاز می‌شود.
