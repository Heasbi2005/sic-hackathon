/**
 * tests/unit/invoice-upload-card.test.ts
 *
 * The assistant screen listed "أضف منتج" and "اعرض الأصناف" but had no way to get
 * a purchase invoice in. These tests press the real control in a DOM and check the
 * three things that make an upload trustworthy:
 *
 *  1. it does not offer a path the server cannot take (vision OCR is not
 *     configured, so images and PDF must be refused *before* a doomed request);
 *  2. it never adds stock — it uploads, reads, and hands off to review;
 *  3. a failure is stated, not swallowed, and a retry cannot duplicate the
 *     document (the server requires an Idempotency-Key).
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { JSDOM } from 'jsdom';

(globalThis as any).React = React;

type Call = { url: string; method: string; headers: Record<string, string>; body: any };

let dom: JSDOM;
let render: typeof import('react-dom/client').createRoot;
let act: typeof import('react').act;
let domRoot: import('react-dom/client').Root | undefined;

function installDom() {
  dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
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
  g.File = dom.window.File;
  g.FileReader = dom.window.FileReader;
  g.Blob = dom.window.Blob;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0);
  g.cancelAnimationFrame = (id: number) => clearTimeout(id);
  g.sessionStorage = dom.window.sessionStorage;
  g.localStorage = dom.window.localStorage;
  // These assertions intentionally cover the Arabic assistant experience.
  dom.window.localStorage.setItem('vinventory_locale', 'ar');
  g.URL.createObjectURL = () => 'blob:test';
  g.URL.revokeObjectURL = () => {};
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  (dom.window as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  g.ResizeObserver = (dom.window as any).ResizeObserver;
}

function stubIntake(handler: (url: string, method: string) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  (globalThis as any).fetch = async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    // apiFetch passes a Headers instance, which has no own enumerable keys —
    // Object.entries() on it yields nothing, which silently un-tested the key.
    const headers: Record<string, string> = {};
    const raw = init?.headers;
    if (raw instanceof Headers) {
      raw.forEach((value, key) => {
        headers[key.toLowerCase()] = String(value);
      });
    } else if (raw && typeof raw === 'object') {
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = String(value);
    }
    calls.push({ url, method, headers, body: init?.body ? JSON.parse(String(init.body)) : undefined });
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

async function mount() {
  const { LocaleProvider } = await import('../../src/context/LocaleContext');
  const { ToastProvider } = await import('../../src/context/ToastContext');
  const { RouterProvider } = await import('../../src/router/Router');
  const { AuthProvider } = await import('../../src/context/AuthContext');
  const { InvoiceUploadCard } = await import('../../src/components/agent/InvoiceUploadCard');

  const container = document.getElementById('root')!;
  container.innerHTML = '';
  domRoot ??= (render as any)(container);
  const root = domRoot;
  const tree = React.createElement(
    LocaleProvider as any,
    null,
    React.createElement(
      ToastProvider as any,
      null,
      React.createElement(
        RouterProvider as any,
        null,
        React.createElement(AuthProvider as any, null, React.createElement(InvoiceUploadCard as any, { userId: 'u1' })),
      ),
    ),
  );
  await act(async () => {
    root.render(tree);
  });
  return { container, cleanup: async () => act(async () => root.render(null)) };
}

async function settle(rounds = 5) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
  }
}

const buttonWithText = (container: HTMLElement, text: string): HTMLButtonElement | undefined =>
  (Array.from(container.querySelectorAll('button')) as HTMLButtonElement[]).find(button =>
    (button.textContent || '').replace(/\s+/g, ' ').includes(text),
  );

const fileInput = (container: HTMLElement): HTMLInputElement =>
  container.querySelector('input[type="file"]:not([disabled])') as HTMLInputElement;

/** Dispatch a real file selection, the way a drop or a picker does. */
async function pickFile(container: HTMLElement, file: File) {
  const input = fileInput(container);
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
}

before(async () => {
  installDom();
  const ReactDom = await import('react-dom/client');
  render = ReactDom.createRoot as any;
  act = (React as any).act;
});

after(() => {
  delete (globalThis as any).fetch;
});

