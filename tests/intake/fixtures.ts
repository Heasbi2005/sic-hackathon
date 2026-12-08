/**
 * Synthetic catalogue fixtures. No real invoice, no real supplier, no secret.
 * Names are invented and deliberately include the Arabic shapes that matter:
 * alef variants, ta marbuta, a brand plus a size, a barcode-only line.
 */
import type { Catalog, CatalogProduct, CatalogSupplier, ExtractionResult } from '../../src/intake/types';

export const PRODUCTS: CatalogProduct[] = [
  {
    id: 'PRD-01',
    code: 'SKU-1001',
    barcode: '6221031001234',
    name: 'شيبسي كبير ٥٠ جرام',
    brand: 'شيبسي',
    category: 'مقرمشات',
    unit: 'قطعة',
    piecesPerCarton: 24,
    costPrice: 5.5,
  },
  {
    id: 'PRD-02',
    code: 'SKU-1002',
    barcode: '6221031001241',
    name: 'شيتوس جبنة ٤٠ جرام',
    brand: 'شيتوس',
    category: 'مقرمشات',
    unit: 'قطعة',
    piecesPerCarton: 24,
    costPrice: 4.25,
  },
  {
    id: 'PRD-03',
    code: 'SKU-1003',
    barcode: '6221031001258',
    name: 'بيبسي كولا ٣٣٠ مل',
    brand: 'بيبسي',
    category: 'مشروبات',
    unit: 'قطعة',
    piecesPerCarton: 12,
    costPrice: 8,
  },
  {
    // Deliberately similar to PRD-01 so the ambiguity path is reachable.
    id: 'PRD-04',
    code: 'SKU-1004',
    barcode: '6221031001265',
    name: 'شيبسي كبير ٥٠ جرام',
    brand: 'شيبسي',
    category: 'مقرمشات',
    unit: 'قطعة',
    piecesPerCarton: 24,
    costPrice: 5.6,
  },
  {
    id: 'PRD-05',
    code: 'SKU-1005',
    barcode: '6221031001272',
    name: 'مياه معدنية ٦٠٠ مل',
    brand: 'نستله',
    category: 'مشروبات',
    unit: 'قطعة',
    piecesPerCarton: 12,
    costPrice: 2.5,
  },
  {
    id: 'PRD-06',
    code: 'SKU-1006',
    name: 'تودو كيك بالشوكولاتة',
    brand: 'إيديتا',
    category: 'بسكويت',
    unit: 'قطعة',
    piecesPerCarton: 20,
    costPrice: 6,
    isArchived: true, // archived items must never be matched
  },
];

export const SUPPLIERS: CatalogSupplier[] = [
  { id: 'SUP-01', name: 'شركة النور للتوزيع' },
  { id: 'SUP-02', name: 'مؤسسة الأمل التجارية' },
  { id: 'SUP-03', name: 'شركة الدلتا للتجارة' },
];

export const CATALOG: Catalog = { products: PRODUCTS, suppliers: SUPPLIERS };

/**
 * A two-page invoice: page 1 has the header + two lines, page 2 has the rest.
 * One line is barcode-only, one has a printed total that does not match, and one
 * description matches both PRD-01 and PRD-04 (ambiguous).
 */
export const PAGE_ONE: ExtractionResult = {
  provider: 'fixture',
  confidence: 0.88,
  pages: [{ page: 1, text: 'شركة النور للتوزيع\nفاتورة ضريبية' }],
  fields: {
    supplierName: 'شركة النور للتوزيع',
    invoiceNumber: 'INV-7781',
    date: '2026-12-01',
    currency: 'EGP',
  },
  lines: [
    {
      description: 'شيبسي كبير ٥٠ جرام',
      quantity: '5',
      quantityMode: 'cartons',
      piecesPerCarton: '24',
      unitPrice: '5.50',
      lineTotal: '660.00',
      page: 1,
    },
    {
      barcode: '6221031001241',
      description: 'شيتوس جبنة',
      quantity: '3',
      quantityMode: 'cartons',
      piecesPerCarton: '24',
      cartonPrice: '102.00',
      lineTotal: '306.00',
      page: 1,
    },
  ],
  warnings: [],
};

export const PAGE_TWO: ExtractionResult = {
  provider: 'fixture',
  confidence: 0.81,
  pages: [{ page: 2, text: 'إجمالي الفاتورة' }],
  fields: {
    subtotal: '1,566.00',
    netTotal: '1,518.00',
  },
  lines: [
    {
      description: 'بيبسي كولا ٣٣٠ مل',
      barcode: '6221031001258',
      quantity: '4',
      quantityMode: 'cartons',
      piecesPerCarton: '12',
      unitPrice: '8.00',
      lineTotal: '384.00',
      page: 2,
    },
    {
      description: 'شيبسي كبير ٥٠ جرام',
      quantity: '2',
      quantityMode: 'cartons',
      piecesPerCarton: '24',
      unitPrice: '5.50',
      lineTotal: '255.00', // deliberately wrong: 2*24*5.5 = 264.00
      page: 2,
    },
  ],
  warnings: [],
};

/** The same invoice in one page, everything consistent. */
export const CLEAN_PAGES: ExtractionResult = {
  provider: 'fixture',
  confidence: 0.95,
  pages: [{ page: 1, text: 'clean' }],
  fields: {
    supplierName: 'شركة النور للتوزيع',
    invoiceNumber: 'INV-9001',
    date: '2026-12-05',
    currency: 'EGP',
    subtotal: '966.00',
    netTotal: '966.00',
  },
  lines: [
    {
      description: 'شيبسي كبير ٥٠ جرام',
      barcode: '6221031001234',
      quantity: '5',
      quantityMode: 'cartons',
      piecesPerCarton: '24',
      unitPrice: '5.50',
      lineTotal: '660.00',
      page: 1,
    },
    {
      description: 'شيتوس جبنة ٤٠ جرام',
      barcode: '6221031001241',
      quantity: '3',
      quantityMode: 'cartons',
      piecesPerCarton: '24',
      unitPrice: '4.25',
      lineTotal: '306.00',
      page: 1,
    },
  ],
  warnings: [],
};
