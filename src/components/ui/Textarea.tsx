import React, { useId } from 'react';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, hint, error, className = '', id, rows = 3, ...props }, ref) => {
    const generatedId = useId();
    const textareaId = id || generatedId;
    const errorId = error ? `${textareaId}-error` : undefined;
    const hintId = hint ? `${textareaId}-hint` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

    const el = (
      <textarea
        ref={ref}
        id={textareaId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`w-full bg-surface-card border rounded-md text-sm text-text-heading text-start placeholder:text-text-subtle transition-colors duration-150 focus:outline-none focus:ring-3 disabled:bg-surface-muted disabled:text-text-subtle disabled:cursor-not-allowed p-3 leading-relaxed ${
          error
            ? 'border-danger focus:border-danger focus:ring-danger/15'
            : 'border-border-input hover:border-border-strong focus:border-brand-600 focus:ring-brand-600/15'
        } ${className}`}
        {...props}
      />
    );

    if (!label && !hint && !error) return el;

    return (
      <div className="flex flex-col gap-1.5 w-full text-start">
        {label && (
          <label htmlFor={textareaId} className="text-xs font-semibold text-text-body">
            {label}
          </label>
        )}
        {el}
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

Textarea.displayName = 'Textarea';
