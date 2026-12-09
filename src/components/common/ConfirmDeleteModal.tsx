import React from 'react';
import { useLocale } from '../../context/LocaleContext';
import { sharedComponentsCopy } from '../../i18n/assistantPagesCopy';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title?: string;
  itemName?: string;
  entityName?: string;
  itemTypeLabel?: string;
  description?: string;
  warningMessage?: string;
  confirmText?: string;
  loadingText?: string;
  cancelText?: string;
  isLoading?: boolean;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  itemName,
  entityName,
  itemTypeLabel,
  description,
  warningMessage,
  title,
  confirmText,
  loadingText,
  ...props
}) => {
  const { locale } = useLocale();
  const copy = sharedComponentsCopy(locale).confirmDelete;
  const typeLabel = itemTypeLabel ?? copy.itemTypeDefault;
  const resolvedTitle = title ?? copy.titleDefault;
  const resolvedConfirm = confirmText ?? copy.confirmDefault;
  const resolvedLoading = loadingText ?? copy.loadingDefault;
  const name = itemName || entityName;

  return (
    <ConfirmDialog
      {...props}
      title={resolvedTitle}
      confirmText={resolvedConfirm}
      loadingText={resolvedLoading}
      description={
        <>
          <p>{description || copy.fallbackDescription(typeLabel, name)}</p>
          {warningMessage && (
            <p className="mt-3 rounded-md border border-warning/40 bg-warning-bg p-3 text-warning-text">
              {warningMessage}
            </p>
          )}
        </>
      }
    />
  );
};