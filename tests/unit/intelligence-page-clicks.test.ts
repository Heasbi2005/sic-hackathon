/**
 * tests/unit/intelligence-page-clicks.test.ts
 *
 * The plan screen's buttons were reported as "not working", and the empty state
 * hides *why*: it shows a create button and nothing else. Reading the code
 * cannot prove what happens on a click, so this test renders the real page in a
 * DOM with a fake backend and presses the buttons.
 *
 * What it pins:
 *  - the button is disabled only when it should be, and says so;
 *  - a click really issues POST /api/intelligence/plans;
 *  - a server refusal is shown to the user, not swallowed;
 *  - "no plan yet" and "plan with zero recommendations" are different screens —
 *    with zero actions the page used to show an inviting "create a plan" button
 *    while a plan (with no actions) was already there.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { JSDOM } from 'jsdom';

(globalThis as any).React = React;

type FetchCall = { url: string; method: string; body: unknown };

function installDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/intelligence',
    pretendToBeVisual: true,
  });
  const g = globalThis as any;
  g.window = dom.window;
  g.document = dom.window.document;
  // Node 20+ defines globalThis.navigator as a getter-only property.
  Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  g.HTMLElement = dom.window.HTMLElement;
  g.Element = dom.window.Element;
  g.Node = dom.window.Node;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0);
  g.cancelAnimationFrame = (id: number) => clearTimeout(id);
  g.sessionStorage = dom.window.sessionStorage;
  g.localStorage = dom.window.localStorage;
  if (!g.crypto) g.crypto = dom.window.crypto;
  // jsdom implements neither; the page's auto-scroll is display-only.
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  dom.window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
  if (!(dom.window as any).ResizeObserver) {
    (dom.window as any).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    g.ResizeObserver = (dom.window as any).ResizeObserver;
  }
  return dom;
}

/** Replaces fetch and records every call; `plan` decides each response. */
function stubBackend(handler: (url: string, method: string) => { status: number; body: unknown }) {
  const calls: FetchCall[] = [];
  (globalThis as any).fetch = async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    calls.push({ url, method, body: init?.body });
    const { status, body } = handler(url, method);
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => body,
      text: async () => JSON.stringify(body),
    } as unknown as Response;
  };
  return calls;
}

const PLAN_EMPTY = {
  id: 'plan-empty',
  summary: {
    productsAnalyzed: 42,
    productsRequiringAttention: 0,
    criticalIssues: 0,
    actionsProposed: 0,
    actionsByCondition: {},
    totalInventoryValueAtRiskCents: 0,
    money: { tallies: [], unavailable: [], incomplete: false },
    totalNetBenefitCents: 0,
    dataQualityWarnings: 1,
    expiredBatchCount: 0,
    batchesAnalyzed: 17,
  },
  dataQuality: [
    { code: 'NO_SALES_HISTORY', message: 'الصنف «شيبسي» بلا حركة بيع في فترة الرصد', severity: 'blocking' },
  ],
  stages: [],
  tenantId: 't1',
  analysisDate: '2026-12-08',
  status: 'active',
  planHash: 'a'.repeat(64),
  snapshotHash: 'b'.repeat(64),
  rulesetVersion: 'rules-2026-12-05.1',
  algorithmVersion: 'engine-1.0.0',
  configurationVersion: 'cfg-1',
  actions: [],
  config: {},
};

let dom: JSDOM;
let render: typeof import('react-dom/client').createRoot;
let act: typeof import('react').act;

before(async () => {
  // Must run before react-dom is imported: it captures document/window at load.
  dom = installDom();
  const ReactDom = await import('react-dom/client');
  render = ReactDom.createRoot as any;
  act = React.act as any;
});

after(() => {
  delete (globalThis as any).fetch;
});

/**
 * Renders the page inside the REAL provider stack. The session comes from the
 * fake backend's /api/auth/me, exactly as it does in the browser — no module
 * patching, so what is tested is the code that ships.
 */
async function renderPage(role: string) {
  const { LocaleProvider } = await import('../../src/context/LocaleContext');
  const { ToastProvider } = await import('../../src/context/ToastContext');
  const { RouterProvider } = await import('../../src/router/Router');
  const { AuthProvider } = await import('../../src/context/AuthContext');
  const { IntelligencePage } = await import('../../src/pages/IntelligencePage');

  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = (render as any)(container);
  const tree = React.createElement(
    LocaleProvider as any,
    null,
    React.createElement(
      ToastProvider as any,
      null,
      React.createElement(
        RouterProvider as any,
        null,
        React.createElement(
          AuthProvider as any,
          null,
          React.createElement(IntelligencePage as any),
        ),
      ),
    ),
  );
  await act(async () => {
    root.render(tree);
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
    },
  };
}

/** Awaits pending microtasks/timers so state updates land. */
async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
  }
}

function buttonsWithText(container: HTMLElement, text: string): HTMLButtonElement[] {
  return Array.from(container.querySelectorAll('button')).filter(button =>
    (button.textContent || '').replace(/\s+/g, ' ').includes(text),
  ) as HTMLButtonElement[];
}

