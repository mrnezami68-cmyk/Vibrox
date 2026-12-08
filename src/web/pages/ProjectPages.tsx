import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, ApiError, projectWsUrl } from '../api';
import type {
  SearchHit,
  ChatMessage,
  Phase,
  PhaseInput,
  Project,
  ProjectTag,
  Proposal,
  PublicUser,
  RoomUser,
  UserSummary,
} from '../api';
import { t, toFaDate, toFaNumber } from '../i18n';
import { Avatar, errorText, faDigits, faPad2, inputCls, inputStyle, primaryBtnCls, primaryBtnStyle } from '../ui';

function toMessage(error: unknown): string {
  if (error instanceof ApiError) return errorText(error.code, t.apiErrors, t.common.networkError);
  return t.apiErrors.internal;
}

function faDateTime(iso: string): string {
  return new Intl.DateTimeFormat('fa-IR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parseNumberOrNull(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function splitDiff(deadlineAt: string, now: number) {
  const diff = Date.parse(deadlineAt) - now;
  const abs = Math.abs(diff);
  return {
    overdue: diff < 0,
    urgent: diff >= 0 && diff < 24 * 60 * 60 * 1000,
    days: Math.floor(abs / 86400000),
    hours: Math.floor((abs % 86400000) / 3600000),
    minutes: Math.floor((abs % 3600000) / 60000),
  };
}

function remainingChipText(deadlineAt: string): string {
  const p = splitDiff(deadlineAt, Date.now());
  if (p.overdue) return `${t.projects.overdue} ${faDigits(p.days)} ${t.projects.days}`;
  return `${faDigits(p.days)} ${t.projects.days} و ${faDigits(p.hours)} ${t.projects.hours}`;
}

function roleLabel(myRole: string): string {
  if (myRole === 'owner') return t.projects.owner;
  if (myRole === 'site-admin') return t.projects.siteAdmin;
  return t.projects.member;
}

function RolePill({ myRole }: { myRole: string }) {
  const isOwner = myRole === 'owner' || myRole === 'site-admin';
  return (
    <span
      className="glass-pill inline-block rounded-full px-3 py-1 text-xs font-bold"
      style={{ color: isOwner ? 'var(--accent-2-ink)' : 'var(--muted)' }}
    >
      {roleLabel(myRole)}
    </span>
  );
}

function SectionCard({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="glass px-6 py-8 sm:px-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mb-4 block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      {children}
    </label>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mb-5 rounded-2xl border px-4 py-3 text-sm" style={{ borderColor: 'var(--accent-3)', background: 'var(--glass-bg)' }}>
      {message}
    </p>
  );
}

/* ---------------- شمارش معکوس دیجیتال ---------------- */

function Countdown({ deadlineAt }: { deadlineAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const p = splitDiff(deadlineAt, now);
  const color = p.overdue || p.urgent ? 'var(--accent-3-ink)' : 'var(--accent-2-ink)';
  const segment = (value: string, label: string) => (
    <div className="text-center">
      <div
        className="glass-pill rounded-2xl px-3 py-2 font-mono text-3xl font-bold tabular-nums sm:px-5 sm:text-4xl"
        style={{ color, textShadow: `0 0 18px ${color}`, minWidth: '4.2rem' }}
      >
        {value}
      </div>
      <div className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>{label}</div>
    </div>
  );
  return (
    <div>
      <div className="flex items-start justify-center gap-2 sm:gap-3" dir="ltr">
        {segment(faDigits(String(p.days).padStart(2, '0')), t.projects.days)}
        <span className="pt-3 text-2xl font-bold" style={{ color }}>:</span>
        {segment(faPad2(p.hours), t.projects.hours)}
        <span className="pt-3 text-2xl font-bold" style={{ color }}>:</span>
        {segment(faPad2(p.minutes), t.projects.minutes)}
      </div>
      <p className="mt-3 text-center text-sm" style={{ color }}>
        {p.overdue ? t.projects.overdue : t.projects.remaining} • {t.passport.deadline}: {faDateTime(deadlineAt)}
      </p>
    </div>
  );
}

/* ---------------- چت ---------------- */

function ChatPanel({
  projectId,
  phaseId,
  canManage,
  title,
  focusMessage,
}: {
  projectId: string;
  phaseId: string | null;
  canManage: boolean;
  title: string;
  focusMessage?: { id: string; n: number } | null;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [online, setOnline] = useState<RoomUser[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const firstLoad = useRef(true);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const viewingRef = useRef(false);
  const markReadTimerRef = useRef<number | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const focusRef = useRef<string | null>(null);
  const focusPagesRef = useRef(0);

  // گام ۷ — بارگذاری اولیه: جدیدترین ۵۰ پیام + شمار خوانده‌نشده (چت پروژه).
  const load = useCallback(async () => {
    try {
      const res = await api.listMessages(projectId, phaseId);
      setMessages(res.messages);
      setUnread(res.unread ?? 0);
      setHasOlder(res.messages.length >= 50);
    } catch {
      /* خطای موقت پولینگ نادیده گرفته می‌شود */
    }
  }, [projectId, phaseId]);

  const markReadNow = useCallback(async () => {
    if (phaseId !== null) return;
    try {
      await api.markMessagesRead(projectId);
      setUnread(0);
    } catch {
      /* پولینگ بعدی جبران می‌کند */
    }
  }, [projectId, phaseId]);

  const scheduleMarkRead = useCallback(() => {
    if (phaseId !== null) return;
    if (markReadTimerRef.current !== undefined) window.clearTimeout(markReadTimerRef.current);
    markReadTimerRef.current = window.setTimeout(() => {
      markReadTimerRef.current = undefined;
      if (viewingRef.current) void markReadNow();
    }, 1000);
  }, [phaseId, markReadNow]);

  // پولینگ: اول بارگذاری؛ بعد فقط «جدیدتر از دم لیست» با افزودن (نه جایگزینی)
  // تا صفحه‌های تاریخچه از بین نروند — با WS باز ۳۰ ثانیه، بدون WS ۴ ثانیه.
  useEffect(() => {
    void load();
    const tick = async () => {
      try {
        const list = messagesRef.current;
        const after = list.length ? list[list.length - 1].createdAt : null;
        const res = await api.listMessages(projectId, phaseId, after ? { after } : undefined);
        if (res.messages.length) {
          setMessages((prev) => {
            const ids = new Set(prev.map((m) => m.id));
            const added = res.messages.filter((m) => !ids.has(m.id));
            return added.length ? [...prev, ...added] : prev;
          });
        }
        if (res.unread !== undefined && !viewingRef.current) setUnread(res.unread);
      } catch {
        /* تلاش بعدی */
      }
    };
    const timer = setInterval(tick, live ? 30000 : 4000);
    return () => clearInterval(timer);
  }, [load, live, projectId, phaseId]);

  // گام ۷ — مطالعهٔ خودکار وقتی لیست چت پروژه در viewport تب باشد.
  useEffect(() => {
    if (phaseId !== null) return;
    const el = scrollRef.current;
    if (!el) return;
    let inView = false;
    const recompute = () => {
      viewingRef.current = inView && document.visibilityState === 'visible';
      if (viewingRef.current) scheduleMarkRead();
    };
    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? false;
        recompute();
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    const onVis = () => recompute();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      if (markReadTimerRef.current !== undefined) window.clearTimeout(markReadTimerRef.current);
    };
  }, [phaseId, scheduleMarkRead]);

  // زیرگام ۴.۱ — اتصال زنده با بازاتصال پله‌ای؛ رویدادها فقط در همین پنل
  // (همان phaseId) اعمال و با dedup بر اساس id درج می‌شوند.
  useEffect(() => {
    let disposed = false;
    let retry = 0;
    let timer: number | undefined;
    let ws: WebSocket | null = null;
    const delays = [1000, 2000, 5000, 10000, 30000];
    const myPhase = phaseId ?? null;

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
        let event: {
          type?: string;
          users?: RoomUser[];
          message?: ChatMessage;
          messageId?: string;
          phaseId?: string | null;
        };
        try {
          event = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (event.type === 'hello' || event.type === 'presence') {
          if (Array.isArray(event.users)) setOnline(event.users);
          return;
        }
        if (event.type === 'message_created' && event.message) {
          const msg = event.message;
          if ((msg.phaseId ?? null) !== myPhase) return;
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (myPhase === null) {
            if (viewingRef.current) scheduleMarkRead();
            else setUnread((u) => u + 1);
          }
          return;
        }
        if (event.type === 'message_deleted' && event.messageId) {
          if ((event.phaseId ?? null) !== myPhase) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === event.messageId
                ? { ...m, body: '', deletedAt: m.deletedAt ?? new Date().toISOString() }
                : m,
            ),
          );
        }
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
  }, [projectId, phaseId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (firstLoad.current) {
      el.scrollTop = el.scrollHeight;
      firstLoad.current = false;
      return;
    }
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distance < 160) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = input.trim();
    if (!body) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.postMessage(projectId, { body, phaseId });
      setInput('');
      if (res.message) setMessages((prev) => (prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]));
      else void load();
      if (phaseId === null) void markReadNow();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api.deleteMessage(projectId, id);
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, body: '', deletedAt: new Date().toISOString() } : m)));
    } catch (err) {
      setError(toMessage(err));
    }
  };

  // گام ۷ — صفحهٔ قدیمی‌تر تاریخچه؛ موقعیت اسکرول با جبران اندازه حفظ می‌شود.
  // گام ۸ — پرش از جستجو به پیام: در صفحهٔ بارگذاری‌شده می‌جوییم؛ نبود → قبلی‌تر
  useEffect(() => {
    if (!focusMessage) return;
    focusRef.current = focusMessage.id;
    focusPagesRef.current = 0;
  }, [focusMessage]);

  useEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    const el = scrollRef.current;
    if (!el) return;
    const node = el.querySelector<HTMLElement>(`[data-message-id="${target}"]`);
    if (node) {
      focusRef.current = null;
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setHighlightId(target);
      const timer = window.setTimeout(() => setHighlightId(null), 2600);
      return () => window.clearTimeout(timer);
    }
    if (hasOlder && !loadingOlder && focusPagesRef.current < 5) {
      focusPagesRef.current += 1;
      void loadOlder();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, hasOlder, loadingOlder]);

  const loadOlder = async () => {
    const list = messagesRef.current;
    if (!list.length || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await api.listMessages(projectId, phaseId, { before: list[0].createdAt });
      const ids = new Set(list.map((m) => m.id));
      const older = res.messages.filter((m) => !ids.has(m.id));
      if (res.messages.length < 50) setHasOlder(false);
      const el = scrollRef.current;
      if (older.length && el) {
        const prevHeight = el.scrollHeight;
        setMessages((prev) => [...older, ...prev]);
        requestAnimationFrame(() => {
          // جبران فوری (بی‌اثر کردن smooth استایل) تا دیدگاه بدون پرش جابه‌جا شود
          const prevBehavior = el.style.scrollBehavior;
          el.style.scrollBehavior = 'auto';
          el.scrollTop += el.scrollHeight - prevHeight;
          el.style.scrollBehavior = prevBehavior;
        });
      }
    } catch {
      /* تلاش بعدی */
    } finally {
      setLoadingOlder(false);
    }
  };

  return (
    <div className="glass-pill rounded-3xl p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold" style={{ color: 'var(--muted)' }}>{title}</h3>
        <span
          className="inline-block h-2 w-2 rounded-full"
          style={{ background: live ? 'var(--accent-2)' : 'var(--muted)', boxShadow: live ? '0 0 8px var(--accent-2)' : undefined }}
          aria-hidden="true"
        />
        <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
          {live ? t.chat.onlineNow : t.common.connecting}
        </span>
        {phaseId === null && unread > 0 ? (
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
            style={{
              background: 'color-mix(in srgb, var(--accent-3) 18%, transparent)',
              color: 'var(--accent-3-ink)',
              border: '1px solid color-mix(in srgb, var(--accent-3) 45%, transparent)',
            }}
          >
            {unread} {t.chat.unread}
          </span>
        ) : null}
        <span className="flex-1" />
        {online.map((u) => (
          <span key={u.userId} className="relative inline-block" title={u.name}>
            <Avatar userId={u.userId} name={u.name} hasAvatar={u.hasAvatar} avatarUpdatedAt={u.avatarUpdatedAt} className="h-6 w-6 text-[9px]" />
            <span
              className="absolute -bottom-0.5 -left-0.5 h-2 w-2 rounded-full"
              style={{ background: 'var(--accent-2)', border: '1px solid var(--glass-bg)' }}
            />
          </span>
        ))}
      </div>
      {/* فضای خوانش باز: حداقل ~۲۰ خط پیام همیشه دیده می‌شود؛ سقف 70vh تا صفحه را نبلعد */}
      <div ref={scrollRef} className="silk-scroll min-h-[34rem] max-h-[70vh] space-y-3 pe-1">
        {hasOlder ? (
          <button
            type="button"
            onClick={() => void loadOlder()}
            disabled={loadingOlder}
            className="glass-pill mx-auto block rounded-full px-4 py-1.5 text-[11px] font-bold transition hover:opacity-80 disabled:opacity-50"
          >
            ↑ {loadingOlder ? t.common.loading : t.chat.loadOlder}
          </button>
        ) : null}
        {messages.map((m) => (
          <div
            key={m.id}
            data-message-id={m.id}
            className="flex items-start gap-2.5 rounded-xl transition"
            style={
              highlightId === m.id
                ? { background: 'color-mix(in srgb, var(--accent) 20%, transparent)' }
                : undefined
            }
          >
            <Avatar userId={m.userId} name={m.userName} hasAvatar={m.hasAvatar} avatarUpdatedAt={m.avatarUpdatedAt} className="h-8 w-8 text-[10px]" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-xs font-bold">{m.userName}</span>
                <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{faDateTime(m.createdAt)}</span>
                {canManage && !m.deletedAt ? (
                  <button type="button" onClick={() => void remove(m.id)} className="text-[11px] font-bold transition hover:opacity-70" style={{ color: 'var(--accent-3-ink)' }}>
                    {t.chat.deleteMessage}
                  </button>
                ) : null}
              </div>
              {m.deletedAt ? (
                <p className="text-sm italic" style={{ color: 'var(--muted)' }}>{t.chat.deletedMessage}</p>
              ) : (
                <p className="whitespace-pre-wrap text-sm">{m.body}</p>
              )}
            </div>
          </div>
        ))}
      </div>
      {error ? <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--accent-3-ink)' }}>{error}</p> : null}
      <form onSubmit={send} className="mt-4 flex gap-2">
        <input
          className={`${inputCls} flex-1 !py-2.5`}
          style={inputStyle}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t.chat.placeholder}
          maxLength={2000}
        />
        <button type="submit" disabled={busy || !input.trim()} className={`${primaryBtnCls} flex-none !px-5 !py-2.5 text-sm`} style={primaryBtnStyle}>
          {t.chat.send}
        </button>
      </form>
    </div>
  );
}

