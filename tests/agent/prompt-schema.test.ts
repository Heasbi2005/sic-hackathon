/**
 * Phase 2 — the prompt must describe the real tool contracts: optional fields
 * stay optional, refined schemas keep their object shape, and enums are shown.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { systemPrompt, toolCatalogue, zodToJsonSchema } from '../../src/agent/core/prompts.ts';
import { TOOL_REGISTRY, getToolMeta } from '../../src/agent/tools/registry.ts';

type JsonSchema = Record<string, unknown>;
type ObjectSchema = JsonSchema & {
  properties: Record<string, JsonSchema>;
  required: string[];
};

function schemaFor(tool: string): ObjectSchema {
  const meta = getToolMeta(tool);
  assert.ok(meta, `unknown tool ${tool}`);
  const schema = zodToJsonSchema(meta.inputSchema) as ObjectSchema;
  assert.equal(schema.type, 'object', `${tool} must render as an object`);
  return schema;
}

describe('prompt tool schema rendering', () => {
  test('optional search fields are not reported as required', () => {
    const schema = schemaFor('inventory.search_products');
    assert.deepEqual(schema.required, []);
    assert.equal(schema.properties.query.optional, true);
    assert.equal(schema.properties.limit.optional, true);
  });

  test('refined schemas keep their object shape instead of collapsing to string', () => {
    const schema = schemaFor('inventory.get_stock');
    assert.equal(schema.type, 'object');
    assert.deepEqual(schema.required, []);
    assert.ok(schema.properties.item_record_id);
    assert.ok(schema.properties.item_record_ids);
    assert.equal(schema.properties.item_record_ids.type, 'array');
  });

  test('only genuinely mandatory stock-adjustment fields are required', () => {
    const schema = schemaFor('inventory.stock_adjustment');
    assert.deepEqual(schema.required, ['item_record_id', 'delta']);
    assert.equal(schema.properties.reason.optional, true);
    assert.equal(schema.properties.expected_balance.optional, true);
    assert.equal(schema.properties.delta.type, 'string');
    assert.match(String(schema.properties.delta.pattern), /\^/);
  });

  test('nested object arrays preserve their own required lists', () => {
    const schema = schemaFor('inventory.bulk_price_change');
    assert.deepEqual(schema.required, ['updates']);
    const updates = schema.properties.updates as {
      type: string;
      items: ObjectSchema;
      minItems?: number;
      maxItems?: number;
    };
    assert.equal(updates.type, 'array');
    assert.equal(updates.minItems, 1);
    assert.equal(updates.maxItems, 200);
    assert.deepEqual(updates.items.required, ['item_record_id']);
    assert.equal(updates.items.properties.sale_price.optional, true);
  });

  test('update tools require the record id, not every optional field', () => {
    const schema = schemaFor('customers.update');
    assert.deepEqual(schema.required, ['record_id']);
    assert.equal(schema.properties.name.optional, true);
    assert.equal(schema.properties.notes.optional, true);
  });

  test('write contracts list their true required fields and enums', () => {
    const schema = schemaFor('payment_vouchers.create');
    assert.deepEqual(schema.required, ['direction', 'party_type', 'party_name', 'amount']);
    assert.deepEqual(schema.properties.direction.enum, ['IN', 'OUT']);
    assert.deepEqual(schema.properties.party_type.enum, ['supplier', 'customer', 'delegate', 'other']);
    assert.equal(schema.properties.payment_method.optional, true);
  });

  test('parameter descriptions carry length and range constraints', () => {
    const schema = schemaFor('stock_in.create');
    assert.deepEqual(schema.required, ['product_id', 'quantity']);
    assert.equal(schema.properties.quantity.type, 'integer');
    assert.equal(schema.properties.quantity.minimum, 1);
    assert.equal(schema.properties.quantity.maximum, 1_000_000);
    assert.equal(schema.properties.notes.maxLength, 1_000);
  });
});

describe('prompt catalogue output', () => {
  test('every tool renders a parameters object', () => {
    const catalogue = toolCatalogue(TOOL_REGISTRY);
    for (const tool of TOOL_REGISTRY) {
      assert.ok(catalogue.includes(`### ${tool.name}`), `missing ${tool.name}`);
    }
    assert.ok(!catalogue.includes('parameters: {"type":"unknown"}'));
  });

  test('system prompt sets a humane, grounded operational tone without pretending to browse', () => {
    const prompt = systemPrompt(TOOL_REGISTRY);
    assert.ok(prompt.includes('inventory operations copilot'));
    assert.ok(prompt.includes('warm, respectful, calm and practical'));
    assert.ok(prompt.includes('acknowledge frustration or uncertainty'));
    assert.ok(prompt.includes('No pretend browsing'));
    assert.ok(prompt.includes('You do not have a web-search/Bing tool'));
    assert.match(prompt, /never imply you searched the web/i);
    assert.ok(prompt.includes('never claim success before execution'));
    assert.ok(!prompt.includes('Omit greetings, filler'));
  });
});