/** What /api/auth/me returns for a signed-in user of the given role. */
const sessionFor = (role: string) => ({
  authenticated: true,
  needsOnboarding: false,
  user: {
    id: 'u1',
    email: 'owner@store.test',
    fullName: 'مدير المتجر',
    tenantId: 't1',
    tenantRole: role,
    role,
  },
});

describe('plan screen: no plan yet', () => {
  test('shows a working create button that calls the API, and reports a refusal to the user', async () => {
    const calls = stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [] } };
      }
      if (url.endsWith('/api/intelligence/plans') && method === 'POST') {
        return { status: 403, body: { success: false, error: 'غير مصرح بإنشاء خطة.' } };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle();

    // Empty state is on screen, with the reason it is empty.
    assert.match(page.container.textContent || '', /لا توجد خطة بعد/);

    const [create] = buttonsWithText(page.container, 'إنشاء خطة جديدة');
    assert.ok(create, 'the create-plan button is missing from the empty state');
    assert.equal(create.disabled, false, 'an admin must be able to create a plan');
    assert.equal(create.getAttribute('aria-disabled'), null);

    await act(async () => {
      create.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    await settle();

    const posts = calls.filter(call => call.method === 'POST' && call.url.endsWith('/api/intelligence/plans'));
    assert.equal(posts.length, 1, 'clicking the button did not issue exactly one POST');

    // The refusal must be visible, not silent. This is the reported symptom:
    // "the button does not work" is what a swallowed error looks like.
    const text = page.container.textContent || '';
    assert.match(text, /غير مصرح بإنشاء خطة/, `the server refusal was not shown: "${text.slice(0, 300)}"`);

    await page.cleanup();
  });

  test('a viewer sees the button disabled, so the click cannot be mistaken for a bug', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('viewer') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [] } };
      }
      return { status: 403, body: { success: false, error: 'forbidden' } };
    });

    const page = await renderPage('viewer');
    await settle();

    const [create] = buttonsWithText(page.container, 'إنشاء خطة جديدة');
    assert.ok(create, 'the button should still be visible for a viewer');
    assert.equal(create.disabled, true, 'a viewer must not be able to click a write action');
    await page.cleanup();
  });
});

describe('plan screen: a plan that produced no recommendations', () => {
  test('does not invite the user to create another plan', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-empty', analysisDate: '2026-12-08', status: 'active' }] } };
      }
      if (url.includes('/api/intelligence/plans/')) {
        return { status: 200, body: { success: true, plan: PLAN_EMPTY } };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle();

    const text = page.container.textContent || '';
    // A plan exists, so the page must not claim there is none.
    assert.ok(!/لا توجد خطة بعد/.test(text), 'a plan exists but the empty-plan screen was shown');
    // It must NOT report a filter problem when nothing is filtered.
    assert.ok(
      !/لا توجد توصيات في هذا التصنيف/.test(text),
      'zero actions was reported as a filter miss, which sends the user looking for a filter',
    );
    // It must say what was analysed and why nothing fired.
    assert.match(text, /تم تحليل المخزون ولم يخرج بتوصية/, `missing the explanation: "${text.slice(0, 400)}"`);
    assert.match(text, /42/, 'the number of products analysed is not shown');
    assert.match(text, /17/, 'the number of batches analysed is not shown');
    // And name the blocking data problem rather than hiding it.
    assert.match(text, /NO_SALES_HISTORY/, 'the blocking data-quality reason was not shown');
    await page.cleanup();
  });
});

describe('plan screen: a refusal is never silent', () => {
  test('a 403 on create shows the server message and keeps the button usable', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [] } };
      }
      if (url.endsWith('/api/intelligence/plans') && method === 'POST') {
        return { status: 403, body: { success: false, error: 'غير مصرح بإنشاء خطة.' } };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle();
    const [create] = buttonsWithText(page.container, 'إنشاء خطة جديدة');

    await act(async () => {
      create.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    await settle();

    assert.match(page.container.textContent || '', /غير مصرح بإنشاء خطة/);
    // The second click must work too: the button must not latch into "starting".
    const [again] = buttonsWithText(page.container, 'إنشاء خطة جديدة');
    assert.ok(again, 'the button disappeared after a failure');
    assert.equal(again.disabled, false, 'the button stayed disabled after a failed attempt, so it looks dead');
    await page.cleanup();
  });

  test('a network failure is reported in words a user can act on', async () => {
    let postAttempts = 0;
    (globalThis as any).fetch = async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      const method = (init?.method || 'GET').toUpperCase();
      if (url.includes('/api/auth/me')) {
        return { ok: true, status: 200, headers: new Headers(), json: async () => sessionFor('admin') } as unknown as Response;
      }
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { ok: true, status: 200, headers: new Headers(), json: async () => ({ success: true, plans: [] }) } as unknown as Response;
      }
      postAttempts += 1;
      throw new TypeError('Failed to fetch');
    };

    const page = await renderPage('admin');
    await settle();
    const [create] = buttonsWithText(page.container, 'إنشاء خطة جديدة');
    await act(async () => {
      create.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    await settle();

    assert.ok(postAttempts > 0, 'no request was attempted');
    assert.match(
      page.container.textContent || '',
      /تعذر الوصول إلى الخادم|تعذر إنشاء الخطة/,
      'a network failure produced no visible message',
    );
    await page.cleanup();
  });
});

