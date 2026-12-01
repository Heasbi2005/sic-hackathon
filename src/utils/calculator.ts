/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure state machine for the general-purpose quick calculator.
 * Kept free of React so chained operations, rounding and error handling
 * can be unit tested directly.
 */

export type CalculatorOperator = '+' | '-' | '×' | '÷';

export interface CalculatorState {
  /** The digits currently shown on the display. */
  currentValue: string;
  /** The left-hand operand kept in memory while an operator is pending. */
  previousValue: number | null;
  /** The pending arithmetic operation. */
  operator: CalculatorOperator | null;
  /** True when the next digit starts a fresh number (after an operator or "="). */
  waitingForOperand: boolean;
  /** User-facing error message (e.g. division by zero). */
  error: string | null;
}

export const MAX_INPUT_DIGITS = 15;
export const DIVISION_BY_ZERO_ERROR = 'لا يمكن القسمة على صفر';

export const createCalculatorState = (): CalculatorState => ({
  currentValue: '0',
  previousValue: null,
  operator: null,
  waitingForOperand: false,
  error: null,
});

/** Formats a result without floating-point noise (0.1 + 0.2 -> 0.3). */
export function formatCalculatorNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number.parseFloat(value.toFixed(10));
  if (Object.is(rounded, -0)) return '0';
  return String(rounded);
}

function divisionByZeroState(): CalculatorState {
  return {
    currentValue: '0',
    previousValue: null,
    operator: null,
    waitingForOperand: true,
    error: DIVISION_BY_ZERO_ERROR,
  };
}

function compute(
  left: number,
  right: number,
  operator: CalculatorOperator
): number | null {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '×':
      return left * right;
    case '÷':
      return right === 0 ? null : left / right;
    default:
      return null;
  }
}

export function inputDigit(state: CalculatorState, digit: string): CalculatorState {
  if (!/^[0-9]$/.test(digit)) return state;

  // Any key press after an error starts a clean calculation.
  const base = state.error ? createCalculatorState() : state;

  if (base.waitingForOperand) {
    return {
      ...base,
      currentValue: digit,
      waitingForOperand: false,
      error: null,
    };
  }

  const digitCount = base.currentValue.replace('-', '').replace('.', '').length;
  if (digitCount >= MAX_INPUT_DIGITS) return base;

  return {
    ...base,
    currentValue: base.currentValue === '0' ? digit : base.currentValue + digit,
    error: null,
  };
}

export function inputDecimal(state: CalculatorState): CalculatorState {
  const base = state.error ? createCalculatorState() : state;

  if (base.waitingForOperand) {
    return {
      ...base,
      currentValue: '0.',
      waitingForOperand: false,
      error: null,
    };
  }

  if (base.currentValue.includes('.')) return base;

  return {
    ...base,
    currentValue: `${base.currentValue}.`,
    error: null,
  };
}

/**
 * Selects an operator. If an operation is already pending and the user has
 * typed a new operand, it is evaluated first so chained operations work
 * without pressing "=".
 */
export function chooseOperator(
  state: CalculatorState,
  operator: CalculatorOperator
): CalculatorState {
  if (state.error) return state;

  const inputValue = Number(state.currentValue);
  const safeInput = Number.isFinite(inputValue) ? inputValue : 0;

  if (
    state.operator !== null &&
    state.previousValue !== null &&
    !state.waitingForOperand
  ) {
    const result = compute(state.previousValue, safeInput, state.operator);
    if (result === null) return divisionByZeroState();

    return {
      currentValue: formatCalculatorNumber(result),
      previousValue: result,
      operator,
      waitingForOperand: true,
      error: null,
    };
  }

  return {
    ...state,
    previousValue: safeInput,
    operator,
    waitingForOperand: true,
    error: null,
  };
}

/** Evaluates the pending operation when "=" is pressed. */
export function evaluateCalculator(state: CalculatorState): CalculatorState {
  if (state.error) return createCalculatorState();
  if (state.operator === null || state.previousValue === null) return state;

  const result = compute(state.previousValue, Number(state.currentValue), state.operator);
  if (result === null) return divisionByZeroState();

  return {
    currentValue: formatCalculatorNumber(result),
    previousValue: null,
    operator: null,
    waitingForOperand: true,
    error: null,
  };
}

export function backspaceCalculator(state: CalculatorState): CalculatorState {
  if (state.error) return createCalculatorState();
  if (state.waitingForOperand) return state;

  const next = state.currentValue.slice(0, -1);
  return {
    ...state,
    currentValue: next === '' || next === '-' ? '0' : next,
  };
}

export const clearCalculator = createCalculatorState;