/* ---------------- فرم فاز ---------------- */

interface PhaseFormProps {
  initial?: Phase | null;
  projectTags: ProjectTag[];
  submitLabel: string;
  onSubmit: (input: PhaseInput) => Promise<void>;
  onCancel: () => void;
}

function PhaseForm({ initial, projectTags, submitLabel, onSubmit, onCancel }: PhaseFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [goals, setGoals] = useState(initial?.goals ?? '');
  const [estimated, setEstimated] = useState(initial?.estimatedDays !== null && initial?.estimatedDays !== undefined ? String(initial.estimatedDays) : '');
  const [status, setStatus] = useState<Phase['status']>(initial?.status ?? 'planned');
  const [links, setLinks] = useState<{ title: string; url: string }[]>(initial?.links ?? []);
  const [tagIds, setTagIds] = useState<string[]>(initial?.tags.map((tg) => tg.id) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleTag = (id: string) => setTagIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        title,
        goals,
        estimatedDays: parseNumberOrNull(estimated),
        status,
        links: links.filter((l) => l.title.trim() && l.url.trim()),
        tagIds,
      });
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="glass-pill rounded-3xl p-5">
      <FormError message={error} />
      <Field label={t.phases.titleLabel}>
        <input required className={inputCls} style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t.phases.goalsLabel}>
        <textarea rows={3} className={inputCls} style={inputStyle} value={goals} onChange={(e) => setGoals(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.phases.estimatedDays}>
          <input type="number" min={0} dir="ltr" className={inputCls} style={inputStyle} value={estimated} onChange={(e) => setEstimated(e.target.value)} />
        </Field>
        <Field label={t.phases.status}>
          <select className={inputCls} style={inputStyle} value={status} onChange={(e) => setStatus(e.target.value as Phase['status'])}>
            <option value="planned">{t.phases.statusPlanned}</option>
            <option value="active">{t.phases.statusActive}</option>
            <option value="done">{t.phases.statusDone}</option>
          </select>
        </Field>
      </div>
      <div className="mb-4">
        <span className="mb-2 block text-sm font-bold">{t.phases.links}</span>
        {links.map((link, i) => (
          <div key={i} className="mb-2 flex gap-2">
            <input className={`${inputCls} flex-1`} style={inputStyle} value={link.title} placeholder={t.phases.linkTitle} onChange={(e) => setLinks((prev) => prev.map((l, j) => (j === i ? { ...l, title: e.target.value } : l)))} />
            <input dir="ltr" className={`${inputCls} flex-1`} style={inputStyle} value={link.url} placeholder={t.phases.linkUrl} onChange={(e) => setLinks((prev) => prev.map((l, j) => (j === i ? { ...l, url: e.target.value } : l)))} />
            <button type="button" className="glass-pill flex-none rounded-2xl px-3 font-bold" style={{ color: 'var(--accent-3-ink)' }} onClick={() => setLinks((prev) => prev.filter((_, j) => j !== i))}>
              ✕
            </button>
          </div>
        ))}
        <button type="button" className="glass-pill rounded-full px-4 py-1.5 text-xs font-bold transition hover:opacity-80" onClick={() => setLinks((prev) => [...prev, { title: '', url: '' }])}>
          + {t.phases.addLink}
        </button>
      </div>
      {projectTags.length > 0 ? (
        <div className="mb-5">
          <span className="mb-2 block text-sm font-bold">{t.phases.tags}</span>
          <div className="flex flex-wrap gap-2">
            {projectTags.map((tag) => (
              <button
                key={tag.id}
                type="button"
                onClick={() => toggleTag(tag.id)}
                className="glass-pill rounded-full px-3.5 py-1.5 text-xs font-bold transition"
                style={tagIds.includes(tag.id) ? { background: 'linear-gradient(135deg, var(--accent), var(--accent-2))', color: '#fff' } : { color: 'var(--accent-2-ink)' }}
              >
                #{tag.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={primaryBtnCls} style={primaryBtnStyle}>
          {busy ? t.common.saving : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="glass-pill rounded-full px-6 py-3 font-bold transition hover:opacity-80">
          {t.phases.cancel}
        </button>
      </div>
    </form>
  );
}

/* ---------------- کارت فاز ---------------- */

function PhaseCard({
  phase,
  index,
  total,
  projectId,
  me,
  canManage,
  projectTags,
  onChanged,
  onNotice,
}: {
  phase: Phase;
  index: number;
  total: number;
  projectId: string;
  me: PublicUser;
  canManage: boolean;
  projectTags: ProjectTag[];
  onChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tagSelect, setTagSelect] = useState('');
  const [error, setError] = useState<string | null>(null);

  const statusLabel = phase.status === 'done' ? t.phases.statusDone : phase.status === 'active' ? t.phases.statusActive : t.phases.statusPlanned;
  const statusColor = phase.status === 'done' ? 'var(--accent-2-ink)' : phase.status === 'active' ? 'var(--accent)' : 'var(--muted)';

  const move = async (dir: 1 | -1) => {
    setError(null);
    try {
      const res = await api.updatePhase(projectId, phase.id, { sortOrder: phase.sortOrder + dir * 10 });
      if (res.pending) onNotice(t.phases.proposalSent);
      await onChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const changeStatus = async (status: Phase['status']) => {
    setError(null);
    try {
      const res = await api.updatePhase(projectId, phase.id, { status });
      if (res.pending) onNotice(t.phases.proposalSent);
      await onChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const submitEdit = async (input: PhaseInput) => {
    const res = await api.updatePhase(projectId, phase.id, input);
    setEditing(false);
    onNotice(res.pending ? t.phases.proposalSent : t.phases.savedDirect);
    await onChanged();
  };

  const removePhase = async () => {
    setError(null);
    try {
      const res = await api.deletePhase(projectId, phase.id);
      if (res.pending) onNotice(t.phases.proposalSent);
      setConfirmDelete(false);
      await onChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const assignTag = async () => {
    if (!tagSelect) return;
    setError(null);
    try {
      await api.assignPhaseTag(projectId, phase.id, tagSelect);
      setTagSelect('');
      await onChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const unassignTag = async (tagId: string) => {
    try {
      await api.unassignPhaseTag(projectId, phase.id, tagId);
      await onChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const uploadFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      await api.uploadPhaseFile(projectId, phase.id, file);
      await onChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const removeFile = async (fileId: string) => {
    setError(null);
    try {
      await api.deletePhaseFile(projectId, phase.id, fileId);
      await onChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const availableTags = projectTags.filter((tg) => !phase.tags.some((pt) => pt.id === tg.id));

  return (
    <article data-phase-id={phase.id} className="glass px-5 py-6 sm:px-7">
      <div className="flex flex-wrap items-start gap-3">
        <span
          className="glass-pill grid h-10 w-10 flex-none place-items-center rounded-full font-mono text-sm font-bold"
          style={{ color: 'var(--accent-2-ink)' }}
        >
          {faDigits(index + 1)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold">{phase.title}</h3>
            <span className="rounded-full px-3 py-0.5 text-xs font-bold" style={{ color: statusColor, border: '1px solid var(--glass-border)' }}>
              {statusLabel}
            </span>
            {phase.pendingProposal ? (
              <span className="rounded-full px-3 py-0.5 text-xs font-bold text-white" style={{ background: 'var(--accent-3)' }}>
                {t.phases.pendingBadge}
              </span>
            ) : null}
          </div>
          {phase.goals ? <p className="mt-2 whitespace-pre-wrap text-sm" style={{ color: 'var(--muted)' }}>{phase.goals}</p> : null}
          <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
            {phase.estimatedDays !== null ? `${t.phases.estimatedDays}: ${faDigits(phase.estimatedDays)} ${t.projects.days}` : ''}
          </p>
        </div>
        <div className="flex flex-none gap-1.5">
          <button type="button" disabled={index === 0} onClick={() => void move(-1)} className="glass-pill rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-80 disabled:opacity-40" aria-label={t.phases.moveUp}>
            ↑
          </button>
          <button type="button" disabled={index === total - 1} onClick={() => void move(1)} className="glass-pill rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-80 disabled:opacity-40" aria-label={t.phases.moveDown}>
            ↓
          </button>
        </div>
      </div>

      {error ? <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--accent-3-ink)' }}>{error}</p> : null}

      {phase.tags.length > 0 || availableTags.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold" style={{ color: 'var(--muted)' }}>{t.phases.tags}:</span>
          {phase.tags.map((tag) => (
            <span key={tag.id} className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold" style={{ color: 'var(--accent-2-ink)' }}>
              #{tag.name}
              <button type="button" aria-label={t.files.remove} onClick={() => void unassignTag(tag.id)} className="transition hover:opacity-70">✕</button>
            </span>
          ))}
          {availableTags.length > 0 ? (
            <>
              <select aria-label={t.phases.tags} className="glass-pill rounded-full px-3 py-1.5 text-xs" style={inputStyle} value={tagSelect} onChange={(e) => setTagSelect(e.target.value)}>
                <option value="">—</option>
                {availableTags.map((tg) => (
                  <option key={tg.id} value={tg.id}>#{tg.name}</option>
                ))}
              </select>
              <button type="button" onClick={() => void assignTag()} disabled={!tagSelect} className="glass-pill rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-80 disabled:opacity-40">
                + {t.phases.tags}
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {phase.links.length > 0 ? (
        <div className="mt-4">
          <h4 className="mb-1.5 text-xs font-bold" style={{ color: 'var(--muted)' }}>{t.phases.links}</h4>
          <ul className="space-y-1">
            {phase.links.map((l, i) => (
              <li key={i}>
                <a href={l.url} target="_blank" rel="noreferrer" className="text-sm font-bold transition hover:opacity-75" style={{ color: 'var(--accent-2-ink)' }}>
                  ↗ {l.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-5">
        <h4 className="mb-2 text-xs font-bold" style={{ color: 'var(--muted)' }}>{t.files.title}</h4>
        {phase.files.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--muted)' }}>{t.files.empty}</p>
        ) : (
          <ul className="space-y-1.5">
            {phase.files.map((f) => (
              <li key={f.id} className="glass-pill flex flex-wrap items-center gap-2 rounded-2xl px-4 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-bold">{f.name}</span>
                <span className="text-xs" style={{ color: 'var(--muted)' }}>
                  {faDigits(Math.round(f.size / 1024))}KB • {f.uploadedByName}
                </span>
                <a href={api.phaseFileDownloadUrl(projectId, phase.id, f.id)} className="text-xs font-bold transition hover:opacity-75" style={{ color: 'var(--accent-2-ink)' }}>
                  {t.files.download}
                </a>
                {f.uploadedBy === me.id || canManage ? (
                  <button type="button" onClick={() => void removeFile(f.id)} className="text-xs font-bold transition hover:opacity-70" style={{ color: 'var(--accent-3-ink)' }}>
                    {t.files.remove}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3">
          <label className="glass-pill inline-block cursor-pointer rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80">
            ⬆ {t.files.upload}
            <input type="file" accept=".md,text/markdown" className="hidden" onChange={(e) => void uploadFile(e.target.files?.[0])} />
          </label>
          <span className="ms-2 text-xs" style={{ color: 'var(--muted)' }}>{t.files.hint}</span>
        </div>
      </div>

      {editing ? (
        <div className="mt-5">
          <PhaseForm initial={phase} projectTags={projectTags} submitLabel={t.phases.save} onSubmit={submitEdit} onCancel={() => setEditing(false)} />
        </div>
      ) : null}

      {chatOpen ? (
        <div className="mt-5">
          <ChatPanel projectId={projectId} phaseId={phase.id} canManage={canManage} title={`${t.phases.chat} — ${phase.title}`} />
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t pt-4" style={{ borderColor: 'var(--glass-border)' }}>
        <select
          className="glass-pill rounded-full px-3 py-2 text-xs font-bold"
          style={inputStyle}
          value={phase.status}
          aria-label={t.phases.status}
          onChange={(e) => void changeStatus(e.target.value as Phase['status'])}
        >
          <option value="planned">{t.phases.statusPlanned}</option>
          <option value="active">{t.phases.statusActive}</option>
          <option value="done">{t.phases.statusDone}</option>
        </select>
        <button type="button" onClick={() => setEditing((v) => !v)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80">
          {t.phases.editTitle}
        </button>
        <button type="button" onClick={() => setChatOpen((v) => !v)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-2-ink)' }}>
          💬 {chatOpen ? t.phases.hideChat : t.phases.chat}
        </button>
        <a href={api.phaseExportUrl(projectId, phase.id)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-3-ink)' }}>
          ⭳ {t.phases.exportMd}
        </a>
        <span className="flex-1" />
        {confirmDelete ? (
          <button type="button" onClick={() => void removePhase()} className="rounded-full px-4 py-2 text-xs font-bold text-white transition hover:opacity-90" style={{ background: 'var(--accent-3)' }}>
            {t.phases.deleteConfirm}
          </button>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-3-ink)' }}>
            {t.phases.delete}
          </button>
        )}
      </div>
    </article>
  );
}

/* ---------------- داشبورد پروژه‌ها ---------------- */

export function ProjectsPage({ me }: { me: PublicUser }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('active');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  // فرم ساخت
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [passport, setPassport] = useState({ goals: '', need: '', advantage: '', market: '', challenges: '', risks: '' });
  const [deadlineLocal, setDeadlineLocal] = useState('');
  const [costAmount, setCostAmount] = useState('');
  const [costCurrency, setCostCurrency] = useState('');
  const [costNote, setCostNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.listProjects({ status: statusFilter, q: query.trim() || undefined });
      setProjects(res.projects);
      setError(null);
    } catch (err) {
      setError(toMessage(err));
    }
  }, [statusFilter, query]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.createProject({
        name,
        description,
        ...passport,
        deadlineAt: fromLocalInput(deadlineLocal),
        costEstimateAmount: parseNumberOrNull(costAmount),
        costCurrency,
        costNote,
      });
      window.location.href = `/projects/${res.project.id}`;
    } catch (err) {
      setError(toMessage(err));
      setBusy(false);
    }
  };

  const toggleArchive = async (project: Project) => {
    try {
      if (project.archivedAt) await api.unarchiveProject(project.id);
      else await api.archiveProject(project.id);
      await load();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  return (
    <div className="mt-10">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{t.projects.title}</h1>
        <span className="flex-1" />
        <input
          className="glass-pill w-full rounded-full px-4 py-2.5 text-sm outline-none sm:w-64"
          style={inputStyle}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.projects.searchPlaceholder}
        />
        <button type="button" onClick={() => setCreating((v) => !v)} className={`${primaryBtnCls} !px-5 !py-2.5 text-sm`} style={primaryBtnStyle}>
          + {t.projects.create}
        </button>
      </div>

      <div className="mb-8 flex flex-wrap gap-2">
        {([
          ['active', t.projects.filterActive],
          ['archived', t.projects.filterArchived],
          ['all', t.projects.filterAll],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatusFilter(key)}
            className="glass-pill rounded-full px-4 py-1.5 text-sm font-bold transition"
            style={statusFilter === key ? { background: 'linear-gradient(135deg, var(--accent), var(--accent-2))', color: '#fff' } : undefined}
          >
            {label}
          </button>
        ))}
      </div>

      {creating ? (
        <form onSubmit={create} className="glass mb-10 px-6 py-8 sm:px-10">
          <FormError message={error} />
          <Field label={t.projects.name}>
            <input required className={inputCls} style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t.projects.description}>
            <input className={inputCls} style={inputStyle} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="grid gap-x-5 md:grid-cols-2">
            <Field label={t.passport.goals}>
              <textarea rows={2} className={inputCls} style={inputStyle} value={passport.goals} onChange={(e) => setPassport((p) => ({ ...p, goals: e.target.value }))} />
            </Field>
            <Field label={t.passport.need}>
              <textarea rows={2} className={inputCls} style={inputStyle} value={passport.need} onChange={(e) => setPassport((p) => ({ ...p, need: e.target.value }))} />
            </Field>
            <Field label={t.passport.advantage}>
              <textarea rows={2} className={inputCls} style={inputStyle} value={passport.advantage} onChange={(e) => setPassport((p) => ({ ...p, advantage: e.target.value }))} />
            </Field>
            <Field label={t.passport.market}>
              <textarea rows={2} className={inputCls} style={inputStyle} value={passport.market} onChange={(e) => setPassport((p) => ({ ...p, market: e.target.value }))} />
            </Field>
            <Field label={t.passport.challenges}>
              <textarea rows={2} className={inputCls} style={inputStyle} value={passport.challenges} onChange={(e) => setPassport((p) => ({ ...p, challenges: e.target.value }))} />
            </Field>
            <Field label={t.passport.risks}>
              <textarea rows={2} className={inputCls} style={inputStyle} value={passport.risks} onChange={(e) => setPassport((p) => ({ ...p, risks: e.target.value }))} />
            </Field>
          </div>
          <div className="grid gap-x-5 md:grid-cols-3">
            <Field label={t.passport.deadline}>
              <input type="datetime-local" className={inputCls} style={inputStyle} value={deadlineLocal} onChange={(e) => setDeadlineLocal(e.target.value)} />
            </Field>
            <Field label={t.passport.costAmount}>
              <input type="number" min={0} dir="ltr" className={inputCls} style={inputStyle} value={costAmount} onChange={(e) => setCostAmount(e.target.value)} />
            </Field>
            <Field label={t.passport.costCurrency}>
              <input className={inputCls} style={inputStyle} value={costCurrency} onChange={(e) => setCostCurrency(e.target.value)} />
            </Field>
          </div>
          <Field label={t.passport.costNote}>
            <input className={inputCls} style={inputStyle} value={costNote} onChange={(e) => setCostNote(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={primaryBtnCls} style={primaryBtnStyle}>
              {busy ? t.common.saving : t.projects.createSubmit}
            </button>
            <button type="button" onClick={() => setCreating(false)} className="glass-pill rounded-full px-6 py-3 font-bold transition hover:opacity-80">
              {t.projects.cancel}
            </button>
          </div>
        </form>
      ) : null}

      {error && !creating ? (
        <div role="alert" className="mb-6 flex flex-col items-center gap-3 text-center">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="glass-pill rounded-full px-5 py-2 text-sm font-bold transition hover:opacity-80"
          >
            {t.common.retry}
          </button>
        </div>
      ) : null}
      {!projects ? (
        <div className="grid gap-6 md:grid-cols-2" role="status" aria-label={t.common.loading}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="glass h-44 animate-pulse" />
          ))}
        </div>
      ) : null}
      {projects && projects.length === 0 ? (
        <p className="glass px-8 py-12 text-center" style={{ color: 'var(--muted)' }}>{t.projects.empty}</p>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        {(projects ?? []).map((project) => (
          <article key={project.id} className="glass p-7 transition hover:-translate-y-1">
            <div className="flex items-start justify-between gap-3">
              <a href={`/projects/${project.id}`} className="text-lg font-bold transition hover:opacity-80">
                {project.name}
              </a>
              <RolePill myRole={project.myRole} />
            </div>
            {project.description ? (
              <p className="mt-2 line-clamp-2 text-sm" style={{ color: 'var(--muted)' }}>{project.description}</p>
            ) : null}

            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-xs" style={{ color: 'var(--muted)' }}>
                <span>{t.projects.progress}</span>
                <span>
                  {faDigits(project.phasesDone)}/{faDigits(project.phasesTotal)} {t.projects.phasesCount} • {toFaNumber(project.progress)}٪
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full" style={{ background: 'var(--glass-bg)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${project.progress}%`, background: 'linear-gradient(90deg, var(--accent-2), var(--accent), var(--accent-3))' }}
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              {project.deadlineAt ? (
                <span className="glass-pill rounded-full px-3 py-1 font-bold" style={{ color: 'var(--accent-2-ink)' }}>
                  ⏳ {remainingChipText(project.deadlineAt)}
                </span>
              ) : (
                <span className="glass-pill rounded-full px-3 py-1" style={{ color: 'var(--muted)' }}>{t.projects.noDeadline}</span>
              )}
              {project.archivedAt ? (
                <span className="glass-pill rounded-full px-3 py-1 font-bold" style={{ color: 'var(--accent-3-ink)' }}>{t.projects.archivedBadge}</span>
              ) : null}
              <span className="flex-1" />
              {(project.memberSummaries ?? []).slice(0, 5).map((m) => (
                <Avatar key={m.userId} userId={m.userId} name={m.name} hasAvatar={m.hasAvatar} avatarUpdatedAt={m.avatarUpdatedAt} className="h-8 w-8 text-[10px]" />
              ))}
            </div>

            <div className="mt-5 flex flex-wrap gap-2 border-t pt-4" style={{ borderColor: 'var(--glass-border)' }}>
              <a href={`/projects/${project.id}`} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-2-ink)' }}>
                {t.projects.viewProject}
              </a>
              {project.myRole === 'owner' || project.myRole === 'site-admin' || me.role === 'admin' ? (
                <button type="button" onClick={() => void toggleArchive(project)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80">
                  {project.archivedAt ? t.projects.unarchive : t.projects.archive}
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/* ---------------- صفحه پروژه ---------------- */

/** گام ۸ — جستجوی متنی در پروژه؛ پنل نتایج و پرش به منبع (onHit). */
function SearchSection({ projectId, onHit }: { projectId: string; onHit: (hit: SearchHit) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const query = q.trim();
    window.clearTimeout(timerRef.current);
    if (!query) {
      setHits(null);
      setOpen(false);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      api
        .search(projectId, query)
        .then((r) => {
          setHits(r.hits);
          setOpen(true);
          setError(null);
        })
        .catch((err) => setError(toMessage(err)));
    }, 300);
    return () => window.clearTimeout(timerRef.current);
  }, [q, projectId]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const typeLabel = (type: SearchHit['type']) =>
    type === 'card'
      ? t.search.typeCard
      : type === 'message'
        ? t.search.typeMessage
        : type === 'phase'
          ? t.search.typePhase
          : type === 'tag'
            ? t.search.typeTag
            : type === 'proposal'
              ? t.search.typeProposal
              : t.search.typeFile;

  return (
    <div ref={boxRef} className="relative">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => {
          if (hits) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder={t.search.placeholder}
        aria-label={t.search.placeholder}
        maxLength={24}
        className="glass-pill w-full rounded-full px-5 py-2.5 text-sm outline-none"
      />
      {error ? (
        <p role="alert" className="glass mt-2 px-4 py-2 text-xs">
          {error}
        </p>
      ) : null}
      {open && hits ? (
        <div
          className="glass absolute inset-x-0 top-full z-20 mt-2 max-h-80 overflow-y-auto rounded-3xl p-2"
          style={{ background: 'color-mix(in srgb, var(--bg) 94%, transparent)' }}
        >
          {hits.length === 0 ? (
            <p className="px-4 py-3 text-center text-sm" style={{ color: 'var(--muted)' }}>
              {t.search.noResults}
            </p>
          ) : (
            hits.map((h) => (
              <button
                key={`${h.type}:${h.id}`}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onHit(h);
                }}
                className="block w-full rounded-2xl px-4 py-3 text-start transition hover:bg-white/5"
              >
                <span className="text-[11px] font-bold" style={{ color: 'var(--accent-2-ink)' }}>
                  {typeLabel(h.type)}
                </span>
                <p className="truncate text-sm font-bold">{h.title || typeLabel(h.type)}</p>
                <p className="truncate text-xs" style={{ color: 'var(--muted)' }}>
                  {h.snippet}
                </p>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ProjectPage({ id, me }: { id: string; me: PublicUser }) {
  const [project, setProject] = useState<Project | null>(null);
  const [phases, setPhases] = useState<Phase[] | null>(null);
  const [tags, setTags] = useState<ProjectTag[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [allUsers, setAllUsers] = useState<UserSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [focusMessage, setFocusMessage] = useState<{ id: string; n: number } | null>(null);

  const canManage = project ? project.myRole === 'owner' || project.myRole === 'site-admin' : false;

  /** گام ۸ — پرش از نتیجهٔ جستجو به منبع */
  const handleSearchHit = (h: SearchHit) => {
    if (h.type === 'card') {
      window.location.href = `/projects/${id}/canvas?focus=${encodeURIComponent(h.nodeId ?? h.id)}`;
      return;
    }
    if (h.type === 'message') {
      setFocusMessage({ id: h.id, n: Date.now() });
      document.querySelector('[data-chat-project]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (h.type === 'phase' || h.type === 'file') {
      const el = h.phaseId ? document.querySelector(`[data-phase-id="${h.phaseId}"]`) : null;
      (el ?? document.querySelector('[data-tags]'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (h.type === 'proposal') {
      document.querySelector('[data-proposals]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    document.querySelector('[data-tags]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const loadProject = useCallback(async () => {
    const res = await api.getProject(id);
    setProject(res.project);
  }, [id]);

  const loadPhases = useCallback(async () => {
    const res = await api.listPhases(id);
    setPhases(res.phases);
  }, [id]);

  const loadTags = useCallback(async () => {
    const res = await api.listTags(id);
    setTags(res.tags);
  }, [id]);

  const loadProposals = useCallback(async () => {
    const res = await api.listProposals(id, canManage ? 'pending' : undefined);
    setProposals(res.proposals);
  }, [id, canManage]);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadProject(), loadPhases(), loadTags(), loadProposals()]);
  }, [loadProject, loadPhases, loadTags, loadProposals]);

  useEffect(() => {
    if (!canManage) return;
    api
      .listUsers()
      .then((res) => setAllUsers(res.users))
      .catch(() => undefined);
  }, [canManage]);

  useEffect(() => {
    reloadAll().catch((err) => setError(toMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (project) void loadProposals().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.myRole]);

  if (error && !project) {
    return (
      <section className="glass mt-10 px-8 py-10 text-center">
        <h1 className="text-xl font-bold">{error}</h1>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => {
              setError(null);
              void reloadAll().catch((err) => setError(toMessage(err)));
            }}
            className="glass-pill rounded-full px-5 py-2 text-sm font-bold transition hover:opacity-80"
          >
            {t.common.retry}
          </button>
          <a href="/" className="inline-block font-bold" style={{ color: 'var(--accent-2-ink)' }}>
            {t.admin.backToApp}
          </a>
        </div>
      </section>
    );
  }
  if (!project || !phases) {
    return (
      <section className="glass mt-10 px-8 py-10 text-center" role="status" aria-label={t.common.loading}>
        <div className="mx-auto h-40 w-full max-w-xl animate-pulse rounded-3xl" style={{ background: 'var(--glass-strong)' }} />
        <p className="mt-4" style={{ color: 'var(--muted)' }}>{t.common.loading}</p>
      </section>
    );
  }

  return (
    <div className="mt-10 space-y-8">
      {notice ? (
        <p role="status" className="glass px-5 py-3 text-center text-sm" style={{ color: 'var(--accent-2-ink)' }}>{notice}</p>
      ) : null}

      <section className="glass px-6 py-8 sm:px-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold sm:text-3xl">{project.name}</h1>
            {project.description ? <p className="mt-2" style={{ color: 'var(--muted)' }}>{project.description}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <RolePill myRole={project.myRole} />
              {project.archivedAt ? (
                <span className="glass-pill rounded-full px-3 py-1 text-xs font-bold" style={{ color: 'var(--accent-3-ink)' }}>{t.projects.archivedBadge}</span>
              ) : null}
              <span className="glass-pill rounded-full px-3 py-1 text-xs font-bold" style={{ color: 'var(--accent-2-ink)' }}>
                {t.projects.progress}: {toFaNumber(project.progress)}٪ ({faDigits(project.phasesDone)}/{faDigits(project.phasesTotal)} {t.projects.phasesCount})
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`/projects/${project.id}/canvas`} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-2-ink)' }}>
              ◈ {t.canvas.title}
            </a>
            <a href={api.passportUrl(project.id)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-3-ink)' }}>
              ⭳ {t.passport.downloadMd}
            </a>
            <a href={api.projectExportUrl(project.id)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" data-export-all>
              ⭳ {t.projects.exportAll}
            </a>
            {canManage ? (
              project.archivedAt ? (
                <button type="button" className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" onClick={() => void api.unarchiveProject(project.id).then(() => loadProject()).catch((e) => setError(toMessage(e)))}>
                  {t.projects.unarchive}
                </button>
              ) : (
                <button type="button" className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80" onClick={() => void api.archiveProject(project.id).then(() => loadProject()).catch((e) => setError(toMessage(e)))}>
                  {t.projects.archive}
                </button>
              )
            ) : null}
          </div>
        </div>
        <div className="mt-6">
          <div className="h-3 overflow-hidden rounded-full" style={{ background: 'var(--glass-bg)' }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${project.progress}%`, background: 'linear-gradient(90deg, var(--accent-2), var(--accent), var(--accent-3))' }} />
          </div>
        </div>
        {project.deadlineAt ? (
          <div className="mt-8">
            <Countdown deadlineAt={project.deadlineAt} />
          </div>
        ) : null}
      </section>

      <SearchSection projectId={id} onHit={handleSearchHit} />

      <PassportSection project={project} canManage={canManage} onSaved={setProject} />

      <MembersSection
        project={project}
        canManage={canManage}
        me={me}
        allUsers={allUsers}
        onChanged={async (members) => setProject((p) => (p ? { ...p, members } : p))}
      />

      <div data-proposals>
      <ProposalsSection
        proposals={proposals}
        canManage={canManage}
        projectId={project.id}
        onReviewed={reloadAll}
        onNotice={setNotice}
        onError={setError}
      />
      </div>

      <PhasesSection
        projectId={project.id}
        phases={phases}
        tags={tags}
        me={me}
        canManage={canManage}
        onChanged={reloadAll}
        onTagsChanged={loadTags}
        onNotice={setNotice}
      />

      <div data-chat-project>
        <SectionCard title={t.chat.projectChat}>
          <ChatPanel
            projectId={project.id}
            phaseId={null}
            canManage={canManage}
            title={t.chat.projectChat}
            focusMessage={focusMessage}
          />
        </SectionCard>
      </div>
    </div>
  );
}

function PassportSection({ project, canManage, onSaved }: { project: Project; canManage: boolean; onSaved: (p: Project) => void }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [goals, setGoals] = useState(project.passport.goals);
  const [need, setNeed] = useState(project.passport.need);
  const [advantage, setAdvantage] = useState(project.passport.advantage);
  const [market, setMarket] = useState(project.passport.market);
  const [challenges, setChallenges] = useState(project.passport.challenges);
  const [risks, setRisks] = useState(project.passport.risks);
  const [deadlineLocal, setDeadlineLocal] = useState(toLocalInput(project.deadlineAt));
  const [costAmount, setCostAmount] = useState(project.costEstimate.amount !== null ? String(project.costEstimate.amount) : '');
  const [costCurrency, setCostCurrency] = useState(project.costEstimate.currency);
  const [costNote, setCostNote] = useState(project.costEstimate.note);
  const [valAmount, setValAmount] = useState(project.valuation.amount !== null ? String(project.valuation.amount) : '');
  const [valCurrency, setValCurrency] = useState(project.valuation.currency);
  const [valNote, setValNote] = useState(project.valuation.note);

  useEffect(() => {
    setGoals(project.passport.goals);
    setNeed(project.passport.need);
    setAdvantage(project.passport.advantage);
    setMarket(project.passport.market);
    setChallenges(project.passport.challenges);
    setRisks(project.passport.risks);
    setDeadlineLocal(toLocalInput(project.deadlineAt));
    setCostAmount(project.costEstimate.amount !== null ? String(project.costEstimate.amount) : '');
    setCostCurrency(project.costEstimate.currency);
    setCostNote(project.costEstimate.note);
    setValAmount(project.valuation.amount !== null ? String(project.valuation.amount) : '');
    setValCurrency(project.valuation.currency);
    setValNote(project.valuation.note);
  }, [project]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateProject(project.id, {
        goals,
        need,
        advantage,
        market,
        challenges,
        risks,
        deadlineAt: fromLocalInput(deadlineLocal),
        costEstimateAmount: parseNumberOrNull(costAmount),
        costCurrency,
        costNote,
        valuationAmount: parseNumberOrNull(valAmount),
        valuationCurrency: valCurrency,
        valuationNote: valNote,
      });
      onSaved(res.project);
      setEditing(false);
      setNotice(t.passport.saved);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, string][] = [
    [t.passport.goals, project.passport.goals],
    [t.passport.need, project.passport.need],
    [t.passport.advantage, project.passport.advantage],
    [t.passport.market, project.passport.market],
    [t.passport.challenges, project.passport.challenges],
    [t.passport.risks, project.passport.risks],
  ];

  return (
    <SectionCard
      title={t.passport.title}
      action={
        canManage && !editing ? (
          <button type="button" onClick={() => setEditing(true)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80">
            ✎ {t.passport.edit}
          </button>
        ) : undefined
      }
    >
      <FormError message={error} />
      {notice ? <p className="mb-4 rounded-2xl border px-4 py-3 text-sm" style={{ borderColor: 'var(--accent-2)' }}>{notice}</p> : null}
      {editing ? (
        <form onSubmit={save}>
          <div className="grid gap-x-5 md:grid-cols-2">
            <Field label={t.passport.goals}><textarea rows={3} className={inputCls} style={inputStyle} value={goals} onChange={(e) => setGoals(e.target.value)} /></Field>
            <Field label={t.passport.need}><textarea rows={3} className={inputCls} style={inputStyle} value={need} onChange={(e) => setNeed(e.target.value)} /></Field>
            <Field label={t.passport.advantage}><textarea rows={3} className={inputCls} style={inputStyle} value={advantage} onChange={(e) => setAdvantage(e.target.value)} /></Field>
            <Field label={t.passport.market}><textarea rows={3} className={inputCls} style={inputStyle} value={market} onChange={(e) => setMarket(e.target.value)} /></Field>
            <Field label={t.passport.challenges}><textarea rows={3} className={inputCls} style={inputStyle} value={challenges} onChange={(e) => setChallenges(e.target.value)} /></Field>
            <Field label={t.passport.risks}><textarea rows={3} className={inputCls} style={inputStyle} value={risks} onChange={(e) => setRisks(e.target.value)} /></Field>
          </div>
          <div className="grid gap-x-5 md:grid-cols-3">
            <Field label={t.passport.deadline}>
              <input type="datetime-local" className={inputCls} style={inputStyle} value={deadlineLocal} onChange={(e) => setDeadlineLocal(e.target.value)} />
            </Field>
            <Field label={`${t.passport.costEstimate} — ${t.passport.costAmount}`}>
              <input type="number" min={0} dir="ltr" className={inputCls} style={inputStyle} value={costAmount} onChange={(e) => setCostAmount(e.target.value)} />
            </Field>
            <Field label={t.passport.costCurrency}>
              <input className={inputCls} style={inputStyle} value={costCurrency} onChange={(e) => setCostCurrency(e.target.value)} />
            </Field>
          </div>
          <Field label={t.passport.costNote}>
            <input className={inputCls} style={inputStyle} value={costNote} onChange={(e) => setCostNote(e.target.value)} />
          </Field>
          <div className="glass-pill mb-6 rounded-3xl p-5">
            <h3 className="font-bold" style={{ color: 'var(--accent-3-ink)' }}>{t.passport.valuation}</h3>
            <p className="mb-4 mt-1 text-xs" style={{ color: 'var(--muted)' }}>{t.passport.valuationHint}</p>
            <div className="grid gap-x-5 md:grid-cols-3">
              <Field label={t.passport.costAmount}>
                <input type="number" min={0} dir="ltr" className={inputCls} style={inputStyle} value={valAmount} onChange={(e) => setValAmount(e.target.value)} />
              </Field>
              <Field label={t.passport.costCurrency}>
                <input className={inputCls} style={inputStyle} value={valCurrency} onChange={(e) => setValCurrency(e.target.value)} />
              </Field>
              <Field label={t.passport.costNote}>
                <input className={inputCls} style={inputStyle} value={valNote} onChange={(e) => setValNote(e.target.value)} />
              </Field>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={primaryBtnCls} style={primaryBtnStyle}>
              {busy ? t.common.saving : t.passport.save}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="glass-pill rounded-full px-6 py-3 font-bold transition hover:opacity-80">
              {t.phases.cancel}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label}>
                <h3 className="text-sm font-bold" style={{ color: 'var(--accent-2-ink)' }}>{label}</h3>
                <p className="mt-1.5 whitespace-pre-wrap text-sm">{value || t.passport.notSet}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <div className="glass-pill rounded-3xl p-5">
              <h3 className="text-sm font-bold" style={{ color: 'var(--accent-2-ink)' }}>{t.passport.costEstimate}</h3>
              <p className="mt-2 font-bold">
                {project.costEstimate.amount !== null
                  ? `${faDigits(project.costEstimate.amount.toLocaleString('en-US'))} ${project.costEstimate.currency}`
                  : t.passport.notSet}
              </p>
              {project.costEstimate.note ? <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>{project.costEstimate.note}</p> : null}
            </div>
            <div className="glass-pill rounded-3xl p-5">
              <h3 className="text-sm font-bold" style={{ color: 'var(--accent-3-ink)' }}>{t.passport.valuation}</h3>
              <p className="mt-2 font-bold">
                {project.valuation.amount !== null
                  ? `${faDigits(project.valuation.amount.toLocaleString('en-US'))} ${project.valuation.currency}`
                  : t.passport.notSet}
              </p>
              {project.valuation.note ? <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>{project.valuation.note}</p> : null}
              {project.valuation.at ? (
                <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
                  {t.passport.valuationAt}: {faDateTime(project.valuation.at)}
                </p>
              ) : null}
            </div>
          </div>
          <p className="mt-5 text-sm" style={{ color: 'var(--muted)' }}>
            {t.passport.deadline}: {project.deadlineAt ? faDateTime(project.deadlineAt) : t.passport.notSet}
          </p>
        </>
      )}
    </SectionCard>
  );
}

function MembersSection({
  project,
  canManage,
  me,
  allUsers,
  onChanged,
}: {
  project: Project;
  canManage: boolean;
  me: PublicUser;
  allUsers: UserSummary[];
  onChanged: (members: Project['members']) => void;
}) {
  const [selectedUser, setSelectedUser] = useState('');
  const [role, setRole] = useState<'member' | 'owner'>('member');
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const members = project.members ?? [];
  const memberIds = new Set(members.map((m) => m.userId));
  const candidates = allUsers.filter((u) => !memberIds.has(u.id));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.addProjectMember(project.id, { userId: selectedUser, role });
      onChanged(res.members);
      setSelectedUser('');
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (userId: string, next: 'owner' | 'member') => {
    setError(null);
    try {
      const res = await api.updateProjectMemberRole(project.id, userId, next);
      onChanged(res.members);
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const remove = async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.removeProjectMember(project.id, userId);
      onChanged(res.members);
      setConfirmRemoveId(null);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard title={t.members.title}>
      <FormError message={error} />
      <div className="space-y-3">
        {members.map((m) => (
          <div key={m.userId} className="glass-pill flex flex-wrap items-center gap-3 rounded-3xl px-5 py-3.5">
            <Avatar userId={m.userId} name={m.name} hasAvatar={m.hasAvatar} avatarUpdatedAt={m.avatarUpdatedAt} className="h-11 w-11 text-sm" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{m.name}</span>
                {m.userId === me.id ? <span style={{ color: 'var(--accent-2-ink)' }}>◆</span> : null}
                <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ color: m.role === 'owner' ? 'var(--accent-2-ink)' : 'var(--muted)', border: '1px solid var(--glass-border)' }}>
                  {m.role === 'owner' ? t.members.owner : t.members.member}
                </span>
                <span className="text-xs font-bold" style={{ color: 'var(--accent-3-ink)' }}>★ {toFaNumber(m.stars)}</span>
              </div>
              <p className="truncate text-xs" dir="ltr" style={{ color: 'var(--muted)', textAlign: 'inherit' }}>{m.email}</p>
              <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
                {t.members.joinedAt}: {toFaDate(new Date(m.joinedAt))}
              </p>
            </div>
            {canManage ? (
              <div className="flex flex-wrap gap-1.5">
                {m.role === 'member' ? (
                  <button type="button" onClick={() => void changeRole(m.userId, 'owner')} className="glass-pill rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-80">
                    {t.members.makeOwner}
                  </button>
                ) : (
                  <button type="button" onClick={() => void changeRole(m.userId, 'member')} className="glass-pill rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-80">
                    {t.members.makeMember}
                  </button>
                )}
                {confirmRemoveId === m.userId ? (
                  <button type="button" disabled={busy} onClick={() => void remove(m.userId)} className="rounded-full px-3 py-1.5 text-xs font-bold text-white" style={{ background: 'var(--accent-3)' }}>
                    {t.members.removeConfirm}
                  </button>
                ) : (
                  <button type="button" onClick={() => setConfirmRemoveId(m.userId)} className="glass-pill rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-3-ink)' }}>
                    {t.members.remove}
                  </button>
                )}
              </div>
            ) : null}
          </div>
        ))}
        {members.length === 0 ? <p style={{ color: 'var(--muted)' }}>{t.members.empty}</p> : null}
      </div>

      {canManage ? (
        <form onSubmit={add} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <select required aria-label={t.members.userSelect} className={`${inputCls} flex-1`} style={inputStyle} value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
            <option value="">{t.members.userSelect}</option>
            {candidates.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
          <select aria-label={t.members.role} className={`${inputCls} sm:w-40`} style={inputStyle} value={role} onChange={(e) => setRole(e.target.value as 'owner' | 'member')}>
            <option value="member">{t.members.member}</option>
            <option value="owner">{t.members.owner}</option>
          </select>
          <button type="submit" disabled={busy || !selectedUser} className={`${primaryBtnCls} flex-none`} style={primaryBtnStyle}>
            {t.members.add}
          </button>
        </form>
      ) : null}
    </SectionCard>
  );
}

function ProposalsSection({
  proposals,
  canManage,
  projectId,
  onReviewed,
  onNotice,
  onError,
}: {
  proposals: Proposal[];
  canManage: boolean;
  projectId: string;
  onReviewed: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = canManage ? proposals : proposals;
  if (visible.length === 0 && !canManage) return null;

  const typeLabel = (p: Proposal) =>
    p.type === 'create' ? t.proposals.typeCreate : p.type === 'edit' ? t.proposals.typeEdit : t.proposals.typeDelete;
  const statusLabel = (p: Proposal) =>
    p.status === 'approved' ? t.proposals.statusApproved : p.status === 'rejected' ? t.proposals.statusRejected : t.proposals.statusPending;

  const act = async (proposal: Proposal, action: 'approve' | 'reject') => {
    setBusyId(proposal.id);
    try {
      if (action === 'approve') await api.approveProposal(projectId, proposal.id);
      else await api.rejectProposal(projectId, proposal.id, reasons[proposal.id] || undefined);
      onNotice(t.passport.saved);
      await onReviewed();
    } catch (err) {
      onError(toMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SectionCard title={canManage ? t.proposals.inbox : t.proposals.mine}>
      {visible.length === 0 ? (
        <p style={{ color: 'var(--muted)' }}>{t.proposals.empty}</p>
      ) : (
        <div className="space-y-3">
          {visible.map((p) => (
            <div key={p.id} className="glass-pill rounded-3xl px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold" style={{ color: 'var(--accent-2-ink)' }}>{typeLabel(p)}</span>
                <span className="text-sm font-bold">{p.snapshot.title ?? p.phaseTitle ?? ''}</span>
                <span
                  className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                  style={{
                    color: p.status === 'approved' ? 'var(--accent-2-ink)' : p.status === 'rejected' ? 'var(--accent-3-ink)' : 'var(--muted)',
                    border: '1px solid var(--glass-border)',
                  }}
                >
                  {statusLabel(p)}
                </span>
              </div>
              <p className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>
                {t.proposals.proposedBy} {p.proposerName} • {faDateTime(p.createdAt)}
              </p>
              {p.type !== 'delete' && p.snapshot.goals ? (
                <p className="mt-2 line-clamp-2 text-sm" style={{ color: 'var(--muted)' }}>{p.snapshot.goals}</p>
              ) : null}
              {p.status === 'rejected' && p.rejectReason ? (
                <p className="mt-2 text-sm" style={{ color: 'var(--accent-3-ink)' }}>{p.rejectReason}</p>
              ) : null}
              {canManage && p.status === 'pending' ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    className="glass-pill min-w-40 flex-1 rounded-full px-4 py-2 text-xs outline-none"
                    style={inputStyle}
                    value={reasons[p.id] ?? ''}
                    onChange={(e) => setReasons((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    placeholder={t.proposals.rejectReasonPlaceholder}
                  />
                  <button type="button" disabled={busyId === p.id} onClick={() => void act(p, 'approve')} className="rounded-full px-4 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50" style={primaryBtnStyle}>
                    {t.proposals.approve}
                  </button>
                  <button type="button" disabled={busyId === p.id} onClick={() => void act(p, 'reject')} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80 disabled:opacity-50" style={{ color: 'var(--accent-3-ink)' }}>
                    {t.proposals.reject}
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function PhasesSection({
  projectId,
  phases,
  tags,
  me,
  canManage,
  onChanged,
  onTagsChanged,
  onNotice,
}: {
  projectId: string;
  phases: Phase[];
  tags: ProjectTag[];
  me: PublicUser;
  canManage: boolean;
  onChanged: () => Promise<void>;
  onTagsChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createTag = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createTag(projectId, { name: newTagName.trim() });
      setNewTagName('');
      await onTagsChanged();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const submitCreate = async (input: PhaseInput) => {
    const res = await api.createPhase(projectId, input);
    setCreating(false);
    onNotice(res.pending ? t.phases.proposalSent : t.phases.savedDirect);
    await onChanged();
  };

  return (
    <SectionCard
      title={t.phases.title}
      action={
        <button type="button" onClick={() => setCreating((v) => !v)} className={`${primaryBtnCls} !px-5 !py-2.5 text-sm`} style={primaryBtnStyle}>
          + {t.phases.add}
        </button>
      }
    >
      <FormError message={error} />

      <form data-tags onSubmit={createTag} className="mb-6 flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">{t.phases.tags}:</span>
        {tags.map((tag) => (
          <span key={tag.id} className="glass-pill rounded-full px-3 py-1 text-xs font-bold" style={{ color: 'var(--accent-2-ink)' }}>
            #{tag.name} ({faDigits(tag.phasesCount)})
          </span>
        ))}
        <input
          className="glass-pill w-36 rounded-full px-3.5 py-1.5 text-xs outline-none"
          style={inputStyle}
          value={newTagName}
          onChange={(e) => setNewTagName(e.target.value)}
          placeholder={t.phases.tagName}
          maxLength={50}
        />
        <button type="submit" disabled={!newTagName.trim()} className="glass-pill rounded-full px-3.5 py-1.5 text-xs font-bold transition hover:opacity-80 disabled:opacity-40">
          + {t.phases.addTag}
        </button>
      </form>

      {creating ? (
        <div className="mb-6">
          <PhaseForm projectTags={tags} submitLabel={t.phases.add} onSubmit={submitCreate} onCancel={() => setCreating(false)} />
        </div>
      ) : null}

      {phases.length === 0 ? (
        <p style={{ color: 'var(--muted)' }}>{t.phases.noPhases}</p>
      ) : (
        <div className="space-y-5">
          {phases.map((phase, i) => (
            <PhaseCard
              key={phase.id}
              phase={phase}
              index={i}
              total={phases.length}
              projectId={projectId}
              me={me}
              canManage={canManage}
              projectTags={tags}
              onChanged={onChanged}
              onNotice={onNotice}
            />
          ))}
        </div>
      )}
    </SectionCard>
  );
}
