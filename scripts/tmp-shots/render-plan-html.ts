/**
 * Renders the REAL IntelligencePage into jsdom with a fixed plan fixture and
 * writes the resulting DOM to an HTML file, so the layout can be inspected and
 * screenshotted without a browser binary.
 *
 * Not part of the test suite: it is a capture harness.
 */
import React from 'react';
import { writeFileSync, mkdirSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

(globalThis as any).React = React;

const dom = new JSDOM('<!doctype html><html dir="rtl"><body><div id="root"></div></body></html>', {
  url: 'http://localhost/intelligence',
  pretendToBeVisual: true,
});
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.requestAnimationFrame = (cb: any) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = (id: any) => clearTimeout(id);
g.sessionStorage = dom.window.sessionStorage;
g.localStorage = dom.window.localStorage;
if (!g.crypto) g.crypto = dom.window.crypto;
dom.window.Element.prototype.scrollIntoView = function () {};
(dom.window as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
g.ResizeObserver = (dom.window as any).ResizeObserver;
if (!(dom.window as any).matchMedia) {
  (dom.window as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
}
g.matchMedia = (dom.window as any).matchMedia;

const PLAN = JSON.parse(readFileSync(new URL('./plan-fixture.json', import.meta.url), 'utf8'));

g.fetch = async (input: any, init?: any) => {
  const url = typeof input === 'string' ? input : input.url;
  const method = (init?.method || 'GET').toUpperCase();
  let body: any = {};
  if (url.includes('/api/auth/me')) {
    body = { authenticated: true, needsOnboarding: false, user: { id: 'u1', email: 'owner@store.test', fullName: 'مدير المتجر', tenantId: 't1', tenantRole: 'admin', role: 'admin' } };
  } else if (url.endsWith('/api/intelligence/plans') && method === 'GET') {
    body = { success: true, plans: [{ id: PLAN.id, analysisDate: PLAN.analysisDate, status: 'proposed' }] };
  } else if (url.includes('/api/intelligence/plans/')) {
    body = { success: true, plan: PLAN };
  } else if (url.includes('/api/agent/')) {
    body = { success: true, approvals: [], killSwitch: { scope: 'none' } };
  }
  return {
    ok: true, status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as any;
};

const { act } = await import('react');
const ReactDom = await import('react-dom/client');
const { LocaleProvider } = await import('../../src/context/LocaleContext');
const { ToastProvider } = await import('../../src/context/ToastContext');
const { RouterProvider } = await import('../../src/router/Router');
const { AuthProvider } = await import('../../src/context/AuthContext');
const { IntelligencePage } = await import('../../src/pages/IntelligencePage');

const container = document.getElementById('root')!;
const root = (ReactDom.createRoot as any)(container);
const el = (C: any, props: any = {}, ...kids: any[]) => React.createElement(C, props, ...kids);
await act(async () => {
  root.render(
    el(LocaleProvider, null,
      el(ToastProvider, null,
        el(RouterProvider, null,
          el(AuthProvider, null, el(IntelligencePage as any))))),
  );
});
const settle = async (n = 6) => {
  for (let i = 0; i < n; i += 1) {
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
  }
};
await settle();

const outDir = new URL('./out/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="./app.css">
</head><body class="bg-surface-page text-text-body">${container.innerHTML}</body></html>`;
writeFileSync(new URL('./plan.html', outDir), html);
console.log('WROTE', new URL('./plan.html', outDir).pathname, 'chars:', html.length);
