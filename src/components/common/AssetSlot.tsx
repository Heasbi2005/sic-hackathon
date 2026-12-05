import React from 'react';
import { assetManifest, type AssetSlotName } from '../../assets/manifest';
import { useLocale } from '../../context/LocaleContext';

export interface AssetSlotProps {
  name: AssetSlotName;
  aspectRatio: string;
  alt?: string;
  className?: string;
  priority?: boolean;
  fit?: 'cover' | 'contain';
  bare?: boolean;
  children?: React.ReactNode;
}

/**
 * Renders the real asset from `src/assets/manifest.ts` when configured,
 * or a neutral tinted placeholder with explicit dimensions to prevent layout shift.
 */
export const AssetSlot: React.FC<AssetSlotProps> = ({
  name,
  aspectRatio,
  alt,
  className = '',
  priority = false,
  fit = 'cover',
  bare = false,
  children,
}) => {
  const { locale } = useLocale();
  const entry = assetManifest[name];
  const resolvedAlt = alt ?? entry.alt[locale];
  const containerChrome = bare
    ? 'bg-transparent border-0'
    : 'bg-surface-card/80 border border-border-default';

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl ${containerChrome} ${className}`}
      style={{ aspectRatio }}
    >
      {entry.src ? (
        <img
          src={entry.src}
          alt={resolvedAlt}
          width={entry.width}
          height={entry.height}
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          className={`h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
        />
      ) : (
        <div
          aria-hidden="true"
          className="h-full w-full flex flex-col items-center justify-center bg-surface-cream/65 p-6 text-center"
        >
          <div className="w-full max-w-[220px] space-y-2.5 opacity-60">
            <div className="h-3 w-2/3 mx-auto rounded-full bg-border-strong/55" />
            <div className="h-24 w-full rounded-lg border border-border-default bg-surface-card/90 shadow-xs" />
            <div className="grid grid-cols-2 gap-2">
              <div className="h-8 rounded-md bg-surface-card/90 border border-border-default" />
              <div className="h-8 rounded-md bg-surface-card/90 border border-border-default" />
            </div>
          </div>
          {import.meta.env.DEV && (
            <span className="mt-3 inline-block rounded-full border border-border-input bg-surface-card px-2.5 py-0.5 text-[11px] font-semibold text-text-muted ltr-isolate">
              AssetSlot: {name}
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
};