describe('plan screen: nothing to analyse is not good news', () => {
  test('an empty catalogue gets a different message than a quiet rule set', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-empty', analysisDate: '2026-12-08', status: 'active' }] } };
      }
      if (url.includes('/api/intelligence/plans/')) {
        return {
          status: 200,
          body: {
            success: true,
            plan: {
              ...PLAN_EMPTY,
              summary: { ...PLAN_EMPTY.summary, productsAnalyzed: 0, batchesAnalyzed: 0, dataQualityWarnings: 0 },
              dataQuality: [],
            },
          },
        };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle();
    const text = page.container.textContent || '';
    assert.match(text, /لا يوجد ما يمكن تحليله/);
    // It must point at the next action, not just state the fact.
    assert.match(text, /استلام بضاعة/, 'no pointer to how to add stock');
    await page.cleanup();
  });
});

describe('plan screen: a regenerated plan says which decisions it kept', () => {
  const PLAN_FRESH = {
    ...PLAN_EMPTY,
    id: 'plan-fresh',
    status: 'partially_reviewed',
    actions: [
      {
        id: 'act-1',
        planId: 'plan-fresh',
        productId: 'PRD-1',
        productName: 'كيك',
        sku: 'SKU-1',
        category: 'مخبوزات',
        batchId: null,
        batchNumber: null,
        condition: 'overstock',
        actionType: 'price_reduction',
        priority: { class: 'high', score: 0.3, rule: 'OVERSTOCK', expiryRisk: 0, shortageImpact: 0, financialExposure: 0.3, operationalUrgency: 0.35 },
        status: 'accepted',
        proposedQuantityMilli: 1000,
        proposedPriceCents: 1800,
        financial: { inventoryValueAtRiskCents: 0, potentialRecoveryCents: 0, netBenefitCents: 0 },
        evidence: [],
        calculationTrace: {},
        assumptions: [],
        dataQuality: { status: 'sufficient', warnings: [] },
        approvalRequired: false,
        executionSupported: true,
        executionNote: '',
        sourceState: { productAvailableMilli: 1000 },
      },
    ],
  };

  test('kept decisions are shown, not silently applied', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-fresh', analysisDate: '2026-12-08', status: 'partially_reviewed' }] } };
      }
      if (url.endsWith('/api/intelligence/plans') && method === 'POST') {
        return {
          status: 201,
          body: { success: true, plan: PLAN_FRESH, carriedDecisions: [{ actionId: 'act-1', status: 'accepted', fromPlanId: 'plan-old' }], notCarriedDecisions: [] },
        };
      }
      if (url.includes('/api/intelligence/plans/')) {
        return { status: 200, body: { success: true, plan: PLAN_FRESH } };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle();

    const [create] = buttonsWithText(page.container, 'إنشاء خطة جديدة');
    assert.ok(create, 'create button missing');
    await act(async () => {
      create.dispatchEvent(new (globalThis as any).window.MouseEvent('click', { bubbles: true }));
    });
    await settle(6);

    const text = page.container.textContent || '';
    // The re-run reused a previous decision; the user must be told, otherwise the
    // plan looks like it made an unexplained decision on its own.
    assert.match(text, /قرارات محفوظة من مراجعاتك السابقة/, `carry panel missing: "${text.slice(0, 400)}"`);
    await page.cleanup();
  });

  test('a decision that could not be kept is explained', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-fresh', analysisDate: '2026-12-08', status: 'partially_reviewed' }] } };
      }
      if (url.includes('/api/intelligence/plans/')) {
        // The explanation is stored ON the plan, so it survives a reload.
        return {
          status: 200,
          body: {
            success: true,
            plan: {
              ...PLAN_FRESH,
              reviewCarry: {
                carried: [],
                notCarried: [{ actionId: 'act-1', previousStatus: 'accepted', fromPlanId: 'plan-old', reason: 'تغيّرت أرقام الإجراء' }],
              },
            },
          },
        };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle();
    const text = page.container.textContent || '';
    assert.match(text, /لم يُنقل/, 'a dropped decision was not reported');
    await page.cleanup();
  });
});

