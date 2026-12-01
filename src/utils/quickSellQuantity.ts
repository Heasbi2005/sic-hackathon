/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface QuickSellQuantity {
  piecesPerCarton: number;
  cartonsCount: number;
  piecesCount?: number;
  loosePiecesCount: number;
  totalPieces: number;
}

export type StepperField = 'cartons' | 'pieces';
export type StepperOperation = 'increment' | 'decrement' | number | string;

export const toNonNegativeInteger = (value: number | string | undefined | null): number => {
  if (value === '' || value === null || value === undefined) return 0;
  const parsed = parseInt(String(value), 10);
  return isNaN(parsed) || parsed < 0 ? 0 : parsed;
};

/**
 * Calculates total pieces strictly derived from isolated cartons and pieces counters:
 * Q_total_pieces = (N_cartons * U_pack) + N_pieces
 */
export function calculateTotalPieces(
  cartonsCount: number | string | undefined | null,
  piecesCount: number | string | undefined | null,
  piecesPerCarton: number | string | undefined | null
): number {
  const cartons = toNonNegativeInteger(cartonsCount);
  const pieces = toNonNegativeInteger(piecesCount);
  const pack = Math.max(1, toNonNegativeInteger(piecesPerCarton) || 1);
  return (cartons * pack) + pieces;
}

/**
 * Strict Stepper Quantity Updater (Pure Function)
 *
 * Guarantees total state isolation:
 * 1. Incrementing/decrementing 'pieces' ONLY updates piecesCount/loosePiecesCount (never touches cartonsCount).
 * 2. Incrementing/decrementing 'cartons' ONLY updates cartonsCount (never touches piecesCount).
 * 3. Safety guards: N >= 0 at all times.
 * 4. Backspace/empty value returns 0 instead of NaN or broken UI state.
 * 5. Derived total pieces is computed dynamically on the fly: (N_cartons * U_pack) + N_pieces.
 */
export function calculateStepperRowQuantity<T extends {
  cartonsCount: number;
  piecesCount?: number;
  loosePiecesCount?: number;
  piecesPerCarton: number;
  totalPieces?: number;
}>(
  row: T,
  fieldName: StepperField,
  operation: StepperOperation
): T {
  const currentCartons = toNonNegativeInteger(row.cartonsCount);
  const currentPieces = toNonNegativeInteger(row.piecesCount ?? row.loosePiecesCount);
  const pack = Math.max(1, toNonNegativeInteger(row.piecesPerCarton) || 1);

  let newCartons = currentCartons;
  let newPieces = currentPieces;

  if (fieldName === 'cartons') {
    if (operation === 'increment') {
      newCartons = currentCartons + 1;
    } else if (operation === 'decrement') {
      newCartons = Math.max(0, currentCartons - 1);
    } else {
      newCartons = toNonNegativeInteger(operation);
    }
  } else if (fieldName === 'pieces') {
    if (operation === 'increment') {
      newPieces = currentPieces + 1;
    } else if (operation === 'decrement') {
      newPieces = Math.max(0, currentPieces - 1);
    } else {
      newPieces = toNonNegativeInteger(operation);
    }
  }

  // Pure derived state: Q_total_pieces = (N_cartons * U_pack) + N_pieces
  const totalPieces = (newCartons * pack) + newPieces;

  return {
    ...row,
    cartonsCount: newCartons,
    piecesCount: newPieces,
    loosePiecesCount: newPieces,
    totalPieces,
  };
}

/**
 * Reconciles quick-sell quantity controls while strictly preserving state isolation.
 * Neither counter ever mutates or spills into the other during individual updates.
 */
export function reconcileQuickSellQuantity(
  current: QuickSellQuantity,
  updates: Partial<QuickSellQuantity>
): QuickSellQuantity {
  const piecesPerCarton = Math.max(
    1,
    toNonNegativeInteger(updates.piecesPerCarton ?? current.piecesPerCarton) || 1
  );

  let cartonsCount = toNonNegativeInteger(updates.cartonsCount ?? current.cartonsCount);
  let loosePiecesCount = toNonNegativeInteger(
    updates.piecesCount ?? updates.loosePiecesCount ?? current.piecesCount ?? current.loosePiecesCount
  );

  // If totalPieces is exclusively specified (e.g., initial scanner setting a piece total)
  if (
    'totalPieces' in updates &&
    updates.totalPieces !== undefined &&
    !('cartonsCount' in updates) &&
    !('loosePiecesCount' in updates) &&
    !('piecesCount' in updates)
  ) {
    const totalPieces = toNonNegativeInteger(updates.totalPieces);
    if (piecesPerCarton === 1) {
      return {
        piecesPerCarton,
        cartonsCount: 0,
        piecesCount: totalPieces,
        loosePiecesCount: totalPieces,
        totalPieces,
      };
    }

    return {
      piecesPerCarton,
      cartonsCount: Math.floor(totalPieces / piecesPerCarton),
      piecesCount: totalPieces % piecesPerCarton,
      loosePiecesCount: totalPieces % piecesPerCarton,
      totalPieces,
    };
  }

  // Strict state isolation:
  const totalPieces = (cartonsCount * piecesPerCarton) + loosePiecesCount;

  return {
    piecesPerCarton,
    cartonsCount,
    piecesCount: loosePiecesCount,
    loosePiecesCount,
    totalPieces,
  };
}
