const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';

export type AssetSlotName =
  | 'home-hero'
  | 'home-product-showcase'
  | 'home-features'
  | 'home-cta'
  | 'auth-illustration';

export interface AssetManifestEntry {
  src: string | null;
  videoUrl?: string | null;
  width: number;
  height: number;
  alt: {
    ar: string;
    en: string;
  };
}

/**
 * Drop real product imagery/illustrations into `public/assets/` or `src/assets/`
 * and set `src` here without modifying layout or component code.
 */
export const assetManifest: Record<AssetSlotName, AssetManifestEntry> = {
  'home-hero': {
    src: `${base}assets/home/header.png`,
    width: 1536,
    height: 1024,
    alt: {
      ar: 'معاينة لوحة تحكم Hesabi لإدارة المخزون والمبيعات والذكاء الاصطناعي',
      en: 'Hesabi business dashboard preview for inventory, sales, and AI recommendations',
    },
  },
  'home-product-showcase': {
    src: `${base}assets/home/mb-desktop.png`,
    videoUrl: null,
    width: 451,
    height: 450,
    alt: {
      ar: 'لوحة تحكم Hesabi الموحدة لإدارة المخزون والمبيعات والعمليات المالية',
      en: 'Hesabi unified dashboard for inventory, sales, and financial operations',
    },
  },
  'home-features': {
    src: `${base}assets/home/workplace-bundle-illustration2.png`,
    width: 120,
    height: 120,
    alt: {
      ar: 'حزمة أدوات Hesabi لإدارة المستودعات والتشغيلات',
      en: 'Hesabi warehouse and batch management bundle',
    },
  },
  'home-cta': {
    src: null,
    width: 560,
    height: 360,
    alt: {
      ar: 'ابدأ إدارة متجرك مع Hesabi',
      en: 'Start managing your store with Hesabi',
    },
  },
  'auth-illustration': {
    src: `${base}assets/home/mb-desktop.png`,
    width: 451,
    height: 450,
    alt: {
      ar: 'لوحة تحكم Hesabi لإدارة المخزون والطلبات بوضوح',
      en: 'Hesabi dashboard for clear inventory and order control',
    },
  },
};