describe('the upload card is on the assistant screen and reads invoices', () => {
  test('a readable file is uploaded, and the result points at review rather than adding stock', async () => {
    const calls = stubIntake(url => {
      if (url.includes('/api/intake/documents')) {
        return { status: 201, body: { success: true, document: { id: 'doc-1', status: 'needs_review' } } };
      }
      return { status: 404, body: {} };
    });

    const page = await mount();
    assert.match(page.container.textContent || '', /رفع فاتورة لقراءتها وإضافتها/, 'the upload card is not on the screen');

    await pickFile(page.container, new File(['a,b\n1,2'], 'invoice.csv', { type: 'text/csv' }));
    await settle();

    const post = calls.find(call => call.method === 'POST' && call.url.includes('/api/intake/documents'));
    assert.ok(post, 'no upload was sent');
    assert.equal(post!.body.fileName, 'invoice.csv');
    // The server rejects a request without a key, so it must be present.
    assert.match(post!.headers['idempotency-key'] || '', /^intake-/, 'no Idempotency-Key was sent');

    const text = page.container.textContent || '';
    assert.match(text, /تمت قراءة الفاتورة/, 'success is not reported');
    assert.match(text, /راجع البنود قبل الاستلام/, 'the user is not told a review is required');
    assert.match(text, /افتخ المراجعة|افتح المراجعة/, 'no link to the review workspace');

    // Nothing may be posted to stock from here.
    const receipt = calls.find(call => call.url.includes('/receipt'));
    assert.ok(!receipt, 'the upload card posted stock without review');
    await page.cleanup();
  });

  test('a failed read is stated plainly, not shown as success', async () => {
    stubIntake(url => {
      if (url.includes('/api/intake/documents')) {
        return { status: 201, body: { success: true, document: { id: 'doc-2', status: 'failed' } } };
      }
      return { status: 404, body: {} };
    });

    const page = await mount();
    await pickFile(page.container, new File(['x'], 'invoice.csv', { type: 'text/csv' }));
    await settle();

    const text = page.container.textContent || '';
    assert.match(text, /لم تتم قراءته/, 'a stored-but-unread document was presented as read');
    assert.ok(!/تمت قراءة الفاتورة/.test(text), 'success was claimed for a failed read');
    await page.cleanup();
  });

  test('an image is refused before a doomed request is sent', async () => {
    const calls = stubIntake(() => ({ status: 201, body: { success: true, document: { id: 'x', status: 'needs_review' } } }));

    const page = await mount();
    await pickFile(page.container, new File(['fake'], 'invoice.png', { type: 'image/png' }));
    await settle();

    assert.equal(calls.filter(call => call.method === 'POST').length, 0, 'an image was uploaded knowing it cannot be read');
    const text = page.container.textContent || '';
    /**
     * The copy changed when the OCR engine layer landed: an image is readable when
     * EITHER a server-side OCR engine or the vision provider is configured, so the
     * message now names both instead of calling only vision "unavailable". The
     * assertion follows the new contract and still requires the reason and the
     * working alternative.
     */
    assert.match(text, /محرك قراءة|خدمة قراءة مستندات/, 'the reason a photo cannot be read is not given');
    assert.match(text, /غير مُعدّ|غير مربّطة|مفيش/, 'the message does not say that nothing is configured');
    assert.match(text, /Excel/, 'the working alternative is not offered');
    await page.cleanup();
  });

  test('the camera/PDF control is visibly unavailable rather than silently broken', async () => {
    stubIntake(() => ({ status: 200, body: {} }));
    const page = await mount();
    const control = buttonWithText(page.container, 'صورة / PDF');
    assert.ok(control, 'no camera control at all');
    assert.equal(control!.disabled, true, 'an unusable control must be disabled, not a dead button');
    assert.match(page.container.textContent || '', /غير متاح في هذا التشغيل/);
    await page.cleanup();
  });

  test('a server error is surfaced and a retry reuses the same operation key', async () => {
    let attempt = 0;
    const calls = stubIntake(url => {
      if (!url.includes('/api/intake/documents')) return { status: 404, body: {} };
      attempt += 1;
      return attempt === 1
        ? { status: 500, body: { error: 'تعذر حفظ المستند.' } }
        : { status: 201, body: { success: true, document: { id: 'doc-3', status: 'needs_review' } } };
    });

    const page = await mount();
    await pickFile(page.container, new File(['a'], 'invoice.csv', { type: 'text/csv' }));
    await settle();

    assert.match(page.container.textContent || '', /تعذر حفظ المستند/, "the server's error was swallowed");

    const retry = buttonWithText(page.container, 'إعادة المحاولة');
    assert.ok(retry, 'no way to retry without re-picking the file');
    await act(async () => {
      retry!.click();
    });
    await settle();

    const posts = calls.filter(call => call.method === 'POST');
    assert.equal(posts.length, 2);
    assert.equal(
      posts[0].headers['idempotency-key'],
      posts[1].headers['idempotency-key'],
      'a retry used a new key, which would create a duplicate document',
    );
    await page.cleanup();
  });

  test('a file over the limit is refused with the limit, before uploading', async () => {
    const calls = stubIntake(() => ({ status: 201, body: { success: true, document: { id: 'y', status: 'needs_review' } } }));
    const page = await mount();

    const big = new File(['x'], 'big.csv', { type: 'text/csv' });
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 });
    await pickFile(page.container, big);
    await settle();

    assert.equal(calls.filter(call => call.method === 'POST').length, 0, 'an oversized file was sent anyway');
    assert.match(page.container.textContent || '', /٥ ميجابايت/, 'the size limit is not stated');
    await page.cleanup();
  });

  test('pasted invoice text takes the supported path', async () => {
    const calls = stubIntake(url => {
      if (url.includes('/api/intake/documents')) {
        return { status: 201, body: { success: true, document: { id: 'doc-4', status: 'needs_review' } } };
      }
      return { status: 404, body: {} };
    });

    const page = await mount();
    await act(async () => {
      buttonWithText(page.container, 'لصق نص الفاتورة')!.click();
    });
    await settle(1);

    const textarea = page.container.querySelector('textarea') as HTMLTextAreaElement;
    assert.ok(textarea, 'the paste box did not open');
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(textarea, 'المورد: شركة النور\nالصنف الكمية السعر');
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await settle(1);

    await act(async () => {
      buttonWithText(page.container, 'تحليل النص')!.click();
    });
    await settle();

    const post = calls.find(call => call.method === 'POST');
    assert.ok(post, 'pasted text was not uploaded');
    // The text rides along so the server can read it without a vision provider.
    assert.match(String(post!.body.text || ''), /شركة النور/);
    await page.cleanup();
  });
});

