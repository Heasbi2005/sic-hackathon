import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { Button } from './Button';
import { Dialog } from './Dialog';

export type ConfirmTone = 'danger' | 'warning' | 'brand';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: ConfirmTone;
  isLoading?: boolean;
  loadingText?: string;
}

const toneStyles: Record<ConfirmTone, { icon: string; button: 'danger' | 'primary' }> = {
  danger: { icon: 'bg-danger-bg text-danger-text border-danger/25', button: 'danger' },
  warning: { icon: 'bg-warning-bg text-warning-text border-warning/40', button: 'primary' },
  brand: { icon: 'bg-brand-50 text-brand-700 border-brand-500/25', button: 'primary' },
};

/**
 * Unified confirmation dialog built on top of Dialog primitive.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmText,
  cancelText,
  tone = 'danger',
  isLoading = false,
  loadingText,
}) => {
  const { t } = useLocale();
  const styles = toneStyles[tone];
  const resolvedConfirmText = confirmText ?? t('common.confirm');
  const resolvedCancelText = cancelText ?? t('common.cancel');
  const resolvedLoadingText = loadingText ?? t('common.executing');

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      closeDisabled={isLoading}
      size="md"
      title={
        <span className="inline-flex items-center gap-3">
          <span
            className={`inline-flex size-9 shrink-0 items-center justify-center rounded-md border ${styles.icon}`}
          >
            <AlertTriangle className="size-4.5" aria-hidden="true" />
          </span>
          <span>{title}</span>
        </span>
      }
      footer={
        <>
          <Button variant="outline" size="md" onClick={onClose} disabled={isLoading}>
            {resolvedCancelText}
          </Button>
          <Button variant={styles.button} size="md" onClick={onConfirm} isLoading={isLoading}>
            {isLoading ? resolvedLoadingText : resolvedConfirmText}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-text-muted">{description}</div>
    </Dialog>
  );
};
