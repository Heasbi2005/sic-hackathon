/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcileQuickSellQuantity,
  calculateStepperRowQuantity,
  calculateTotalPieces,
} from '../../src/utils/quickSellQuantity';

describe('Strict Stepper State Isolation & QA Acceptance Checklist', () => {
  describe('Pure calculateTotalPieces', () => {
    test('computes total pieces dynamically: (N_cartons * U_pack) + N_pieces', () => {
      // 2 cartons of 12 + 5 loose pieces = 29 pieces
      assert.equal(calculateTotalPieces(2, 5, 12), 29);
      // 0 cartons + 15 pieces = 15
      assert.equal(calculateTotalPieces(0, 15, 10), 15);
      // handles undefined, null, or backspace empty strings gracefully
      assert.equal(calculateTotalPieces('', '', 12), 0);
    });
  });

  describe('Strict Stepper calculateStepperRowQuantity', () => {
    const baseRow = {
      id: 'row-1',
      cartonsCount: 2,
      piecesCount: 5,
      loosePiecesCount: 5,
      piecesPerCarton: 12,
      totalPieces: 29,
    };

    test('QA 1: Clicking + on pieces increases pieces ONLY and does NOT affect cartons', () => {
      const updated = calculateStepperRowQuantity(baseRow, 'pieces', 'increment');
      assert.equal(updated.piecesCount, 6);
      assert.equal(updated.loosePiecesCount, 6);
      assert.equal(updated.cartonsCount, 2); // cartonsCount strictly isolated
      assert.equal(updated.totalPieces, 30); // (2 * 12) + 6 = 30
    });

    test('QA 2: Clicking - on pieces decreases pieces ONLY and does NOT affect cartons', () => {
      const updated = calculateStepperRowQuantity(baseRow, 'pieces', 'decrement');
      assert.equal(updated.piecesCount, 4);
      assert.equal(updated.cartonsCount, 2);
      assert.equal(updated.totalPieces, 28);
    });

    test('QA 3: Clicking + on cartons increases cartons ONLY and does NOT affect pieces', () => {
      const updated = calculateStepperRowQuantity(baseRow, 'cartons', 'increment');
      assert.equal(updated.cartonsCount, 3);
      assert.equal(updated.piecesCount, 5); // piecesCount strictly isolated
      assert.equal(updated.totalPieces, 41); // (3 * 12) + 5 = 41
    });

    test('QA 4: Clicking - on cartons decreases cartons ONLY and does NOT affect pieces', () => {
      const updated = calculateStepperRowQuantity(baseRow, 'cartons', 'decrement');
      assert.equal(updated.cartonsCount, 1);
      assert.equal(updated.piecesCount, 5);
      assert.equal(updated.totalPieces, 17);
    });

    test('QA 5: Manual typing in pieces does not overwrite or replace cartons count (even when exceeding pack size)', () => {
      const updated = calculateStepperRowQuantity(baseRow, 'pieces', '25');
      assert.equal(updated.piecesCount, 25);
      assert.equal(updated.cartonsCount, 2); // cartonsCount strictly kept at 2, no auto-collapse
      assert.equal(updated.totalPieces, 49); // (2 * 12) + 25 = 49
    });

    test('QA 6: Manual typing in cartons does not overwrite or replace pieces count', () => {
      const updated = calculateStepperRowQuantity(baseRow, 'cartons', '10');
      assert.equal(updated.cartonsCount, 10);
      assert.equal(updated.piecesCount, 5); // piecesCount strictly kept at 5
      assert.equal(updated.totalPieces, 125); // (10 * 12) + 5 = 125
    });

    test('Safety Guard: Stepper values can never be negative (N >= 0)', () => {
      const zeroRow = { ...baseRow, cartonsCount: 0, piecesCount: 0, loosePiecesCount: 0 };
      const decrementedCartons = calculateStepperRowQuantity(zeroRow, 'cartons', 'decrement');
      assert.equal(decrementedCartons.cartonsCount, 0);

      const decrementedPieces = calculateStepperRowQuantity(zeroRow, 'pieces', 'decrement');
      assert.equal(decrementedPieces.piecesCount, 0);

      const negativeInput = calculateStepperRowQuantity(baseRow, 'pieces', '-10');
      assert.equal(negativeInput.piecesCount, 0);
    });

    test('Safety Guard: Backspace / empty string clears field back to 0 without NaN or breaking UI', () => {
      const clearedPieces = calculateStepperRowQuantity(baseRow, 'pieces', '');
      assert.equal(clearedPieces.piecesCount, 0);
      assert.equal(clearedPieces.cartonsCount, 2);
      assert.equal(clearedPieces.totalPieces, 24);
      assert.ok(!isNaN(clearedPieces.totalPieces));

      const clearedCartons = calculateStepperRowQuantity(baseRow, 'cartons', '');
      assert.equal(clearedCartons.cartonsCount, 0);
      assert.equal(clearedCartons.piecesCount, 5);
      assert.equal(clearedCartons.totalPieces, 5);
      assert.ok(!isNaN(clearedCartons.totalPieces));
    });
  });

  describe('reconcileQuickSellQuantity isolation', () => {
    test('keeps a piece-only product in the pieces control', () => {
      const current = {
        piecesPerCarton: 1,
        cartonsCount: 0,
        piecesCount: 1,
        loosePiecesCount: 1,
        totalPieces: 1,
      };

      const result = reconcileQuickSellQuantity(current, { loosePiecesCount: 2 });

      assert.deepEqual(result, {
        piecesPerCarton: 1,
        cartonsCount: 0,
        piecesCount: 2,
        loosePiecesCount: 2,
        totalPieces: 2,
      });
    });

    test('keeps barcode total updates in pieces for a piece-only product', () => {
      const result = reconcileQuickSellQuantity(
        {
          piecesPerCarton: 1,
          cartonsCount: 0,
          piecesCount: 1,
          loosePiecesCount: 1,
          totalPieces: 1,
        },
        { totalPieces: 2 }
      );

      assert.deepEqual(result, {
        piecesPerCarton: 1,
        cartonsCount: 0,
        piecesCount: 2,
        loosePiecesCount: 2,
        totalPieces: 2,
      });
    });

    test('strict isolation: increasing pieces does NOT alter cartonsCount even if it exceeds pack size', () => {
      const current = {
        piecesPerCarton: 12,
        cartonsCount: 2,
        piecesCount: 11,
        loosePiecesCount: 11,
        totalPieces: 35,
      };

      const result = reconcileQuickSellQuantity(current, { loosePiecesCount: 12 });

      assert.deepEqual(result, {
        piecesPerCarton: 12,
        cartonsCount: 2, // strictly isolated
        piecesCount: 12,
        loosePiecesCount: 12,
        totalPieces: 36, // (2 * 12) + 12 = 36
      });
    });

    test('strict isolation: increasing cartons does NOT alter piecesCount', () => {
      const current = {
        piecesPerCarton: 12,
        cartonsCount: 2,
        piecesCount: 5,
        loosePiecesCount: 5,
        totalPieces: 29,
      };

      const result = reconcileQuickSellQuantity(current, { cartonsCount: 3 });

      assert.deepEqual(result, {
        piecesPerCarton: 12,
        cartonsCount: 3,
        piecesCount: 5,
        loosePiecesCount: 5,
        totalPieces: 41, // (3 * 12) + 5 = 41
      });
    });
  });
});
