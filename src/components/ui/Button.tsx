import React from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'dark'
  | 'link'
  | 'danger';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: React.ReactNode;
  iconPosition?: 'start' | 'end';
  iconOnly?: boolean;
  isLoading?: boolean;
  loading?: boolean;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-600 hover:bg-brand-700 active:bg-brand-700 text-text-on-brand border border-brand-600 shadow-xs',
  secondary:
    'bg-surface-card hover:bg-surface-muted active:bg-surface-muted text-text-heading border border-border-input shadow-xs',
  outline:
    'bg-surface-card hover:bg-surface-muted active:bg-surface-muted text-text-heading border border-border-input shadow-xs',
  ghost:
    'bg-transparent hover:bg-surface-muted active:bg-surface-muted text-text-body hover:text-text-heading border border-transparent',
  dark:
    'bg-surface-dark hover:bg-surface-sunken active:bg-surface-sunken text-text-on-dark border border-surface-dark shadow-xs',
  link:
    'bg-transparent text-info hover:text-info-text underline-offset-4 hover:underline border border-transparent shadow-none px-0 h-auto',
  danger:
    'bg-danger hover:bg-danger-text active:bg-danger-text text-text-on-brand border border-danger shadow-xs',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 min-h-8 text-xs rounded-md gap-1.5',
  md: 'px-4 py-2 min-h-10 text-sm rounded-md gap-2',
  lg: 'px-6 py-2.5 min-h-12 text-[15px] rounded-md gap-2.5',
};

const iconOnlySizes: Record<ButtonSize, string> = {
  sm: 'size-8 p-0 rounded-md',
  md: 'size-10 p-0 rounded-md',
  lg: 'size-12 p-0 rounded-md',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      icon,
      iconPosition = 'start',
      iconOnly = false,
      isLoading = false,
      loading = false,
      children,
      className = '',
      disabled,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const busy = isLoading || loading;
    const resolvedSizeClass =
      variant === 'link'
        ? 'text-sm gap-1.5 rounded-sm'
        : iconOnly
          ? iconOnlySizes[size]
          : sizeStyles[size];

    return (
      <button
        ref={ref}
        type={type}
        aria-busy={busy || undefined}
        disabled={disabled || busy}
        className={`inline-flex items-center justify-center font-semibold transition-all duration-150 cursor-pointer select-none active:scale-[0.99] disabled:opacity-55 disabled:pointer-events-none ${variantStyles[variant]} ${resolvedSizeClass} ${className}`}
        {...props}
      >
        {busy && (
          <span
            aria-hidden="true"
            className="size-4 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0"
          />
        )}
        {!busy && icon && iconPosition === 'start' && (
          <span className="shrink-0 inline-flex items-center">{icon}</span>
        )}
        {!iconOnly && children && <span>{children}</span>}
        {iconOnly && !busy && !icon && children}
        {!busy && icon && iconPosition === 'end' && (
          <span className="shrink-0 inline-flex items-center">{icon}</span>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