describe('plan screen: a new plan tells you what to do first', () => {
  const planWithWork = {
    ...PLAN_EMPTY,
    id: 'plan-work',
    summary: { ...PLAN_EMPTY.summary, productsAnalyzed: 13, actionsProposed: 2, criticalIssues: 1, dataQualityWarnings: 7 },
    dataQuality: [
      { code: 'missing_price', message: 'Product dscsdc has no selling price.', severity: 'warning', productId: 'PRD-1' },
      { code: 'no_warehouse_dimension', message: 'Stock is recorded per product.', severity: 'warning' },
    ],
    actions: [
      {
        id: 'act-critical',
        planId: 'plan-work',
        productId: 'PRD-9',
        productName: 'شيبسي منتهي',
        sku: 'SKU-9',
        category: 'مقرمشات',
        batchId: 'B1',
        batchNumber: 'B-1',
        condition: 'expired_stock',
        actionType: 'quarantine_disposal',
        priority: { class: 'critical', score: 0.9, rule: 'EXPIRED_STOCK', expiryRisk: 1, shortageImpact: 0, financialExposure: 0.8, operationalUrgency: 1 },
        status: 'proposed',
        proposedQuantityMilli: 1000,
        proposedPriceCents: null,
        financial: { inventoryValueAtRiskCents: 50000, potentialRecoveryCents: 12000, netBenefitCents: 0 },
        evidence: [],
        calculationTrace: {},
        assumptions: [],
        dataQuality: 'validated',
        approvalRequired: false,
        executionSupported: false,
        executionNote: 'لا يوجد مسار تنفيذ آلي',
        sourceState: { productAvailableMilli: 1000, productPriceCents: null, productCostCents: 500, batchRemainingMilli: 1000, batchExpiryDate: '2026-12-01' },
      },
      {
        id: 'act-price',
        planId: 'plan-work',
        productId: 'PRD-1',
        productName: 'هوهوز كيك',
        sku: 'ED-HOH-24',
        category: 'كيك',
        batchId: null,
        batchNumber: null,
        condition: 'overstock',
        actionType: 'price_reduction',
        priority: { class: 'high', score: 0.15, rule: 'OVERSTOCK', expiryRisk: 0, shortageImpact: 0, financialExposure: 0.39, operationalUrgency: 0.35 },
        status: 'proposed',
        proposedQuantityMilli: 126000,
        proposedPriceCents: 695,
        financial: { inventoryValueAtRiskCents: 78750, potentialRecoveryCents: 25984, netBenefitCents: 2617 },
        evidence: [],
        calculationTrace: {},
        assumptions: [],
        dataQuality: 'validated',
        approvalRequired: false,
        executionSupported: true,
        executionNote: '',
        sourceState: { productAvailableMilli: 174000, productPriceCents: 800, productCostCents: 625, batchRemainingMilli: null, batchExpiryDate: null },
      },
    ],
  };

  function stubWork() {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-work', analysisDate: '2026-12-08', status: 'proposed' }] } };
      }
      if (url.includes('/api/intelligence/plans/')) {
        return { status: 200, body: { success: true, plan: planWithWork } };
      }
      return { status: 404, body: {} };
    });
  }

  test('the brief names the first decision and the money split', async () => {
    stubWork();
    const page = await renderPage('admin');
    await settle(4);

    const text = page.container.textContent || '';
    assert.match(text, /ابدأ بهذا/, 'no "start with this" panel');
    // The critical action is the one to start with, not the richer price action.
    assert.match(text, /شيبسي منتهي/, 'the critical action was not named as the first decision');
    // Money is grouped by what it MEASURES. The plan no longer shows a single
    // «المال على الطاولة» figure, because that figure added sales revenue
    // (259.84 for the markdown) to the book value of the disposed stock
    // (120.00) — two kinds of number that cannot be summed.
    assert.ok(!/المال على الطاولة/.test(text), 'the mixed-total money panel is back');
    assert.ok(!/استرداد متوقع/.test(text), '«استرداد متوقع» is back on the plan screen');
    assert.match(text, /الأرقام المالية، كل نوع على حدة/, 'no per-kind money panel');
    // The markdown's figure is labelled as revenue, not as cash recovered.
    assert.match(text, /259\.84/, 'the markdown revenue is missing');
    assert.match(text, /الإيراد المتوقع من الكمية/, 'the markdown figure is not labelled as revenue');
    // The disposal's figure is labelled as book value of the stock.
    // The disposal's old figure was 120.00 — its `potentialRecoveryCents`, i.e.
    // "the stock is worth 120 if sold", which is exactly what a disposal does
    // NOT do. The dictionary reports the book value of the affected stock
    // instead (500.00 at 500c/unit), and says so.
    assert.match(text, /500\.00/, 'the disposal book value is missing');
    assert.match(text, /تكلفة المخزون المتأثر/, 'the disposal figure is not labelled as book value');
    assert.match(text, /بلا مسار تنفيذ آلي/, 'the blocked count is not explained');
    // The blocker is surfaced in words with a fix, not as a bare engine code —
    // NO_SALES_HISTORY is a per-product marker, and bare codes were unreadable.
    assert.match(text, /صنف بدون سعر بيع/, 'the data blocker is not surfaced in plain language');
    await page.cleanup();
  });

  test('"افتح القرار" expands that exact row', async () => {
    stubWork();
    const page = await renderPage('admin');
    await settle(4);

    const open = buttonsWithText(page.container, 'افتح القرار');
    assert.equal(open.length, 1, 'the open-decision button is missing');
    await act(async () => {
      open[0].dispatchEvent(new (globalThis as any).window.MouseEvent('click', { bubbles: true }));
    });
    await settle(3);

    // The row must exist with its stable id, and the detail panel must be open.
    const row = page.container.querySelector('#action-act-critical');
    assert.ok(row, 'the action row lost its stable id, so the brief cannot target it');
    const text = page.container.textContent || '';
    assert.match(text, /طريقة الحساب|لماذا هذه التوصية/, 'clicking did not open the decision detail');
    await page.cleanup();
  });
});

