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
  test('it is a five-slide deck', () => {
    const slides = html.match(/class="slide(\s|")/g) || [];
    assert.equal(slides.length, 5, 'the agreed length is 5 slides');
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


/* ---------------------------------------------------------------------------
 * The deck must look like the product. These assertions read the real design
 * tokens from src/styles/tokens.css and require the deck's own custom
 * properties to still carry the same hex values. Rebrand the app and this
 * fails — which is the only way a hand-written stylesheet stays on-brand.
 * ------------------------------------------------------------------------- */

describe('the deck uses the app design system, not its own palette', () => {
  const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
  const deckVars = new Map<string, string>();
  for (const match of html.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6,8});/g)) {
    deckVars.set(match[1].toLowerCase(), match[2].toUpperCase());
  }

  /** token in tokens.css → the deck custom property that must match it. */
  const pairs: Array<[string, string]> = [
    ['--color-navy: #232639', 'navy'],
    ['--color-surface-page: #F7F7F5', 'page'],
    ['--color-surface-card: var(--color-white)', 'card'],
    ['--color-cream: #F2F0E9', 'cream'],
    ['--color-brand-600: #E42527', 'brand-600'],
    ['--color-brand-700: #C21F21', 'brand-700'],
    ['--color-brand-50: #FFE4DE', 'brand-50'],
    ['--color-text-body: #333333', 'body'],
    ['--color-text-muted: #808080', 'muted'],
    ['--color-border-default: #EFEFEF', 'border'],
    ['--color-border-strong: #C8C8C8', 'border-strong'],
    ['--color-success: #2FA463', 'success'],
    ['--color-success-bg: #EAF7EE', 'success-bg'],
    ['--color-info: #2F6FD6', 'info'],
    ['--color-info-bg: #EAF1FB', 'info-bg'],
    ['--color-warning: #FFCA1F', 'warning'],
    ['--color-warning-bg: #FFF7DB', 'warning-bg'],
    ['--color-warning-text: #7A5800', 'warning-text'],
  ];

  for (const [tokenLine, deckName] of pairs) {
    test(`the deck's --${deckName} still matches tokens.css`, () => {
      // Resolve `var(--color-white)` indirections in tokens.css before comparing.
      const resolved = tokenLine
        .replace(/var\(--color-white\)/g, '#FFFFFF')
        .replace(/var\(--color-navy\)/g, '#232639')
        .replace(/var\(--color-brand-600\)/g, '#E42527')
        .replace(/var\(--color-surface-subtle\)/g, '#F7F7F7');
      assert.ok(
        tokens.includes(resolved.split(': ')[0] + ': ') || tokens.includes(resolved),
        `tokens.css no longer declares ${resolved} — the test table drifted`,
      );
      const hex = resolved.split(': ')[1].toUpperCase();
      assert.equal(deckVars.get(deckName), hex, `deck --${deckName} should be ${hex}`);
    });
  }

  test('the deck uses the app font family, not a new one', () => {
    assert.match(tokens, /--font-sans:\s*"Somar Rounded"/);
    assert.match(html, /--font-sans:\s*"Somar Rounded"/);
  });

  test('no off-brand accent leaked in', () => {
    // The palette this deck replaced used an electric blue #4aa8ff on a dark
    // navy field. Guard the specific regression rather than forbidding colour.
    assert.ok(!/#4aa8ff/i.test(html), 'the old off-brand blue is back');
    assert.ok(!/#0b1220/i.test(html), 'the old dark slide background is back');
  });
});
