import React from 'react';

interface EmptyStateProps {
  title: string;
  description?: string;
  /** Neutral 24px Lucide icon. */
  icon?: React.ReactNode;
  /** Optional recovery action (e.g. "مسح الفلاتر"). */
  action?: React.ReactNode;
}

/**
 * Meaningful empty state: say what is missing and what the user can do next.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, icon, action }) => (
  <div className="mx-auto flex max-w-sm flex-col items-center gap-2 px-4 py-12 text-center">
    {icon && <span className="mb-1 text-[#8690A8]">{icon}</span>}
    <p className="text-sm font-semibold text-[#151D3B]">{title}</p>
    {description && <p className="text-xs leading-relaxed text-[#69738D]">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);
