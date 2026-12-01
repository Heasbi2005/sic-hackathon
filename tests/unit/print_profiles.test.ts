import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildInvoicePdfConfig } from '../../src/utils/pdfExport';
import {
  calculateAutoWidePageWidthMm,
  calculateThermalPageHeightMm,
  resolvePrintProfile,
  resolvePrintProfileName,
  V_INVENTORY_PRINT_PROFILES,
} from '../../src/utils/printProfiles';

const longArabicName =
  'عبوة قهوة عربية فاخرة محمصة بعناية فائقة مع الهيل الطبيعي إصدار الضيافة الكبير جداً';

const salesInvoice = (itemCount: number) => ({
  id: 'SALE-PRINT-1',
  invoiceNumber: 'SINV-PRINT-1',
  customerName: 'سوبر ماركت الاختبار',
  customerPhone: '01001234567',
  date: '2026-11-03T10:30:00.000Z',
  items: Array.from({ length: itemCount }, (_, index) => ({
    id: `ITEM-${index}`,
    productId: `P-${index}`,
    productName: `${longArabicName} ${index + 1}`,
    productCode: `SKU-${index + 1}`,
    pieces: index + 1,
    cartons: 0,
    piecesPerCarton: 1,
    originalUnitPrice: 12.5,
    discountAmount: 0,
    discountPercentage: 0,
    netUnitPrice: 12.5,
    lineNetTotal: (index + 1) * 12.5,
  })),
  itemsCount: itemCount,
  totalPieces: itemCount,
  subtotal: itemCount * 12.5,
  totalDiscount: 0,
  finalTotal: itemCount * 12.5,
  paymentStatus: 'paid',
  status: 'confirmed',
  performedBy: 'مدير النظام',
  createdAt: '2026-11-03T10:30:00.000Z',
});

describe('V-Inventory centralized print profiles', () => {
  test('STANDARD_WIDE is legal landscape with safe business margins', () => {
    const profile = resolvePrintProfile('STANDARD_WIDE');
    assert.equal(profile.orientation, 'landscape');
    assert.equal(profile.pageWidthMm, 355.6);
    assert.equal(profile.pageHeightMm, 215.9);
    assert.ok(profile.marginMm >= 8 && profile.marginMm <= 10);
    assert.ok(profile.contentWidthMm > 330);
  });

  test('legacy A4 requests migrate to STANDARD_WIDE instead of producing A4', () => {
    assert.equal(resolvePrintProfileName({ format: 'a4' }), 'STANDARD_WIDE');
  });

  test('AUTO_WIDE grows for wide inventory/report tables', () => {
    const width = calculateAutoWidePageWidthMm(14, 0);
    assert.ok(width > V_INVENTORY_PRINT_PROFILES.STANDARD_WIDE.pageWidthMm);
    assert.ok(width <= 508);
  });

  test('AUTO_WIDE accounts for intrinsic DOM width without exceeding safe PDF size', () => {
    const width = calculateAutoWidePageWidthMm(9, 2400);
    assert.equal(width, 508);
    const profile = resolvePrintProfile('AUTO_WIDE', {
      columnCount: 9,
      intrinsicContentWidthPx: 2400,
    });
    assert.equal(profile.pageWidthMm, 508);
    assert.ok(profile.renderWidthPx > 1800);
  });

  test('THERMAL_80 uses a true 80mm roll and compact margins', () => {
    const profile = resolvePrintProfile('THERMAL_80');
    assert.equal(profile.pageWidthMm, 80);
    assert.equal(profile.pageHeightMm, null);
    assert.equal(profile.marginMm, 3);
    assert.equal(profile.orientation, 'portrait');
  });

  test('THERMAL_58 is supported only as an explicit narrow profile', () => {
    const profile = resolvePrintProfile('THERMAL_58');
    assert.equal(profile.pageWidthMm, 58);
    assert.equal(profile.marginMm, 2);
    assert.equal(resolvePrintProfileName(), 'STANDARD_WIDE');
  });

  test('thermal height follows content and never falls back to fixed 297mm A4 height', () => {
    const profile = resolvePrintProfile('THERMAL_80');
    const shortHeight = calculateThermalPageHeightMm(450, profile);
    const longHeight = calculateThermalPageHeightMm(4500, profile);
    assert.notEqual(shortHeight, 297);
    assert.ok(longHeight > shortHeight * 5);
  });

  test('small and large sales invoices retain every row and use STANDARD_WIDE', () => {
    const small = buildInvoicePdfConfig(
      { type: 'stock_out', data: salesInvoice(2) as any },
      { profile: 'STANDARD_WIDE' }
    );
    const large = buildInvoicePdfConfig(
      { type: 'stock_out', data: salesInvoice(120) as any },
      { profile: 'STANDARD_WIDE' }
    );
    assert.equal(small.profile, 'STANDARD_WIDE');
    assert.equal(small.data?.length, 2);
    assert.equal(large.data?.length, 120);
  });

  test('Arabic product names remain complete and thermal invoices use essential columns', () => {
    const config = buildInvoicePdfConfig(
      { type: 'stock_out', data: salesInvoice(1) as any },
      { profile: 'THERMAL_80' }
    );
    assert.equal(config.profile, 'THERMAL_80');
    assert.ok(String(config.data?.[0].productName).includes(longArabicName));
    assert.ok(config.columns.length <= 4);
  });

  test('shared print CSS repeats headers, keeps rows/totals together and exposes overflow', () => {
    const css = readFileSync('src/styles/print.css', 'utf8');
    assert.match(css, /thead\s*\{\s*display:\s*table-header-group/i);
    assert.match(css, /break-inside:\s*avoid/i);
    assert.match(css, /\.print-totals/);
    assert.match(css, /overflow:\s*visible\s*!important/i);
    assert.doesNotMatch(css, /size:\s*A4/i);
  });
});
