import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { AdminUser, InviteInfo, ProjectRole, PublicUser, UserSummary } from '../api';
import { t, toFaDate, toFaNumber } from '../i18n';
import { Avatar, errorText, inputCls, inputStyle, primaryBtnCls, primaryBtnStyle } from '../ui';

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

function RoleBadge({ role }: { role: 'admin' | 'member' }) {
  if (role === 'admin') {
    return (
      <span
        className="glass-pill inline-block rounded-full px-3 py-1 text-xs font-bold text-white"
        style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
      >
        {t.menu.roleAdmin}
      </span>
    );
  }
  return (
    <span className="glass-pill inline-block rounded-full px-3 py-1 text-xs font-bold" style={{ color: 'var(--accent-2-ink)' }}>
      {t.menu.roleMember}
    </span>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="glass-pill flex items-center gap-3 rounded-2xl px-4 py-3">
      <span dir="ltr" className="min-w-0 flex-1 truncate text-left text-sm">
        {text}
      </span>
      <button
        type="button"
        className="flex-none rounded-full px-4 py-1.5 text-xs font-bold text-white transition hover:opacity-90"
        style={primaryBtnStyle}
        onClick={() => void copyText(text).then((ok) => ok && setCopied(true))}
      >
        {copied ? t.common.copied : t.common.copy}
      </button>
    </div>
  );
}

/** کوچک‌سازی عکس در مرورگر به حداکثر ۲۵۶ پیکسل و JPEG قبل از آپلود. */
async function resizeAvatar(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const max = 256;
  const scale = Math.min(1, max / bitmap.width, max / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) return file;
  return new File([blob], 'avatar.jpg', { type: 'image/jpeg' });
}

interface ProfileData {
  user: PublicUser;
  starredByMe: boolean;
  projectRoles: ProjectRole[];
}

