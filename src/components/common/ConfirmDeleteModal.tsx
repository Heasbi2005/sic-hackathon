import React from 'react';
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
  itemName, entityName, itemTypeLabel = 'العنصر', description, warningMessage,
  title = 'تأكيد الحذف النهائي', confirmText = 'حذف نهائي', loadingText = 'جارٍ الحذف...', ...props
}) => (
  <ConfirmDialog
    {...props}
    title={title}
    confirmText={confirmText}
    loadingText={loadingText}
    description={<>
      <p>{description || `هل تريد حذف ${itemTypeLabel}${itemName || entityName ? ` «${itemName || entityName}»` : ''}؟ لا يمكن التراجع عن هذا الإجراء.`}</p>
      {warningMessage && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800">{warningMessage}</p>}
    </>}
  />
);
