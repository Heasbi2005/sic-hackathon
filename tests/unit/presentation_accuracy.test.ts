/**
 * tests/unit/presentation_accuracy.test.ts
 *
 * The deck in `docs/presentation/inventory-intelligence.html` tells management
 * what the agent does and quotes specific thresholds, formulas and one worked
 * example. A presentation that drifts from the code is worse than no
 * presentation: it is a false statement made to the people who fund the work.
 *
 * So the numbers on the slides are asserted against the engine itself, not
 * against a second copy of the same constants:
 *
 *  - every configuration default printed on the slide matches SYSTEM_CONFIG;
 *  - the engine-1.4.0 / rules stamp matches the shipped versions;
 *  - the worked example (margin floor, max discount, excess quantity) is
 *    recomputed with the real functions and must equal what the slide says.
 *
 * If someone changes the margin floor, the deck fails and must be updated with
 * it. That is the point.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SYSTEM_CONFIG, RULESET_VERSION, ALGORITHM_VERSION } from '../../src/intelligence/config';
import { maxDiscountPct, minimumPriceCents } from '../../src/intelligence/decimal';

const DECK_PATH = resolve(process.cwd(), 'docs/presentation/inventory-intelligence.html');
const html = readFileSync(DECK_PATH, 'utf8');

/** Slide text with tags stripped, so assertions read like the slide does. */
const text = html
  .replace(/<script[\s\S]*?<\/script>/g, ' ')
  .replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ');

describe('presentation covers what the audience asked for', () => {
  test('it is a deck, not a page', () => {
    const slides = html.match(/class="slide(\s|")/g) || [];
    assert.equal(slides.length, 12, 'the agreed length was ~12 slides');
  });

  test('it explains the what, the theory, and how decisions are made', () => {
    assert.match(text, /What the agent does/);
    assert.match(text, /Theory/);
    assert.match(text, /Decision making/);
    // And it shows the arithmetic, which is the actual request.
    assert.match(text, /Worked example/);
    assert.match(text, /Calculation trace|formula/i);
  });
});

describe('every threshold printed on a slide matches the engine', () => {
  const quoted: Array<[string, number, string]> = [
    ['Observation window', SYSTEM_CONFIG.demand.observationDays, '30 days'],
    ['Lead time (L)', SYSTEM_CONFIG.replenishment.leadTimeDays, '7 days'],
    ['Target cover', SYSTEM_CONFIG.inventory.targetCoverDays, '30 days'],
    ['Expiry warning', SYSTEM_CONFIG.expiry.warningDays, '30 days'],
    ['Expiry critical', SYSTEM_CONFIG.expiry.criticalDays, '7 days'],
  ];

  for (const [label, actual, printed] of quoted) {
    test(`${label} is printed as the value the code uses`, () => {
      assert.equal(printed, `${actual} days`, 'the test table itself drifted from the engine');
      // The slide cell must contain the same number next to the same label.
      const row = new RegExp(`${label.replace(/[()]/g, '\\$&')}[\\s\\S]{0,80}?${actual} days`);
      assert.match(text, row, `the deck does not print "${label} = ${actual} days"`);
    });
  }

  test('service level is printed as the configured 95%', () => {
    const pct = Math.round(SYSTEM_CONFIG.replenishment.cycleServiceLevel * 100);
    assert.equal(pct, 95);
    assert.match(text, /Service level \(α\) 95%/);
  });

  test('holding cost and margin floor match the configuration', () => {
    assert.equal(SYSTEM_CONFIG.inventory.holdingCostPctPerYear, 0.2);
    assert.match(text, /Holding cost 20% \/ year/);

    assert.equal(SYSTEM_CONFIG.margin.minimumGrossMarginPct, 10);
    assert.match(text, /Minimum margin floor 10%/);
  });

  test('the policy maximum discount matches the configuration', () => {
    assert.equal(SYSTEM_CONFIG.margin.maxDiscountPct, 25);
    assert.match(text, /25%/, 'the policy discount cap is quoted in the trace example');
  });

  test('the engine and ruleset stamps match the shipped versions', () => {
    assert.match(text, new RegExp(ALGORITHM_VERSION.replace(/\./g, '\\.')));
    assert.match(text, new RegExp(RULESET_VERSION.replace(/[.\\-]/g, m => `\\${m}`)));
  });
});

describe('the worked example is a real, recomputable record', () => {
  // The figures as stored in the plan record the slide was built from.
  const costCents = 625;
  const priceCents = 800;
  const marginPct = SYSTEM_CONFIG.margin.minimumGrossMarginPct;
  const onHand = 174;
  const dailyRate = 1.4;
  const reorderLevel = 48;
  const excessUnits = 126;

  test('the margin floor on the slide is the function output', () => {
    const floor = minimumPriceCents(costCents, marginPct);
    assert.equal(floor, 695, 'floor changed — the slide says 6.95');
    assert.match(text, /6\.95/);
  });

  test('the max discount on the slide is the function output', () => {
    const discount = maxDiscountPct(priceCents, 695);
    assert.equal(discount, 13.12, 'discount changed — the slide says 13.12%');
    assert.match(text, /13\.12%/);
  });

  test('the excess quantity reconciles with the cover formula on the slide', () => {
    const maxStock = Math.max(reorderLevel, dailyRate * SYSTEM_CONFIG.inventory.targetCoverDays);
    assert.equal(maxStock, 48, 'max stock should be max(reorderLevel, daily * targetCover)');
    assert.equal(onHand - maxStock, excessUnits);
    assert.match(text, /174 − 48/);
    assert.match(text, /126 units/);
  });

  test('days of cover is printed to one decimal place, as computed', () => {
    assert.equal((onHand / dailyRate).toFixed(1), '124.3');
    assert.match(text, /124\.3/);
  });
});

describe('the deck is honest about what it cannot claim', () => {
  test('it names the unknown-elasticity assumption instead of promising recovery', () => {
    assert.match(text, /conditional_unknown_demand/);
    assert.match(text, /conditional/);
  });

  test('it does not claim a measured profit improvement', () => {
    assert.match(text, /cannot[^.]*claim[^.]*measured lift in profit/i);
  });

  test('it states that the weighted priority score does not decide', () => {
    assert.match(text, /does not rank actions|does not\b[\s\S]{0,40}decide/i);
  });
});
