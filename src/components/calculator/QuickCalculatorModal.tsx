import React from 'react';
import { Calculator } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { Dialog } from '../ui/Dialog';
import { CalculatorPad } from './CalculatorPad';

interface QuickCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const QuickCalculatorModal: React.FC<QuickCalculatorModalProps> = ({ isOpen, onClose }) => {
  const { t } = useLocale();
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title={
        <span className="inline-flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-md bg-brand-600 text-text-on-brand">
            <Calculator className="size-4" aria-hidden="true" />
          </span>
          <span>{t('calc.title')}</span>
        </span>
      }
      description={t('calc.subtitle')}
    >
      <CalculatorPad onClose={onClose} />
    </Dialog>
  );
};
