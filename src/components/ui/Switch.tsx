import React, { useId } from 'react';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  startLabel?: string;
  endLabel?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
}

/**
 * Pill toggle switch (inspired by Monthly / Yearly billing toggle in reference 05).
 */
export const Switch: React.FC<SwitchProps> = ({
  checked,
  onCheckedChange,
  label,
  startLabel,
  endLabel,
  disabled = false,
  id,
  className = '',
  'aria-label': ariaLabel,
}) => {
  const generatedId = useId();
  const switchId = id || generatedId;

  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      {startLabel && (
        <span
          className={`text-sm font-semibold transition-colors ${
            !checked ? 'text-text-heading' : 'text-text-muted'
          }`}
        >
          {startLabel}
        </span>
      )}
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel || label || `${startLabel || ''} / ${endLabel || ''}`.trim() || 'تبديل'}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
          checked
            ? 'bg-brand-600 border-brand-600'
            : 'bg-surface-muted border-border-strong'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block size-4.5 rounded-full bg-surface-card shadow-xs transition-transform duration-200 ${
            checked
              ? 'translate-x-5.5 rtl:-translate-x-5.5'
              : 'translate-x-0.5 rtl:-translate-x-0.5'
          }`}
        />
      </button>
      {endLabel && (
        <span
          className={`text-sm font-semibold transition-colors ${
            checked ? 'text-text-heading' : 'text-text-muted'
          }`}
        >
          {endLabel}
        </span>
      )}
      {label && !startLabel && !endLabel && (
        <label
          htmlFor={switchId}
          className={`text-sm font-medium text-text-heading ${disabled ? 'opacity-55' : 'cursor-pointer'}`}
        >
          {label}
        </label>
      )}
    </div>
  );
};
