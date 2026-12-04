import React from 'react';

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'brand' | 'current' | 'white';
  label?: string;
  className?: string;
}

const spinnerSizes = {
  sm: 'size-4 border-2',
  md: 'size-6 border-2',
  lg: 'size-10 border-3',
};

const spinnerTones = {
  brand: 'border-brand-600 border-t-transparent',
  current: 'border-current border-t-transparent',
  white: 'border-text-on-brand border-t-transparent',
};

export const Spinner: React.FC<SpinnerProps> = ({
  size = 'md',
  tone = 'brand',
  label = 'جاري التحميل',
  className = '',
}) => (
  <span
    role="status"
    aria-label={label}
    className={`inline-block rounded-full animate-spin ${spinnerSizes[size]} ${spinnerTones[tone]} ${className}`}
  />
);

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'rect' | 'text' | 'circle';
}

export const Skeleton: React.FC<SkeletonProps> = ({
  variant = 'rect',
  className = '',
  ...props
}) => {
  const shape =
    variant === 'circle'
      ? 'rounded-full'
      : variant === 'text'
        ? 'rounded-sm h-4'
        : 'rounded-md';

  return (
    <div
      aria-hidden="true"
      className={`animate-pulse bg-border-default ${shape} ${className}`}
      {...props}
    />
  );
};
