import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboardAnalytics } from '../../server/analytics/dashboard';
import { createInventoryRepository, emptyDatabase } from '../../server/inventoryRepository';
import { dashboardCopy } from '../../src/i18n/dashboardCopy';
import { buildDashboardSummaryCsv } from '../../src/utils/dashboardExport';
import { isRouteAllowedForRole } from '../../src/config/navigation';

describe('owner dashboard localization, CSV export, and RBAC drill-down safety', () => {
  const buildFixture = () => {
    const repo = createInventoryRepository(emptyDatabase());
    repo.updateSettings({
      storeName: 'متجر الاختبار',
      openingBalance: { amount: 2500, asOfDate: '2026-06-01' },
      performedBy: 'admin',
    });
    const p = repo.createProduct(
      {
        name: 'لبن كامل الدسم',
        code: 'MLK-1',
        barcode: '6229991',
        category: 'ألبان',
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: 20,
        costPrice: 15,
        salePrice: 25,
        minStockLimit: 5,
        location: 'A1',
      },
      'admin'
    ).product!;
    repo.createStockOutInvoice({
      customerName: 'ماركت الأمل',
      date: '2026-06-14T10:00:00Z',
      paymentStatus: 'partial',
      paidAmount: 100,
      items: [{ productId: p.id, pieces: 10, unitPrice: 25 }],
      performedBy: 'admin',
    });
    return repo.getFullData();
  };

  it('produces complete localized copy in Arabic and English for all alerts and coverage codes', () => {
    const data = computeDashboardAnalytics({
      data: buildFixture(),
      dataVersion: 1,
      role: 'admin',
      range: '30d',
      now: new Date('2026-06-15T12:00:00Z'),
    });

    for (const locale of ['ar', 'en'] as const) {
      const copy = dashboardCopy(locale);
      assert.ok(copy.header.title.length > 0);
      for (const cov of data.coverage) {
        const text = copy.coverageCopy(cov);
        assert.ok(text.title.length > 0, `Missing title for ${cov.code} (${locale})`);
        assert.ok(text.detail.length > 0, `Missing detail for ${cov.code} (${locale})`);
      }
      for (const alert of data.ownerAlerts) {
        const text = copy.alertCopy(alert, data.currency);
        assert.ok(text.title.length > 0, `Missing alert title for ${alert.code} (${locale})`);
        assert.ok(text.reason.length > 0, `Missing alert reason for ${alert.code} (${locale})`);
        assert.ok(text.actionLabel.length > 0, `Missing alert action for ${alert.code} (${locale})`);
      }
    }
  });

  it('exports UTF-8 BOM CSV with profit/cost columns for admin and omits them for viewer', () => {
    const db = buildFixture();
    const now = new Date('2026-06-15T12:00:00Z');
    const copyEn = dashboardCopy('en');

    const adminData = computeDashboardAnalytics({ data: db, dataVersion: 1, role: 'admin', range: '30d', now });
    const adminCsv = buildDashboardSummaryCsv(adminData, copyEn, false);
    assert.ok(adminCsv.startsWith('\uFEFF'));
    assert.ok(adminCsv.includes('Gross Profit'));
    assert.ok(adminCsv.includes('Operating Profit'));
    assert.ok(adminCsv.includes('COGS'));

    const viewerData = computeDashboardAnalytics({ data: db, dataVersion: 1, role: 'viewer', range: '30d', now });
    const viewerCsv = buildDashboardSummaryCsv(viewerData, copyEn, true);
    assert.ok(viewerCsv.startsWith('\uFEFF'));
    assert.equal(viewerCsv.includes('Gross Profit'), false);
    assert.equal(viewerCsv.includes('Operating Profit'), false);
    assert.equal(viewerCsv.includes('COGS'), false);
    assert.equal(viewerCsv.includes('Inventory Value at Cost'), false);
  });

  it('keeps all viewer-accessible drill-down routes allowed for viewer role', () => {
    const readRoutes = [
      '/sales/invoices',
      '/sales/returns',
      '/purchases/invoices',
      '/inventory/items',
      '/inventory/stocktake',
      '/customers',
      '/suppliers',
      '/finance/treasury',
      '/finance/profit-loss',
      '/finance/expenses',
      '/finance/reports',
      '/intelligence',
      '/settings',
    ];
    for (const route of readRoutes) {
      assert.equal(isRouteAllowedForRole(route, 'viewer'), true, `Route ${route} should be readable by viewer`);
    }
    // Write routes remain restricted for viewer
    assert.equal(isRouteAllowedForRole('/sales/new', 'viewer'), false);
    assert.equal(isRouteAllowedForRole('/purchases/new', 'viewer'), false);
  });
});
