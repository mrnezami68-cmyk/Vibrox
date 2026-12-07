import { lazy, Suspense, useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';
import type { PublicUser } from './api';
import { t, toFaDate, toFaNumber, faYear } from './i18n';
import type { ErrorCode } from './i18n/fa';
import { Avatar } from './ui';
import { InvitePage, LoginPage, ResetPage, SetupPage } from './pages/AuthPages';
import { AdminPage, ProfilePage, UsersPage } from './pages/AppPages';
import { ProjectPage, ProjectsPage } from './pages/ProjectPages';

// بوم ایده‌ها تنبل بارگذاری می‌شود تا باندل داشبورد سبک بماند (گام ۵).
const CanvasPage = lazy(() => import('./pages/CanvasPage'));

type Theme = 'dark' | 'light';

interface AuthState {
  loading: boolean;
  setupNeeded: boolean;
  user: PublicUser | null;
}

function initialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function currentPath(): string {
  if (typeof window === 'undefined') return '/';
  return window.location.pathname.replace(/\/+$/, '') || '/';
}

/** نماد برند: حرف V با مدار نورانی — امضای بصری VIBE Coding */
function LogoMark({ className = 'h-11 w-11' }: { className?: string }) {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const gradId = `brand-${rawId}`;
  return (
    <svg viewBox="0 0 48 48" className={`${className} flex-none`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--accent-2)" />
          <stop offset="55%" stopColor="var(--accent)" />
          <stop offset="100%" stopColor="var(--accent-3)" />
        </linearGradient>
      </defs>
      <ellipse
        cx="24"
        cy="24"
        rx="20"
        ry="7.5"
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="2"
        opacity="0.65"
        transform="rotate(-18 24 24)"
      />
      <path d="M10 11 L24 39 L38 11 L31.5 11 L24 27.5 L16.5 11 Z" fill={`url(#${gradId})`} />
    </svg>
  );
}

function UserMenuItems({
  user,
  onLogout,
  onNavigate,
}: {
  user: PublicUser;
  onLogout: () => void;
  onNavigate?: () => void;
}) {
  const itemCls =
    'glass-pill block rounded-full px-4 py-2 text-center text-sm font-bold transition hover:opacity-80';
  const go = () => onNavigate?.();
  return (
    <>
      <div className="flex items-center gap-3">
        <Avatar userId={user.id} name={user.name} hasAvatar={user.hasAvatar} avatarUpdatedAt={user.avatarUpdatedAt} className="h-14 w-14 text-base" />
        <div className="min-w-0">
          <p className="truncate font-bold">{user.name}</p>
          <p className="truncate text-xs" dir="ltr" style={{ color: 'var(--muted)', textAlign: 'inherit' }}>{user.email}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        <span className="glass-pill rounded-full px-3 py-1 font-bold" style={{ color: 'var(--accent-2-ink)' }}>
          {user.role === 'admin' ? t.menu.roleAdmin : t.menu.roleMember}
        </span>
        <span className="glass-pill rounded-full px-3 py-1 font-bold" style={{ color: 'var(--accent-3-ink)' }}>
          ★ {toFaNumber(user.stars)} {t.menu.stars}
        </span>
        <span className="glass-pill rounded-full px-3 py-1 font-mono" dir="ltr">
          {user.id.slice(0, 8)}…
        </span>
      </div>
      <nav className="mt-5 space-y-2">
        <a href={`/profile/${user.id}`} className={itemCls} onClick={go}>{t.menu.profile}</a>
        <a href={`/profile/${user.id}`} className={itemCls} onClick={go}>{t.menu.changePassword}</a>
        <a href="/users" className={itemCls} onClick={go}>{t.menu.members}</a>
        {user.role === 'admin' ? (
          <a href="/settings" className={itemCls} onClick={go}>{t.menu.admin}</a>
        ) : null}
        <button
          type="button"
          className="w-full rounded-full px-4 py-2 text-sm font-bold text-white transition hover:opacity-90"
          style={{ background: 'linear-gradient(135deg, var(--accent-3), var(--accent))' }}
          onClick={onLogout}
        >
          {t.menu.logout}
        </button>
      </nav>
    </>
  );
}

function UserMenu({ user, onLogout }: { user: PublicUser; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <div className="relative hidden lg:block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="glass-pill flex h-11 items-center gap-2.5 rounded-full pe-4 ps-1.5 transition hover:opacity-80"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar userId={user.id} name={user.name} hasAvatar={user.hasAvatar} avatarUpdatedAt={user.avatarUpdatedAt} className="h-9 w-9 text-xs" />
        <span className="max-w-32 truncate text-sm font-bold">{user.name}</span>
        <span aria-hidden style={{ color: 'var(--accent-2-ink)' }}>▾</span>
      </button>

      {open ? (
        <>
          <button type="button" aria-label={t.common.cancel} className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div className="glass glass-menu animate-pop absolute end-0 z-50 mt-3 w-72 p-5" role="menu">
            <UserMenuItems user={user} onLogout={onLogout} onNavigate={() => setOpen(false)} />
          </div>
        </>
      ) : null}
    </div>
  );
}

function Header({
  theme,
  onToggleTheme,
  user,
  onLogout,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  user: PublicUser | null;
  onLogout: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);
  const themeBtnCls = 'glass-pill rounded-full px-4 py-2 text-sm font-bold transition hover:opacity-80';
  return (
    <header className="sticky top-4 z-50 mx-auto w-[min(1180px,calc(100%-2rem))]">
      <div className="glass-header flex items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <a href="/" className="flex items-center gap-3">
          <LogoMark className="h-10 w-10 sm:h-11 sm:w-11" />
          <span>
            <span className="block text-base font-bold leading-6">{t.brand}</span>
            <span className="hidden text-xs sm:block" style={{ color: 'var(--muted)' }}>
              {t.brandSub}
            </span>
          </span>
        </a>

        {user ? (
          <nav aria-label={t.nav.main} className="mx-auto hidden flex-wrap items-center gap-2 text-sm lg:flex">
            <a href="/" className="glass-pill rounded-full px-4 py-1.5 transition hover:opacity-80">{t.nav.dashboard}</a>
            <a href="/users" className="glass-pill rounded-full px-4 py-1.5 transition hover:opacity-80">{t.menu.members}</a>
            {user.role === 'admin' ? (
              <a href="/settings" className="glass-pill rounded-full px-4 py-1.5 transition hover:opacity-80">{t.menu.admin}</a>
            ) : null}
          </nav>
        ) : (
          <span className="mx-auto hidden lg:block" />
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          className={`${themeBtnCls} hidden lg:block`}
          aria-label={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
        >
          {theme === 'dark' ? `☀️ ${t.theme.toLight}` : `🌙 ${t.theme.toDark}`}
        </button>

        {user ? <UserMenu user={user} onLogout={onLogout} /> : null}

        {/* دکمه سه‌خط موبایل: هدر فشرده، همه جزئیات داخل پنل بازشونده */}
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="glass-pill ms-auto grid h-11 w-11 flex-none place-items-center rounded-full transition hover:opacity-80 lg:hidden"
          aria-label={t.common.cancel}
          aria-expanded={menuOpen}
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      </div>

      {menuOpen ? (
        <>
          <button type="button" aria-label={t.common.cancel} className="fixed inset-0 z-40 cursor-default" onClick={closeMenu} />
          <div className="glass glass-menu animate-pop absolute inset-x-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto p-5 lg:hidden">
            {user ? <UserMenuItems user={user} onLogout={onLogout} onNavigate={closeMenu} /> : null}
            {user ? (
              <nav aria-label={t.nav.main} className="mt-5 grid grid-cols-2 gap-2">
                <a href="/" onClick={closeMenu} className="glass-pill rounded-full px-4 py-2 text-center text-sm font-bold transition hover:opacity-80">{t.nav.dashboard}</a>
                <a href="/users" onClick={closeMenu} className="glass-pill rounded-full px-4 py-2 text-center text-sm font-bold transition hover:opacity-80">{t.menu.members}</a>
                {user.role === 'admin' ? (
                  <a href="/settings" onClick={closeMenu} className="glass-pill rounded-full px-4 py-2 text-center text-sm font-bold transition hover:opacity-80">{t.menu.admin}</a>
                ) : null}
              </nav>
            ) : null}
            <div
              className="mt-5 flex items-center justify-between border-t pt-4"
              style={{ borderColor: 'var(--glass-border)' }}
            >
              <span className="text-sm font-bold">{theme === 'dark' ? t.theme.toLight : t.theme.toDark}</span>
              <button
                type="button"
                onClick={onToggleTheme}
                className={themeBtnCls}
                aria-label={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
              >
                {theme === 'dark' ? '☀️' : '🌙'}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </header>
  );
}

function Footer({ user }: { user: PublicUser | null }) {
  return (
    <footer className="mx-auto mt-20 w-[min(1180px,calc(100%-2rem))] pb-10">
      <div className="glass px-8 py-10">
        <div className="grid gap-10 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-3">
              <LogoMark className="h-10 w-10" />
              <span className="font-bold">{t.brand}</span>
            </div>
            <p className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
              {t.footer.about}
            </p>
          </div>

          <nav aria-label={t.footer.linksTitle}>
            <h2 className="font-bold">{t.footer.linksTitle}</h2>
            <ul className="mt-4 space-y-2.5 text-sm" style={{ color: 'var(--muted)' }}>
              <li><a className="transition hover:opacity-80" href="/">{t.nav.dashboard}</a></li>
              <li><a className="transition hover:opacity-80" href="/users">{t.menu.members}</a></li>
              {user?.role === 'admin' ? (
                <li><a className="transition hover:opacity-80" href="/settings">{t.menu.admin}</a></li>
              ) : null}
            </ul>
          </nav>

          <div>
            <h2 className="font-bold">{t.footer.stepTitle}</h2>
            <p className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
              {t.footer.stepLine}
            </p>
            <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
              {toFaDate()}
            </p>
          </div>
        </div>

        <div
          className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t pt-6 text-xs"
          style={{ borderColor: 'var(--glass-border)', color: 'var(--muted)' }}
        >
          <span>
            © {faYear()} {t.brand} — {t.footer.rights}
          </span>
          <span dir="ltr" style={{ fontFamily: 'Inter, sans-serif' }}>
            CODE • CREATE • COLLABORATE • VIBE
          </span>
        </div>
      </div>
    </footer>
  );
}

function ErrorSection({ code }: { code: ErrorCode }) {
  const e = t.errors[code];
  return (
    <section className="error-stage glass mt-10 px-6 py-10 sm:px-12 sm:py-14">
      <div className="relative grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
        <div className="order-2 text-center lg:order-1 lg:text-start">
          <span
            className="glass-pill inline-block rounded-full px-4 py-1 text-xs font-bold tracking-widest"
            dir="ltr"
            style={{ color: 'var(--accent-2-ink)', fontFamily: 'Inter, sans-serif' }}
          >
            {e.kicker}
          </span>
          <h1
            className="error-number glitch mt-5 font-bold leading-none"
            data-text={code}
            dir="ltr"
            style={{ fontFamily: 'Inter, sans-serif', fontSize: 'clamp(5.5rem, 15vw, 10.5rem)' }}
          >
            {code}
          </h1>
          <h2 className="mt-4 text-2xl font-bold sm:text-3xl">{e.title}</h2>
          <p className="mx-auto mt-4 max-w-md text-sm sm:text-base lg:mx-0" style={{ color: 'var(--muted)' }}>
            {e.desc}
          </p>
          <div className="mt-9 flex flex-col justify-center gap-4 sm:flex-row lg:justify-start">
            <a
              href="/"
              className="rounded-full px-7 py-3 text-center font-bold text-white shadow-lg transition hover:opacity-90"
              style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-3))' }}
            >
              ⌂ {t.errors.backHome}
            </a>
            <a
              href={t.errors.supportUrl}
              target="_blank"
              rel="noreferrer"
              className="glass-pill rounded-full px-7 py-3 text-center font-bold transition hover:opacity-80"
            >
              {t.errors.support}
            </a>
          </div>
        </div>

        <div className="order-1 lg:order-2">
          <div className="glass error-image-frame p-3">
            <img
              src={`/images/errors/error-${code}.jpg`}
              alt={e.alt}
              className="h-56 w-full rounded-[20px] object-cover sm:h-72 lg:h-[430px]"
              loading="eager"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function Splash() {
  return (
    <section className="glass mx-auto mt-10 max-w-sm px-8 py-12 text-center">
      <div className="flex justify-center">
        <LogoMark className="h-16 w-16" />
      </div>
      <p className="mt-5 text-sm" style={{ color: 'var(--muted)' }}>{t.common.loading}</p>
    </section>
  );
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [auth, setAuth] = useState<AuthState>({ loading: true, setupNeeded: false, user: null });
  const path = currentPath();
  const segments = path.split('/').filter(Boolean);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('sc-theme', theme);
    } catch {
      /* ذخیره‌سازی در دسترس نیست */
    }
  }, [theme]);

  useEffect(() => {
    let alive = true;
    api
      .state()
      .then((res) => {
        if (alive) setAuth({ loading: false, setupNeeded: res.setupNeeded, user: res.user });
      })
      .catch(() => {
        if (alive) setAuth({ loading: false, setupNeeded: false, user: null });
      });
    return () => {
      alive = false;
    };
  }, []);

  // گارد مسیر: هدایت بر اساس وضعیت نشست
  useEffect(() => {
    if (auth.loading) return;
    const isPublic = segments[0] === 'invite' || segments[0] === 'reset-password' || path === '/403' || path === '/404' || path === '/500';
    if (isPublic) return;
    if (auth.setupNeeded && !auth.user) {
      if (path !== '/setup') window.location.replace('/setup');
      return;
    }
    if (!auth.user) {
      if (path !== '/login') window.location.replace('/login?next=' + encodeURIComponent(path + window.location.search));
      return;
    }
    if (path === '/login' || path === '/setup') {
      const next = new URLSearchParams(window.location.search).get('next');
      window.location.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    }
  }, [auth, path, segments]);

  const toggleTheme = () => setTheme((th) => (th === 'dark' ? 'light' : 'dark'));
  const onAuthed = (user: PublicUser) => setAuth({ loading: false, setupNeeded: false, user });
  const onMeUpdated = (user: PublicUser) => setAuth((a) => ({ ...a, user }));
  const logout = async () => {
    await api.logout().catch(() => undefined);
    window.location.href = '/login';
  };

  let content: ReactNode;
  if (segments[0] === 'invite' && segments[1]) {
    content = <InvitePage token={segments[1]} onAuthed={onAuthed} />;
  } else if (segments[0] === 'reset-password' && segments[1]) {
    content = <ResetPage token={segments[1]} />;
  } else if (path === '/403') {
    content = <ErrorSection code="403" />;
  } else if (path === '/500') {
    content = <ErrorSection code="500" />;
  } else if (path === '/404') {
    content = <ErrorSection code="404" />;
  } else if (auth.loading) {
    content = <Splash />;
  } else if (auth.setupNeeded && !auth.user) {
    content = path === '/setup' ? <SetupPage onAuthed={onAuthed} /> : <Splash />;
  } else if (!auth.user) {
    content = path === '/login' ? <LoginPage onAuthed={onAuthed} /> : <Splash />;
  } else if (segments[0] === 'profile' && segments[1]) {
    content = <ProfilePage id={segments[1]} me={auth.user} onMeUpdated={onMeUpdated} />;
  } else if (segments[0] === 'users') {
    content = <UsersPage me={auth.user} />;
  } else if (segments[0] === 'admin' || segments[0] === 'settings') {
    content = auth.user.role === 'admin' ? <AdminPage me={auth.user} /> : <ErrorSection code="403" />;
  } else if (segments[0] === 'projects' && segments[1] && segments[2] === 'canvas') {
    content = (
      <Suspense
        fallback={
          <section className="glass mt-10 px-8 py-12 text-center" style={{ color: 'var(--muted)' }}>
            {t.common.loading}
          </section>
        }
      >
        <CanvasPage id={segments[1]} me={auth.user} theme={theme} />
      </Suspense>
    );
  } else if (segments[0] === 'projects' && segments[1]) {
    content = <ProjectPage id={segments[1]} me={auth.user} />;
  } else if (path === '/' || path === '/login' || path === '/setup') {
    content = <ProjectsPage me={auth.user} />;
  } else {
    content = <ErrorSection code="404" />;
  }

  return (
    <div className="min-h-screen font-sans">
      <Header theme={theme} onToggleTheme={toggleTheme} user={auth.user} onLogout={() => void logout()} />
      <main id="top" className="mx-auto min-h-[calc(100vh-11rem)] w-[min(1180px,calc(100%-2rem))]">
        {content}
      </main>
      <Footer user={auth.user} />
    </div>
  );
}
