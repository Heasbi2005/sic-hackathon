/**
 * tests/agent/deterministic-port.test.ts — regression guard for the
 * keyless Arabic/English keyword port (src/api/agent/model.ts).
 *
 * The evals suite measures the CONTRACT layer with a scripted model; this
 * suite measures the port itself: intent routing + entity resolution against
 * a fake search that mimics the SQL semantics (ONE contiguous
 * `name_norm LIKE %query%` substring match — multi-token queries only work
 * when they appear contiguously inside the product name).
 *
 * Live-fire bug this guards: "اخصم 5 من صابون لوكس 120 جم" used to search
 * for the raw residual "5 من صابون لوكس 120 جم" (delta + preposition glued
 * to the name) and resolved nothing.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { createDeterministicModelPort } from '../../src/api/agent/model.ts';
import { stripDecorativeEmojis } from '../../src/components/agent/AgentMessageContent.tsx';
import type { AgentContext, PreviewResponse } from '../../src/agent/core/types.ts';

interface SeededProduct {
  record_id: string;
  code: string;
  name: string;
}

const PRODUCTS: SeededProduct[] = [
  { record_id: 'PRD-LUX-120', code: 'LX-120', name: 'صابون لوكس 120 جم' },
  { record_id: 'PRD-ARI-200', code: 'AR-200', name: 'صابون أرياح 200 جم' },
  { record_id: 'PRD-OIL-1L', code: 'OL-1000', name: 'زيت عافية 1 لتر' },
];

/** Fake ctx: `inventory.search_products` behaves like the SQL LIKE match. */
function fakeCtx(): { ctx: AgentContext; searches: string[] } {
  const searches: string[] = [];
  const ctx = {
    tenantId: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4333-8444-555555555555',
    appUserId: 'USR-ADMIN-01',
    role: 'admin',
    ports: {
      async preview(tool: string, params: Record<string, unknown>): Promise<PreviewResponse> {
        if (tool === 'inventory.search_products') {
          const query = String(params.query ?? '');
          searches.push(query);
          const rows = PRODUCTS.filter((p) => p.name.includes(query) || p.code.includes(query));
          return { ok: true, mode: 'read', tool, result: rows } as PreviewResponse;
        }
        return { ok: true, mode: 'read', tool, result: {} } as PreviewResponse;
      },
      async execute() {
        throw new Error('not used');
      },
      async recordApproval() {
        throw new Error('not used');
      },
      async reverse() {
        throw new Error('not used');
      },
      async report() {
        return {};
      },
    },
  } as unknown as AgentContext;
  return { ctx, searches };
}

describe('deterministic port: intent routing', () => {
  test('stock summary → reports.stock_summary, no entity search', async () => {
    const { ctx, searches } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'ملخص المخزون',
      history: [],
      ctx,
    });
    assert.equal(turn.calls.length, 1);
    assert.equal(turn.calls[0].name, 'reports.stock_summary');
    assert.deepEqual(searches, []);
  });

  test('low-stock phrasing → reports.low_stock', async () => {
    const { ctx } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'ايه الاصناف اللي فيها مخزون منخفض',
      history: [],
      ctx,
    });
    assert.equal(turn.calls[0].name, 'reports.low_stock');
  });
});