export function ProfilePage({
  id,
  me,
  onMeUpdated,
}: {
  id: string;
  me: PublicUser;
  onMeUpdated: (user: PublicUser) => void;
}) {
  const [data, setData] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starred, setStarred] = useState(false);
  const [stars, setStars] = useState(0);

  // فرم ویرایش (فقط خود کاربر)
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // فرم تغییر رمز
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.getUser(id);
      setData(res);
      setStarred(res.starredByMe);
      setStars(res.user.stars);
      setName(res.user.name);
      setBio(res.user.bio);
      setSkillsText(res.user.skills.join('، '));
    } catch (err) {
      setError(toMessage(err));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const isSelf = me.id === id;

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const skills = skillsText
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10);
      const res = await api.updateMe({ name, bio, skills });
      onMeUpdated(res.user);
      setData((d) => (d ? { ...d, user: res.user } : d));
      setNotice(t.profile.saved);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const onAvatarFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const resized = await resizeAvatar(file);
      const res = await api.uploadAvatar(resized);
      const fresh = await api.me();
      onMeUpdated({ ...fresh.user, avatarUpdatedAt: res.avatarUpdatedAt });
      setData((d) => (d ? { ...d, user: { ...d.user, hasAvatar: true, avatarUpdatedAt: res.avatarUpdatedAt } } : d));
      setNotice(t.profile.saved);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const removeAvatar = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteAvatar();
      const fresh = await api.me();
      onMeUpdated(fresh.user);
      setData((d) => (d ? { ...d, user: { ...d.user, hasAvatar: false, avatarUpdatedAt: null } } : d));
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setNotice(t.profile.passwordChanged);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleStar = async () => {
    try {
      const res = await api.star(id);
      setStarred(res.starred);
      setStars(res.stars);
    } catch (err) {
      setError(toMessage(err));
    }
  };

  if (error && !data) {
    return (
      <section className="glass mt-10 px-8 py-10 text-center">
        <h1 className="text-xl font-bold">{error}</h1>
        <a href="/" className="mt-6 inline-block font-bold" style={{ color: 'var(--accent-2-ink)' }}>
          {t.admin.backToApp}
        </a>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="glass mt-10 px-8 py-10 text-center">
        <p style={{ color: 'var(--muted)' }}>{t.common.loading}</p>
      </section>
    );
  }

  const { user, projectRoles } = data;

  return (
    <div className="mt-10 space-y-8">
      <section className="glass px-8 py-10 sm:px-12">
        <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:text-start">
          <Avatar userId={user.id} name={user.name} hasAvatar={user.hasAvatar} avatarUpdatedAt={user.avatarUpdatedAt} className="h-28 w-28 text-3xl" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold sm:text-3xl">{user.name}</h1>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <RoleBadge role={user.role} />
              <span className="glass-pill rounded-full px-3 py-1 text-xs font-bold" style={{ color: 'var(--accent-3-ink)' }}>
                ★ {toFaNumber(stars)} {t.profile.starsReceived}
              </span>
            </div>
            <p className="mt-3 break-all text-sm" dir="ltr" style={{ color: 'var(--muted)', textAlign: 'inherit' }}>
              {user.email}
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
              {t.profile.memberSince}: {toFaDate(new Date(user.createdAt))}
              {user.lastLoginAt !== undefined
                ? ` • ${t.profile.lastLogin}: ${user.lastLoginAt ? faDateTime(user.lastLoginAt) : t.profile.neverLoggedIn}`
                : ''}
            </p>
            {!isSelf ? (
              <button
                type="button"
                onClick={() => void toggleStar()}
                className="mt-4 rounded-full px-5 py-2 text-sm font-bold transition hover:opacity-80"
                style={
                  starred
                    ? { background: 'linear-gradient(135deg, var(--accent), var(--accent-3))', color: '#fff' }
                    : { border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }
                }
              >
                ★ {starred ? t.profile.unstar : t.profile.star}
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <div className="glass-pill rounded-3xl p-5">
            <h2 className="text-sm font-bold" style={{ color: 'var(--muted)' }}>{t.profile.systemId}</h2>
            <div className="mt-2 flex items-center gap-3">
              <span dir="ltr" className="min-w-0 flex-1 truncate text-left font-mono text-xs">{user.id}</span>
              <button
                type="button"
                className="flex-none rounded-full px-3 py-1 text-xs font-bold text-white"
                style={primaryBtnStyle}
                onClick={() => void copyText(user.id)}
              >
                {t.common.copy}
              </button>
            </div>
          </div>
          <div className="glass-pill rounded-3xl p-5">
            <h2 className="text-sm font-bold" style={{ color: 'var(--muted)' }}>{t.profile.projectRoles}</h2>
            {projectRoles.length === 0 ? (
              <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>{t.profile.noProjects}</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-sm">
                {projectRoles.map((r) => (
                  <li key={r.project_id} className="flex items-center justify-between gap-3">
                    <span>{r.project_name}</span>
                    <span style={{ color: 'var(--accent-2-ink)' }}>{r.role}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {user.bio ? (
          <div className="mt-6">
            <h2 className="text-sm font-bold" style={{ color: 'var(--muted)' }}>{t.profile.bio}</h2>
            <p className="mt-2 whitespace-pre-wrap">{user.bio}</p>
          </div>
        ) : null}
        {user.skills.length > 0 ? (
          <div className="mt-6">
            <h2 className="text-sm font-bold" style={{ color: 'var(--muted)' }}>{t.profile.skills}</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {user.skills.map((s) => (
                <span key={s} className="glass-pill rounded-full px-3 py-1 text-xs font-bold" style={{ color: 'var(--accent-2-ink)' }}>
                  {s}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {isSelf ? (
        <>
          <section className="glass px-8 py-10 sm:px-12">
            <h2 className="text-xl font-bold">{t.profile.editTitle}</h2>
            {error ? (
              <p role="alert" className="mt-4 rounded-2xl border px-4 py-3 text-sm" style={{ borderColor: 'var(--accent-3)' }}>{error}</p>
            ) : null}
            {notice ? (
              <p className="mt-4 rounded-2xl border px-4 py-3 text-sm" style={{ borderColor: 'var(--accent-2)' }}>{notice}</p>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center gap-4">
              <Avatar userId={user.id} name={user.name} hasAvatar={user.hasAvatar} avatarUpdatedAt={user.avatarUpdatedAt} className="h-16 w-16 text-lg" />
              <div>
                <label className={`${primaryBtnCls} inline-block cursor-pointer !px-5 !py-2 text-sm`} style={primaryBtnStyle}>
                  {t.profile.avatarUpload}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => void onAvatarFile(e.target.files?.[0])}
                  />
                </label>
                {user.hasAvatar ? (
                  <button type="button" onClick={() => void removeAvatar()} className="glass-pill ms-2 rounded-full px-5 py-2 text-sm font-bold transition hover:opacity-80">
                    {t.profile.avatarRemove}
                  </button>
                ) : null}
                <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>{t.profile.avatarHint}</p>
              </div>
            </div>

            <form onSubmit={saveProfile} className="mt-8">
              <label className="mb-5 block">
                <span className="mb-2 block text-sm font-bold">{t.auth.name}</span>
                <input required className={inputCls} style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="mb-5 block">
                <span className="mb-2 block text-sm font-bold">{t.profile.bio}</span>
                <textarea rows={3} maxLength={500} className={inputCls} style={inputStyle} value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t.profile.bioPlaceholder} />
              </label>
              <label className="mb-6 block">
                <span className="mb-2 block text-sm font-bold">{t.profile.skills}</span>
                <input className={inputCls} style={inputStyle} value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder={t.profile.skillsPlaceholder} />
                <span className="mt-1 block text-xs" style={{ color: 'var(--muted)' }}>{t.profile.skillsHint}</span>
              </label>
              <button type="submit" disabled={busy} className={primaryBtnCls} style={primaryBtnStyle}>
                {busy ? t.common.saving : t.profile.save}
              </button>
            </form>
          </section>

          <section className="glass px-8 py-10 sm:px-12">
            <h2 className="text-xl font-bold">{t.profile.changePasswordTitle}</h2>
            <form onSubmit={changePassword} className="mt-6 max-w-md">
              <label className="mb-5 block">
                <span className="mb-2 block text-sm font-bold">{t.auth.currentPassword}</span>
                <input required type="password" dir="ltr" className={inputCls} style={inputStyle} value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
              </label>
              <label className="mb-6 block">
                <span className="mb-2 block text-sm font-bold">{t.auth.newPassword}</span>
                <input required type="password" minLength={10} dir="ltr" className={inputCls} style={inputStyle} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
                <span className="mt-1 block text-xs" style={{ color: 'var(--muted)' }}>{t.auth.passwordHint}</span>
              </label>
              <button type="submit" disabled={busy} className={primaryBtnCls} style={primaryBtnStyle}>
                {busy ? t.common.saving : t.profile.changePasswordSubmit}
              </button>
            </form>
          </section>
        </>
      ) : null}
    </div>
  );
}

export function UsersPage({ me }: { me: PublicUser }) {
  const [users, setUsers] = useState<UserSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listUsers().then((res) => setUsers(res.users)).catch((err) => setError(toMessage(err)));
  }, []);

  return (
    <section className="mt-10">
      <h1 className="mb-8 text-center text-2xl font-bold">{t.users.title}</h1>
      {error ? <p role="alert" className="text-center">{error}</p> : null}
      {!users && !error ? <p className="text-center" style={{ color: 'var(--muted)' }}>{t.common.loading}</p> : null}
      {users && users.length === 0 ? <p className="text-center" style={{ color: 'var(--muted)' }}>{t.users.empty}</p> : null}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {(users ?? []).map((u) => (
          <a key={u.id} href={`/profile/${u.id}`} className="glass block p-6 transition hover:-translate-y-1">
            <div className="flex items-center gap-4">
              <Avatar userId={u.id} name={u.name} hasAvatar={u.hasAvatar} avatarUpdatedAt={u.avatarUpdatedAt} className="h-14 w-14 text-base" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-bold">
                  {u.name}
                  {u.id === me.id ? <span style={{ color: 'var(--accent-2-ink)' }}> ◆</span> : null}
                </h2>
                <div className="mt-1.5"><RoleBadge role={u.role} /></div>
              </div>
              <span className="flex-none text-sm font-bold" style={{ color: 'var(--accent-3-ink)' }}>★ {toFaNumber(u.stars)}</span>
            </div>
            {u.skills.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {u.skills.slice(0, 4).map((s) => (
                  <span key={s} className="glass-pill rounded-full px-2.5 py-0.5 text-xs" style={{ color: 'var(--accent-2-ink)' }}>{s}</span>
                ))}
              </div>
            ) : null}
          </a>
        ))}
      </div>
    </section>
  );
}

export function AdminPage({ me }: { me: PublicUser }) {
  const [tab, setTab] = useState<'users' | 'invites' | 'backup'>('users');
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [invites, setInvites] = useState<InviteInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resetUrls, setResetUrls] = useState<Record<string, string>>({});
  const [inviteEmail, setInviteEmail] = useState('');
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      const res = await api.adminUsers();
      setUsers(res.users);
    } catch (err) {
      setError(toMessage(err));
    }
  }, []);

  const loadInvites = useCallback(async () => {
    try {
      const res = await api.adminInvites();
      setInvites(res.invites);
    } catch (err) {
      setError(toMessage(err));
    }
  }, []);

  useEffect(() => {
    void loadUsers();
    void loadInvites();
    api
      .health()
      .then((r) => setAppVersion(r.version))
      .catch(() => undefined);
  }, [loadUsers, loadInvites]);

  /** گام ۸ — دانلود یک‌کلیکی پشتیبان کامل داده */
  const downloadBackup = async () => {
    setDownloading(true);
    setError(null);
    try {
      const blob = await api.adminBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shared-canvas-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const makeResetLink = async (id: string) => {
    setError(null);
    try {
      const res = await api.adminResetLink(id);
      setResetUrls((prev) => ({ ...prev, [id]: res.url }));
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const deleteUser = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.adminDeleteUser(id);
      setConfirmDeleteId(null);
      await loadUsers();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const createInvite = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.adminCreateInvite(inviteEmail.trim() || undefined);
      setCreatedInviteUrl(res.url);
      setInviteEmail('');
      await loadInvites();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const revokeInvite = async (id: string) => {
    setError(null);
    try {
      await api.adminDeleteInvite(id);
      await loadInvites();
    } catch (err) {
      setError(toMessage(err));
    }
  };

  const statusMeta = (status: InviteInfo['status']) =>
    status === 'open'
      ? { label: t.admin.statusOpen, color: 'var(--accent-2-ink)' }
      : status === 'used'
        ? { label: t.admin.statusUsed, color: 'var(--muted)' }
        : { label: t.admin.statusExpired, color: 'var(--accent-3-ink)' };

  return (
    <section className="mt-10">
      <h1 className="mb-8 text-center text-2xl font-bold">{t.admin.title}</h1>
      {error ? (
        <p role="alert" className="glass mx-auto mb-6 max-w-2xl px-5 py-3 text-center text-sm">{error}</p>
      ) : null}

      <div className="mb-8 flex justify-center gap-2">
        {([
          ['users', t.admin.usersTab],
          ['invites', t.admin.invitesTab],
          ['backup', t.admin.backupTab],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className="glass-pill rounded-full px-6 py-2.5 font-bold transition"
            style={tab === key ? { background: 'linear-gradient(135deg, var(--accent), var(--accent-2))', color: '#fff' } : undefined}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'users' ? (
        <div className="space-y-4">
          {!users ? <p className="text-center" style={{ color: 'var(--muted)' }}>{t.common.loading}</p> : null}
          {users && users.length === 0 ? <p className="text-center" style={{ color: 'var(--muted)' }}>{t.admin.usersEmpty}</p> : null}
          {(users ?? []).map((u) => (
            <article key={u.id} className="glass px-6 py-5">
              <div className="flex flex-wrap items-center gap-4">
                <Avatar userId={u.id} name={u.name} hasAvatar={u.hasAvatar} avatarUpdatedAt={u.avatarUpdatedAt} className="h-12 w-12 text-sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={`/profile/${u.id}`} className="font-bold hover:opacity-80">{u.name}</a>
                    <RoleBadge role={u.role} />
                    <span className="text-xs font-bold" style={{ color: 'var(--accent-3-ink)' }}>★ {toFaNumber(u.stars)}</span>
                  </div>
                  <p className="mt-1 truncate text-sm" dir="ltr" style={{ color: 'var(--muted)', textAlign: 'inherit' }}>{u.email}</p>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                    {t.admin.lastLogin}: {u.lastLoginAt ? faDateTime(u.lastLoginAt) : t.profile.neverLoggedIn}
                    {' • '}
                    {t.admin.joinedAt}: {toFaDate(new Date(u.createdAt))}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void makeResetLink(u.id)} className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80">
                    {t.admin.resetLink}
                  </button>
                  {u.id !== me.id ? (
                    confirmDeleteId === u.id ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void deleteUser(u.id)}
                        className="rounded-full px-4 py-2 text-xs font-bold text-white transition hover:opacity-90"
                        style={{ background: 'var(--accent-3)' }}
                      >
                        {t.admin.deleteConfirm}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(u.id)}
                        className="glass-pill rounded-full px-4 py-2 text-xs font-bold transition hover:opacity-80"
                        style={{ color: 'var(--accent-3-ink)' }}
                      >
                        {t.admin.deleteUser}
                      </button>
                    )
                  ) : null}
                </div>
              </div>
              {resetUrls[u.id] ? (
                <div className="mt-4">
                  <p className="mb-2 text-xs" style={{ color: 'var(--muted)' }}>{t.admin.resetLinkHint}</p>
                  <CopyBox text={resetUrls[u.id]} />
                </div>
              ) : null}
            </article>
          ))}
        </div>
      ) : tab === 'invites' ? (
        <div>
          <form onSubmit={createInvite} className="glass mx-auto max-w-2xl px-8 py-8">
            <h2 className="font-bold">{t.admin.createInviteTitle}</h2>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <input
                type="email"
                dir="ltr"
                className={`${inputCls} flex-1`}
                style={inputStyle}
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder={t.admin.inviteEmailPlaceholder}
              />
              <button type="submit" disabled={busy} className={`${primaryBtnCls} flex-none`} style={primaryBtnStyle}>
                {busy ? t.common.saving : t.admin.createInvite}
              </button>
            </div>
            {createdInviteUrl ? (
              <div className="mt-5">
                <p className="mb-2 text-sm" style={{ color: 'var(--accent-2-ink)' }}>{t.admin.inviteCreated}</p>
                <CopyBox text={createdInviteUrl} />
              </div>
            ) : null}
          </form>

          <div className="mx-auto mt-8 max-w-2xl space-y-3">
            {!invites ? <p className="text-center" style={{ color: 'var(--muted)' }}>{t.common.loading}</p> : null}
            {invites && invites.length === 0 ? <p className="text-center" style={{ color: 'var(--muted)' }}>{t.admin.invitesEmpty}</p> : null}
            {(invites ?? []).map((inv) => {
              const meta = statusMeta(inv.status);
              return (
                <article key={inv.id} className="glass-pill flex flex-wrap items-center gap-3 rounded-3xl px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold" dir={inv.email ? 'ltr' : undefined} style={{ textAlign: 'inherit' }}>
                      {inv.email ?? '—'}
                    </p>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                      {t.admin.createdBy} {inv.creatorName} • {t.admin.expiresAt}: {faDateTime(inv.expiresAt)}
                    </p>
                  </div>
                  <span className="rounded-full px-3 py-1 text-xs font-bold" style={{ color: meta.color, border: '1px solid var(--glass-border)' }}>
                    {meta.label}
                  </span>
                  {inv.status === 'open' ? (
                    <button type="button" onClick={() => void revokeInvite(inv.id)} className="glass-pill rounded-full px-4 py-1.5 text-xs font-bold transition hover:opacity-80" style={{ color: 'var(--accent-3-ink)' }}>
                      {t.admin.revoke}
                    </button>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      ) : tab === 'backup' ? (
        <div className="mx-auto max-w-2xl space-y-6">
          <div className="glass rounded-3xl px-6 py-6">
            <h2 className="mb-2 text-lg font-bold">{t.admin.version}</h2>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>{appVersion ?? '—'}</p>
          </div>
          <div className="glass rounded-3xl px-6 py-6">
            <h2 className="mb-2 text-lg font-bold">{t.admin.backupTab}</h2>
            <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>{t.admin.backupHint}</p>
            <button
              type="button"
              onClick={() => void downloadBackup()}
              disabled={downloading}
              className="glass-pill rounded-full px-5 py-2.5 text-sm font-bold transition hover:opacity-80 disabled:opacity-50"
              style={{ color: 'var(--accent-2-ink)' }}
            >
              ⬇ {downloading ? t.admin.backupBusy : t.admin.downloadBackup}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
