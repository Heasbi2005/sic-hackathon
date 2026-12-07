import React from 'react';

interface HesabiAgentMarkProps {
  className?: string;
}

/**
 * Dashboard mark for the assistant: the Hesabi H on the brand field,
 * with the ledger square in the accent yellow.
 */
export const HesabiAgentMark: React.FC<HesabiAgentMarkProps> = ({ className = '' }) => (
  <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
    <rect width="64" height="64" rx="18" fill="var(--color-brand-600)" />
    <rect x="15" y="13" width="9" height="38" rx="4.5" fill="var(--color-text-on-brand)" />
    <rect x="40" y="13" width="9" height="38" rx="4.5" fill="var(--color-text-on-brand)" />
    <rect x="25.5" y="25.5" width="13" height="13" rx="3.2" fill="var(--color-accent-yellow)" />
  </svg>
);
