import { useEffect, useState } from 'react';
import { t, toFaDate, toFaNumber, faYear } from './i18n';

type Theme = 'dark' | 'light';

function initialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('sc-theme', theme);
    } catch {
      /* ذخیره‌سازی در دسترس نیست؛ تم فقط برای همین نشست اعمال می‌شود */
    }
  }, [theme]);

  const toggleTheme = () => setTheme((th) => (th === 'dark' ? 'light' : 'dark'));
  const scrollRows = Array.from({ length: 24 }, (_, i) => i + 1);
  const swatches = [
    { label: t.design.swatches[0], value: 'var(--accent)' },
    { label: t.design.swatches[1], value: 'var(--accent-2)' },
    { label: t.design.swatches[2], value: 'var(--text)' },
    { label: t.design.swatches[3], value: 'var(--muted)' },
  ];

  return (
    <div className="min-h-screen font-sans">
      {/* ---------- هدر شیشه‌ای ---------- */}
      <header className="sticky top-4 z-50 mx-auto w-[min(1180px,calc(100%-2rem))]">
        <div className="glass-header flex flex-wrap items-center gap-4 px-6 py-4">
          <a href="#top" className="flex items-center gap-3">
            <span
              aria-hidden
              className="grid h-11 w-11 place-items-center rounded-2xl text-lg text-white shadow-lg"
              style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
            >
              ◆
            </span>
            <span>
              <span className="block text-base font-bold leading-6">{t.brand}</span>
              <span className="block text-xs" style={{ color: 'var(--muted)' }}>
                {t.brandSub}
              </span>
            </span>
          </a>

          <nav className="mx-auto flex flex-wrap items-center gap-2 text-sm">
            {[
              [t.nav.features, '#features'],
              [t.nav.design, '#design'],
              [t.nav.scroll, '#scroll'],
              [t.nav.status, '#status'],
            ].map(([label, href]) => (
              <a
                key={href}
                href={href}
                className="glass-pill rounded-full px-4 py-1.5 transition hover:opacity-80"
              >
                {label}
              </a>
            ))}
          </nav>

          <button
            type="button"
            onClick={toggleTheme}
            className="glass-pill rounded-full px-4 py-2 text-sm font-bold transition hover:opacity-80"
            aria-label={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
          >
            {theme === 'dark' ? `☀️ ${t.theme.toLight}` : `🌙 ${t.theme.toDark}`}
          </button>
        </div>
      </header>

      <main id="top" className="mx-auto w-[min(1180px,calc(100%-2rem))]">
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
                <div className="text-3xl">{item.icon}</div>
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
            <p className="mx-auto mt-4 max-w-xl text-center text-sm" style={{ color: 'var(--muted)' }}>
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
      </main>

      {/* ---------- فوتر ---------- */}
      <footer className="mx-auto mt-20 w-[min(1180px,calc(100%-2rem))] pb-10">
        <div className="glass px-8 py-10">
          <div className="grid gap-10 md:grid-cols-3">
            <div>
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="grid h-10 w-10 place-items-center rounded-2xl text-white"
                  style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
                >
                  ◆
                </span>
                <span className="font-bold">{t.brand}</span>
              </div>
              <p className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
                {t.footer.about}
              </p>
            </div>

            <nav>
              <h3 className="font-bold">{t.footer.linksTitle}</h3>
              <ul className="mt-4 space-y-2.5 text-sm" style={{ color: 'var(--muted)' }}>
                <li><a className="transition hover:opacity-80" href="#features">{t.nav.features}</a></li>
                <li><a className="transition hover:opacity-80" href="#design">{t.nav.design}</a></li>
                <li><a className="transition hover:opacity-80" href="#scroll">{t.nav.scroll}</a></li>
                <li><a className="transition hover:opacity-80" href="#status">{t.nav.status}</a></li>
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
    </div>
  );
}
