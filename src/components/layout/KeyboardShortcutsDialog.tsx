import React from 'react';
import { Keyboard } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { Dialog } from '../ui/Dialog';

interface KeyboardShortcutsDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export const KeyboardShortcutsDialog: React.FC<KeyboardShortcutsDialogProps> = ({
  isOpen,
  onClose,
}) => {
  const { locale, t } = useLocale();

  const shortcuts: Array<{ keys: string; label: string }> =
    locale === 'ar'
      ? [
          { keys: 'Ctrl + K', label: 'البحث السريع ولوحة الأوامر' },
          { keys: 'F9', label: 'فتح / إغلاق الآلة الحاسبة السريعة' },
          { keys: 'Ctrl + Enter', label: 'اعتماد وحفظ الفاتورة / الإدخال السريع' },
          { keys: 'Insert', label: 'إضافة سطر جديد في الجدول' },
          { keys: 'F2', label: 'تعديل الخلية المحددة في الجدول' },
          { keys: '?', label: 'عرض قائمة اختصارات لوحة المفاتيح' },
          { keys: 'Esc', label: 'إغلاق النافذة أو القائمة المفتوحة' },
          { keys: 'G D', label: 'الانتقال إلى لوحة التحكم' },
          { keys: 'G S', label: 'فتح شاشة فاتورة بيع جديدة' },
          { keys: 'G P', label: 'فتح شاشة استلام بضاعة' },
          { keys: 'G I', label: 'فتح قائمة الأصناف' },
          { keys: 'G A', label: 'فتح المساعد وتخطيط المخزون' },
        ]
      : [
          { keys: 'Ctrl + K', label: 'Quick search & command palette' },
          { keys: 'F9', label: 'Toggle quick calculator' },
          { keys: 'Ctrl + Enter', label: 'Submit invoice / entry grid' },
          { keys: 'Insert', label: 'Add new row in grid' },
          { keys: 'F2', label: 'Inline edit focused grid cell' },
          { keys: '?', label: 'Open keyboard shortcuts help' },
          { keys: 'Esc', label: 'Close open modal or drawer' },
          { keys: 'G D', label: 'Go to Dashboard' },
          { keys: 'G S', label: 'Go to New Sales Invoice' },
          { keys: 'G P', label: 'Go to Receive Goods' },
          { keys: 'G I', label: 'Go to Items' },
          { keys: 'G A', label: 'Go to Assistant & planning' },
        ];

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t('shortcuts.title')}
      size="md"
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <Keyboard className="size-4 text-brand-600" />
          <span>{t('shortcuts.closeHint')}</span>
        </div>
        <div className="divide-y divide-border-default rounded-lg border border-border-default">
          {shortcuts.map(item => (
            <div
              key={item.keys}
              className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
            >
              <span className="font-medium text-text-heading">{item.label}</span>
              <kbd className="shrink-0 rounded border border-border-default bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-text-body ltr-isolate">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
};
