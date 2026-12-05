/**
 * Single source of truth for product brand identity and visual assets.
 * Swap name, logo assets, or semantic token bindings here without touching layout components.
 */
const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';

export interface BrandConfig {
  name: string;
  tagline: {
    ar: string;
    en: string;
  };
  contact: {
    email: string | null;
    whatsapp: string | null;
    isPlaceholder: boolean;
  };
  logoSrc: string | null;
  faviconSrc: string;
  avatarPlaceholderSrc: string;
  colors: {
    primary: string;
    accent: string;
    sidebarBg: string;
    onBrand: string;
  };
}

export const brandConfig: BrandConfig = {
  name: 'Hesabi',
  tagline: {
    ar: 'إدارة أعمالك بذكاء',
    en: 'Smarter Business Management',
  },
  contact: {
    email: 'sales@hesabi.example',
    whatsapp: null,
    isPlaceholder: true,
  },
  logoSrc: `${base}assets/hesabi-logo.svg`,
  faviconSrc: `${base}assets/favicon.svg`,
  avatarPlaceholderSrc: `${base}assets/profile-avatar-cartoon.png`,
  colors: {
    primary: 'var(--color-brand-600)',
    accent: 'var(--color-brand-500)',
    sidebarBg: 'var(--color-surface-sidebar)',
    onBrand: 'var(--color-text-on-brand)',
  },
};