describe('deterministic port: entity resolution (contiguous LIKE match)', () => {
  test('"اخصم 5 من صابون لوكس 120 جم" resolves through the preposition split', async () => {
    const { ctx, searches } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'اخصم 5 من صابون لوكس 120 جم',
      history: [],
      ctx,
    });
    // The query must NOT contain the delta number or the preposition.
    assert.ok(searches.length >= 1, 'a search must run');
    assert.ok(
      !searches.some((q) => q.includes('من ') || q.startsWith('5 ')),
      `search polluted by delta/preposition: ${JSON.stringify(searches)}`,
    );
    assert.equal(turn.calls.length, 1);
    assert.equal(turn.calls[0].name, 'inventory.stock_adjustment');
    assert.equal(turn.calls[0].params.item_record_id, 'PRD-LUX-120');
    // "اخصم" = deduct → the adjustment delta must go NEGATIVE.
    assert.equal(turn.calls[0].params.delta, '-5');
  });

  test('"اضف 4 من صابون لوكس 120 جم" → positive adjustment delta', async () => {
    const { ctx } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'اضف 4 من صابون لوكس 120 جم',
      history: [],
      ctx,
    });
    assert.equal(turn.calls.length, 1);
    assert.equal(turn.calls[0].name, 'inventory.stock_adjustment');
    assert.equal(turn.calls[0].params.item_record_id, 'PRD-LUX-120');
    assert.equal(turn.calls[0].params.delta, '4');
  });

  test('"ابحث عن صابون لوكس" → get_stock on the single contiguous hit', async () => {
    const { ctx } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'ابحث عن صابون لوكس',
      history: [],
      ctx,
    });
    assert.equal(turn.calls.length, 1);
    assert.equal(turn.calls[0].name, 'inventory.get_stock');
    assert.equal(turn.calls[0].params.item_record_id, 'PRD-LUX-120');
  });

  test('"فين زيت عافية" → prefix strip resolves the product', async () => {
    const { ctx } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'فين زيت عافية',
      history: [],
      ctx,
    });
    assert.equal(turn.calls.length, 1);
    assert.equal(turn.calls[0].name, 'inventory.get_stock');
    assert.equal(turn.calls[0].params.item_record_id, 'PRD-OIL-1L');
  });

  test('ambiguous name lists candidates instead of guessing', async () => {
    const { ctx } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'اخصم من صابون',
      history: [],
      ctx,
    });
    // Both soaps match "صابون" → the port must ask, not pick.
    assert.equal(turn.calls.length, 0);
    assert.match(turn.text, /أيهما تقصد/);
    assert.match(turn.text, /لوكس/);
    assert.match(turn.text, /أرياح/);
  });

  test('write-off phrasing produces a negative delta', async () => {
    const { ctx } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'هالك 3 من زيت عافية 1 لتر',
      history: [],
      ctx,
    });
    assert.equal(turn.calls.length, 1);
    assert.equal(turn.calls[0].name, 'inventory.stock_write_off');
    assert.equal(turn.calls[0].params.item_record_id, 'PRD-OIL-1L');
    assert.equal(turn.calls[0].params.delta, '-3');
  });

  test('unresolvable entity never guesses', async () => {
    const { ctx } = fakeCtx();
    const turn = await createDeterministicModelPort().complete({
      message: 'اخصم 5 من فراولة طازجة',
      history: [],
      ctx,
    });
    assert.equal(turn.calls.length, 0);
    assert.match(turn.text, /لم أتمكن من تحديد الصنف/);
  });
});

describe('formatted emoji-free summaries', () => {
  const EMOJI_TEST_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{23E9}-\u{23FA}]/u;

  test('deterministic summarize produces structured markdown without emojis', async () => {
    const { ctx } = fakeCtx();
    const port = createDeterministicModelPort();
    const emptyLowStock = await port.summarize!({
      message: 'اعرض الأصناف تحت حد الطلب',
      text: '',
      reads: [{ ok: true, mode: 'read', tool: 'reports.low_stock', result: [] }],
      proposals: [],
      ctx,
    });
    assert.ok(!EMOJI_TEST_RE.test(emptyLowStock), `unexpected emoji in: ${emptyLowStock}`);
    assert.match(emptyLowStock, /\*\*حالة المخزون مستقرة\*\*/);

    const stockSummary = await port.summarize!({
      message: 'ملخص المخزون',
      text: '',
      reads: [
        {
          ok: true,
          mode: 'read',
          tool: 'reports.stock_summary',
          result: [{ name: 'شاي', quantity: '10', min_stock_limit: '2', cost_price: '5', sale_price: '8', unit: 'علبة' }],
        },
      ],
      proposals: [],
      ctx,
    });
    assert.ok(!EMOJI_TEST_RE.test(stockSummary), `unexpected emoji in: ${stockSummary}`);
    assert.match(stockSummary, /\*\*ملخص المخزون\*\*/);
    assert.match(stockSummary, /\n- /);
  });

  test('stripDecorativeEmojis removes default icons while keeping Arabic text intact', () => {
    const raw = '📊 مفيش أي أصناف ناقصة\n\n🟢 اطمن، كل الأصناف متوفرة.';
    const cleaned = stripDecorativeEmojis(raw);
    assert.equal(cleaned, 'مفيش أي أصناف ناقصة\n\nاطمن، كل الأصناف متوفرة.');
  });
});