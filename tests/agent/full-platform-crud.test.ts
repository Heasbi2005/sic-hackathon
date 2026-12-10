import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentCore } from '../../src/agent/core/agent.ts';
import { getToolMeta, TOOL_REGISTRY } from '../../src/agent/tools/registry.ts';
import { hasToolLabel, approvalTools } from '../../src/components/agent/approvalLabels.ts';
import { recordRouteForTool } from '../../src/config/routes.ts';
import { NATIVE_READ_TOOLS, NATIVE_WRITE_TOOLS } from '../../src/api/agent/appBridge.ts';
import type { AgentContext } from '../../src/agent/core/types.ts';

function fakeContext(role: 'owner' | 'admin' | 'staff' | 'viewer'): AgentContext {
  return {
    tenantId: 't-crud',
    userId: 'u-crud',
    role,
    ports: {
      async preview(tool, params) {
        const meta = getToolMeta(tool);
        if (meta?.mode === 'read') {
          return {
            ok: true,
            mode: 'read',
            tool,
            data: [],
          };
        }
        return {
          ok: true,
          mode: 'write',
          proposal_id: `prop-${tool}`,
          status: (meta?.baseTier ?? 1) <= 1 ? 'approved' : 'pending_approval',
          risk_tier: meta?.baseTier ?? 1,
          payload_hash: 'h'.repeat(64),
          nonce: 'n-1',
          expires_at: new Date(Date.now() + 60_000).toISOString(),
          preview: { tool, params },
        };
      },
      async approve() {
        return {};
      },
      async execute() {
        return {};
      },
      async report() {
        return {};
      },
    },
  };
}

describe('full-platform agent CRUD & settings capabilities', () => {
  test('all new product, expense, accounting, and settings tools are registered in native bridge sets', () => {
    const newReads = [
      'inventory.list_products',
      'inventory.get_product',
      'expenses.list',
      'expenses.list_categories',
      'reports.accounting_summary',
      'settings.get',
    ];
    const newWrites = [
      'inventory.create_product',
      'inventory.update_product',
      'inventory.delete_product',
      'expenses.create_category',
      'expenses.create',
      'expenses.delete',
      'settings.update',
    ];

    for (const tool of newReads) {
      assert.ok(getToolMeta(tool), `missing registry entry for ${tool}`);
      assert.ok(NATIVE_READ_TOOLS.has(tool), `${tool} missing from NATIVE_READ_TOOLS`);
      assert.ok(recordRouteForTool(tool, 'REC-1', 'viewer'), `${tool} has no route link`);
    }
    for (const tool of newWrites) {
      assert.ok(getToolMeta(tool), `missing registry entry for ${tool}`);
      assert.ok(NATIVE_WRITE_TOOLS.has(tool), `${tool} missing from NATIVE_WRITE_TOOLS`);
      assert.ok(hasToolLabel(tool), `${tool} missing bilingual approval label`);
      assert.ok(recordRouteForTool(tool, 'REC-1', 'admin'), `${tool} has no route link`);
    }
  });

  test('every write/tier>=2 tool in TOOL_REGISTRY has bilingual approval labels', () => {
    for (const tool of approvalTools()) {
      assert.ok(hasToolLabel(tool), `tool ${tool} missing ar/en approval label`);
    }
    assert.ok(TOOL_REGISTRY.length >= 65);
  });

  test('staff can create/update products and record expenses, but destructive deletes and settings require admin/owner', async () => {
    const core = new AgentCore();
    const staffCtx = fakeContext('staff');
    const adminCtx = fakeContext('admin');
    const viewerCtx = fakeContext('viewer');

    // Staff can create a product (tier 1)
    const created = await core.call(
      {
        name: 'inventory.create_product',
        params: { name: 'Juice 1L', sale_price: '25', cost_price: '18', quantity: 10 },
      },
      staffCtx,
    );
    assert.equal(created.kind, 'proposal');
    assert.equal(created.envelope.risk_tier, 1);

    // Staff can record an expense (tier 1)
    const exp = await core.call(
      {
        name: 'expenses.create',
        params: { amount: '350', category_name: 'Electricity' },
      },
      staffCtx,
    );
    assert.equal(exp.kind, 'proposal');
    assert.equal(exp.envelope.risk_tier, 1);

    // Staff is blocked from destructive product deletion & settings update (admin/owner only, tier 2)
    await assert.rejects(
      () => core.call({ name: 'inventory.delete_product', params: { record_id: 'PRD-1' } }, staffCtx),
      /45014|role_denied|tool_denied/i,
    );
    await assert.rejects(
      () => core.call({ name: 'settings.update', params: { expiry_alert_days: 90 } }, staffCtx),
      /45014|role_denied|tool_denied/i,
    );

    // Admin gets a tier-2 pending_approval proposal for delete & settings update
    const del = await core.call(
      { name: 'inventory.delete_product', params: { record_id: 'PRD-1', reason: 'Discontinued' } },
      adminCtx,
    );
    assert.equal(del.kind, 'proposal');
    assert.equal(del.envelope.risk_tier, 2);
    assert.equal(del.envelope.status, 'pending_approval');

    const settingsUpdate = await core.call(
      { name: 'settings.update', params: { expiry_alert_days: 90 } },
      adminCtx,
    );
    assert.equal(settingsUpdate.kind, 'proposal');
    assert.equal(settingsUpdate.envelope.risk_tier, 2);

    // Viewer can read products/settings/expenses but cannot write
    const listed = await core.call({ name: 'inventory.list_products', params: {} }, viewerCtx);
    assert.equal(listed.kind, 'read');
    await assert.rejects(
      () => core.call({ name: 'inventory.create_product', params: { name: 'Blocked' } }, viewerCtx),
      /45014|role_denied|tool_denied/i,
    );
  });

  test('strict schemas reject empty updates, zero/negative expense amounts, and injected fields', async () => {
    const core = new AgentCore();
    const adminCtx = fakeContext('admin');

    await assert.rejects(
      () => core.call({ name: 'inventory.update_product', params: { record_id: 'PRD-1' } }, adminCtx),
      /22023|at least one field/i,
    );
    await assert.rejects(
      () => core.call({ name: 'expenses.create', params: { amount: '0' } }, adminCtx),
      /22023|greater than zero/i,
    );
    await assert.rejects(
      () =>
        core.call(
          { name: 'inventory.create_product', params: { name: 'Milk', injected_sql: 'DROP' } as any },
          adminCtx,
        ),
      /22023|Unrecognized key/i,
    );
  });
});