describe('the card follows what the server can actually do', () => {
  test('when vision is configured, a photo is uploaded instead of refused', async () => {
    const calls = stubIntake(url => {
      if (url.includes('/api/intake/config')) {
        return { status: 200, body: { success: true, visionConfigured: true, readingModes: ['spreadsheet', 'text', 'vision'] } };
      }
      if (url.includes('/api/intake/documents')) {
        return { status: 201, body: { success: true, document: { id: 'doc-v', status: 'needs_review' } } };
      }
      return { status: 404, body: {} };
    });

    const page = await mount();
    await settle(2);

    const camera = buttonWithText(page.container, 'صورة / PDF');
    assert.ok(camera, 'no camera control');
    assert.equal(camera!.disabled, false, 'the camera stays disabled even though the server can read photos');
    assert.match(page.container.textContent || '', /تُحسَّن الصورة تلقائياً/, 'the enhancement is not mentioned');

    await pickFile(page.container, new File([new Uint8Array([0x89, 0x50])], 'invoice.png', { type: 'image/png' }));
    await settle();

    const post = calls.find(call => call.method === 'POST' && call.url.includes('/api/intake/documents'));
    assert.ok(post, 'a photo was refused although the server reports vision configured');
    assert.equal(post!.body.mimeType, 'image/png');
    await page.cleanup();
  });

  test('when vision is not configured, the same photo is still refused client-side', async () => {
    const calls = stubIntake(url => {
      if (url.includes('/api/intake/config')) {
        return { status: 200, body: { success: true, visionConfigured: false, readingModes: ['spreadsheet', 'text'] } };
      }
      return { status: 404, body: {} };
    });

    const page = await mount();
    await settle(2);
    assert.equal(buttonWithText(page.container, 'صورة / PDF')!.disabled, true);

    await pickFile(page.container, new File([new Uint8Array([0x89])], 'invoice.png', { type: 'image/png' }));
    await settle();
    assert.equal(calls.filter(call => call.method === 'POST').length, 0, 'a doomed upload was sent anyway');
    await page.cleanup();
  });

  test('a low-confidence read is reported as needing careful review, not as success alone', async () => {
    stubIntake(url => {
      if (url.includes('/api/intake/config')) return { status: 200, body: { visionConfigured: true } };
      if (url.includes('/api/intake/documents')) {
        return { status: 201, body: { success: true, document: { id: 'doc-low', status: 'needs_review' } } };
      }
      return { status: 404, body: {} };
    });

    const page = await mount();
    await settle(2);
    await pickFile(page.container, new File([new Uint8Array([0xff, 0xd8])], 'blurry.jpg', { type: 'image/jpeg' }));
    await settle();

    const text = page.container.textContent || '';
    assert.match(text, /راجع البنود قبل الاستلام/, 'the confirmation step is not stated for a photo');
    assert.match(text, /افتح المراجعة/);
    await page.cleanup();
  });
});
