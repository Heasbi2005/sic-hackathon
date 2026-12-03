import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './runtime-bridge';

export interface HtmlRtlInspection {
  dir: string | null;
  lang: string | null;
  hasRoot: boolean;
}

export interface BundleViolation {
  file: string;
  symbol: string;
  line: number;
  snippet: string;
}

export interface BundleScanResult {
  clean: boolean;
  filesScanned: number;
  violations: BundleViolation[];
}

export interface RenderWithJsdomOptions {
  url?: string;
  withTestingLibrary?: boolean;
}

export interface JsdomRenderContext {
  React: typeof import('react');
  window: Window;
  document: Document;
}

export interface JsdomRenderHandle {
  container: HTMLElement;
  window: Window;
  document: Document;
  testingLibrary: Record<string, unknown> | null;
  act: (fn: () => void | Promise<void>) => Promise<void>;
  text: () => string;
  queryByText: (pattern: string | RegExp) => HTMLElement | null;
  findAll: (selector: string) => HTMLElement[];
  click: (el: Element) => Promise<void>;
  setInputValue: (el: HTMLInputElement | HTMLTextAreaElement, value: string) => Promise<void>;
  cleanup: () => Promise<void>;
}

async function loadDynamicPackage<T = unknown>(pkgName: string, purpose: string): Promise<T> {
  try {
    return (await import(pkgName)) as T;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Missing UI test dependency "${pkgName}" required for ${purpose}. Ensure Stage 3 / M5 UI test packages are installed. (${reason})`,
    );
  }
}

export async function renderWithJsdom(
  componentFactory: (ctx: JsdomRenderContext) => unknown | Promise<unknown>,
  options: RenderWithJsdomOptions = {},
): Promise<JsdomRenderHandle> {
  const jsdomPkg = 'jsdom';
  const reactPkg = 'react';
  const reactDomClientPkg = 'react-dom/client';

  const jsdomMod = await loadDynamicPackage<{
    JSDOM?: new (html: string, opts?: { url?: string }) => { window: any };
  }>(jsdomPkg, 'JSDOM UI rendering');
  const reactMod = (await loadDynamicPackage<typeof import('react')>(
    reactPkg,
    'React UI rendering',
  )) as typeof import('react') & { default?: typeof import('react') };
  const reactDomClient = await loadDynamicPackage<{
    createRoot?: (container: Element) => {
      render: (node: unknown) => void;
      unmount: () => void;
    };
  }>(reactDomClientPkg, 'React 19 createRoot mounting');

  const JSDOM = jsdomMod.JSDOM;
  if (!JSDOM) {
    throw new Error('Package "jsdom" loaded but did not export JSDOM.');
  }
  const React = (reactMod.default && typeof reactMod.default.createElement === 'function'
    ? reactMod.default
    : reactMod) as typeof import('react');
  const createRoot = reactDomClient.createRoot;
  if (!createRoot) {
    throw new Error('Package "react-dom/client" loaded but did not export createRoot.');
  }

  let testingLibrary: Record<string, unknown> | null = null;
  if (options.withTestingLibrary) {
    const rtlPkg = '@testing-library/react';
    testingLibrary = await loadDynamicPackage<Record<string, unknown>>(
      rtlPkg,
      '@testing-library/react queries',
    );
  }

  const dom = new JSDOM(
    '<!doctype html><html lang="ar-EG" dir="rtl"><head></head><body><div id="root"></div></body></html>',
    { url: options.url ?? 'http://localhost:3000/' },
  );
  const win = dom.window;

  if (typeof win.matchMedia !== 'function') {
    win.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
  if (typeof win.scrollTo !== 'function') {
    win.scrollTo = () => {};
  }

  const globalKeys: Array<[string, unknown]> = [
    ['window', win],
    ['document', win.document],
    ['navigator', win.navigator],
    ['location', win.location],
    ['history', win.history],
    ['HTMLElement', win.HTMLElement],
    ['HTMLInputElement', win.HTMLInputElement],
    ['HTMLTextAreaElement', win.HTMLTextAreaElement],
    ['Element', win.Element],
    ['Node', win.Node],
    ['Event', win.Event],
    ['CustomEvent', win.CustomEvent],
    ['PopStateEvent', win.PopStateEvent],
    ['MouseEvent', win.MouseEvent],
    ['KeyboardEvent', win.KeyboardEvent],
    ['MutationObserver', win.MutationObserver],
    ['getComputedStyle', win.getComputedStyle.bind(win)],
    ['localStorage', win.localStorage],
    ['sessionStorage', win.sessionStorage],
    ['IS_REACT_ACT_ENVIRONMENT', true],
  ];

  const savedDescriptors = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, val] of globalKeys) {
    savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: val,
    });
  }

  const rootElement =
    (win.document.getElementById('root') as HTMLElement | null) ??
    (() => {
      const div = win.document.createElement('div');
      div.id = 'root';
      win.document.body.appendChild(div);
      return div;
    })();

  const root = createRoot(rootElement);
  const actImpl = async (fn: () => void | Promise<void>) => {
    const reactAct = (React as unknown as { act?: (cb: () => void | Promise<void>) => Promise<void> }).act;
    if (typeof reactAct === 'function') {
      await reactAct(fn);
    } else {
      await fn();
    }
  };

  let cleanedUp = false;
  const cleanup = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
      await actImpl(() => {
        root.unmount();
      });
    } finally {
      try {
        win.close();
      } finally {
        for (const [key, desc] of savedDescriptors.entries()) {
          if (desc) {
            Object.defineProperty(globalThis, key, desc);
          } else {
            Reflect.deleteProperty(globalThis, key);
          }
        }
      }
    }
  };

  try {
    const element = await componentFactory({
      React,
      window: win as unknown as Window,
      document: win.document as unknown as Document,
    });
    await actImpl(() => {
      root.render(element);
    });
  } catch (err) {
    await cleanup();
    throw err;
  }

  const text = () => rootElement.textContent ?? '';

  const findAll = (selector: string): HTMLElement[] =>
    Array.from(rootElement.querySelectorAll(selector)) as HTMLElement[];

  const queryByText = (pattern: string | RegExp): HTMLElement | null => {
    const all = [rootElement, ...findAll('*')];
    for (const el of all) {
      const content = el.textContent ?? '';
      if (typeof pattern === 'string' ? content.includes(pattern) : pattern.test(content)) {
        const hasChildMatch = Array.from(el.children as Iterable<Element>).some((child) => {
          const childContent = child.textContent ?? '';
          return typeof pattern === 'string'
            ? childContent.includes(pattern)
            : pattern.test(childContent);
        });
        if (!hasChildMatch) return el;
      }
    }
    return null;
  };

  const click = async (el: Element) => {
    await actImpl(() => {
      el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    });
  };

  const setInputValue = async (
    el: HTMLInputElement | HTMLTextAreaElement,
    value: string,
  ) => {
    await actImpl(() => {
      const proto =
        el instanceof win.HTMLTextAreaElement
          ? win.HTMLTextAreaElement.prototype
          : win.HTMLInputElement.prototype;
      const valueSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (valueSetter) {
        valueSetter.call(el, value);
      } else {
        el.value = value;
      }
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
    });
  };

  return {
    container: rootElement,
    window: win as unknown as Window,
    document: win.document as unknown as Document,
    testingLibrary,
    act: actImpl,
    text,
    queryByText,
    findAll,
    click,
    setInputValue,
    cleanup,
  };
}

export function inspectHtmlRtl(
  indexHtmlPath: string = path.resolve(REPO_ROOT, 'index.html'),
  options: { throwOnMismatch?: boolean } = {},
): HtmlRtlInspection {
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(`HTML file not found at "${indexHtmlPath}".`);
  }
  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const htmlTagMatch = htmlWithoutComments.match(/<html\b([^>]*)>/i);
  const attrs = htmlTagMatch?.[1] ?? '';

  const dirMatch = attrs.match(/(?:^|\s)dir\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const langMatch = attrs.match(/(?:^|\s)lang\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const dir = dirMatch ? (dirMatch[1] ?? dirMatch[2] ?? dirMatch[3] ?? null) : null;
  const lang = langMatch ? (langMatch[1] ?? langMatch[2] ?? langMatch[3] ?? null) : null;
  const hasRoot = /<div\b[^>]*?(?:^|\s)id\s*=\s*(?:"root"|'root'|root(?:\s|$|>))[^>]*>/i.test(
    htmlWithoutComments,
  );

  if (options.throwOnMismatch !== false) {
    assert.equal(dir, 'rtl', `Expected <html dir="rtl"> in ${indexHtmlPath}, got ${String(dir)}`);
    assert.equal(lang, 'ar-EG', `Expected <html lang="ar-EG"> in ${indexHtmlPath}, got ${String(lang)}`);
    assert.equal(hasRoot, true, `Expected <div id="root"> in ${indexHtmlPath}`);
  }

  return { dir, lang, hasRoot };
}

function walkFilesRecursively(dirPath: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFilesRecursively(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

export function scanBundleForForbiddenSymbols(
  distDir: string = path.resolve(REPO_ROOT, 'dist'),
  options: { extraSymbols?: Array<string | RegExp> } = {},
): BundleScanResult {
  if (!fs.existsSync(distDir) || !fs.statSync(distDir).isDirectory()) {
    throw new Error(`dist directory not found at "${distDir}"; run "npm run build" first.`);
  }

  const patterns: Array<{ label: string; regex: RegExp }> = [
    { label: 'SERVICE_ROLE', regex: /SERVICE_ROLE/ },
    { label: 'SUPABASE_SECRET_KEY', regex: /SUPABASE_SECRET_KEY/ },
    { label: 'agent_execute_proposal', regex: /agent_execute_proposal/ },
    { label: 'pglite', regex: /pglite/i },
  ];

  for (const extra of options.extraSymbols ?? []) {
    if (typeof extra === 'string') {
      patterns.push({
        label: extra,
        regex: new RegExp(extra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      });
    } else {
      patterns.push({
        label: extra.source,
        regex: new RegExp(extra.source, extra.flags.replace(/g/g, '')),
      });
    }
  }

  const files = walkFilesRecursively(distDir);
  const violations: BundleViolation[] = [];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    const relFile = path.relative(distDir, filePath) || path.basename(filePath);

    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx];
      for (const pat of patterns) {
        const match = pat.regex.exec(lineText);
        if (match) {
          const start = Math.max(0, match.index - 40);
          const end = Math.min(lineText.length, match.index + match[0].length + 40);
          violations.push({
            file: relFile,
            symbol: pat.label,
            line: idx + 1,
            snippet: lineText.slice(start, end),
          });
        }
      }
    }
  }

  return {
    clean: violations.length === 0,
    filesScanned: files.length,
    violations,
  };
}

export function assertCleanBundle(
  distDir: string = path.resolve(REPO_ROOT, 'dist'),
  options: { extraSymbols?: Array<string | RegExp> } = {},
): BundleScanResult {
  const result = scanBundleForForbiddenSymbols(distDir, options);
  if (!result.clean) {
    const summary = result.violations
      .slice(0, 10)
      .map((v) => `${v.file}:${v.line} [${v.symbol}] ...${v.snippet}...`)
      .join('\n');
    throw new Error(
      `Bundle hygiene scan failed in "${distDir}" (${result.violations.length} violation(s) across ${result.filesScanned} file(s)):\n${summary}`,
    );
  }
  return result;
}