describe('plan screen: warnings say what to fix, not just what is wrong', () => {
  const planWarned = {
    ...PLAN_EMPTY,
    id: 'plan-warned',
    actions: [],
    summary: { ...PLAN_EMPTY.summary, productsAnalyzed: 13, actionsProposed: 0, dataQualityWarnings: 5 },
    dataQuality: [
      { code: 'missing_price', severity: 'warning', productId: 'PRD-dsc', message: 'Product dscsdc has no selling price.' },
      { code: 'missing_cost', severity: 'warning', productId: 'PRD-dsc', message: 'Product dscsdc has no purchase cost.' },
      { code: 'no_price_elasticity', severity: 'info', message: 'No price-elasticity model exists.' },
      { code: 'no_warehouse_dimension', severity: 'warning', message: 'Stock is recorded per product.' },
      { code: 'no_reservations', severity: 'info', message: 'No reserved stock fields.' },
    ],
  };

  test('the count is the fixable problems, and the design notes are folded away', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-warned', analysisDate: '2026-12-08', status: 'proposed' }] } };
      }
      if (url.includes('/api/intelligence/plans/')) {
        return { status: 200, body: { success: true, plan: planWarned } };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle(4);
    const text = page.container.textContent || '';

    // Two fixable data problems, said in words instead of codes.
    assert.match(text, /صنف بدون سعر بيع/, 'the missing-price warning is not translated');
    assert.match(text, /صنف بدون تكلفة شراء/, 'the missing-cost warning is not translated');
    assert.match(text, /مشكلات بيانات/, 'the headline does not separate data problems from design notes');

    // Design limitations are deliberately NOT on the screen: they are true of
    // every tenant on every plan, and listing them under a warning icon trains the
    // reader to skip the warning area. They live in the audit export instead
    // (tests/intelligence/audit-bundle.test.ts).
    assert.ok(
      !/مرونة السعر غير محسوبة/.test(text),
      'a permanent capability note is back on the plan screen, competing with the fixable problems',
    );
    assert.ok(
      !/مرتجعات الموردين غير مفعّلة/.test(text),
      'a permanent capability note is back on the plan screen',
    );

    // And the raw code alone must not be the only thing shown.
    const rawOnly = /^missing_price$/.test(text.trim());
    assert.ok(!rawOnly, 'the screen still shows bare codes');
    await page.cleanup();
  });

  test('a fixable warning points at the screen that fixes it', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-warned', analysisDate: '2026-12-08', status: 'proposed' }] } };
      }
      if (url.includes('/api/intelligence/plans/')) {
        return { status: 200, body: { success: true, plan: planWarned } };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle(4);
    const links = buttonsWithText(page.container, 'الأصناف');
    assert.ok(links.length >= 1, 'no route offered to fix the missing price/cost');
    await page.cleanup();
  });

  test('when nothing is fixable, the panel says so instead of alarming', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-design', analysisDate: '2026-12-08', status: 'proposed' }] } };
      }
      if (url.includes('/api/intelligence/plans/')) {
        return {
          status: 200,
          body: {
            success: true,
            plan: {
              ...planWarned,
              id: 'plan-design',
              dataQuality: [
                { code: 'no_price_elasticity', severity: 'info', message: 'x' },
                { code: 'no_reservations', severity: 'info', message: 'y' },
              ],
            },
          },
        };
      }
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle(4);
    const text = page.container.textContent || '';
    assert.match(text, /لا شيء يحتاج تصحيحاً/, 'an all-design warning set is still presented as a problem');
    await page.cleanup();
  });
});

