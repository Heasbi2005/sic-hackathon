/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CalculatorOperator,
  CalculatorState,
  DIVISION_BY_ZERO_ERROR,
  backspaceCalculator,
  chooseOperator,
  clearCalculator,
  createCalculatorState,
  evaluateCalculator,
  formatCalculatorNumber,
  inputDecimal,
  inputDigit,
} from '../../src/utils/calculator';

/** Types a sequence of keys, e.g. "12.5+3=", on the calculator state machine. */
function press(keys: string, initial: CalculatorState = createCalculatorState()): CalculatorState {
  return [...keys].reduce((state, key) => {
    if (/^[0-9]$/.test(key)) return inputDigit(state, key);
    if (key === '.' || key === ',') return inputDecimal(state);
    if (key === '+') return chooseOperator(state, '+');
    if (key === '-') return chooseOperator(state, '-');
    if (key === '*') return chooseOperator(state, '×');
    if (key === '/') return chooseOperator(state, '÷');
    if (key === '=') return evaluateCalculator(state);
    if (key === '<') return backspaceCalculator(state);
    if (key === 'C') return clearCalculator();
    throw new Error(`Unsupported key in test: ${key}`);
  }, initial);
}

describe('General-purpose quick calculator', () => {
  test('enters digits and decimals without duplicate separators', () => {
    assert.equal(press('123').currentValue, '123');
    assert.equal(press('0').currentValue, '0');
    assert.equal(press('12.5').currentValue, '12.5');
    assert.equal(press('.').currentValue, '0.');
    assert.equal(press('1..2').currentValue, '1.2');
  });

  test('caps manual input at 15 digits', () => {
    const state = press('12345678901234567890');
    assert.equal(state.currentValue, '123456789012345');
  });

  test('adds, subtracts, multiplies and divides', () => {
    assert.equal(press('2+3=').currentValue, '5');
    assert.equal(press('9-4=').currentValue, '5');
    assert.equal(press('6*7=').currentValue, '42');
    assert.equal(press('8/2=').currentValue, '4');
  });

  test('chains operations left-to-right without pressing equals', () => {
    const state = press('2+3*4=');
    assert.equal(state.currentValue, '20');
    assert.equal(state.previousValue, null);
    assert.equal(state.operator, null);
  });

  test('repeated operators only replace the pending operator', () => {
    const state = press('8+*2=');
    assert.equal(state.currentValue, '16');
  });

  test('avoids floating point noise', () => {
    assert.equal(press('0.1+0.2=').currentValue, '0.3');
    assert.equal(press('0.1*3=').currentValue, '0.3');
    assert.equal(formatCalculatorNumber(1.005), '1.005');
  });

  test('handles decimal operands and negative results', () => {
    assert.equal(press('2.5*4=').currentValue, '10');
    assert.equal(press('5-8=').currentValue, '-3');
  });

  test('reports division by zero and recovers on the next digit', () => {
    const errored = press('5/0=');
    assert.equal(errored.error, DIVISION_BY_ZERO_ERROR);
    assert.equal(errored.operator, null);
    assert.equal(errored.previousValue, null);

    const recovered = inputDigit(errored, '7');
    assert.equal(recovered.error, null);
    assert.equal(recovered.currentValue, '7');
  });

  test('division by zero during a chained operator also errors safely', () => {
    const state = press('5/0+');
    assert.equal(state.error, DIVISION_BY_ZERO_ERROR);
  });

  test('equals without a pending operator keeps the display unchanged', () => {
    const state = press('42=');
    assert.equal(state.currentValue, '42');
    assert.equal(state.error, null);
  });

  test('backspace removes the last digit and never goes blank', () => {
    assert.equal(press('123<').currentValue, '12');
    assert.equal(press('1<<').currentValue, '0');
    assert.equal(press('12.5<').currentValue, '12.');
  });

  test('AC resets the whole calculation', () => {
    const cleared = press('7+8=C');
    assert.deepEqual(cleared, createCalculatorState());
  });

  test('operator typed before a digit is not treated as a chain', () => {
    const waiting = press('+');
    assert.equal(waiting.currentValue, '0');
    assert.equal(waiting.operator, '+');
    assert.equal(waiting.previousValue, 0);

    assert.equal(press('+5=').currentValue, '5');
  });

  test('all operators are covered by the evaluator', () => {
    const operators: CalculatorOperator[] = ['+', '-', '×', '÷'];
    const keys: Record<CalculatorOperator, string> = { '+': '+', '-': '-', '×': '*', '÷': '/' };
    const expected = { '+': '12', '-': '4', '×': '32', '÷': '2' };
    for (const operator of operators) {
      assert.equal(press(`8${keys[operator]}4=`).currentValue, expected[operator]);
    }
  });
});
