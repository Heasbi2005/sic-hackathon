import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  icon?: React.ReactNode;
  iconPosition?: 'start' | 'end';
  endAdornment?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      hint,
      error,
      icon,
      iconPosition = 'end',
      endAdornment,
      className = '',
      id,
      dir,
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id || generatedId;
    const errorId = error ? `${inputId}-error` : undefined;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

    const hasStartIcon = Boolean(icon && iconPosition === 'start');
    const hasEndContent = Boolean((icon && iconPosition === 'end') || endAdornment);

    const inputElement = (
      <div className="relative w-full" dir={dir}>
        {hasStartIcon && (
          <div className="absolute inset-y-0 start-3 flex items-center text-text-muted pointer-events-none">
            {icon}
          </div>
        )}
        <input
          ref={ref}
          id={inputId}
          dir={dir}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`w-full min-h-11 bg-surface-card border rounded-md text-base text-text-heading text-start placeholder:text-text-subtle transition-colors duration-150 focus:outline-none focus:ring-2 disabled:bg-surface-muted disabled:text-text-subtle disabled:cursor-not-allowed px-3.5 py-2 ${
            error
              ? 'border-danger focus:border-danger focus:ring-danger/15'
              : 'border-border-input hover:border-border-strong focus:border-brand-600 focus:ring-brand-600/15'
          } ${hasStartIcon ? 'ps-10' : ''} ${hasEndContent ? 'pe-10' : ''} ${className}`}
          {...props}
        />
        {icon && iconPosition === 'end' && !endAdornment && (
          <div className="absolute inset-y-0 end-3 flex items-center text-text-muted pointer-events-none">
            {icon}
          </div>
        )}
        {endAdornment && (
          <div className="absolute inset-y-0 end-2 flex items-center">
            {endAdornment}
          </div>
        )}
      </div>
    );

    if (!label && !hint && !error) {
      return inputElement;
    }

    return (
      <div className="flex flex-col gap-1.5 w-full text-start">
        {label && (
          <label htmlFor={inputId} className="text-sm font-semibold text-text-body">
            {label}
          </label>
        )}
        {inputElement}
        {error && (
          <p id={errorId} className="text-xs font-medium text-danger-text">
            {error}
          </p>
        )}
        {!error && hint && (
          <p id={hintId} className="text-xs text-text-muted">
            {hint}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
