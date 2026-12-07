import React from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastProps {
  tone?: ToastTone;
  title?: string;
  message: React.ReactNode;
  action?: { label: string; onClick: () => void };
  onClose?: () => void;
  className?: string;
}

const toneStyles: Record<ToastTone, { container: string; iconBg: string; Icon: React.FC<{ className?: string }> }> = {
  success: {
    container: 'bg-surface-card border-success/35 text-text-heading',
    iconBg: 'bg-success-bg text-success-text',
    Icon: CheckCircle2,
  },
  error: {
    container: 'bg-surface-card border-danger/35 text-text-heading',
    iconBg: 'bg-danger-bg text-danger-text',
    Icon: AlertCircle,
  },
  warning: {
    container: 'bg-surface-card border-warning/50 text-text-heading',
    iconBg: 'bg-warning-bg text-warning-text',
    Icon: AlertTriangle,
  },
  info: {
    container: 'bg-surface-card border-info/35 text-text-heading',
    iconBg: 'bg-info-bg text-info-text',
    Icon: Info,
  },
};

export const Toast: React.FC<ToastProps> = ({
  tone = 'info',
  title,
  message,
  action,
  onClose,
  className = '',
}) => {
  const cfg = toneStyles[tone];
  const Icon = cfg.Icon;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={`flex items-center gap-3 rounded-lg border p-3.5 shadow-md ${cfg.container} ${className}`}
    >
      <div className={`flex size-8 shrink-0 items-center justify-center rounded-md ${cfg.iconBg}`}>
        <Icon className="size-4.5" />
      </div>
      <div className="min-w-0 flex-1 text-start">
        {title && <p className="text-xs font-bold text-text-heading">{title}</p>}
        <div className="text-sm font-medium text-text-body leading-snug">{message}</div>
      </div>
      {action && (
        <button
          type="button"
          onClick={() => {
            action.onClick();
            onClose?.();
          }}
          className="shrink-0 cursor-pointer rounded-md border border-border-default bg-surface-muted px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
        >
          {action.label}
        </button>
      )}
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق الإشعار"
          className="rounded-md p-1 text-text-muted hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer shrink-0"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
};
