import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, ApiError } from '../api';
import type { PublicUser } from '../api';
import { t } from '../i18n';
import { inputCls, inputStyle, primaryBtnCls, primaryBtnStyle, errorText } from '../ui';

function AuthCard({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="glass mx-auto mt-10 w-full max-w-md px-8 py-10 sm:px-10">
      <h1 className="text-center text-2xl font-bold">{title}</h1>
      {desc ? (
        <p className="mt-3 text-center text-sm" style={{ color: 'var(--muted)' }}>
          {desc}
        </p>
      ) : null}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mb-5 block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      {children}
    </label>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="mb-5 rounded-2xl border px-4 py-3 text-sm"
      style={{ borderColor: 'var(--accent-3)', background: 'var(--glass-bg)' }}
    >
      {message}
    </p>
  );
}

function toMessage(error: unknown): string {
  if (error instanceof ApiError) return errorText(error.code, t.apiErrors, t.common.networkError);
  return t.apiErrors.internal;
}

function DurationSelect({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  return (
    <Field label={t.auth.durationLabel}>
      <div className="flex flex-wrap gap-2">
        {t.auth.durationOptions.map((opt) => (
          <button
            key={opt.days}
            type="button"
            onClick={() => onChange(opt.days)}
            className="glass-pill rounded-full px-4 py-2 text-sm font-bold transition"
            style={
              value === opt.days
                ? { background: 'linear-gradient(135deg, var(--accent), var(--accent-2))', color: '#fff' }
                : undefined
            }
          >
            {opt.label}
          </button>
        ))}
      </div>
      <span className="mt-2 block text-xs" style={{ color: 'var(--muted)' }}>
        {t.auth.durationHint}
      </span>
    </Field>
  );
}

export function SetupPage({ onAuthed }: { onAuthed: (user: PublicUser) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t.auth.passwordsMismatch);
      return;
    }
    setBusy(true);
    try {
      const res = await api.setup({ name, email, password });
      onAuthed(res.user);
      window.location.href = '/';
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t.auth.setupTitle} desc={t.auth.setupDesc}>
      <form onSubmit={submit}>
        <FormError message={error} />
        <Field label={t.auth.name}>
          <input required className={inputCls} style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Field>
        <Field label={t.auth.email}>
          <input required type="email" dir="ltr" className={inputCls} style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label={t.auth.password}>
          <input required type="password" minLength={10} dir="ltr" className={inputCls} style={inputStyle} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <span className="mt-1 block text-xs" style={{ color: 'var(--muted)' }}>{t.auth.passwordHint}</span>
        </Field>
        <Field label={t.auth.confirmPassword}>
          <input required type="password" minLength={10} dir="ltr" className={inputCls} style={inputStyle} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </Field>
        <button type="submit" disabled={busy} className={`${primaryBtnCls} w-full`} style={primaryBtnStyle}>
          {busy ? t.common.saving : t.auth.submitSetup}
        </button>
      </form>
    </AuthCard>
  );
}

export function LoginPage({ onAuthed }: { onAuthed: (user: PublicUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [days, setDays] = useState(7);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.login({ email, password, rememberDays: days });
      onAuthed(res.user);
      const next = new URLSearchParams(window.location.search).get('next');
      window.location.href = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t.auth.loginTitle} desc={t.auth.loginDesc}>
      <form onSubmit={submit}>
        <FormError message={error} />
        <Field label={t.auth.email}>
          <input required type="email" dir="ltr" className={inputCls} style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label={t.auth.password}>
          <input required type="password" dir="ltr" className={inputCls} style={inputStyle} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </Field>
        <DurationSelect value={days} onChange={setDays} />
        <button type="submit" disabled={busy} className={`${primaryBtnCls} w-full`} style={primaryBtnStyle}>
          {busy ? t.common.saving : t.auth.submitLogin}
        </button>
        <p className="mt-5 text-center text-sm" style={{ color: 'var(--muted)' }}>
          {t.auth.forgotHint}
        </p>
      </form>
    </AuthCard>
  );
}

export function InvitePage({ token, onAuthed }: { token: string; onAuthed: (user: PublicUser) => void }) {
  const [state, setState] = useState<'loading' | 'invalid' | 'valid'>('loading');
  const [inviterName, setInviterName] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [days, setDays] = useState(7);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .invitePreview(token)
      .then((res) => {
        if (!alive) return;
        if (res.valid) {
          setInviterName(res.inviterName ?? null);
          setState('valid');
        } else {
          setState('invalid');
        }
      })
      .catch(() => {
        if (alive) setState('invalid');
      });
    return () => {
      alive = false;
    };
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.register({ token, name, email, password, rememberDays: days });
      onAuthed(res.user);
      window.location.href = '/';
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (state === 'loading') {
    return (
      <AuthCard title={t.auth.inviteTitle}>
        <p className="text-center text-sm" style={{ color: 'var(--muted)' }}>{t.common.loading}</p>
      </AuthCard>
    );
  }
  if (state === 'invalid') {
    return (
      <AuthCard title={t.auth.inviteInvalidTitle} desc={t.auth.inviteInvalidDesc}>
        <a href="/login" className={`${primaryBtnCls} block w-full text-center`} style={primaryBtnStyle}>
          {t.auth.goLogin}
        </a>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={t.auth.inviteTitle}
      desc={inviterName ? t.auth.invitedBy.replace('{name}', inviterName) : undefined}
    >
      <form onSubmit={submit}>
        <FormError message={error} />
        <Field label={t.auth.name}>
          <input required className={inputCls} style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Field>
        <Field label={t.auth.email}>
          <input required type="email" dir="ltr" className={inputCls} style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label={t.auth.password}>
          <input required type="password" minLength={10} dir="ltr" className={inputCls} style={inputStyle} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <span className="mt-1 block text-xs" style={{ color: 'var(--muted)' }}>{t.auth.passwordHint}</span>
        </Field>
        <DurationSelect value={days} onChange={setDays} />
        <button type="submit" disabled={busy} className={`${primaryBtnCls} w-full`} style={primaryBtnStyle}>
          {busy ? t.common.saving : t.auth.submitRegister}
        </button>
      </form>
    </AuthCard>
  );
}

export function ResetPage({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t.auth.passwordsMismatch);
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword({ token, password });
      setDone(true);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <AuthCard title={t.auth.resetTitle} desc={t.auth.resetDone}>
        <a href="/login" className={`${primaryBtnCls} block w-full text-center`} style={primaryBtnStyle}>
          {t.auth.goLogin}
        </a>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t.auth.resetTitle} desc={t.auth.resetDesc}>
      <form onSubmit={submit}>
        <FormError message={error} />
        <Field label={t.auth.newPassword}>
          <input required type="password" minLength={10} dir="ltr" className={inputCls} style={inputStyle} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <span className="mt-1 block text-xs" style={{ color: 'var(--muted)' }}>{t.auth.passwordHint}</span>
        </Field>
        <Field label={t.auth.confirmPassword}>
          <input required type="password" minLength={10} dir="ltr" className={inputCls} style={inputStyle} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </Field>
        <button type="submit" disabled={busy} className={`${primaryBtnCls} w-full`} style={primaryBtnStyle}>
          {busy ? t.common.saving : t.auth.submitReset}
        </button>
      </form>
    </AuthCard>
  );
}
