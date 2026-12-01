import React, { useEffect, useState } from 'react';
import { Delete } from 'lucide-react';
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
  'flex h-12 items-center justify-center rounded-xl text-lg font-bold transition-colors duration-150 select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1';
const DIGIT_KEY = `${KEY_BASE} border border-slate-200 bg-white text-slate-900 hover:bg-slate-50 active:bg-slate-100`;
const ACTION_KEY = `${KEY_BASE} bg-rose-50 text-rose-600 hover:bg-rose-100 active:bg-rose-200`;
const EQUALS_KEY = `${KEY_BASE} bg-indigo-600 text-white hover:bg-indigo-700 active:bg-indigo-800`;

interface CalculatorPadProps {
  /** Called on Escape and from the close affordance of the shell. */
  onClose?: () => void;
}

/**
 * Compact general-purpose calculator: display + 4-column keypad.
 * Supports both touch input and direct keyboard entry.
 */
export const CalculatorPad: React.FC<CalculatorPadProps> = ({ onClose }) => {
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
        ? 'bg-indigo-100 text-indigo-700'
        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 active:bg-slate-300'
    }`;

  return (
    <div>
      {/* Display */}
      <div className="min-h-[92px] rounded-lg border border-slate-200 bg-slate-50 p-4 text-right">
        <div className="min-h-[16px] truncate text-xs font-bold font-mono text-slate-400" dir="ltr">
          {expression || '\u00A0'}
        </div>
        {state.error ? (
          <div className="mt-1 break-all text-sm font-bold text-rose-600">{state.error}</div>
        ) : (
          <div
            className="mt-1 break-all text-3xl font-bold tabular-nums text-slate-800"
            dir="ltr"
            aria-live="polite"
          >
            {state.currentValue}
          </div>
        )}
      </div>

      {/* Keypad */}
      <div dir="ltr" className="mt-4 grid grid-cols-4 gap-2" role="group" aria-label="لوحة أرقام الحاسبة">
        <button type="button" className={ACTION_KEY} onClick={pressClear} aria-label="مسح الكل">
          AC
        </button>
        <button type="button" className={operatorKeyClass('÷')} onClick={() => pressOperator('÷')} aria-label="قسمة">
          ÷
        </button>
        <button type="button" className={operatorKeyClass('×')} onClick={() => pressOperator('×')} aria-label="ضرب">
          ×
        </button>
        <button type="button" className={operatorKeyClass('-')} onClick={() => pressOperator('-')} aria-label="طرح">
          −
        </button>

        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('7')}>7</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('8')}>8</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('9')}>9</button>
        <button type="button" className={operatorKeyClass('+')} onClick={() => pressOperator('+')} aria-label="جمع">
          +
        </button>

        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('4')}>4</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('5')}>5</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('6')}>6</button>
        <button
          type="button"
          className={`${KEY_BASE} bg-slate-100 text-slate-600 hover:bg-slate-200 active:bg-slate-300`}
          onClick={pressBackspace}
          aria-label="حذف آخر رقم"
        >
          <Delete className="h-5 w-5" aria-hidden="true" />
        </button>

        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('1')}>1</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('2')}>2</button>
        <button type="button" className={DIGIT_KEY} onClick={() => pressDigit('3')}>3</button>
        <button
          type="button"
          className={`${EQUALS_KEY} row-span-2`}
          onClick={pressEquals}
          aria-label="يساوي"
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
        <button type="button" className={DIGIT_KEY} onClick={pressDecimal} aria-label="فاصلة عشرية">
          .
        </button>
      </div>

      <p className="mt-3 text-center text-[10px] font-medium text-slate-400">
        Enter = النتيجة • Backspace للحذف • Esc للإغلاق
      </p>
    </div>
  );
};
