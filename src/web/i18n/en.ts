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
      { icon: '🔗', title: 'Idea canvas', desc: 'Cards connected by lines; the canvas is the heart of the product.' },
      { icon: '💬', title: 'Per-project chat', desc: 'A separate chat for every project so nothing gets lost.' },
      { icon: '🗂️', title: 'Project dossier', desc: 'Each project owns its canvas, chat and tags, and can be archived.' },
    ],
  },
  design: {
    title: 'Minimal design, generous spacing',
    paletteTitle: 'Color palettes',
    paletteDesc: 'Full dark and light palettes via CSS variables — soft violet and cyan on a calm background.',
    fontsTitle: 'Standard fonts',
    fontsDesc: 'Vazirmatn (Persian) and Inter (English) from Google Fonts, bundled locally; Yekan is supported first in the font stack.',
    sampleFa: 'فونت وزیرمتن — میز کار اشتراکی دونفره',
    sampleEn: 'Inter — Vibe Coding, built together',
    swatches: ['Vibe violet', 'Cyan', 'Main text', 'Muted text'],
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
  footer: {
    aboutTitle: 'About',
    about: 'A two-person shared workspace for building ideas together.',
    linksTitle: 'Quick links',
    stepTitle: 'Project status',
    stepLine: 'Step 1 of 9 — Project skeleton',
    rights: 'All rights reserved.',
  },
} as const;
