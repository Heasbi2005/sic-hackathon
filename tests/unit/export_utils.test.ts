/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  exportToExcel,
  exportInvoicesToExcel,
  exportAuditToExcel,
  exportInventoryToExcel,
  exportMovementsToExcel,
  triggerPrint,
} from '../../src/utils/exportUtils';
import { Product, StockMovement, InventoryAuditRecord, UnifiedInvoiceSummary } from '../../src/types/inventory';

describe('Phase 1: Excel & Tabular Data Exporter Unit Tests', () => {
  const generatedFiles: string[] = [];

  afterEach(() => {
    // Clean up any files created on disk during tests
    for (const f of generatedFiles) {
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // ignore
        }
      }
    }
  });

  // ==========================================================================
  // GENERIC EXCEL EXPORTER
  // ==========================================================================
  describe('exportToExcel Core Functionality', () => {
    test('exportToExcel: creates valid workbook with rightToLeft RTL view and sheet name', () => {
      const testFile = path.resolve(process.cwd(), 'test_export_generic.xlsx');
      generatedFiles.push(testFile);

      const rows = [
        { 'كود الصنف': 'SKU-001', 'اسم المنتج': 'شيبسي عائلي', 'الكمية': 50 },
        { 'كود الصنف': 'SKU-002', 'اسم المنتج': 'بيبسي كانز', 'الكمية': 120 },
      ];

      exportToExcel(rows, testFile, 'بيانات المخزن');

      assert.equal(fs.existsSync(testFile), true);

      // Read back workbook using xlsx parser
      const buf = fs.readFileSync(testFile);
      const wb = XLSX.read(buf, { type: 'buffer' });
      assert.ok(wb.SheetNames.includes('بيانات المخزن'));
      const sheet = wb.Sheets['بيانات المخزن'];
      assert.ok(sheet);

      const parsedJson = XLSX.utils.sheet_to_json(sheet);
      assert.equal(parsedJson.length, 2);
      assert.equal((parsedJson[0] as any)['كود الصنف'], 'SKU-001');
    });

    test('exportToExcel: handles empty data without throwing or writing corrupted files', () => {
      exportToExcel([], 'empty_test.xlsx');
      assert.equal(fs.existsSync('empty_test.xlsx'), false);
    });
  });

  // ==========================================================================
  // INVOICES EXCEL EXPORT
  // ==========================================================================
  describe('exportInvoicesToExcel Formatted Columns', () => {
    test('exportInvoicesToExcel: exports purchase and sales invoices with Arabic headers', () => {
      const testFile = path.resolve(process.cwd(), 'test_export_invoices.xlsx');
      generatedFiles.push(testFile);

      const invoices: UnifiedInvoiceSummary[] = [
        {
          id: 'PINV-01',
          type: 'purchase',
          invoiceNumber: 'PINV-2026-001',
          date: '2026-11-02T10:00:00.000Z',
          partyName: 'شركة إيديتا',
          partyPhone: '01012345678',
          itemsCount: 3,
          totalPieces: 150,
          grossSubtotal: 1500,
          totalDiscount: 150,
          finalTotal: 1350,
          paymentStatus: 'paid',
          status: 'confirmed',
          performedBy: 'أمين المخزن',
        },
        {
          id: 'SINV-02',
          type: 'stock_out',
          invoiceNumber: 'SINV-2026-002',
          date: '2026-11-02T11:00:00.000Z',
          partyName: 'سوبرماركت التوحيد',
          itemsCount: 2,
          totalPieces: 40,
          grossSubtotal: 800,
          totalDiscount: 40,
          finalTotal: 760,
          paymentStatus: 'credit',
          status: 'confirmed',
          performedBy: 'مسؤول المبيعات',
        },
      ];

      exportInvoicesToExcel(invoices, testFile);
      assert.equal(fs.existsSync(testFile), true);

      const wb = XLSX.read(fs.readFileSync(testFile), { type: 'buffer' });
      assert.ok(wb.SheetNames.includes('سجل الفواتير'));
      const parsed = XLSX.utils.sheet_to_json(wb.Sheets['سجل الفواتير']);
      assert.equal(parsed.length, 2);
      assert.equal((parsed[0] as any)['رقم الفاتورة'], 'PINV-2026-001');
      assert.equal((parsed[0] as any)['نوع الفاتورة'], 'فاتورة توريد ووارد');
      assert.equal((parsed[1] as any)['نوع الفاتورة'], 'فاتورة صرف ومبيعات');
    });
  });

  // ==========================================================================
  // AUDIT RECORD EXCEL EXPORT
  // ==========================================================================
  describe('exportAuditToExcel Formatted Columns', () => {
    test('exportAuditToExcel: exports physical audit discrepancy report with status and valuation difference', () => {
      const testFile = path.resolve(process.cwd(), 'test_export_audit.xlsx');
      generatedFiles.push(testFile);

      const audit: InventoryAuditRecord = {
        id: 'AUD-01',
        auditNumber: 'AUD-2026-90',
        title: 'محضر جرد مفاجئ',
        auditDate: '2026-11-02',
        periodType: 'monthly',
        status: 'confirmed',
        conductedBy: 'لجنة الجرد',
        items: [
          {
            id: 'AUD-ITM-1',
            auditId: 'AUD-01',
            productId: 'PRD-01',
            productCode: 'SKU-HOHOS',
            productName: 'هوهوز كيك',
            unit: 'قطعة',
            costPrice: 10,
            expectedQuantity: 50,
            countedQuantity: 45,
            difference: -5,
            valuationDifference: -50,
            status: 'shortage',
          },
        ],
        totalExpectedPieces: 50,
        totalCountedPieces: 45,
        totalShortagePieces: 5,
        totalSurplusPieces: 0,
        netPiecesDifference: -5,
        totalShortageValuation: 50,
        totalSurplusValuation: 0,
        netValuationDifference: -50,
        createdAt: '2026-11-02T10:00:00.000Z',
      };

      exportAuditToExcel(audit, testFile);
      assert.equal(fs.existsSync(testFile), true);

      const wb = XLSX.read(fs.readFileSync(testFile), { type: 'buffer' });
      assert.ok(wb.SheetNames.includes('جرد AUD-2026-90'));
      const parsed = XLSX.utils.sheet_to_json(wb.Sheets['جرد AUD-2026-90']);
      assert.equal(parsed.length, 1);
      assert.equal((parsed[0] as any)['كود الصنف'], 'SKU-HOHOS');
      assert.equal((parsed[0] as any)['حالة المطابقة'], 'عجز (-)');
    });
  });

  // ==========================================================================
  // INVENTORY & STOCK MOVEMENTS EXPORT
  // ==========================================================================
  describe('Inventory & Movements Exporters', () => {
    test('exportInventoryToExcel: maps product properties including carton pack size and stock valuation', () => {
      const testFile = path.resolve(process.cwd(), 'test_export_inventory.xlsx');
      generatedFiles.push(testFile);

      const products: Product[] = [
        {
          id: 'PRD-01',
          code: 'SKU-CHIPS',
          name: 'شيبسي عائلي',
          barcode: '6221000999012',
          brand: 'شيبسي',
          category: 'مقرمشات',
          unit: 'قطعة',
          piecesPerCarton: 24,
          quantity: 100,
          minStockLimit: 20,
          costPrice: 12.5,
          salePrice: 15,
          wholesalePrice: 14,
          location: 'ممر أ',
          status: 'available',
          createdAt: '2026-11-02T10:00:00.000Z',
          updatedAt: '2026-11-02T10:00:00.000Z',
        },
      ];

      exportInventoryToExcel(products, testFile);
      assert.equal(fs.existsSync(testFile), true);

      const wb = XLSX.read(fs.readFileSync(testFile), { type: 'buffer' });
      const parsed = XLSX.utils.sheet_to_json(wb.Sheets['أرصدة الأصناف']);
      assert.equal(parsed.length, 1);
      assert.equal((parsed[0] as any)['اسم المنتج'], 'شيبسي عائلي');
      assert.equal((parsed[0] as any)['إجمالي قيمة المخزون (ج.م)'], '1250.00'); // 100 * 12.5
    });

    test('exportMovementsToExcel: maps movement types to Arabic descriptions', () => {
      const testFile = path.resolve(process.cwd(), 'test_export_movements.xlsx');
      generatedFiles.push(testFile);

      const movements: StockMovement[] = [
        {
          id: 'MOV-01',
          type: 'stock_in',
          productId: 'PRD-01',
          productCode: 'SKU-CHIPS',
          productName: 'شيبسي عائلي',
          quantity: 50,
          previousStock: 50,
          newStock: 100,
          reference: 'INV-101',
          performedBy: 'أمين المستودع',
          timestamp: '2026-11-02T10:00:00.000Z',
        },
      ];

      exportMovementsToExcel(movements, testFile);
      assert.equal(fs.existsSync(testFile), true);

      const wb = XLSX.read(fs.readFileSync(testFile), { type: 'buffer' });
      const parsed = XLSX.utils.sheet_to_json(wb.Sheets['حركات المخزن']);
      assert.equal(parsed.length, 1);
      assert.equal((parsed[0] as any)['نوع الحركة'], 'توريد واستلام');
    });

    test('triggerPrint: handles headless environment safely without window error', () => {
      // In Node.js environment, window is undefined
      assert.doesNotThrow(() => {
        triggerPrint();
      });
    });
  });
});
