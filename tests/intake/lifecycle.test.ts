/**
 * The status machine.
 *
 * Pinned properties:
 *  - a document can never skip from `needs_review` straight to `posted`,
 *  - `posted` and `rejected` are terminal,
 *  - `needs_review -> drafted` is allowed (a document whose remaining issues are
 *    all warnings is draftable), and the draft endpoint re-validates anyway.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { canTransition } from '../../server/intake/http';
import type { IntakeStatus } from '../../src/intake/types';

const ALL: IntakeStatus[] = [
  'uploaded', 'queued', 'processing', 'needs_review', 'reviewed', 'drafted', 'posted', 'rejected', 'failed',
];

describe('intake status machine', () => {
  test('posted is terminal', () => {
    for (const to of ALL) assert.equal(canTransition('posted', to), false, `posted -> ${to}`);
  });

  test('rejected is terminal', () => {
    for (const to of ALL) assert.equal(canTransition('rejected', to), false, `rejected -> ${to}`);
  });

  test('a reviewed document cannot jump to posted without a draft', () => {
    assert.equal(canTransition('needs_review', 'posted'), false);
    assert.equal(canTransition('reviewed', 'posted'), false);
    assert.equal(canTransition('drafted', 'posted'), true);
  });

  test('review can move forward and back', () => {
    assert.equal(canTransition('needs_review', 'reviewed'), true);
    assert.equal(canTransition('reviewed', 'needs_review'), true);
    assert.equal(canTransition('needs_review', 'drafted'), true);
  });

  test('processing only completes into needs_review or fails', () => {
    assert.equal(canTransition('processing', 'needs_review'), true);
    assert.equal(canTransition('processing', 'failed'), true);
    assert.equal(canTransition('processing', 'drafted'), false);
  });

  test('a failed document can be retried', () => {
    assert.equal(canTransition('failed', 'queued'), true);
    assert.equal(canTransition('failed', 'rejected'), true);
    assert.equal(canTransition('failed', 'drafted'), false);
  });

  test('a posted document can never be edited back', () => {
    assert.equal(canTransition('posted', 'drafted'), false);
    assert.equal(canTransition('posted', 'needs_review'), false);
  });
});
