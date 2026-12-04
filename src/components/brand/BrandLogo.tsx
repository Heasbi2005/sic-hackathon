import React from 'react';
import { brandConfig } from '../../config/brand';
import { useLocale } from '../../context/LocaleContext';

export interface BrandLogoProps {
  variant?: 'dark-bg' | 'light-bg';
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

const iconSizes = {
  sm: 'size-7',
  md: 'size-9',
  lg: 'size-11',
};

const nameSizes = {
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-lg',
};

/**
 * Placeholder Brand Logo component wired to `src/config/brand.ts`.
 * Replace `brandConfig.logoSrc` when final brand artwork is ready.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'dark-bg',
  size = 'md',
  showTagline = true,
  className = '',
}) => {
  const { locale } = useLocale();
  const isDarkBg = variant === 'dark-bg';

  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 text-start ${className}`}>
      {brandConfig.logoSrc ? (
        <img
          src={brandConfig.logoSrc}
          alt={brandConfig.name}
          className={`${iconSizes[size]} shrink-0 rounded-md object-contain`}
        />
      ) : (
        <span
          aria-hidden="true"
          className={`${iconSizes[size]} shrink-0 rounded-md bg-brand-600 text-text-on-brand flex items-center justify-center shadow-xs`}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            className="size-5"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z" />
            <path d="M4 7.5L12 12M12 12L20 7.5M12 12V21" />
          </svg>
        </span>
      )}

      <span className="min-w-0 flex flex-col">
        <span
          className={`block font-bold leading-tight truncate ${nameSizes[size]} ${
            isDarkBg ? 'text-text-on-dark' : 'text-text-heading'
          }`}
        >
          {brandConfig.name}
        </span>
        {showTagline && (
          <span
            className={`block text-[11px] font-medium truncate mt-0.5 ${
              isDarkBg ? 'text-text-on-dark-muted' : 'text-text-muted'
            }`}
          >
            {brandConfig.tagline[locale]}
          </span>
        )}
      </span>
    </span>
  );
};