describe('plan screen: a blocked field can be fixed without leaving the plan', () => {
  /**
   * The warnings panel used to say "أدخل سعر البيع للصنف" and link to the
   * inventory screen. That still asks the owner to find one product among
   * hundreds, guess which of many price fields the engine means, save, come back
   * and re-run the plan — which is why the field stayed empty. These tests press
   * the real button and check that the value actually reaches the repository
   * contract (`salePrice` in EGP, not cents).
   */
  const planBlocked = {
    ...PLAN_EMPTY,
    id: 'plan-blocked',
    actions: [
      {
        id: 'act-blocked',
        planId: 'plan-blocked',
        productId: 'PRD-dsc',
        productName: 'dscsdc',
        sku: 'PRD-DSC',
        category: 'كيك',
        batchId: null,
        batchNumber: null,
        condition: 'dead_stock',
        actionType: 'price_reduction',
        priority: { class: 'medium', score: 0.4, rule: 'DEAD_STOCK', expiryRisk: 0.2, shortageImpact: 0, financialExposure: 0.4, operationalUrgency: 0.2 },
        status: 'proposed',
        proposedQuantityMilli: null,
        proposedPriceCents: null,
        // Blocked on missing price/cost — the shape the engine really emits.
        financial: { inventoryValueAtRiskCents: 0, potentialRecoveryCents: 0, netBenefitCents: 0 },
        evidence: [],
        calculationTrace: {},
        assumptions: [],
        dataQuality: 'blocked',
        approvalRequired: false,
        executionSupported: false,
        executionNote: 'بيانات ناقصة',
        sourceState: { productAvailableMilli: 1000, productPriceCents: null, productCostCents: null, batchRemainingMilli: null, batchExpiryDate: null },
      },
    ],
    dataQuality: [
      { code: 'missing_price', severity: 'warning', productId: 'PRD-dsc', message: 'Product dscsdc has no selling price.' },
    ],
  };

  // The role must be threaded through: an earlier version hardcoded 'admin'
  // here, so the viewer test was authenticated as an admin and passed nothing.
  function stubBlocked(role: 'admin' | 'viewer' = 'admin') {
    return stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor(role) };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-blocked', analysisDate: '2026-12-08', status: 'proposed' }] } };
      }
      if (method === 'PUT' && url.includes('/api/inventory/products/')) return { status: 200, body: { success: true } };
      if (method === 'POST' && url.includes('/recalculate')) return { status: 200, body: { success: true, plan: planBlocked } };
      if (url.includes('/api/intelligence/plans/')) return { status: 200, body: { success: true, plan: planBlocked } };
      return { status: 404, body: {} };
    });
  }

  test('the fix button opens a form for the product the warning named', async () => {
    stubBlocked();
    const page = await renderPage('admin');
    await settle(4);

    const buttons = buttonsWithText(page.container, 'استكمل البيانات');
    assert.ok(buttons.length >= 1, 'no inline fix offered — the owner is sent hunting again');
    await act(async () => { buttons[0].click(); });
    await settle(2);

    const text = page.container.textContent || '';
    assert.match(text, /استكمال بيانات الصنف/, 'the fix dialog did not open');
    assert.match(text, /dscsdc/, 'the dialog does not name the product being edited');
    assert.match(text, /سعر البيع للوحدة/, 'the price field is missing');
    // For a missing price, the engine unblocks pricing decisions — say that, not
    // the margin text that belongs to a missing cost.
    assert.match(text, /مرشحاً لقرارات التسعير/, 'the dialog does not explain what the fix unblocks');
    await page.cleanup();
  });

  test('saved value reaches the repository contract in EGP, then the plan recalculates', async () => {
    const calls = stubBlocked();
    const page = await renderPage('admin');
    await settle(4);

    await act(async () => { buttonsWithText(page.container, 'استكمل البيانات')[0].click(); });
    await settle(2);

    const input = page.container.querySelector('input[inputmode="decimal"], input[inputmode="numeric"]') as HTMLInputElement | null;
    assert.ok(input, 'no decimal input in the fix dialog');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, '8.50');
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await settle(1);

    await act(async () => { buttonsWithText(page.container, 'حفظ')[0].click(); });
    await settle(4);

    const put = calls.find(call => call.method === 'PUT' && call.url.includes('/api/inventory/products/'));
    assert.ok(put, 'no PUT was issued — the fix never reached the server');
    assert.match(put!.url, /PRD-dsc/);
    const body = JSON.parse(String(put!.body));
    // EGP with decimals. Sending 850 here would set the price to 850 EGP.
    assert.deepEqual(body, { salePrice: 8.5 }, `wrong payload shape: ${String(put!.body)}`);

    const recalc = calls.find(call => call.method === 'POST' && call.url.includes('/recalculate'));
    assert.ok(recalc, 'the plan was not recalculated, so the fix looks like it did nothing');
    await page.cleanup();
  });

  test('an invalid amount is refused before anything is saved', async () => {
    const calls = stubBlocked();
    const page = await renderPage('admin');
    await settle(4);

    await act(async () => { buttonsWithText(page.container, 'استكمل البيانات')[0].click(); });
    await settle(2);

    const input = page.container.querySelector('input[inputmode="decimal"], input[inputmode="numeric"]') as HTMLInputElement | null;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input!, '0');
      input!.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await settle(1);
    await act(async () => { buttonsWithText(page.container, 'حفظ')[0].click(); });
    await settle(3);

    const put = calls.find(call => call.method === 'PUT');
    assert.ok(!put, 'a zero price was sent to the server — the warning would come straight back');
    assert.match(page.container.textContent || '', /أكبر من صفر/);
    await page.cleanup();
  });

  test('a server refusal is shown and the dialog stays open', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor('admin') };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-blocked', analysisDate: '2026-12-08', status: 'proposed' }] } };
      }
      if (method === 'PUT') return { status: 400, body: { success: false, error: 'الباركود مسجل بالفعل لصنف آخر' } };
      if (url.includes('/api/intelligence/plans/')) return { status: 200, body: { success: true, plan: planBlocked } };
      return { status: 404, body: {} };
    });

    const page = await renderPage('admin');
    await settle(4);
    await act(async () => { buttonsWithText(page.container, 'استكمل البيانات')[0].click(); });
    await settle(2);

    const input = page.container.querySelector('input[inputmode="decimal"], input[inputmode="numeric"]') as HTMLInputElement | null;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input!, '8.50');
      input!.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await settle(1);
    await act(async () => { buttonsWithText(page.container, 'حفظ')[0].click(); });
    await settle(4);

    const text = page.container.textContent || '';
    assert.match(text, /الباركود مسجل بالفعل/, "the server's own error was swallowed");
    assert.match(text, /استكمال بيانات الصنف/, 'the dialog closed as if the save had worked');
    await page.cleanup();
  });

  test('a viewer is not offered the fix, and gets the route instead', async () => {
    stubBlocked('viewer');
    const page = await renderPage('viewer');
    await settle(4);
    assert.equal(buttonsWithText(page.container, 'استكمل البيانات').length, 0, 'a viewer must not be offered an edit');
    await page.cleanup();
  });
});

