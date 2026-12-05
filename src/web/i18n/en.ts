// English strings — پایه چندزبانه؛ رابط پیش‌فرض فارسی است (fa.ts).
export const en = {
  brand: 'Shared Workspace',
  brandSub: 'An idea canvas for two',
  nav: {
    features: 'Features',
    design: 'Design & fonts',
    scroll: 'Scroll',
    status: 'Step 1 status',
  },
  theme: {
    toLight: 'Light mode',
    toDark: 'Dark mode',
  },
  hero: {
    badge: 'Step 1 — Project skeleton',
    title: 'One shared workspace instead of scattered chats',
    desc: 'This page is only the technical skeleton: RTL layout, standard fonts, light/dark themes and minimal glass boxes. Core features come in later steps.',
    ctaFeatures: 'See page sections',
    ctaDesign: 'Design & fonts',
    todayLabel: 'Today',
  },
  features: {
    title: 'What will be built here?',
    items: [
      { icon: 'canvas', title: 'Idea canvas', desc: 'Cards connected by lines; the canvas is the heart of the product.' },
      { icon: 'chat', title: 'Per-project chat', desc: 'A separate chat for every project so nothing gets lost.' },
      { icon: 'dossier', title: 'Project dossier', desc: 'Each project owns its canvas, chat and tags, and can be archived.' },
    ],
  },
  design: {
    title: 'Minimal design, generous spacing',
    paletteTitle: 'Color palettes',
    paletteDesc: 'The VIBE Coding neon identity: violet, cyan and pink on a deep dark background, with a matching light palette.',
    fontsTitle: 'Standard fonts',
    fontsDesc: 'Vazirmatn (Persian) and Inter (English) from Google Fonts, bundled locally; Yekan is supported first in the font stack.',
    sampleFa: 'فونت وزیرمتن — میز کار اشتراکی دونفره',
    sampleEn: 'Inter — Vibe Coding, built together',
    swatches: ['Neon violet', 'Cyan', 'Neon pink', 'Complementary blue', 'Main text', 'Muted text'],
  },
  scroll: {
    title: 'Silky scroll',
    desc: 'Smooth continuous scrolling with a subtle scrollbar and soft fading edges.',
    row: 'Row',
  },
  status: {
    title: 'Step 1 checklist',
    items: [
      'React + Vite + TypeScript + Tailwind skeleton',
      'Full RTL with local fonts and Persian numerals/dates',
      'Light/dark theme + glass boxes',
      'Persian i18n infrastructure (English as base)',
      'Cloudflare config compatible with the deploy button',
    ],
  },
  errors: {
    backHome: 'Back to Home',
    support: 'Support & report an issue',
    supportUrl: 'https://github.com/mrnezami68-cmyk/Vibrox/issues',
    '403': {
      kicker: 'ACCESS DENIED',
      title: 'Access denied',
      desc: 'The digital guardian of this gate will not let you through. You do not have permission to access this area — sign in, or contact support if you think this is a mistake.',
      alt: 'Robot guardian in front of a glowing security portal',
    },
    '404': {
      kicker: 'LOST IN CODE',
      title: 'Lost in code space',
      desc: 'The page you are looking for could not be found in this digital galaxy. It may have moved or been removed. Head home or message support.',
      alt: 'A lone astronaut among planets and floating code fragments',
    },
    '500': {
      kicker: 'SYSTEM FAILURE',
      title: 'System failure',
      desc: 'Something went wrong on our servers and the core is damaged. Our team is repairing it — try again in a moment or report it to support.',
      alt: 'A damaged server core leaking neon energy',
    },
  },
  footer: {
    aboutTitle: 'About',
    about: 'A two-person shared workspace for building ideas together.',
    linksTitle: 'Quick links',
    stepTitle: 'Project status',
    stepLine: 'Step 1 of 9 — Project skeleton',
    rights: 'All rights reserved.',
  },
} as const;
