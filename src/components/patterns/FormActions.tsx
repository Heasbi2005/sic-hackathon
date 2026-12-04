import React from 'react';

export interface FormActionsProps {
  children: React.ReactNode;
  sticky?: boolean;
  className?: string;
}

export const FormActions: React.FC<FormActionsProps> = ({
  children,
  sticky = false,
  className = '',
}) => (
  <div
    className={`flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-border-default ${
      sticky
        ? 'sticky bottom-0 z-10 bg-surface-card/95 backdrop-blur-xs py-3 px-4 -mx-4 sm:-mx-5 rounded-b-lg'
        : ''
    } ${className}`}
  >
    {children}
  </div>
);
