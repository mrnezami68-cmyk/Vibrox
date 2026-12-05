import { useEffect, useId, useState } from 'react';
import { t, toFaDate, toFaNumber, faYear } from './i18n';
import type { ErrorCode } from './i18n/fa';

type Theme = 'dark' | 'light';
type Route = 'home' | ErrorCode;

function initialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function currentRoute(): Route {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/403') return '403';
  if (path === '/500') return '500';
  if (path === '/') return 'home';
  return '404';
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

function FeatureIcon({ icon }: { icon: string }) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'h-9 w-9',
    'aria-hidden': true,
  };
  if (icon === 'chat') {
    return (
      <svg {...common}>
        <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" />
        <circle cx="8.3" cy="11.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="12" cy="11.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="15.7" cy="11.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (icon === 'dossier') {
    return (
      <svg {...common}>
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        <path d="M3 10h18" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="6" cy="6" r="2.6" />
      <circle cx="18" cy="8" r="2.6" />
      <circle cx="10" cy="18" r="2.6" />
      <path d="M8.4 7.1 15.5 7.7M7.1 8.4 9 15.5M16.1 10.2 12 16.1" />
    </svg>
  );
}

function Header({
  theme,
  onToggleTheme,
  navHref,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  navHref: (id: string) => string;
}) {
  return (
    <header className="sticky top-4 z-50 mx-auto w-[min(1180px,calc(100%-2rem))]">
      <div className="glass-header flex flex-wrap items-center gap-4 px-6 py-4">
        <a href="/" className="flex items-center gap-3">
          <LogoMark />
          <span>
            <span className="block text-base font-bold leading-6">{t.brand}</span>
            <span className="block text-xs" style={{ color: 'var(--muted)' }}>
              {t.brandSub}
            </span>
          </span>
        </a>

        <nav className="mx-auto flex flex-wrap items-center gap-2 text-sm">
          {[
            [t.nav.features, 'features'],
            [t.nav.design, 'design'],
            [t.nav.scroll, 'scroll'],
            [t.nav.status, 'status'],
          ].map(([label, id]) => (
            <a
              key={id}
              href={navHref(id)}
              className="glass-pill rounded-full px-4 py-1.5 transition hover:opacity-80"
            >
              {label}
            </a>
          ))}
        </nav>

        <button
          type="button"
          onClick={onToggleTheme}
          className="glass-pill rounded-full px-4 py-2 text-sm font-bold transition hover:opacity-80"
          aria-label={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
        >
          {theme === 'dark' ? `☀️ ${t.theme.toLight}` : `🌙 ${t.theme.toDark}`}
        </button>
      </div>
    </header>
  );
}

function Footer({ navHref }: { navHref: (id: string) => string }) {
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

          <nav>
            <h3 className="font-bold">{t.footer.linksTitle}</h3>
            <ul className="mt-4 space-y-2.5 text-sm" style={{ color: 'var(--muted)' }}>
              <li><a className="transition hover:opacity-80" href={navHref('features')}>{t.nav.features}</a></li>
              <li><a className="transition hover:opacity-80" href={navHref('design')}>{t.nav.design}</a></li>
              <li><a className="transition hover:opacity-80" href={navHref('scroll')}>{t.nav.scroll}</a></li>
              <li><a className="transition hover:opacity-80" href={navHref('status')}>{t.nav.status}</a></li>
            </ul>
          </nav>

          <div>
            <h3 className="font-bold">{t.footer.stepTitle}</h3>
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
            style={{ color: 'var(--accent-2)', fontFamily: 'Inter, sans-serif' }}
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

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [route] = useState<Route>(currentRoute);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('sc-theme', theme);
    } catch {
      /* ذخیره‌سازی در دسترس نیست؛ تم فقط برای همین نشست اعمال می‌شود */
    }
  }, [theme]);

  const toggleTheme = () => setTheme((th) => (th === 'dark' ? 'light' : 'dark'));
  const navHref = (id: string) => (route === 'home' ? `#${id}` : `/#${id}`);
  const scrollRows = Array.from({ length: 24 }, (_, i) => i + 1);
  const swatches = [
    { label: t.design.swatches[0], value: 'var(--accent)' },
    { label: t.design.swatches[1], value: 'var(--accent-2)' },
    { label: t.design.swatches[2], value: 'var(--accent-3)' },
    { label: t.design.swatches[3], value: 'var(--blue)' },
    { label: t.design.swatches[4], value: 'var(--text)' },
    { label: t.design.swatches[5], value: 'var(--muted)' },
  ];

  return (
    <div className="min-h-screen font-sans">
      <Header theme={theme} onToggleTheme={toggleTheme} navHref={navHref} />

      <main id="top" className="mx-auto w-[min(1180px,calc(100%-2rem))]">
        {route !== 'home' ? (
          <ErrorSection code={route} />
        ) : (
          <>
            {/* ---------- هیرو ---------- */}
            <section className="glass mt-10 px-8 py-14 text-center sm:px-14">
              <span
                className="glass-pill inline-block rounded-full px-4 py-1 text-xs font-bold"
                style={{ color: 'var(--accent-2)' }}
              >
                {t.hero.badge}
              </span>
              <h1 className="mx-auto mt-6 max-w-2xl text-3xl font-bold leading-snug sm:text-4xl">
                {t.hero.title}
              </h1>
              <p className="mx-auto mt-5 max-w-2xl text-base" style={{ color: 'var(--muted)' }}>
                {t.hero.desc}
              </p>
              <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
                <a
                  href="#features"
                  className="rounded-full px-7 py-3 font-bold text-white shadow-lg transition hover:opacity-90"
                  style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
                >
                  {t.hero.ctaFeatures}
                </a>
                <a href="#design" className="glass-pill rounded-full px-7 py-3 font-bold transition hover:opacity-80">
                  {t.hero.ctaDesign}
                </a>
              </div>
              <p className="mt-8 text-sm" style={{ color: 'var(--muted)' }}>
                {t.hero.todayLabel}: {toFaDate()}
              </p>
            </section>

            {/* ---------- قابلیت‌های آینده ---------- */}
            <section id="features" className="mt-16 scroll-mt-32">
              <h2 className="mb-8 text-center text-2xl font-bold">{t.features.title}</h2>
              <div className="grid gap-8 md:grid-cols-3">
                {t.features.items.map((item) => (
                  <article key={item.title} className="glass p-8 transition hover:-translate-y-1">
                    <div style={{ color: 'var(--accent-2)' }}>
                      <FeatureIcon icon={item.icon} />
                    </div>
                    <h3 className="mt-5 text-lg font-bold">{item.title}</h3>
                    <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
                      {item.desc}
                    </p>
                  </article>
                ))}
              </div>
            </section>

            {/* ---------- ظاهر و فونت ---------- */}
            <section id="design" className="mt-16 scroll-mt-32">
              <h2 className="mb-8 text-center text-2xl font-bold">{t.design.title}</h2>
              <div className="grid gap-8 md:grid-cols-2">
                <article className="glass p-9">
                  <h3 className="text-lg font-bold">{t.design.paletteTitle}</h3>
                  <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
                    {t.design.paletteDesc}
                  </p>
                  <div className="mt-7 flex flex-wrap gap-5">
                    {swatches.map((s) => (
                      <div key={s.label} className="text-center">
                        <span
                          aria-hidden
                          className="mx-auto block h-12 w-12 rounded-full border border-white/20 shadow-inner"
                          style={{ background: s.value }}
                        />
                        <span className="mt-2 block text-xs" style={{ color: 'var(--muted)' }}>
                          {s.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="glass p-9">
                  <h3 className="text-lg font-bold">{t.design.fontsTitle}</h3>
                  <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
                    {t.design.fontsDesc}
                  </p>
                  <p className="mt-6 text-lg font-bold">{t.design.sampleFa}</p>
                  <p className="mt-2 text-lg font-bold" dir="ltr" style={{ fontFamily: 'Inter, sans-serif' }}>
                    {t.design.sampleEn}
                  </p>
                </article>
              </div>
            </section>

            {/* ---------- اسکرول ابریشمی ---------- */}
            <section id="scroll" className="mt-16 scroll-mt-32">
              <div className="glass p-9 sm:p-12">
                <h2 className="text-center text-2xl font-bold">{t.scroll.title}</h2>
                <p className="mx-auto mt-4 max-w-md text-center text-sm" style={{ color: 'var(--muted)' }}>
                  {t.scroll.desc}
                </p>
                <div className="silk-scroll mx-auto mt-9 h-64 max-w-xl rounded-3xl px-5 py-2" dir="rtl">
                  {scrollRows.map((n) => (
                    <div
                      key={n}
                      className="glass-pill my-3 flex items-center justify-between rounded-2xl px-5 py-3 text-sm"
                    >
                      <span>
                        {t.scroll.row} {toFaNumber(n)}
                      </span>
                      <span style={{ color: 'var(--accent-2)' }}>◆</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* ---------- وضعیت گام ۱ ---------- */}
            <section id="status" className="mt-16 scroll-mt-32">
              <div className="glass mx-auto max-w-2xl p-9 sm:p-12">
                <h2 className="text-center text-2xl font-bold">{t.status.title}</h2>
                <ul className="mt-8 space-y-4">
                  {t.status.items.map((item) => (
                    <li key={item} className="flex items-start gap-3">
                      <span
                        aria-hidden
                        className="mt-1 grid h-6 w-6 flex-none place-items-center rounded-full text-xs font-bold text-white"
                        style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
                      >
                        ✓
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </>
        )}
      </main>

      <Footer navHref={navHref} />
    </div>
  );
}
