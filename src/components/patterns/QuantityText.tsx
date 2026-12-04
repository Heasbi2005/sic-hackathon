import React from 'react';

export interface QuantityTextProps {
  value: number | null | undefined;
  unit?: string;
  className?: string;
}

/**
 * Displays a quantity with Latin digits, tabular numerals, and LTR isolation.
 */
export const QuantityText: React.FC<QuantityTextProps> = ({
  value,
  unit,
  className = '',
}) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className={`tabular-nums text-text-muted ${className}`}>—</span>;
  }

  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(value);

  return (
    <span className={`inline-flex items-baseline gap-1 tabular-nums whitespace-nowrap ${className}`}>
      <span className="ltr-isolate">{formatted}</span>
      {unit && <span className="text-[0.8em] font-medium text-text-muted">{unit}</span>}
    </span>
  );
};
