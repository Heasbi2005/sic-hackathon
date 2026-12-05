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
      ar: 'معاينة إدارة المخزون والفواتير والذكاء الاصطناعي في Hesabi',
      en: 'Hesabi stock, AI forecasting, and invoice management preview',
    },
  },
  'home-product-showcase': {
    src: `${base}assets/home/mb-desktop.png`,
    videoUrl: null,
    width: 451,
    height: 450,
    alt: {
      ar: 'لوحة تحكم Hesabi لإدارة المخازن والمبيعات',
      en: 'Hesabi warehouse and sales dashboard',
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
    src: null,
    width: 520,
    height: 390,
    alt: {
      ar: 'تنظيم المخزون والطلبات بوضوح',
      en: 'Clear inventory and order control',
    },
  },
};
