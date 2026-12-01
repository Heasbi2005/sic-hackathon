/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Universal PDF Export & High-Fidelity Printing Engine for V-Inventory
 * Features:
 * - Unified jsPDF/html2pdf export for any report, invoice or table
 * - Native print-to-PDF fallback with smart default filenames
 * - Standalone printable iframe generation for any report or table
 * - Legal landscape, adaptive wide and true 80/58mm thermal profiles
 * - Management attribution: Eng. Wael Bahnasy & AI Village 2026
 */

import { PurchaseInvoice, StockOutInvoice, InventoryReturn, PaymentVoucher } from '../types/inventory';
import { formatEGP, formatDateArabic } from './inventory';
import { getInvoicePaymentSnapshot } from './accounting';
import {
  calculateThermalPageHeightMm,
  getProfilePageCss,
  LegacyPrintFormat,
  PrintProfileName,
  ResolvedPrintProfile,
  resolvePrintProfile,
  resolvePrintProfileName,
} from './printProfiles';

export type { PrintProfileName } from './printProfiles';

export type PrintableInvoice =
  | { type: 'purchase'; data: PurchaseInvoice }
  | { type: 'stock_out'; data: StockOutInvoice }
  | { type: 'supplier_return'; data: InventoryReturn }
  | { type: 'customer_return'; data: InventoryReturn };

export interface ReportPdfConfig {
  title: string;
  subtitle?: string;
  badge?: string;
  documentNumber?: string;
  date?: string;
  storeName?: string;
  partyName?: string;
  partyLabel?: string;
  partyPhone?: string;
  profile?: PrintProfileName;
  /** @deprecated Use profile. Legacy "a4" resolves to STANDARD_WIDE. */
  orientation?: 'portrait' | 'landscape';
  /** @deprecated Use profile. */
  format?: LegacyPrintFormat;
  metadata?: Array<{ label: string; value: string | number }>;
  summaryCards?: Array<{ label: string; value: string | number; hint?: string; colorClass?: string }>;
  summaryStats?: Array<{ label: string; value: string | number; colorClass?: string; hint?: string }>;
  columns: Array<{
    header: string;
    key: string;
    align?: 'right' | 'center' | 'left';
    width?: string;
    formatValue?: (val: any, row: any) => string;
  }>;
  data?: Array<Record<string, any>>;
  rows?: Array<Record<string, any>>;
  rowStyle?: (row: Record<string, any>) => string;
  notes?: string;
  signatures?: Array<{ role: string; name?: string }>;
  signatureBox?: boolean;
  footerNote?: string;
}

export interface PdfExportOptions {
  fileName?: string;
  profile?: PrintProfileName;
  /** @deprecated Use profile. Legacy "a4" resolves to STANDARD_WIDE. */
  orientation?: 'portrait' | 'landscape';
  /** @deprecated Use profile. */
  format?: LegacyPrintFormat;
  marginMm?: number;
}

/**
 * Sets document title temporarily to ensure browser's "Save as PDF" defaults to the exact filename
 */
