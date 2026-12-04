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
    src: null,
    width: 640,
    height: 480,
    alt: {
      ar: 'معاينة إدارة المخزون والفواتير في V-Inventory',
      en: 'V-Inventory stock and invoice management preview',
    },
  },
  'home-product-showcase': {
    src: null,
    videoUrl: null,
    width: 1200,
    height: 700,
    alt: {
      ar: 'لوحة تحكم V-Inventory لإدارة المخازن والمبيعات',
      en: 'V-Inventory warehouse and sales dashboard',
    },
  },
  'home-features': {
    src: null,
    width: 540,
    height: 440,
    alt: {
      ar: 'مميزات إدارة المستودعات والتشغيلات',
      en: 'Warehouse and batch management features',
    },
  },
  'home-cta': {
    src: null,
    width: 560,
    height: 360,
    alt: {
      ar: 'ابدأ إدارة متجرك مع V-Inventory',
      en: 'Start managing your store with V-Inventory',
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