describe('plan screen: filtering and bulk fixes', () => {
  const planMixed = {
    ...PLAN_EMPTY,
    id: 'plan-mixed',
    summary: { ...PLAN_EMPTY.summary, productsAnalyzed: 13, actionsProposed: 4, dataQualityWarnings: 6 },
    dataQuality: [
      { code: 'missing_price', severity: 'warning', productId: 'P1', message: 'a' },
      { code: 'missing_cost', severity: 'warning', productId: 'P1', message: 'b' },
      { code: 'missing_cost', severity: 'warning', productId: 'P2', message: 'c' },
      { code: 'no_reservations', severity: 'info', message: 'd' },
      { code: 'no_warehouse_dimension', severity: 'warning', message: 'e' },
      { code: 'no_price_elasticity', severity: 'info', message: 'f' },
    ],
    actions: [
      {
        id: 'a1', planId: 'plan-mixed', productId: 'P1', productName: 'صنف أول', sku: 'S1', category: 'c',
        batchId: null, batchNumber: null, condition: 'overstock', actionType: 'price_reduction',
        priority: { class: 'high', score: 0.7, rule: 'OVERSTOCK', expiryRisk: 0.2, shortageImpact: 0, financialExposure: 0.7, operationalUrgency: 0.4 },
        status: 'proposed', proposedQuantityMilli: null, proposedPriceCents: 700,
        financial: { inventoryValueAtRiskCents: 50000, potentialRecoveryCents: 12000, netBenefitCents: 3000 },
        evidence: [], calculationTrace: {}, assumptions: [], dataQuality: 'validated',
        approvalRequired: false, executionSupported: true, executionNote: '',
        sourceState: { productAvailableMilli: 1000, productPriceCents: 800, productCostCents: 500, batchRemainingMilli: null, batchExpiryDate: null },
      },
      {
        id: 'a2', planId: 'plan-mixed', productId: 'P2', productName: 'صنف ثانٍ', sku: 'S2', category: 'c',
        batchId: null, batchNumber: null, condition: 'overstock', actionType: 'price_reduction',
        priority: { class: 'high', score: 0.6, rule: 'OVERSTOCK', expiryRisk: 0.2, shortageImpact: 0, financialExposure: 0.6, operationalUrgency: 0.4 },
        status: 'proposed', proposedQuantityMilli: null, proposedPriceCents: 700,
        financial: { inventoryValueAtRiskCents: 40000, potentialRecoveryCents: 9000, netBenefitCents: 2000 },
        evidence: [], calculationTrace: {}, assumptions: [], dataQuality: 'validated',
        approvalRequired: false, executionSupported: true, executionNote: '',
        sourceState: { productAvailableMilli: 1000, productPriceCents: 800, productCostCents: 500, batchRemainingMilli: null, batchExpiryDate: null },
      },
      {
        id: 'a3', planId: 'plan-mixed', productId: 'P3', productName: 'صنف ثالث', sku: 'S3', category: 'c',
        batchId: null, batchNumber: null, condition: 'expiry_risk', actionType: 'expiry_discount',
        priority: { class: 'critical', score: 0.9, rule: 'EXPIRING', expiryRisk: 1, shortageImpact: 0, financialExposure: 0.9, operationalUrgency: 1 },
        status: 'proposed', proposedQuantityMilli: null, proposedPriceCents: 700,
        financial: { inventoryValueAtRiskCents: 60000, potentialRecoveryCents: 20000, netBenefitCents: 5000 },
        evidence: [], calculationTrace: {}, assumptions: [], dataQuality: 'validated',
        approvalRequired: false, executionSupported: true, executionNote: '',
        sourceState: { productAvailableMilli: 1000, productPriceCents: 800, productCostCents: 500, batchRemainingMilli: 500, batchExpiryDate: '2026-12-20' },
      },
    ],
  };

  function stubMixed(role: 'admin' | 'viewer' = 'admin', onPut?: () => void) {
    return stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: sessionFor(role) };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-mixed', analysisDate: '2026-12-08', status: 'proposed' }] } };
      }
      if (method === 'PUT' && url.includes('/api/inventory/products/')) return { status: 200, body: { success: true } };
      if (method === 'POST' && url.includes('/recalculate')) return { status: 200, body: { success: true, plan: planMixed } };
      if (url.includes('/api/intelligence/plans/')) return { status: 200, body: { success: true, plan: planMixed } };
      return { status: 404, body: {} };
    });
  }

  test('a condition chip narrows the list and says so', async () => {
    stubMixed();
    const page = await renderPage('admin');
    await settle(4);

    assert.match(page.container.textContent || '', /كل التوصيات \(3\)/, 'the unfiltered state is not stated');
    assert.match(page.container.textContent || '', /اضغط على تصنيف للتصفية/, 'nothing tells the user the chips filter');

    const overstock = buttonsWithText(page.container, 'مخزون أعلى من المستهدف');
    assert.ok(overstock.length >= 1, 'no overstock chip');
    await act(async () => { overstock[0].click(); });
    await settle(2);

    const text = page.container.textContent || '';
    assert.match(text, /معروض 2 من 3/, 'the filtered count is not shown');
    assert.match(text, /إلغاء التصفية/, 'no way to clear the filter');
    // Assert on the rendered action rows, not on the page text: the brief's
    // "ثم بالترتيب" list deliberately still shows every product.
    const rows = Array.from(page.container.querySelectorAll('[id^="action-"]'));
    assert.equal(rows.length, 2, `filtered list shows ${rows.length} rows, expected 2`);
    assert.ok(!rows.some(row => /صنف ثالث/.test(row.textContent || '')), 'the other category is still in the list');
    await page.cleanup();
  });

  test('the brief condition counts filter the list too', async () => {
    stubMixed();
    const page = await renderPage('admin');
    await settle(4);

    // The brief renders condition pills; they are buttons now.
    const pills = Array.from(page.container.querySelectorAll('button[aria-pressed]')) as HTMLButtonElement[];
    assert.ok(pills.length > 0, 'the brief counts are not clickable');
    const expiring = pills.find(pill => (pill.textContent || '').includes('قرب انتهاء الصلاحية'));
    assert.ok(expiring, 'no expiring-soon pill in the brief');
    await act(async () => { expiring!.click(); });
    await settle(2);

    assert.match(page.container.textContent || '', /معروض 1 من 3/, 'clicking the brief count did not filter');
    await page.cleanup();
  });

  test('design notes stay off the plan screen', async () => {
    stubMixed();
    const page = await renderPage('admin');
    await settle(4);
    const text = page.container.textContent || '';
    for (const note of ['مرونة السعر غير محسوبة', 'لا يوجد حجز مخزون', 'المخزون غير مقسَّم على مخازن']) {
      assert.ok(!text.includes(note), `permanent capability note shown on the plan screen: ${note}`);
    }
    await page.cleanup();
  });

  test('many blocked products offer one bulk screen, one product opens the focused dialog', async () => {
    stubMixed();
    const page = await renderPage('admin');
    await settle(4);

    // P1 (price+cost) and P2 (cost) => two products => bulk.
    const bulk = buttonsWithText(page.container, 'استكمل 2 أصناف مرة واحدة');
    assert.ok(bulk.length >= 1, 'no bulk entry point for multiple products');
    await act(async () => { bulk[0].click(); });
    await settle(2);

    const text = page.container.textContent || '';
    assert.match(text, /استكمال بيانات الأصناف/, 'the bulk dialog did not open');
    assert.match(text, /2 أصناف تحتاج بيانات/, 'the bulk dialog does not say how many');
    // Both products are on the one screen.
    assert.match(text, /صنف أول/);
    assert.match(text, /صنف ثانٍ/);
    assert.match(text, /لن ننسخ قيمة صنف إلى آخر تلقائياً/, 'the no-auto-copy promise is not stated');
    await page.cleanup();
  });

  test('the bulk screen saves each row with its own field only', async () => {
    const calls = stubMixed();
    const page = await renderPage('admin');
    await settle(4);

    await act(async () => { buttonsWithText(page.container, 'استكمل 2 أصناف مرة واحدة')[0].click(); });
    await settle(2);

    const inputs = Array.from(page.container.querySelectorAll('input[inputmode="decimal"]')) as HTMLInputElement[];
    assert.equal(inputs.length, 3, `expected 3 fields (P1 price+cost, P2 cost), found ${inputs.length}`);

    // Locate by accessible label, not by index: the field order inside a row
    // follows warning-code order, which is an implementation detail.
    const priceInput = inputs.find(input => (input.getAttribute('aria-label') || '').includes('صنف أول') && (input.getAttribute('aria-label') || '').includes('سعر البيع'));
    assert.ok(priceInput, 'no price input for صنف أول');
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(priceInput!, '11.25');
      priceInput!.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await settle(1);

    const saveButton = buttonsWithText(page.container, 'حفظ 1 صنف');
    assert.ok(saveButton.length >= 1, 'the save button does not count the ready rows');
    await act(async () => { saveButton[0].click(); });
    await settle(4);

    const puts = calls.filter(call => call.method === 'PUT' && call.url.includes('/api/inventory/products/'));
    assert.equal(puts.length, 1, 'empty rows were saved too, or none were');
    assert.match(puts[0].url, /P1/);
    assert.deepEqual(JSON.parse(String(puts[0].body)), { salePrice: 11.25 });
    await page.cleanup();
  });

  test('a viewer sees no fix controls at all', async () => {
    stubMixed('viewer');
    const page = await renderPage('viewer');
    await settle(4);
    const text = page.container.textContent || '';
    assert.ok(!/استكمل 2 أصناف مرة واحدة/.test(text), 'a viewer was offered a bulk edit');
    assert.ok(!/استكمل البيانات/.test(text), 'a viewer was offered an inline fix');
    await page.cleanup();
  });
});
