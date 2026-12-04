import React, { useEffect, useState } from 'react';
import { Delete } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import {
  CalculatorOperator,
  CalculatorState,
  backspaceCalculator,
  chooseOperator,
  clearCalculator,
  createCalculatorState,
  evaluateCalculator,
  formatCalculatorNumber,
  inputDecimal,
  inputDigit,
} from '../../utils/calculator';

const KEY_BASE =
  'flex h-11 items-center justify-center rounded-md text-base font-bold transition-colors duration-150 select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-600 focus-visible:outline-offset-1';
const DIGIT_KEY = `${KEY_BASE} border border-border-default bg-surface-card text-text-heading hover:bg-surface-muted active:bg-border-default`;
const ACTION_KEY = `${KEY_BASE} bg-brand-50 text-brand-700 hover:bg-brand-50/80`;
const EQUALS_KEY = `${KEY_BASE} bg-brand-600 text-text-on-brand hover:bg-brand-700`;

interface CalculatorPadProps {
  onClose?: () => void;
}

export const CalculatorPad: React.FC<CalculatorPadProps> = ({ onClose }) => {
  const { t } = useLocale();
  const [state, setState] = useState<CalculatorState>(createCalculatorState);

  const pressDigit = (digit: string) => setState(current => inputDigit(current, digit));
  const pressDecimal = () => setState(inputDecimal);
  const pressOperator = (operator: CalculatorOperator) =>
    setState(current => chooseOperator(current, operator));
  const pressEquals = () => setState(evaluateCalculator);
  const pressBackspace = () => setState(backspaceCalculator);
  const pressClear = () => setState(clearCalculator());

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;

      if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        pressDigit(key);
        return;
      }

      switch (key) {
        case '.':
        case ',':
        case '٫':
          event.preventDefault();
          pressDecimal();
          break;
        case '+':
        case '-':
          event.preventDefault();
          pressOperator(key);
          break;
        case '*':
        case 'x':
        case 'X':
          event.preventDefault();
          pressOperator('×');
          break;
        case '/':
          event.preventDefault();
          pressOperator('÷');
          break;
        case 'Enter':
        case '=':
          event.preventDefault();
          pressEquals();
          break;
        case 'Backspace':
          event.preventDefault();
          pressBackspace();
          break;
        case 'Delete':
        case 'c':
        case 'C':
          event.preventDefault();
          pressClear();
          break;
        case 'Escape':
          event.preventDefault();
          onClose?.();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const expression =
    state.operator && state.previousValue !== null
      ? `${formatCalculatorNumber(state.previousValue)} ${state.operator}`
      : '';

  const operatorKeyClass = (operator: CalculatorOperator) =>
    `${KEY_BASE} ${
      state.operator === operator && state.waitingForOperand
        ? 'bg-info-bg text-info-text border border-info/30'
        : 'bg-surface-muted text-text-body hover:bg-border-default'
    }`;

  return (
    <div>
      <div className="min-h-[88px] rounded-md border border-border-default bg-surface-muted p-4 text-end">
        <div className="min-h-4 truncate text-xs font-semibold text-text-muted ltr-isolate" dir="ltr">
          {expression || '\u00A0'}
        </div>
        {state.error ? (
          <div className="mt-1 break-all text-sm font-bold text-danger-text">{state.error}</div>
        ) : (
          <div
            className="mt-1 break-all text-3xl font-bold tabular-nums text-text-heading ltr-isolate"
            dir="ltr"
            aria-live="polite"
          >
            {state.currentValue}
          </div>
        )}
      </div>

      <div dir="ltr" className="mt-4 grid grid-cols-4 gap-2" role="group" aria-label={t('calc.keypadLabel')}>
        <button type="button" className={ACTION_KEY} onClick={pressClear} aria-label={t('calc.clear')}>
          AC
        </button>
        <button type="button" className={operatorKeyClass('÷')} onClick={() => pressOperator('÷')} aria-label={t('calc.divide')}>
          ÷
        </button>
        <button type="button" className={operatorKeyClass('×')} onClick={() => pressOperator('×')} aria-label={t('calc.multiply')}>
          ×
        </button>
        <button type="button" className={operatorKeyClass('-')} onClick={() => pressOperator('-')} aria-label={t('calc.subtract')}>
          −
        </button>

        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('7')}>7</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('8')}>8</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('9')}>9</button>
        <button type="button" className={operatorKeyClass('+')} onClick={() => pressOperator('+')} aria-label={t('calc.add')}>
          +
        </button>

        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('4')}>4</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('5')}>5</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('6')}>6</button>
        <button
          type="button"
          className={`${KEY_BASE} bg-surface-muted text-text-body hover:bg-border-default`}
          onClick={pressBackspace}
          aria-label={t('calc.backspace')}
        >
          <Delete className="size-5" aria-hidden="true" />
        </button>

        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('1')}>1</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('2')}>2</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('3')}>3</button>
        <button
          type="button"
          className={`${EQUALS_KEY} row-span-2`}
          onClick={pressEquals}
          aria-label={t('calc.equals')}
        >
          =
        </button>

        <button
          type="button"
          className={`${DIGIT_KEY} col-span-2`}
          onClick={() => pressDigit('0')}
        >
          0
        </button>
        <button type="button" className={DIGIT_KEY} onClick={pressDecimal} aria-label={t('calc.decimal')}>
          .
        </button>
      </div>

      <p className="mt-3 text-center text-[11px] font-medium text-text-muted">
        {t('calc.shortcutHint')}
      </p>
    </div>
  );
};
