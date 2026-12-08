/**
 * tests/unit/approval_readability.test.ts
 *
 * An approval card is the last screen before money or stock moves. Whatever it
 * shows has to be readable by a shop owner, in their language, or the approval
 * is theatre.
 *
 * Before this test existed:
 *  - 13 of the 16 tools that need a human decision had no name at all, so the
 *    inbox showed raw ids (`purchase_invoices.create`) as the title;
 *  - the parameter table printed database column names (`invoice_record_id`,
 *    `unit_cost`) rather than the words on the paper the user is holding.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { TOOL_REGISTRY } from '../../src/agent/tools/registry';
import {
  approvalTools,
  executedPath,
  executedRecordId,
  hasToolLabel,
  paramLabel,
  toolLabel,
} from '../../src/components/agent/approvalLabels';

/** Screaming-snake identifiers that must never reach a human's eyes. */
const RAW_ID = /^[a-z0-9_]+(\.[a-z0-9_]+)?$/;

describe('approval readability', () => {
  test('every tool that can need a decision has a name in both languages', () => {
    const tools = approvalTools();
    assert.ok(tools.length >= 16, `expected the write surface, got ${tools.length} tools`);

    const missing = tools.filter(tool => !hasToolLabel(tool));
    assert.deepEqual(missing, [], `these tools would show a raw id on an approval card: ${missing.join(', ')}`);

    for (const tool of tools) {
      for (const locale of ['ar', 'en'] as const) {
        const label = toolLabel(tool, locale);
        assert.ok(label && label !== tool, `${tool} has no ${locale} label`);
        assert.ok(!RAW_ID.test(label), `${tool} ${locale} label looks like an identifier: ${label}`);
      }
    }
  });

  test('tool names are distinct per language, so two actions cannot be confused', () => {
    const tools = approvalTools();
    for (const locale of ['ar', 'en'] as const) {
      const labels = tools.map(tool => toolLabel(tool, locale));
      assert.equal(new Set(labels).size, labels.length, `duplicate ${locale} labels: ${labels.join(' | ')}`);
    }
  });

  test('every parameter a write tool accepts has a human label in both languages', () => {
    // Write tools only: a read tool's filters (horizon_days, minimum_r2, …) are
    // never printed on an approval card. Every field of an actual proposal is.
    const keys = new Set<string>();
    for (const tool of TOOL_REGISTRY.filter(entry => entry.mode === 'write')) {
      const shape = (tool.inputSchema as unknown as { shape?: Record<string, unknown> }).shape ?? {};
      for (const key of Object.keys(shape)) keys.add(key);
    }
    assert.ok(keys.size > 40, 'input schemas were not read');

    const unlabelled: string[] = [];
    for (const key of keys) {
      for (const locale of ['ar', 'en'] as const) {
        const label = paramLabel(key, locale);
        if (label === key) unlabelled.push(`${key} (${locale})`);
      }
    }
    assert.deepEqual(unlabelled, [], `parameters with no human label: ${unlabelled.join(', ')}`);
  });

  test('labels are Arabic where the user reads Arabic, not a copy of the key', () => {
    assert.equal(toolLabel('purchase_invoices.create', 'ar'), 'فاتورة مشتريات جديدة (استلام بضاعة)');
    assert.equal(paramLabel('invoice_record_id', 'ar'), 'الفاتورة');
    assert.equal(paramLabel('unit_cost', 'ar'), 'سعر التكلفة');
    // Unknown keys still degrade safely rather than printing "undefined".
    assert.equal(paramLabel('made_up_key', 'ar'), 'made_up_key');
    assert.equal(toolLabel('made.up.tool', 'ar'), 'made.up.tool');
  });

  test('the two most dangerous actions say what they are, not what they touch', () => {
    // A tier-3 goods receipt and a stock write-off must be unambiguous at a glance.
    assert.match(toolLabel('purchase_invoices.create', 'en'), /purchase invoice/i);
    assert.match(toolLabel('inventory.stock_write_off', 'en'), /write-off/i);
    assert.match(toolLabel('inventory_audits.confirm', 'ar'), /جرد/);
  });
});

describe('decided proposals are not a dead end', () => {
  test('an executed write links to the record it created', () => {
    assert.equal(executedRecordId({ result: { invoice_id: 'PINV-9' } }), 'PINV-9');
    assert.equal(
      executedPath({ tool: 'purchase_invoices.create', result: { invoice_id: 'PINV-9' } }),
      '/purchases/invoices',
    );
    assert.equal(
      executedPath({ tool: 'customers.create', result: { customer_id: 'CUS-3' } }),
      '/customers?customerId=CUS-3',
    );
    assert.equal(
      executedPath({ tool: 'inventory.stock_adjustment', result: { record_id: 'PRD-7' } }),
      '/inventory/movements',
    );
  });

  test('no result means no link, never a guessed one', () => {
    assert.equal(executedRecordId({ result: null }), null);
    assert.equal(executedRecordId({}), null);
    assert.equal(executedPath({ tool: 'purchase_invoices.create' }), '/purchases/invoices');
    assert.equal(executedPath({ tool: 'mystery.tool', result: { id: 'X' } }), null);
  });
});