export function triggerPdfPrint(
  documentTitle: string,
  profileName: PrintProfileName = 'STANDARD_WIDE'
): void {
  if (typeof window === 'undefined') return;

  const originalTitle = document.title;
  const profile = resolvePrintProfile(profileName);
  // Clean up title for file systems
  const cleanTitle = documentTitle.replace(/[\\/:*?"<>|]/g, '_').trim();
  document.title = cleanTitle;
  document.body.classList.add('vprint-document', profile.cssClass);

  // Small delay to allow title to update in browser tab
  setTimeout(() => {
    window.print();
    // Restore title after dialog closes
    setTimeout(() => {
      document.title = originalTitle;
      document.body.classList.remove('vprint-document', profile.cssClass);
    }, 1500);
  }, 100);
}

function escapeNotes(value:string):string {
 return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function printableNotes(notes?:string):string {
 return notes?.trim() ? `<div class="notes-box invoice-notes" dir="rtl"><strong>ملاحظات:</strong><div>${escapeNotes(notes)}</div></div>` : '';
}

function getReportDate(config: ReportPdfConfig): string {
  return config.date || new Date().toLocaleDateString('ar-EG-u-nu-latn', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function getResolvedProfile(
  config: ReportPdfConfig,
  options?: PdfExportOptions,
  intrinsicContentWidthPx = 0
): ResolvedPrintProfile {
  const name = resolvePrintProfileName({
    profile: options?.profile || config.profile,
    format: options?.format || config.format,
    columnCount: config.columns.length + 1,
  });
  return resolvePrintProfile(name, {
    columnCount: config.columns.length + 1,
    intrinsicContentWidthPx,
    marginMm: options?.marginMm,
  });
}

function buildReportStyles(
  config: ReportPdfConfig,
  profile: ResolvedPrintProfile,
  includePageRule = true
): string {
  const isThermal = profile.thermal;

  return `
    ${includePageRule ? `@page {
      size: ${getProfilePageCss(profile)};
      margin: ${profile.marginMm}mm;
    }` : ''}
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      letter-spacing: normal;
    }
    body {
      font-family: 'Cairo', 'IBM Plex Sans Arabic', system-ui, -apple-system, sans-serif;
      font-feature-settings: "locl" 0;
      background: #fff;
      color: #0f172a;
      direction: rtl;
      text-align: right;
      font-size: ${isThermal ? '11px' : '12px'};
      line-height: 1.5;
      width: 100%;
      max-width: 100%;
      overflow: visible;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .font-mono {
      font-family: 'IBM Plex Mono', 'Courier New', monospace, ui-monospace;
      font-variant-numeric: tabular-nums;
      font-feature-settings: "locl" 0;
    }
    .badge {
      display: inline-block;
      padding: 3px 10px;
      border-radius: 9999px;
      font-size: 10px;
      font-weight: 800;
      background: #eef2ff;
      color: #4338ca;
      border: 1px solid #c7d2fe;
      margin-bottom: 4px;
    }
    .header-box {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .brand-title {
      font-size: ${isThermal ? '13px' : '19px'};
      font-weight: 900;
      color: #0f172a;
      line-height: 1.25;
    }
    .brand-sub {
      font-size: ${isThermal ? '10px' : '11px'};
      color: #475569;
      font-weight: 600;
      margin-top: 3px;
    }
    .brand-attribution {
      font-size: 10px;
      color: #6366f1;
      font-weight: 700;
      margin-top: 2px;
    }
    .meta-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 14px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 10px;
      font-size: 11px;
    }
    .meta-item label {
      display: block;
      color: #64748b;
      font-weight: 600;
      margin-bottom: 2px;
      font-size: 10px;
    }
    .meta-item span {
      font-weight: 800;
      color: #0f172a;
    }
    .stats-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 14px;
    }
    .stat-card {
      flex: 1;
      min-width: 120px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 8px 12px;
      page-break-inside: avoid;
    }
    .stat-card .label {
      font-size: 10px;
      color: #64748b;
      font-weight: 700;
    }
    .stat-card .value {
      font-size: 14px;
      font-weight: 900;
      color: #0f172a;
      margin-top: 2px;
    }
    .stat-card .hint {
      font-size: 9px;
      color: #94a3b8;
      margin-top: 2px;
    }
    table {
      width: 100%;
      max-width: 100%;
      border-collapse: collapse;
      table-layout: auto;
      overflow: visible;
      margin-bottom: 14px;
      page-break-inside: auto;
    }
    tr {
      page-break-inside: avoid;
      page-break-after: auto;
    }
    thead {
      display: table-header-group;
    }
    th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 800;
      padding: 8px 10px;
      font-size: 11px;
      border-bottom: 2px solid #cbd5e1;
    }
    td {
      padding: 7px 10px;
      border-bottom: 1px solid #e2e8f0;
      font-size: 11px;
      color: #1e293b;
      max-width: none;
      white-space: normal;
      overflow: visible;
      overflow-wrap: anywhere;
      word-break: normal;
      text-overflow: clip;
      vertical-align: top;
    }
    th {
      max-width: none;
      white-space: normal;
      overflow-wrap: anywhere;
      vertical-align: top;
    }
    .numeric-cell {
      direction: ltr;
      unicode-bidi: isolate;
      white-space: nowrap;
      overflow-wrap: normal;
      font-variant-numeric: tabular-nums;
    }
    tbody tr:nth-child(even) {
      background-color: #fafbfc;
    }
    .notes-box {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
      height: auto;
      background: #f8fafc;
      border: 1px dashed #cbd5e1;
      border-radius: 8px;
      padding: 9px 13px;
      font-size: 11px;
      color: #475569;
      margin-bottom: 14px;
      page-break-inside: auto;
      break-inside: auto;
      orphans: 2;
      widows: 2;
    }
    .signatures {
      margin-top: 24px;
      padding-top: 14px;
      border-top: 1px dashed #cbd5e1;
      display: grid;
      gap: 16px;
      text-align: center;
      font-size: 11px;
      font-weight: 700;
      color: #475569;
      page-break-inside: avoid;
    }
    .sig-line {
      margin-top: 32px;
      border-bottom: 1px dashed #94a3b8;
      width: 140px;
      margin-left: auto;
      margin-right: auto;
    }
    .footer-stamp {
      margin-top: 20px;
      text-align: center;
      font-size: 10px;
      color: #94a3b8;
      border-top: 1px solid #f1f5f9;
      padding-top: 8px;
      page-break-inside: avoid;
    }
    .thermal-receipt {
      width: 100%;
      max-width: none;
      margin: 0 auto;
      font-size: ${profile.name === 'THERMAL_58' ? '9px' : '10px'};
      line-height: 1.35;
    }
  `;
}

function buildReportBody(config: ReportPdfConfig, profile: ResolvedPrintProfile): string {
  const dateStr = getReportDate(config);
  const dataRows = config.data || config.rows || [];
  const isThermal = profile.thermal;

  const allStats: Array<{ label: string; value: string | number; hint?: string; colorClass?: string }> = [
    ...(config.summaryCards || []),
    ...(config.summaryStats || []),
  ];

  const signaturesList =
    config.signatures && config.signatures.length > 0
      ? config.signatures
      : [
          { role: 'المسؤول عن إعداد المستند / التقرير' },
          { role: 'اعتماد أمين المستودع والإدارة (م/ وائل بهنسي)' },
        ];

  if (isThermal) {
    return `
    <div class="thermal-receipt">
      <div style="text-align: center; border-bottom: 1px dashed #94a3b8; padding-bottom: 10px; margin-bottom: 10px;">
        <div style="font-size: 14px; font-weight: 900; color: #0f172a;">${config.storeName || 'منظومة V-Inventory للمخازن'}</div>
        <div style="font-size: 10px; color: #64748b; font-weight: 600;">تحت إدارة م/ وائل بهنسي</div>
        ${config.badge ? `<div style="font-size: 11px; font-weight: 800; color: #4338ca; margin-top: 3px;">${config.badge}</div>` : ''}
        <div style="font-size: 12px; font-weight: 800; color: #1e293b; margin-top: 2px;">${config.documentNumber || config.title}</div>
        <div style="font-size: 10px; color: #64748b;" class="font-mono">${dateStr}</div>
        ${config.partyName ? `<div style="font-size: 11px; margin-top: 4px;"><strong>${config.partyLabel || 'الطرف'}:</strong> ${config.partyName}</div>` : ''}
      </div>

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px;">
        <thead>
          <tr style="border-bottom: 1px dashed #cbd5e1;">
            <th style="padding: 4px 2px; text-align: right; font-size: 10px;">#</th>
            ${config.columns.map(col => `
              <th style="padding: 4px 2px; text-align: ${col.align || 'right'}; font-size: 10px;">
                ${col.header}
              </th>
            `).join('')}
          </tr>
        </thead>
        <tbody>
          ${dataRows.map((row, i) => `
            <tr style="border-bottom: 1px dotted #e2e8f0; ${config.rowStyle?.(row) || ''}">
              <td style="padding: 4px 2px; font-size: 10px; color: #94a3b8; text-align: center;" class="font-mono">${i + 1}</td>
              ${config.columns.map(col => {
                const val = col.formatValue ? col.formatValue(row[col.key], row) : (row[col.key] ?? '—');
                const isNumeric = typeof val === 'number' || /^[0-9.,+-]+(\s*ج\.م|\s*ج|\s*ق)?$/.test(String(val).trim());
                return `
                  <td style="padding: 4px 2px; font-size: 10px; text-align: ${col.align || (isNumeric ? 'center' : 'right')};" class="${isNumeric ? 'font-mono numeric-cell' : ''}" ${isNumeric ? 'dir="ltr"' : ''}>
                    ${val}
                  </td>
                `;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>

      ${allStats.length > 0 ? `
      <div style="border-top: 1px dashed #94a3b8; padding-top: 6px; margin-bottom: 8px; font-size: 10px; space-y: 2px;">
        ${allStats.map(s => `
          <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
            <span style="color: #64748b;">${s.label}:</span>
            <strong style="color: #0f172a;" class="font-mono">${s.value}</strong>
          </div>
        `).join('')}
      </div>` : ''}

      ${printableNotes(config.notes)}

      <div style="text-align: center; border-top: 1px dashed #94a3b8; padding-top: 8px; font-size: 9px; color: #94a3b8;">
        ${config.footerNote || 'منصة V-Inventory الذكية · تطوير شركة AI Village 2026'}
      </div>
    </div>
    `;
  }

  return `
  <div class="header-box">
    <div>
      <div class="brand-title">${config.storeName || 'V-Inventory — نظام إدارة المخازن والمبيعات'}</div>
      <div class="brand-sub">${config.subtitle || 'تقرير رسمي معتمد للمستودعات وحركة البضائع'}</div>
      <div class="brand-attribution">إشراف م/ وائل بهنسي · تطوير شركة AI Village 2026</div>
    </div>
    <div style="text-align: left;" dir="ltr">
      ${config.badge ? `<div class="badge" dir="rtl">${config.badge}</div>` : ''}
      <div style="font-weight: 900; font-size: 13px; color: #4338ca;">${config.documentNumber || 'DOCUMENT'}</div>
      <div style="font-size: 10px; color: #64748b; margin-top: 2px;">${dateStr}</div>
    </div>
  </div>

  <div class="meta-box">
    <div class="meta-item">
      <label>بيان المستند / التقرير:</label>
      <span>${config.title}</span>
    </div>
    <div class="meta-item">
      <label>تاريخ الاستخراج:</label>
      <span class="font-mono">${dateStr}</span>
    </div>
    ${config.partyName ? `
    <div class="meta-item">
      <label>${config.partyLabel || 'الطرف المعني'}:</label>
      <span>${config.partyName} ${config.partyPhone ? `(${config.partyPhone})` : ''}</span>
    </div>` : ''}
    <div class="meta-item">
      <label>إجمالي السجلات / البنود:</label>
      <span class="font-mono">${dataRows.length} عنصر</span>
    </div>
    ${config.metadata && config.metadata.length > 0 ? config.metadata.map(m => `
    <div class="meta-item">
      <label>${m.label}:</label>
      <span>${m.value}</span>
    </div>
    `).join('') : ''}
  </div>

  ${allStats.length > 0 ? `
  <div class="stats-strip">
    ${allStats.map(s => `
      <div class="stat-card">
        <div class="label">${s.label}</div>
        <div class="value font-mono">${s.value}</div>
        ${s.hint ? `<div class="hint">${s.hint}</div>` : ''}
      </div>
    `).join('')}
  </div>` : ''}

  <table>
    <thead>
      <tr>
        <th style="width: 32px; text-align: center;">#</th>
        ${config.columns.map(col => `
          <th style="text-align: ${col.align || 'right'}; ${col.width ? `width: ${col.width};` : ''}">
            ${col.header}
          </th>
        `).join('')}
      </tr>
    </thead>
    <tbody>
      ${dataRows.map((row, i) => `
        <tr style="${config.rowStyle?.(row) || ''}">
          <td style="text-align: center; color: #94a3b8;" class="font-mono">${i + 1}</td>
          ${config.columns.map(col => {
            const val = col.formatValue ? col.formatValue(row[col.key], row) : (row[col.key] ?? '—');
            const isNumeric = typeof val === 'number' || /^[0-9.,+-]+(\s*ج\.م|\s*ج|\s*ق)?$/.test(String(val).trim());
            return `
              <td style="text-align: ${col.align || (isNumeric ? 'center' : 'right')};" class="${isNumeric ? 'font-mono numeric-cell' : ''}" ${isNumeric ? 'dir="ltr"' : ''}>
                ${val}
              </td>
            `;
          }).join('')}
        </tr>
      `).join('')}
    </tbody>
  </table>

  ${printableNotes(config.notes)}

  ${config.signatureBox !== false && signaturesList.length > 0 ? `
  <div class="signatures" style="grid-template-columns: repeat(${signaturesList.length}, 1fr);">
    ${signaturesList.map(sig => `
      <div>
        <div style="font-weight: 800; color: #1e293b;">${sig.role}:</div>
        ${sig.name ? `<div style="font-size: 11px; color: #64748b; margin-top: 3px;">(${sig.name})</div>` : ''}
        <div class="sig-line"></div>
      </div>
    `).join('')}
  </div>` : ''}

  <div class="footer-stamp">
    ${config.footerNote || 'تم استخراج هذا المستند آلياً عبر منصة V-Inventory · تطوير شركة AI Village 2026 · كافة الحقوق محفوظة'}
  </div>
  `;
}

export function buildReportHtmlDocument(config: ReportPdfConfig): string {
  const dateStr = getReportDate(config);
  const profile = getResolvedProfile(config);

  return `
<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <title>${config.title} - ${config.documentNumber || dateStr}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@400;600;700&display=swap" rel="stylesheet">
  <style>
    ${buildReportStyles(config, profile)}
  </style>
</head>
<body class="vprint-document ${profile.cssClass} ${profile.thermal ? 'print-thermal' : 'print-wide'}">
  ${buildReportBody(config, profile)}
</body>
</html>
  `;
}

function scopeCss(css: string, scope: string): string {
  return css.replace(/([^{}]+)\{/g, (match, selectors: string) => {
    const selectorText = selectors.trim();
    if (!selectorText || selectorText.startsWith('@')) return match;

    const scopedSelectors = selectorText
      .split(',')
      .map(selector => {
        const clean = selector.trim();
        if (!clean) return clean;
        if (clean === 'body') return scope;
        return `${scope} ${clean}`;
      })
      .join(', ');

    return `${scopedSelectors} {`;
  });
}

function sanitizeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

function createPdfHost(): HTMLDivElement {
  const host = document.createElement('div');
  host.dataset.pdfHost = 'true';
  host.style.cssText = [
    'position:absolute',
    'left:-100000px',
    'top:0',
    'z-index:-1',
    'pointer-events:none',
    'background:#fff',
  ].join(';');
  document.body.appendChild(host);
  return host;
}

function createPdfContainer(
  config: ReportPdfConfig,
  profile: ResolvedPrintProfile
): HTMLDivElement {
  const container = document.createElement('div');
  container.className = `vpdf-report vprint-document ${profile.cssClass} ${profile.thermal ? 'print-thermal' : 'print-wide'}`;
  container.setAttribute('dir', 'rtl');
  container.dataset.printProfile = profile.name;
  container.style.cssText = [
    'position: relative',
    'left: 0',
    'top: 0',
    `width: ${profile.renderWidthPx}px`,
    `max-width: ${profile.renderWidthPx}px`,
    'background: #ffffff',
    'box-sizing: border-box',
    'pointer-events: none',
    'overflow: visible',
  ].join(';');
  container.innerHTML = `
    <style>${scopeCss(buildReportStyles(config, profile, false), '.vpdf-report')}</style>
    ${buildReportBody(config, profile)}
  `;

  const host = createPdfHost();
  host.appendChild(container);
  return container;
}

const ELEMENT_PRINT_OVERRIDE_CSS = `
  * { box-sizing: border-box; }
  & { background: #fff; color: #0f172a; direction: rtl; overflow: visible !important; }
  .no-print, [data-print-hide="true"], [role="navigation"], button, input, select, textarea {
    display: none !important;
  }
  .overflow-x-auto, .overflow-auto, .overflow-hidden {
    overflow: visible !important;
    max-width: none !important;
  }
  table {
    width: 100% !important;
    max-width: 100% !important;
    border-collapse: collapse !important;
    table-layout: auto !important;
    overflow: visible !important;
  }
  thead { display: table-header-group !important; }
  tfoot { display: table-footer-group !important; }
  tr, .page-break-avoid, .print-keep-together, .print-totals {
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }
  th, td {
    max-width: none !important;
    white-space: normal !important;
    overflow: visible !important;
    overflow-wrap: anywhere !important;
    word-break: normal !important;
    text-overflow: clip !important;
    vertical-align: top !important;
  }
  .font-mono, .print-number, [data-print-number="true"] {
    font-family: 'IBM Plex Sans Arabic', 'Cairo', system-ui, sans-serif !important;
    font-variant-numeric: tabular-nums;
  }
  .print-number, [data-print-number="true"] {
    direction: ltr !important;
    unicode-bidi: isolate !important;
    white-space: nowrap !important;
    overflow-wrap: normal !important;
  }
`;

function createElementPdfContainer(
  element: HTMLElement,
  profile: ResolvedPrintProfile
): HTMLDivElement {
  const container = document.createElement('div');
  container.className = `vpdf-element vprint-document ${profile.cssClass}`;
  container.setAttribute('dir', element.getAttribute('dir') || 'rtl');
  container.dataset.printProfile = profile.name;
  container.style.cssText = [
    'position:relative',
    `width:${profile.renderWidthPx}px`,
    `max-width:${profile.renderWidthPx}px`,
    'min-width:0',
    'height:auto',
    'max-height:none',
    'margin:0',
    'padding:0',
    'overflow:visible',
    'background:#fff',
    'box-sizing:border-box',
  ].join(';');

  const clone = element.cloneNode(true) as HTMLElement;
  clone.classList.add('print-document');
  clone.style.cssText += ';width:100%;max-width:none;min-width:0;height:auto;max-height:none;margin:0;overflow:visible;border:0;border-radius:0;box-shadow:none;transform:none;';
  clone
    .querySelectorAll('.no-print, [data-print-hide="true"], [role="navigation"], button, input, select, textarea')
    .forEach(node => node.remove());

  const style = document.createElement('style');
  // The ampersand targets the scoped root and is replaced before insertion.
  style.textContent = scopeCss(
    ELEMENT_PRINT_OVERRIDE_CSS.replace(/&\s*\{/g, 'body {'),
    '.vpdf-element'
  );
  container.appendChild(style);
  container.appendChild(clone);

  const host = createPdfHost();
  host.appendChild(container);
  return container;
}

async function waitForPrintableAssets(container: HTMLElement): Promise<void> {
  if (document.fonts?.ready) await document.fonts.ready;
  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    images.map(
      image =>
        new Promise<void>(resolve => {
          if (image.complete) {
            resolve();
            return;
          }
          image.onload = () => resolve();
          image.onerror = () => resolve();
        })
    )
  );
}

async function renderContainerToPdfBlob(
  container: HTMLElement,
  profile: ResolvedPrintProfile,
  fileName: string
): Promise<Blob> {
  await waitForPrintableAssets(container);

  const captureWidth = Math.max(profile.renderWidthPx, container.scrollWidth);
  container.style.width = `${captureWidth}px`;
  container.style.maxWidth = `${captureWidth}px`;

  // Thermal output is one content-height page, not an A4/297mm sheet.
  const pageHeightMm = profile.thermal
    ? calculateThermalPageHeightMm(container.scrollHeight, profile)
    : profile.pageHeightMm || 215.9;
  const pageFormat: [number, number] = [profile.pageWidthMm, pageHeightMm];

  const html2pdfModule = await import('html2pdf.js');
  const html2pdf = (html2pdfModule as any).default || html2pdfModule;
  const worker = (html2pdf as any)()
    .set({
      margin: [profile.marginMm, profile.marginMm, profile.marginMm, profile.marginMm],
      filename: fileName,
      image: { type: 'jpeg', quality: 0.96 },
      html2canvas: {
        // 168 DPI on wide business sheets stays crisp while keeping even large
        // multi-page reports below the existing 5 MiB Drive upload ceiling.
        scale: profile.thermal ? 2 : 1.75,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        scrollX: 0,
        scrollY: 0,
        width: captureWidth,
        windowWidth: captureWidth,
      },
      jsPDF: {
        unit: 'mm',
        format: pageFormat,
        orientation: profile.orientation,
        compress: true,
      },
      pagebreak: {
        mode: ['css', 'legacy'],
        avoid: [
          'tr',
          '.signatures',
          '.stat-card',
          '.meta-box',
          '.page-break-avoid',
          '.print-keep-together',
          '.print-totals',
        ],
      },
    })
    .from(container);

  const output = await worker.outputPdf('blob');
  return output instanceof Blob ? output : new Blob([output], { type: 'application/pdf' });
}

function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface GeneratedPdfDocument {
  blob: Blob;
  fileName: string;
  profile: PrintProfileName;
}

/**
 * Generates the exact PDF blob used by downloads. Google Drive integrations
 * can upload this same blob without rerendering a differently sized document.
 */
export async function generateReportPdfBlob(
  config: ReportPdfConfig,
  fileNameOrOptions?: string | PdfExportOptions
): Promise<GeneratedPdfDocument> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('PDF generation requires a browser document');
  }

  const options: PdfExportOptions =
    typeof fileNameOrOptions === 'string'
      ? { fileName: fileNameOrOptions }
      : fileNameOrOptions || {};
  const merged: ReportPdfConfig = {
    ...config,
    profile: options.profile || config.profile,
    format: options.format || config.format,
  };
  const profile = getResolvedProfile(merged, options);
  const fallbackName = `${merged.title}_${new Date().toISOString().slice(0, 10)}`;
  const fileName = sanitizeFileName(options.fileName || fallbackName);
  const container = createPdfContainer(merged, profile);
  const previousScroll = { x: window.scrollX, y: window.scrollY };

  try {
    window.scrollTo(0, 0);
    const blob = await renderContainerToPdfBlob(container, profile, fileName);
    return { blob, fileName, profile: profile.name };
  } finally {
    window.scrollTo(previousScroll.x, previousScroll.y);
    container.parentElement?.remove();
  }
}

/** Unified downloadable PDF export for reports, invoices and tables. */
export async function exportReportPdf(
  config: ReportPdfConfig,
  fileNameOrOptions?: string | PdfExportOptions
): Promise<void> {
  try {
    const generated = await generateReportPdfBlob(config, fileNameOrOptions);
    downloadPdfBlob(generated.blob, generated.fileName);
  } catch (error) {
    console.error('exportReportPdf failed:', error);
    throw error;
  }
}

/** Exports an existing document element without app chrome or clipped wrappers. */
export async function exportElementPdf(
  element: HTMLElement,
  fileNameOrOptions?: string | PdfExportOptions
): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !element) return;

  const options: PdfExportOptions =
    typeof fileNameOrOptions === 'string'
      ? { fileName: fileNameOrOptions }
      : fileNameOrOptions || {};
  const columnCount = Math.max(
    1,
    ...Array.from(element.querySelectorAll('tr')).map(row => row.children.length)
  );
  const profileName = resolvePrintProfileName({
    profile: options.profile || (options.format ? undefined : 'AUTO_WIDE'),
    format: options.format,
    columnCount,
  });
  let profile = resolvePrintProfile(profileName, {
    columnCount,
    intrinsicContentWidthPx: Math.max(element.scrollWidth, element.offsetWidth),
    marginMm: options.marginMm,
  });
  const fallbackName = `تقرير_مصور_${new Date().toISOString().slice(0, 10)}`;
  const fileName = sanitizeFileName(options.fileName || fallbackName);
  const container = createElementPdfContainer(element, profile);

  try {
    await waitForPrintableAssets(container);
    if (profile.name === 'AUTO_WIDE') {
      profile = resolvePrintProfile('AUTO_WIDE', {
        columnCount,
        intrinsicContentWidthPx: container.scrollWidth,
        marginMm: options.marginMm,
      });
      container.style.width = `${profile.renderWidthPx}px`;
      container.style.maxWidth = `${profile.renderWidthPx}px`;
    }
    const blob = await renderContainerToPdfBlob(container, profile, fileName);
    downloadPdfBlob(blob, fileName);
  } catch (error) {
    console.error('exportElementPdf failed:', error);
    throw error;
  } finally {
    container.parentElement?.remove();
  }
}

/** Prints only the requested business document element in an isolated frame. */
export function printElementPdf(
  element: HTMLElement,
  options?: PdfExportOptions & { documentTitle?: string }
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !element) return;

  const columnCount = Math.max(
    1,
    ...Array.from(element.querySelectorAll('tr')).map(row => row.children.length)
  );
  const profileName = resolvePrintProfileName({
    profile: options?.profile || (options?.format ? undefined : 'AUTO_WIDE'),
    format: options?.format,
    columnCount,
  });
  const profile = resolvePrintProfile(profileName, {
    columnCount,
    intrinsicContentWidthPx: Math.max(element.scrollWidth, element.offsetWidth),
    marginMm: options?.marginMm,
  });
  const isolated = createElementPdfContainer(element, profile);
  const printableMarkup = isolated.outerHTML;
  isolated.parentElement?.remove();

  const applicationStyles = Array.from(
    document.querySelectorAll('link[rel="stylesheet"], style')
  )
    .map(node => node.outerHTML)
    .join('\n');
  const title = (options?.documentTitle || 'V-Inventory').replace(/[\/:*?"<>|]/g, '_');

  let iframe = document.getElementById('v-print-element-iframe') as HTMLIFrameElement | null;
  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'v-print-element-iframe';
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(iframe);
  }
  const iframeDocument = iframe.contentDocument || iframe.contentWindow?.document;
  if (!iframeDocument) return;

  iframeDocument.open();
  iframeDocument.write(`<!doctype html>
    <html lang="ar" dir="rtl">
      <head>
        <meta charset="utf-8">
        <title>${title}</title>
        ${applicationStyles}
        <style>
          @page { size: ${getProfilePageCss(profile)}; margin: ${profile.marginMm}mm; }
          html, body { margin: 0; padding: 0; background: #fff; overflow: visible; direction: rtl; }
          body { width: ${profile.contentWidthMm}mm; max-width: ${profile.contentWidthMm}mm; }
        </style>
      </head>
      <body class="vprint-document ${profile.cssClass}">${printableMarkup}</body>
    </html>`);
  iframeDocument.close();

  window.setTimeout(async () => {
    await iframeDocument.fonts?.ready;
    iframe?.contentWindow?.focus();
    iframe?.contentWindow?.print();
  }, 500);
}

/**
 * Converts any unified invoice into a standardized ReportPdfConfig for high-fidelity export.
 */
export function buildInvoicePdfConfig(
  invoice: PrintableInvoice,
  options?: { profile?: PrintProfileName; format?: LegacyPrintFormat; storeName?: string }
): ReportPdfConfig {
  const profile = resolvePrintProfileName({
    profile: options?.profile,
    format: options?.format,
  });
  const isThermal = profile === 'THERMAL_80' || profile === 'THERMAL_58';
  const isThermal58 = profile === 'THERMAL_58';
  const format: LegacyPrintFormat = isThermal ? 'thermal' : 'a4';
  const storeName = options?.storeName || 'مخازن V-Inventory — إدارة م/ وائل بهنسي';

  if (invoice.type === 'purchase') {
    const d = invoice.data;
    const financial = getInvoicePaymentSnapshot(d);
    const formattedDate = d.date
      ? new Date(d.date).toLocaleDateString('ar-EG-u-nu-latn', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : formatDateArabic(d.createdAt);

    return {
      title: `فاتورة استلام وتوريد رقم ${d.invoiceNumber}`,
      subtitle: 'إيصال استلام بضاعة وتوريد رسمي معتمد',
      badge: 'فاتورة توريد واستلام بضاعة',
      documentNumber: d.invoiceNumber,
      date: formattedDate,
      storeName,
      profile,
      format,
      orientation: isThermal ? 'portrait' : 'landscape',
      partyName: d.supplierName,
      partyLabel: 'شركة التوريد / المورد',
      metadata: [
        ...(d.delegateName
          ? [{ label: 'المندوب المسلّم', value: `${d.delegateName} ${d.delegatePhone ? `(${d.delegatePhone})` : ''}` }]
          : []),
        {
          label: 'حالة السداد',
          value: d.paymentStatus === 'paid' ? 'مدفوعة بالكامل' : d.paymentStatus === 'credit' ? 'آجل - فلوس علينا للمورد' : d.paymentStatus === 'overpaid' ? 'دفعة زيادة - فلوس لينا' : 'سداد جزئي',
        },
        { label: 'المسؤول عن الاستلام', value: d.performedBy || 'أمين المستودع' },
      ],
      summaryStats: [
        {label:'حالة السداد',value:financial.paymentStatus==='partial'?'سداد جزئي':financial.paymentStatus==='paid'?'مسدد بالكامل':financial.paymentStatus==='overpaid'?'دفعة زيادة':'آجل'},
        { label: 'إجمالي القطع المستلمة', value: Number(d.totalPieces || 0).toLocaleString('ar-EG-u-nu-latn') },
        { label: 'الإجمالي قبل الخصم', value: formatEGP(d.totalGross || 0) },
        { label: 'إجمالي الخصومات', value: `-${formatEGP(d.totalDiscounts || 0)}` },
        { label: 'الصافي بعد المرتجعات', value: formatEGP(financial.adjustedNetTotal) },
        { label: 'المدفوع المحدث', value: financial.paymentDataIncomplete?'غير متاح':formatEGP(financial.amountPaid) },
        { label: financial.remainingAmount < 0 ? 'دفعة مقدمة' : 'المتبقي للمورد', value: financial.paymentDataIncomplete?'غير متاح':formatEGP(Math.abs(financial.remainingAmount)) },
      ],
      columns: isThermal ? [
        { header: 'الصنف', key: 'productName' },
        { header: 'الكمية', key: 'quantityLabel', align: 'center' },
        ...(!isThermal58 ? [{
          header: 'سعر الوحدة',
          key: 'unitCost',
          align: 'center' as const,
          formatValue: (v: any) => formatEGP(v),
        }] : []),
        {
          header: 'الإجمالي',
          key: 'subtotalNet',
          align: 'left',
          formatValue: (v: any) => formatEGP(v),
        },
      ] : [
        {
          header: 'الصنف والكود',
          key: 'productName',
          formatValue: (_v, r) => `${r.productName} (${r.productCode})${r.batchNumber ? ` [تشغيلة: ${r.batchNumber}]` : ''}`,
        },
        { header: 'الكمية المستلمة', key: 'quantityLabel', align: 'center' },
        {
          header: 'سعر الوحدة',
          key: 'unitCost',
          align: 'center',
          formatValue: v => formatEGP(v),
        },
        { header: 'الخصم', key: 'discountLabel', align: 'center' },
        {
          header: 'صافي الوحدة',
          key: 'netUnitPrice',
          align: 'center',
          formatValue: v => formatEGP(v),
        },
        {
          header: 'الإجمالي الصافي',
          key: 'subtotalNet',
          align: 'left',
          formatValue: v => formatEGP(v),
        },
      ],
      data: d.items.map(it => ({
        productName: it.productName,
        productCode: it.productCode,
        batchNumber: it.batchNumber,
        quantityLabel:
          it.quantityMode === 'cartons' && it.cartons > 0
            ? `${it.cartons} كرتونة × ${it.piecesPerCarton || 1} = ${it.quantity ?? it.pieces} ${it.unit || 'قطعة'}`
            : `${it.quantity ?? it.pieces} ${it.unit || 'قطعة'}`,
        unitCost: it.originalUnitPrice || it.unitCost,
        discountLabel: it.discountAmount > 0 ? `${it.discountPercentage}% (-${formatEGP(it.discountAmount)})` : '—',
        netUnitPrice: it.netUnitPrice,
        subtotalNet: it.subtotalNet ?? (it.pieces * (it.unitCost || 0)),
      })),
      notes: d.notes?.trim() || undefined,
      signatures: [
        { role: 'المستلم / أمين المستودع', name: d.performedBy || 'أمين المستودع' },
        { role: 'اعتماد الإدارة والمراجعة', name: 'م/ وائل بهنسي' },
      ],
      footerNote: 'تم إصدار هذه الفاتورة رسمياً عبر نظام V-Inventory لإدارة المخازن والمبيعات · AI Village 2026',
    };
  }

  if (invoice.type === 'stock_out') {
    const d = invoice.data;
    const financial = getInvoicePaymentSnapshot(d);
    const formattedDate = d.date
      ? new Date(d.date).toLocaleDateString('ar-EG-u-nu-latn', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : formatDateArabic(d.createdAt);

    return {
      title: `إذن صرف وفاتورة توزيع رقم ${d.invoiceNumber}`,
      subtitle: 'إيصال تسليم وبضاعة صادرة ونقاط بيع وتوزيع',
      badge: 'إذن صرف وفاتورة توزيع',
      documentNumber: d.invoiceNumber,
      date: formattedDate,
      storeName,
      profile,
      format,
      orientation: isThermal ? 'portrait' : 'landscape',
      partyName: d.customerName,
      partyLabel: 'العميل / المستلم',
      partyPhone: d.customerPhone,
      metadata: [
        ...(d.customerPhone ? [{ label: 'رقم هاتف العميل', value: d.customerPhone }] : []),
        {
          label: 'حالة السداد والاعتماد',
          value: d.paymentStatus === 'paid' ? 'مسددة بالكامل' : d.paymentStatus === 'credit' ? 'آجل - فلوس لينا عند العميل' : d.paymentStatus === 'overpaid' ? 'دفعة زيادة - فلوس علينا للعميل' : 'سداد جزئي',
        },
        { label: 'المسؤول عن الصرف', value: d.performedBy || 'مدير المخزن' },
      ],
      summaryStats: [
        {label:'حالة السداد',value:financial.paymentStatus==='partial'?'سداد جزئي':financial.paymentStatus==='paid'?'مسدد بالكامل':financial.paymentStatus==='overpaid'?'دفعة زيادة':'آجل'},
        { label: 'إجمالي القطع المصروفة', value: Number(d.totalPieces || 0).toLocaleString('ar-EG-u-nu-latn') },
        { label: 'الإجمالي قبل الخصم', value: formatEGP(d.subtotal || 0) },
        { label: 'إجمالي الخصم', value: `-${formatEGP(d.totalDiscount || 0)}` },
        { label: 'الصافي بعد المرتجعات', value: formatEGP(financial.adjustedNetTotal) },
        { label: 'المدفوع المحدث', value: financial.paymentDataIncomplete?'غير متاح':formatEGP(financial.amountPaid) },
        { label: financial.remainingAmount < 0 ? 'فلوس زيادة للطرف' : 'المتبقي', value: financial.paymentDataIncomplete?'غير متاح':formatEGP(Math.abs(financial.remainingAmount)) },
      ],
      columns: isThermal ? [
        { header: 'الصنف', key: 'productName' },
        { header: 'الكمية', key: 'quantityLabel', align: 'center' },
        ...(!isThermal58 ? [{
          header: 'سعر البيع',
          key: 'netUnitPrice',
          align: 'center' as const,
          formatValue: (v: any) => formatEGP(v),
        }] : []),
        {
          header: 'الإجمالي',
          key: 'lineNetTotal',
          align: 'left',
          formatValue: (v: any) => formatEGP(v),
        },
      ] : [
        {
          header: 'الصنف والكود',
          key: 'productName',
          formatValue: (_v, r) => `${r.productName} (${r.productCode})`,
        },
        { header: 'التشغيلة', key: 'batchNumber', align: 'center' },
        { header: 'الكمية المصروفة', key: 'quantityLabel', align: 'center' },
        {
          header: 'سعر البيع',
          key: 'originalUnitPrice',
          align: 'center',
          formatValue: v => formatEGP(v),
        },
        { header: 'الخصم الممنوح', key: 'discountLabel', align: 'center' },
        {
          header: 'صافي الوحدة',
          key: 'netUnitPrice',
          align: 'center',
          formatValue: v => formatEGP(v),
        },
        {
          header: 'الإجمالي الصافي',
          key: 'lineNetTotal',
          align: 'left',
          formatValue: v => formatEGP(v),
        },
      ],
      data: d.items.map(it => ({
        productName: it.productName,
        productCode: it.productCode,
        batchNumber: it.batchNumber || '—',
        quantityLabel: it.cartons > 0 ? `${it.cartons} ك + ${it.loosePieces || 0} ق = ${it.pieces} قطعة` : `${it.pieces} قطعة`,
        originalUnitPrice: it.originalUnitPrice,
        discountLabel: it.discountAmount > 0 ? `${it.discountPercentage}% (-${formatEGP(it.discountAmount)})` : '—',
        netUnitPrice: it.netUnitPrice,
        lineNetTotal: it.lineNetTotal,
      })),
      notes: d.notes?.trim() || undefined,
      signatures: [
        { role: 'المستلم / العميل' },
        { role: 'أمين المستودع والإدارة (م/ وائل بهنسي)' },
      ],
      footerNote: 'تم إصدار إذن الصرف آلياً عبر نظام V-Inventory لإدارة المخازن والمبيعات · AI Village 2026',
    };
  }

  // supplier_return or customer_return
  const d = invoice.data;
  const isSupplier = invoice.type === 'supplier_return';

  return {
    title: isSupplier
      ? `سند إشعار خصم مرتجع لمورد رقم ${d.id.slice(0, 10)}`
      : `سند استلام مرتجع عميل رقم ${d.id.slice(0, 10)}`,
    subtitle: isSupplier
      ? 'سند رسمي معتمد لبضاعة مسترجعة للمورد وخصم قيمتها من الحساب'
      : 'سند استلام بضاعة مسترجعة من العميل ومطابقة حالتها الفنية',
    badge: isSupplier ? 'سند إشعار خصم مرتجع لمورد' : 'سند استلام مرتجع عميل',
    documentNumber: d.id,
    date: formatDateArabic(d.timestamp),
    storeName,
    profile,
    format,
    orientation: isThermal ? 'portrait' : 'landscape',
    partyName: d.party,
    partyLabel: isSupplier ? 'المورد المسترجع إليه' : 'العميل المرتجع منه',
    metadata: [
      ...(d.originalReference ? [{ label: 'رقم الفاتورة المرجعية', value: d.originalReference }] : []),
      {
        label: 'حالة الصنف',
        value:
          d.disposition === 'resaleable'
            ? 'صالح - أُعيد للبيع'
            : d.disposition === 'damaged'
            ? 'تالف - حُجز في مخزن التوالف'
            : 'تحت الفحص الفني',
      },
      { label: 'سبب الإرجاع', value: d.reason || '—' },
      { label: 'المسؤول عن الإجراء', value: d.performedBy || 'أمين المستودع' },
    ],
    summaryStats: [
      { label: 'الصنف المرتجع', value: d.productName },
      { label: 'الكمية المسترجعة', value: `${d.quantity} ${d.unit || 'قطعة'}` },
      { label: 'إجمالي القيمة المستردة', value: formatEGP(d.totalRefundAmount || 0) },
    ],
    columns: isThermal ? [
      { header: 'الصنف', key: 'productName' },
      { header: 'الكمية', key: 'quantityLabel', align: 'center' },
      {
        header: 'الإجمالي',
        key: 'totalRefund',
        align: 'left',
        formatValue: (v: any) => formatEGP(v),
      },
    ] : [
      { header: 'كود الصنف', key: 'productCode', align: 'center', width: '15%' },
      { header: 'اسم الصنف', key: 'productName', width: '30%' },
      { header: 'الكمية', key: 'quantityLabel', align: 'center', width: '15%' },
      {
        header: 'سعر الوحدة المعتمد',
        key: 'unitRate',
        align: 'center',
        width: '18%',
        formatValue: v => formatEGP(v),
      },
      {
        header: 'إجمالي المرتجع',
        key: 'totalRefund',
        align: 'left',
        width: '22%',
        formatValue: v => formatEGP(v),
      },
    ],
    data: [
      {
        productCode: d.productCode,
        productName: d.productName,
        quantityLabel: `${d.quantity} ${d.unit || 'قطعة'}`,
        unitRate: d.netRefundUnitRate || d.originalUnitPrice || 0,
        totalRefund: d.totalRefundAmount || 0,
      },
    ],
    notes: d.notes?.trim() || undefined,
    signatures: [
      { role: isSupplier ? 'مندوب المورد المستلم' : 'العميل المسلّم' },
      { role: 'إدارة المخازن والاعتماد (م/ وائل بهنسي)' },
    ],
    footerNote: 'تم استخراج هذا السند رسمياً عبر نظام V-Inventory للمخازن والمبيعات · AI Village 2026',
  };
}

/**
 * Direct export for any PrintableInvoice to real downloadable PDF.
 */
export async function exportInvoicePdf(
  invoice: PrintableInvoice,
  options?: PdfExportOptions & { storeName?: string }
): Promise<void> {
  const config = buildInvoicePdfConfig(invoice, options);
  const fallbackFileName = `فاتورة-${config.documentNumber || config.title}`;
  const fileName = options?.fileName || fallbackFileName;
  await exportReportPdf(config, {
    ...options,
    fileName,
    format: options?.format || config.format,
  });
}

/**
 * Direct print dialog trigger for any PrintableInvoice using isolated iframe.
 */
export function buildPaymentVoucherPdfConfig(voucher:PaymentVoucher,profile:PrintProfileName='STANDARD_WIDE'):ReportPdfConfig {
 return {title:`سند ${voucher.direction==='IN'?'قبض':'صرف'} ${voucher.voucherNumber}`,documentNumber:voucher.voucherNumber,date:formatDateArabic(voucher.date),profile,partyName:voucher.partyName,partyLabel:'الطرف',metadata:[{label:'الحالة',value:voucher.status==='void'?'ملغي':'معتمد'},{label:'طريقة الدفع',value:voucher.paymentMethod}],columns:[{header:'الفاتورة',key:'invoiceNumber'},{header:'المبلغ',key:'amount',formatValue:formatEGP}],data:voucher.allocations.map(allocation=>({invoiceNumber:allocation.invoiceNumber,amount:allocation.amount})),summaryStats:[{label:'المبلغ الفعلي',value:formatEGP(voucher.amount)},{label:'الموزع',value:formatEGP(voucher.allocatedAmount)},{label:'فلوس زيادة للطرف',value:formatEGP(voucher.unallocatedAmount)}],notes:voucher.notes?.trim() || undefined};
}

export function printInvoicePdf(
  invoice: PrintableInvoice,
  options?: { profile?: PrintProfileName; format?: LegacyPrintFormat; storeName?: string }
): void {
  const config = buildInvoicePdfConfig(invoice, options);
  printCustomReportPdf(config);
}

/**
 * Creates an isolated printable HTML document and triggers the PDF/Print dialog
 */
export function printCustomReportPdf(config: ReportPdfConfig): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const htmlContent = buildReportHtmlDocument(config);

  // Write to hidden print iframe
  let iframe = document.getElementById('v-print-iframe') as HTMLIFrameElement;
  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'v-print-iframe';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
  }

  const iframeDoc = iframe.contentWindow?.document || iframe.contentDocument;
  if (iframeDoc) {
    iframeDoc.open();
    iframeDoc.write(htmlContent);
    iframeDoc.close();

    setTimeout(async () => {
      await iframeDoc.fonts?.ready;
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    }, 500);
  }
}
