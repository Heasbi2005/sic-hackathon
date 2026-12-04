/**
 * Single source of truth for product brand identity and visual placeholders.
 * Swap name, logo assets, or semantic token bindings here without touching layout components.
 */
export interface BrandConfig {
  name: string;
  tagline: {
    ar: string;
    en: string;
  };
  owner: {
    ar: string;
    en: string;
  };
  vendor: {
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
  name: 'V-Inventory',
  tagline: {
    ar: 'إدارة مخازن التوزيع',
    en: 'Inventory & Distribution',
  },
  owner: {
    ar: 'إدارة المهندس وائل بهنسي',
    en: 'Managed by Eng. Wael Bahnasy',
  },
  vendor: {
    ar: 'تطوير AI Village',
    en: 'Powered by AI Village',
  },
  contact: {
    email: 'sales@vinventory.example',
    whatsapp: null,
    isPlaceholder: true,
  },
  logoSrc: null,
  faviconSrc: '/assets/favicon.svg',
  avatarPlaceholderSrc: '/assets/profile-avatar-cartoon.png',
  colors: {
    primary: 'var(--color-brand-600)',
    accent: 'var(--color-brand-500)',
    sidebarBg: 'var(--color-surface-sidebar)',
    onBrand: 'var(--color-text-on-brand)',
  },
};
