import React from 'react';

export interface AvatarProps {
  src?: string | null;
  alt?: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const sizeClasses = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-12 text-base',
};

function getInitials(name?: string): string {
  if (!name) return 'V';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'V';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  alt = '',
  name,
  size = 'sm',
  className = '',
}) => {
  if (src) {
    return (
      <img
        src={src}
        alt={alt || name || ''}
        className={`rounded-full object-cover border border-border-default bg-surface-muted shrink-0 ${sizeClasses[size]} ${className}`}
      />
    );
  }

  return (
    <span
      role={name ? 'img' : undefined}
      aria-label={name || alt || undefined}
      className={`inline-flex items-center justify-center rounded-full bg-brand-50 text-brand-700 border border-brand-500/20 font-bold shrink-0 select-none ${sizeClasses[size]} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
};
