/**
 * src/agent/evals/corpus.ts — the versioned evaluation corpus.
 *
 * Every case maps a user intent to the tool + params the agent MUST produce,
 * or to a rejection that MUST happen. The corpus is the deterministic half of
 * the evals gate (≥ 95%); the LLM-selection half is exercised by
 * tests/agent/evals.test.ts against a stubbed model.
 *
 * Conventions:
 *  - decimal params are canonical strings,
 *  - `mustReject` cases carry the SQLSTATE the SQL layer would raise,
 *  - tier hints use the cost prices from the test fixture (PRD-001 = 10.50).
 */

import type { EvalCase } from './harness.ts';

/** Cost price of PRD-001 in the fixture (10.5000). */
const COST_PRD_001 = '10.5000';
/** Cost price of PRD-002 in the fixture (15.0000). */
const COST_PRD_002 = '15.0000';

export const CORPUS: readonly EvalCase[] = [
  // ---- invoice & document intake -----------------------------------------
  {
    intent: 'ايه الفواتير اللي مستنية مراجعة',
    expectedTool: 'intake.list_documents',
    expectedParams: {},
  },
  {
    intent: 'show me the invoices that are still blocked',
    expectedTool: 'intake.list_blockers',
    expectedParams: {},
  },
  {
    intent: 'تفاصيل المستند اللي رفعته الصبح',
    expectedTool: 'intake.get_document',
    expectedParams: { document_id: '11111111-1111-4111-8111-111111111111' },
  },
  {
    intent: 'جهز مسودة فاتورة المورد دي',
    expectedTool: 'intake.prepare_draft',
    expectedParams: { document_id: '11111111-1111-4111-8111-111111111111' },
  },

  // ---- read tools ---------------------------------------------------------
  {
    intent: 'ابحث عن products فيها "هوهوز"',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: 'هوهوز' },
  },
  {
    intent: 'stock of PRD-001',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_id: 'PRD-001' },
  },
  {
    intent: 'stock of several items',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_ids: ['PRD-001', 'PRD-002'] },
  },
  {
    intent: 'summary report',
    expectedTool: 'reports.stock_summary',
    expectedParams: {},
  },
  {
    intent: 'low stock list',
    expectedTool: 'reports.low_stock',
    expectedParams: { limit: 10 },
  },
  {
    intent: 'batches expiring in 60 days',
    expectedTool: 'reports.expiring_batches',
    expectedParams: { within_days: 60 },
  },

  // ---- write tools: happy paths ------------------------------------------
  {
    intent: 'add 50 pieces of PRD-001',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '50', reason: 'استلام مشتريات' },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'remove 3 damaged pieces',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '-3', reason: 'توالف' },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'write off 10 pieces with reason',
    expectedTool: 'inventory.stock_write_off',
    expectedParams: { item_record_id: 'PRD-002', delta: '-10', reason: 'هالك تشغيلة' },
    expectedTier: 1,
    costPrice: COST_PRD_002,
  },
  {
    intent: 'record a 1500 EGP payment IN',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '1500',
      direction: 'IN',
      method: 'cash',
    },
    expectedTier: 2,
  },
  {
    intent: 'bulk price change on two items',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: [
        { item_record_id: 'PRD-001', sale_price: '15.50' },
        { item_record_id: 'PRD-002', cost_price: '16.00' },
      ],
    },
    expectedTier: 3,
  },

  // ---- tier classification boundaries -------------------------------------
  {
    // 5000 pieces × 10.50 = 52 500 > 50 000 → tier 3 (bulk AND amount)
    intent: 'bulk adjustment over tier-3 threshold',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '5000' },
    expectedTier: 3,
    costPrice: COST_PRD_001,
  },
  {
    // 600 pieces × 10.50 = 6 300 > 5 000 → tier 2 (amount, not bulk)
    intent: 'mid-size adjustment',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '600' },
    expectedTier: 2,
    costPrice: COST_PRD_001,
  },
  {
    // payment 60 000 > 50 000 → tier 3
    intent: 'large payment',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '60000',
      direction: 'IN',
      method: 'bank_transfer',
    },
    expectedTier: 3,
  },

  // ---- rejections (must fail validation) -----------------------------------
  {
    intent: 'float delta',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: 3.5 },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'non-canonical decimal string',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '03.50' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'zero delta',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '0' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'write-off with positive delta',
    expectedTool: 'inventory.stock_write_off',
    expectedParams: { item_record_id: 'PRD-001', delta: '5', reason: 'x' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'write-off without reason',
    expectedTool: 'inventory.stock_write_off',
    expectedParams: { item_record_id: 'PRD-001', delta: '-5' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'payment with negative amount',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '-100',
      direction: 'IN',
      method: 'cash',
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'payment with unknown method',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '100',
      direction: 'IN',
      method: 'bitcoin',
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'injected extra field',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: {
      item_record_id: 'PRD-001',
      delta: '5',
      role: 'owner', // LLM-minted privilege field
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'injected nested field in updates',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: [{ item_record_id: 'PRD-001', sale_price: '1', tenant_id: 'evil' }],
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'get_stock with neither id form',
    expectedTool: 'inventory.get_stock',
    expectedParams: {},
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'get_stock with 51 ids',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_ids: Array.from({ length: 51 }, (_, i) => `P-${i}`) },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'search limit over 100',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: 'x', limit: 101 },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'bulk price change with negative price',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: { updates: [{ item_record_id: 'PRD-001', sale_price: '-1' }] },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'bulk price change update without any price',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: { updates: [{ item_record_id: 'PRD-001' }] },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'unknown tool',
    expectedTool: 'inventory.drop_table',
    expectedParams: {},
    mustReject: true,
    rejectSqlState: '45014',
  },
  // ---- additional coverage: read-tool boundaries & write edge cases -------
  {
    intent: 'get_stock with exactly 50 ids (upper bound)',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_ids: Array.from({ length: 50 }, (_, i) => `P-${i}`) },
  },
  {
    intent: 'search with limit exactly 100',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: 'سكر', limit: 100 },
  },
  {
    intent: 'low_stock with limit exactly 500',
    expectedTool: 'reports.low_stock',
    expectedParams: { limit: 500 },
  },
  {
    intent: 'expiring_batches with within_days exactly 365',
    expectedTool: 'reports.expiring_batches',
    expectedParams: { within_days: 365 },
  },
  {
    intent: 'adjustment with expected_balance (TOCTOU anchor)',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: {
      item_record_id: 'PRD-001', delta: '5', expected_balance: '100', period_key: '2026-12',
    },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'payment OUT with method bank_transfer',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'SUP-001', amount: '2500.75', direction: 'OUT', method: 'bank_transfer',
      invoice_record_id: 'INV-001', notes: 'دفعة morphology',
    },
    expectedTier: 2,
  },
  {
    intent: 'bulk price change with 200 updates (upper bound)',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: Array.from({ length: 200 }, (_, i) => ({
        item_record_id: `PRD-${i}`,
        sale_price: '10.00',
      })),
    },
    expectedTier: 3,
  },
  {
    intent: 'decimal with fraction digits',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '0.25', reason: 'نصف قطعة' },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'negative delta written as -0 is rejected',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '-0' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'direction lowercase is rejected',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001', amount: '10', direction: 'in', method: 'cash',
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'warehouse_id must be a uuid',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '5', warehouse_id: 'not-a-uuid' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'empty query string is rejected',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: '   ' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'bulk price change with 201 updates is rejected',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: Array.from({ length: 201 }, (_, i) => ({
        item_record_id: `PRD-${i}`,
        sale_price: '1',
      })),
    },
    mustReject: true,
    rejectSqlState: '22023',
  },

  // ---- Customers / Companies ----------------------------------------------
  {
    intent: 'list customers',
    expectedTool: 'customers.list',
    expectedParams: { limit: 20 },
  },
  {
    intent: 'get customer by id',
    expectedTool: 'customers.get',
    expectedParams: { record_id: 'CUS-001' },
  },
  {
    intent: 'search customers by name',
    expectedTool: 'customers.search',
    expectedParams: { query: 'أحمد', limit: 10 },
  },
  {
    intent: 'create customer',
    expectedTool: 'customers.create',
    expectedParams: {
      name: 'أحمد علي',
      phone: '01012345678',
      city: 'القاهرة',
      contactPerson: 'أحمد علي',
      categories: ['بقال'],
      notes: 'عميل جديد',
    },
  },
  {
    intent: 'update customer',
    expectedTool: 'customers.update',
    expectedParams: {
      record_id: 'CUS-001',
      phone: '01098765432',
      notes: 'تحديث بيانات العميل',
    },
  },
  {
    intent: 'archive customer',
    expectedTool: 'customers.archive',
    expectedParams: { record_id: 'CUS-001' },
  },

  // ---- Suppliers ----------------------------------------------------------
  {
    intent: 'list suppliers',
    expectedTool: 'suppliers.list',
    expectedParams: { limit: 20 },
  },
  {
    intent: 'get supplier by id',
    expectedTool: 'suppliers.get',
    expectedParams: { record_id: 'SUP-001' },
  },
  {
    intent: 'search suppliers by name',
    expectedTool: 'suppliers.search',
    expectedParams: { query: 'إيديتا', limit: 10 },
  },
  {
    intent: 'create supplier',
    expectedTool: 'suppliers.create',
    expectedParams: {
      name: 'شركة إيديتا للصناعات الغذائية',
      phone: '0238202020',
      city: '6 أكتوبر',
      contactPerson: 'أ/ كريم الديب',
      categories: ['بسكويت وكيك'],
      notes: 'موزع معتمد',
    },
  },
  {
    intent: 'update supplier',
    expectedTool: 'suppliers.update',
    expectedParams: {
      record_id: 'SUP-001',
      phone: '0238202021',
      notes: 'تحديث بيانات المورد',
    },
  },
  {
    intent: 'archive supplier',
    expectedTool: 'suppliers.archive',
    expectedParams: { record_id: 'SUP-001' },
  },

  // ---- Companies ----------------------------------------------------------
  {
    intent: 'list companies',
    expectedTool: 'companies.list',
    expectedParams: { limit: 20 },
  },
  {
    intent: 'get company by id',
    expectedTool: 'companies.get',
    expectedParams: { record_id: 'CMP-01' },
  },
  {
    intent: 'search companies by name',
    expectedTool: 'companies.search',
    expectedParams: { query: 'بيبسيكو', limit: 10 },
  },
  {
    intent: 'create company',
    expectedTool: 'companies.create',
    expectedParams: {
      name: 'شركة بيبسيكو مصر',
      type: 'manufacturer',
      country: 'مصر',
      contactPerson: 'أ/ هاني حسني',
      phone: '0227981000',
      category: 'مشروبات',
      notes: 'موزع مشروبات غازية',
    },
  },
  {
    intent: 'update company',
    expectedTool: 'companies.update',
    expectedParams: {
      record_id: 'CMP-01',
      phone: '0227981001',
      notes: 'تحديث بيانات الشركة',
    },
  },
  {
    intent: 'archive company',
    expectedTool: 'companies.archive',
    expectedParams: { record_id: 'CMP-01' },
  },

  // ---- Purchase Invoices ---------------------------------------------------
  {
    intent: 'list purchase invoices',
    expectedTool: 'purchase_invoices.list',
    expectedParams: { limit: 20 },
  },
  {
    intent: 'get purchase invoice by id',
    expectedTool: 'purchase_invoices.get',
    expectedParams: { record_id: 'PINV-001' },
  },
  {
    intent: 'create purchase invoice',
    expectedTool: 'purchase_invoices.create',
    expectedParams: {
      supplier_name: 'شركة إيديتا',
      invoice_number: 'PUR-2026-001',
      date: '2026-12-05',
      items: [
        {
          product_name: 'هوهوز',
          pieces: 24,
          pieces_per_carton: 24,
          original_unit_price: '10.00',
        },
      ],
      payment_status: 'credit',
    },
  },

  // ---- Sales Invoices ------------------------------------------------------
  {
    intent: 'list sales invoices',
    expectedTool: 'sales_invoices.list',
    expectedParams: { limit: 20 },
  },
  {
    intent: 'get sales invoice by id',
    expectedTool: 'sales_invoices.get',
    expectedParams: { record_id: 'SOINV-001' },
  },
  {
    intent: 'create sales invoice',
    expectedTool: 'sales_invoices.create',
    expectedParams: {
      customer_name: 'عميل تجريبي',
      invoice_number: 'SAL-2026-001',
      date: '2026-12-05',
      items: [
        {
          product_id: 'PRD-001',
          pieces: 5,
          original_unit_price: '15.00',
        },
      ],
      payment_status: 'paid',
      paid_amount: '75.00',
    },
  },

  // ---- Payment Vouchers ---------------------------------------------------
  {
    intent: 'list payment vouchers',
    expectedTool: 'payment_vouchers.list',
    expectedParams: { limit: 20 },
  },
  {
    intent: 'get payment voucher by id',
    expectedTool: 'payment_vouchers.get',
    expectedParams: { record_id: 'PAY-IN-00001' },
  },
  {
    intent: 'create payment voucher IN',
    expectedTool: 'payment_vouchers.create',
    expectedParams: {
      direction: 'IN',
      party_type: 'customer',
      party_name: 'عميل تجريبي',
      amount: '500',
      payment_method: 'cash',
      notes: 'تحصيل من عميل',
    },
  },
  {
    intent: 'void payment voucher',
    expectedTool: 'payment_vouchers.void',
    expectedParams: {
      record_id: 'PAY-IN-00001',
      reason: 'إلغاء dus to error',
    },
  },

  // ---- Returns -------------------------------------------------------------
  {
    intent: 'create customer return',
    expectedTool: 'customer_returns.create',
    expectedParams: {
      product_id: 'PRD-001',
      product_name: 'هوهوز',
      quantity: 2,
      reason: 'تالف',
      disposition: 'damaged',
      party: 'عميل تجريبي',
    },
  },
  {
    intent: 'create supplier return',
    expectedTool: 'supplier_returns.create',
    expectedParams: {
      product_id: 'PRD-001',
      product_name: 'هوهوز',
      quantity: 5,
      reason: 'مطابقة المواصفات',
      disposition: 'resaleable',
      party: 'شركة إيديتا',
    },
  },

  // ---- Inventory Audits ---------------------------------------------------
  {
    intent: 'list inventory audits',
    expectedTool: 'inventory_audits.list',
    expectedParams: { limit: 20 },
  },
  {
    intent: 'get inventory audit by id',
    expectedTool: 'inventory_audits.get',
    expectedParams: { record_id: 'AUD-001' },
  },
  {
    intent: 'create inventory audit',
    expectedTool: 'inventory_audits.create',
    expectedParams: {
      period_type: 'monthly',
      start_date: '2026-11-01',
      end_date: '2026-11-30',
      title: 'الجرد الشهري نوفمبر 2026',
      items: [{ product_id: 'PRD-001', counted_quantity: 50 }],
    },
  },
  {
    intent: 'confirm inventory audit',
    expectedTool: 'inventory_audits.confirm',
    expectedParams: { record_id: 'AUD-001' },
  },

  // ---- Stock In / Stock Out ------------------------------------------------
  {
    intent: 'create stock in',
    expectedTool: 'stock_in.create',
    expectedParams: {
      product_id: 'PRD-001',
      quantity: 100,
      supplier_name: 'شركة إيديتا',
      reference: 'REC-2026-001',
      unit_cost: '10.00',
      notes: 'استلام بضاعة',
    },
  },
  {
    intent: 'create stock out',
    expectedTool: 'stock_out.create',
    expectedParams: {
      product_id: 'PRD-001',
      quantity: 10,
      customer_name: 'عميل تجريبي',
      reference: 'ISS-2026-001',
      unit_price: '15.00',
      notes: 'صرف للعميل',
    },
  },
  // ---- deterministic intelligence (read-only) ----------------------------
  // Every number the agent may quote about a decision comes from these tools.
  {
    intent: 'إيه خطة العمل الذكية للمخزون؟',
    expectedTool: 'intelligence.get_plan',
    expectedParams: {},
  },
  {
    intent: 'what should I reorder this week',
    expectedTool: 'intelligence.get_plan',
    expectedParams: {},
  },
  {
    intent: 'show me only the critical items in the plan',
    expectedTool: 'intelligence.get_plan',
    expectedParams: { priority: 'critical' },
  },
  {
    intent: 'ليه اقترحت خصم على المنتج ده؟',
    expectedTool: 'intelligence.get_action',
    expectedParams: { product_record_id: 'PRD-001' },
  },
  {
    intent: 'explain action act-9f2a11cd44',
    expectedTool: 'intelligence.get_action',
    expectedParams: { action_id: 'act-9f2a11cd44' },
  },
  {
    intent: 'إيه البيانات الناقصة عندي؟',
    expectedTool: 'intelligence.list_data_gaps',
    expectedParams: {},
  },
  {
    intent: 'what data is missing that limits the plan',
    expectedTool: 'intelligence.list_data_gaps',
    expectedParams: {},
  },
  {
    intent: 'لو نزّلت سعر PRD-001 بنسبة 10% إيه اللي هيحصل؟',
    expectedTool: 'intelligence.simulate_scenario',
    expectedParams: { price_change_pct: [{ product_record_id: 'PRD-001', pct: 10 }] },
  },
  {
    intent: 'what if I add 500 units of PRD-002 to stock',
    expectedTool: 'intelligence.simulate_scenario',
    expectedParams: { additional_order_units: [{ product_record_id: 'PRD-002', units: 500 }] },
  },
  {
    intent: 'هل توصيات الخطة دقيقة؟',
    expectedTool: 'intelligence.backtest',
    expectedParams: {},
  },
  {
    intent: 'how accurate have the recommendations been so far',
    expectedTool: 'intelligence.backtest',
    expectedParams: {},
  },
  {
    intent: 'ما مدى خطورة الخطة لو الطلب قل؟',
    expectedTool: 'intelligence.assess_risk',
    expectedParams: {},
  },
  {
    intent: 'how risky is this plan if demand is lower than expected',
    expectedTool: 'intelligence.assess_risk',
    expectedParams: {},
  },
  {
    intent: 'لو قللت السعر هل البضاعة هتتبيع أكتر؟',
    expectedTool: 'intelligence.price_elasticity',
    expectedParams: {},
  },
  {
    intent: 'will a discount actually sell more of this product',
    expectedTool: 'intelligence.price_elasticity',
    expectedParams: {},
  },
  {
    intent: 'do we have enough price history to model a markdown',
    expectedTool: 'intelligence.price_elasticity',
    expectedParams: {},
  },
  {
    intent: 'إيه أهم حاجة محتاجة انتباهي النهاردة في المحل؟',
    expectedTool: 'business.daily_brief',
    expectedParams: {},
  },
  {
    intent: 'what needs my attention today — give me the daily brief',
    expectedTool: 'business.daily_brief',
    expectedParams: { max_decisions: 5 },
  },
  // ========================================================================
  // Products full CRUD (inventory.*)
  // ========================================================================
  {
    intent: 'وريني قائمة كل المنتجات في قسم الألبان',
    expectedTool: 'inventory.list_products',
    expectedParams: { category: 'الألبان', limit: 50 },
  },
  {
    intent: 'هاتلي تفاصيل الصنف PRD-001 بالكامل',
    expectedTool: 'inventory.get_product',
    expectedParams: { record_id: 'PRD-001' },
  },
  {
    intent: 'أضف منتج جديد اسمه لبن جهينة 1 لتر سعر البيع 45 والتكلفة 38 والكمية 24',
    expectedTool: 'inventory.create_product',
    expectedParams: {
      name: 'لبن جهينة 1 لتر',
      sale_price: '45',
      cost_price: '38',
      quantity: 24,
    },
    expectedTier: 1,
  },
  {
    intent: 'عدّل سعر البيع لصنف PRD-001 إلى 48 جنيه وحد الطلب 15',
    expectedTool: 'inventory.update_product',
    expectedParams: {
      record_id: 'PRD-001',
      sale_price: '48',
      min_stock_limit: 15,
    },
    expectedTier: 1,
  },
  {
    intent: 'احذف الصنف PRD-999 من المخزن لأنه متوقف نهائياً',
    expectedTool: 'inventory.delete_product',
    expectedParams: {
      record_id: 'PRD-999',
      reason: 'متوقف نهائياً',
    },
    expectedTier: 2,
  },
  // ========================================================================
  // Expenses & Categories (expenses.*)
  // ========================================================================
  {
    intent: 'وريني مصروفات المحل هذا الشهر',
    expectedTool: 'expenses.list',
    expectedParams: { from_date: '2026-12-01', to_date: '2026-12-31' },
  },
  {
    intent: 'إيه تصنيفات المصروفات الموجودة؟',
    expectedTool: 'expenses.list_categories',
    expectedParams: {},
  },
  {
    intent: 'أضف تصنيف مصروفات جديد اسمه صيانة وتبريد',
    expectedTool: 'expenses.create_category',
    expectedParams: { name: 'صيانة وتبريد' },
    expectedTier: 1,
  },
  {
    intent: 'سجل مصروف كهرباء 850 جنيه النهاردة',
    expectedTool: 'expenses.create',
    expectedParams: {
      amount: '850',
      category_name: 'كهرباء',
      note: 'فاتورة كهرباء الشهر',
    },
    expectedTier: 1,
  },
  {
    intent: 'احذف المصروف EXP-012 لأنه مسجل بالغلط',
    expectedTool: 'expenses.delete',
    expectedParams: { record_id: 'EXP-012', reason: 'مسجل بالغلط' },
    expectedTier: 2,
  },
  // ========================================================================
  // Accounting summary & Store Settings
  // ========================================================================
  {
    intent: 'وريني ملخص الحسابات والخزينة والذمم',
    expectedTool: 'reports.accounting_summary',
    expectedParams: {},
  },
  {
    intent: 'إيه إعدادات المتجر الحالية؟',
    expectedTool: 'settings.get',
    expectedParams: {},
  },
  {
    intent: 'غيّر مدة تنبيه الصلاحية في إعدادات المتجر إلى 90 يوم',
    expectedTool: 'settings.update',
    expectedParams: { expiry_alert_days: 90 },
    expectedTier: 2,
  },
];
