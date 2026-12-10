import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { JSDOM } from 'jsdom';

(globalThis as any).React = React;

function installDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/intelligence',
    pretendToBeVisual: true,
  });
  const g = globalThis as any;
  g.window = dom.window;
  g.document = dom.window.document;
  Object.defineProperty(g, 'navigator', {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  g.HTMLElement = dom.window.HTMLElement;
  g.Element = dom.window.Element;
  g.Node = dom.window.Node;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0);
  g.cancelAnimationFrame = (id: number) => clearTimeout(id);
  g.sessionStorage = dom.window.sessionStorage;
  g.localStorage = dom.window.localStorage;
  if (!g.crypto) g.crypto = dom.window.crypto;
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

function stubBackend(handler: (url: string, method: string) => { status: number; body: unknown }) {
  (globalThis as any).fetch = async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    const res = handler(url, method);
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      json: async () => res.body,
      text: async () => JSON.stringify(res.body),
      headers: { get: () => 'application/json' },
    };
  };
}

let dom: JSDOM;
let createRoot: typeof import('react-dom/client').createRoot;
let act: typeof import('react').act;

before(async () => {
  dom = installDom();
  const ReactDom = await import('react-dom/client');
  createRoot = ReactDom.createRoot as any;
  act = React.act as any;
});

after(() => {
  delete (globalThis as any).fetch;
});

async function renderWorkspace() {
  const { LocaleProvider } = await import('../../src/context/LocaleContext');
  const { ToastProvider } = await import('../../src/context/ToastContext');
  const { RouterProvider } = await import('../../src/router/Router');
  const { AuthProvider } = await import('../../src/context/AuthContext');
  const { IntelligencePage } = await import('../../src/pages/IntelligencePage');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(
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
              React.createElement(IntelligencePage as any)
            )
          )
        )
      )
    );
  });
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
  }
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const ADMIN_SESSION = {
  authenticated: true,
  user: { id: 'u1', email: 'owner@store.test', fullName: 'Store Owner', tenantId: 't1', tenantRole: 'admin', role: 'admin' },
};

describe('Hesabi Intelligence Workspace (6-section UI)', () => {
  test('renders all 6 sections, conversational entry, and honest empty state when no plan exists', async () => {
    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: ADMIN_SESSION };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [] } };
      }
      return { status: 200, body: { success: true, items: [], effective_scope: 'none' } };
    });

    const page = await renderWorkspace();
    const text = page.container.textContent || '';

    assert.match(text, /Hesabi Intelligence/);
    assert.match(text, /Overview/);
    assert.match(text, /Decision Center/);
    assert.match(text, /Scenario Studio/);
    assert.match(text, /Future Planning/);
    assert.match(text, /AI Business Advisor/);
    assert.match(text, /Activity & Outcomes/);
    assert.match(text, /What would you like to improve today\?/);
    assert.match(text, /No analysis run yet/);
    assert.match(text, /Run your first store analysis/);

    await page.cleanup();
  });

  test('renders grounded pulse cards and recommended next moves from a real plan', async () => {
    const samplePlan = {
      id: 'plan-ws-1',
      tenantId: 't1',
      createdAt: '2026-12-10T10:00:00.000Z',
      createdBy: 'owner',
      analysisDate: '2026-12-10',
      snapshotAt: '2026-12-10T10:00:00.000Z',
      snapshotHash: 'a'.repeat(64),
      planHash: 'b'.repeat(16),
      status: 'proposed',
      rulesetVersion: 'rules-2026-12-05.1',
      algorithmVersion: 'engine-1.4.0',
      configurationVersion: 'config-2026-12-05.1',
      config: {},
      stages: [],
      dataQuality: [],
      summary: {
        productsAnalyzed: 12,
        batchesAnalyzed: 8,
        expiredBatchCount: 0,
        productsRequiringAttention: 1,
        criticalIssues: 1,
        actionsProposed: 1,
        actionsByCondition: { replenishment_shortage: 1 },
        totalInventoryValueAtRiskCents: 150000,
        money: { tallies: [], unavailable: [], incomplete: false },
        totalNetBenefitCents: 25000,
        dataQualityWarnings: 0,
      },
      actions: [
        {
          id: 'act-milk-1',
          planId: 'plan-ws-1',
          productId: 'p-milk',
          productName: 'Fresh Milk 1L',
          sku: 'MLK-1L',
          category: 'Dairy',
          batchId: null,
          batchNumber: null,
          warehouseId: null,
          condition: 'replenishment_shortage',
          actionType: 'replenish',
          priority: {
            class: 'critical',
            score: 0.9,
            expiryRisk: 0,
            financialExposure: 0.6,
            shortageImpact: 0.9,
            operationalUrgency: 0.9,
            rule: 'REPLENISH_CRITICAL',
          },
          status: 'proposed',
          proposedQuantityMilli: 30000,
          proposedPriceCents: null,
          financial: {
            inventoryValueAtRiskCents: 150000,
            potentialRecoveryCents: 25000,
            netBenefitCents: 25000,
            benefitBasis: 'modeled',
            operatingCostCents: 0,
            avoidedLossCents: 0,
            currentPriceCents: 4500,
            unitCostCents: 3600,
            minimumPriceCents: null,
            proposedPriceCents: null,
            proposedDiscountPct: null,
            requiredUnitsToRecoverCost: null,
            demandImpact: 'modeled',
            notes: [],
          },
          evidence: [
            { label: 'Available quantity', value: '2', source: 'products' },
            { label: 'Reorder point', value: '25', source: 'rules' },
          ],
          calculationTrace: { formula: 'S - IP', inputs: [], result: '30', precision: 'milli' },
          assumptions: ['Open purchase orders are not tracked.'],
          dataQuality: 'validated',
          approvalRequired: false,
          executionSupported: false,
          executionNote: 'Manual purchase order required.',
          sourceState: {
            productAvailableMilli: 2000,
            productPriceCents: 4500,
            productCostCents: 3600,
            batchRemainingMilli: null,
            batchExpiryDate: null,
          },
        },
      ],
    };

    stubBackend((url, method) => {
      if (url.includes('/api/auth/me')) return { status: 200, body: ADMIN_SESSION };
      if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
        return { status: 200, body: { success: true, plans: [{ id: 'plan-ws-1', analysisDate: '2026-12-10', status: 'proposed' }] } };
      }
      if (url.includes('/api/intelligence/plans/plan-ws-1')) {
        return { status: 200, body: { success: true, plan: samplePlan } };
      }
      return { status: 200, body: { success: true, items: [], effective_scope: 'none' } };
    });

    const page = await renderWorkspace();
    const text = page.container.textContent || '';

    assert.match(text, /Fresh Milk 1L/);
    assert.match(text, /Recommended next moves/);
    assert.match(text, /Business risks/);
    assert.match(text, /Pending decisions/);
    assert.match(text, /Modeled/);
    assert.match(text, /Review decision/);

    await page.cleanup();
  });
});
