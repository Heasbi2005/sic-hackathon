/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ParsedGS1Data {
  gtin?: string; // 14-digit GTIN
  ean13?: string; // 13-digit representation if applicable
  batchNumber?: string; // (10) Batch / Lot
  productionDate?: string; // (11) YYYY-MM-DD
  packagingDate?: string; // (13) YYYY-MM-DD
  bestBeforeDate?: string; // (15) YYYY-MM-DD
  expirationDate?: string; // (17) YYYY-MM-DD
  serialNumber?: string; // (21) Serial Number
  rawAttributes: Record<string, string>;
}

export interface ParsedBarcodeResult {
  rawText: string;
  isGS1: boolean;
  isUrl: boolean;
  detectedFormat: string;
  primaryCode: string; // The best candidate code for looking up product (GTIN, EAN, or raw)
  alternativeCodes: string[]; // Variations for flexible matching (e.g. with/without leading zero)
  gs1Data?: ParsedGS1Data;
  formattedSummaryArabic: string;
  sanitizedText: string;
}

/**
 * Sanitize untrusted barcode text to prevent injection or malicious inputs.
 */
export function sanitizeBarcodeText(input: string): string {
  if (!input) return '';
  return input
    .replace(/<[^>]*>/g, '') // Strip full tags
    .replace(/[<>'"\0]/g, '')
    .trim();
}

/**
 * Parse GS1 date format YYMMDD according to GS1 General Specifications:
 * - YY: If 51..99 -> 19YY; If 00..50 -> 20YY
 * - MM: 01..12
 * - DD: 01..31. If DD is '00', it specifies the last calendar day of the given month.
 */
export function parseGS1Date(yymmdd: string): string | null {
  if (!yymmdd || yymmdd.length !== 6 || !/^\d{6}$/.test(yymmdd)) {
    return null;
  }

  const yy = parseInt(yymmdd.substring(0, 2), 10);
  const mm = parseInt(yymmdd.substring(2, 4), 10);
  let dd = parseInt(yymmdd.substring(4, 6), 10);

  if (mm < 1 || mm > 12) return null;

  const fullYear = yy >= 51 ? 1900 + yy : 2000 + yy;

  // DD == 00 means last day of that month
  if (dd === 0) {
    // day 0 of next month is the last day of target month
    const lastDayOfMonth = new Date(Date.UTC(fullYear, mm, 0)).getUTCDate();
    dd = lastDayOfMonth;
  } else {
    // Validate day within month
    const maxDays = new Date(Date.UTC(fullYear, mm, 0)).getUTCDate();
    if (dd > maxDays) return null;
  }

  const mmStr = String(mm).padStart(2, '0');
  const ddStr = String(dd).padStart(2, '0');

  return `${fullYear}-${mmStr}-${ddStr}`;
}

/**
 * Format ISO date string into human-friendly Arabic date.
 * e.g. "2027-04-15" -> "15 إبريل 2027"
 */
export function formatArabicDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [year, month, day] = isoDate.split('-');
  const arabicMonths = [
    'يناير', 'فبراير', 'مارس', 'إبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];
  const mIndex = parseInt(month, 10) - 1;
  const monthName = arabicMonths[mIndex] || month;
  return `${parseInt(day, 10)} ${monthName} ${year}`;
}

/**
 * Parse GS1 Element String with parentheses:
 * e.g. "(01)06221001010111(17)270415(10)LOT1234(21)SN556"
 */
function parseGS1ParenthesesSyntax(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  const regex = /\((\d{2,4})\)([^\(]+)/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const ai = match[1];
    const value = match[2].trim();
    if (ai && value) {
      result[ai] = sanitizeBarcodeText(value);
    }
  }

  return result;
}

/**
 * Parse GS1 Digital Link URI
 * Examples:
 * - https://id.gs1.org/01/06221001010111/10/LOT882?17=270415
 * - https://brand.eg/gtin/06221001010111?10=LOT882&17=270415
 */
function parseGS1DigitalLink(text: string): Record<string, string> | null {
  try {
    const url = new URL(text);
    const attributes: Record<string, string> = {};

    // 1. Check path segments: /01/{gtin}/10/{batch}...
    const segments = url.pathname.split('/').filter(Boolean);
    for (let i = 0; i < segments.length; i += 2) {
      const key = segments[i];
      const val = segments[i + 1];
      if (/^\d{2,4}$/.test(key) && val) {
        attributes[key] = decodeURIComponent(val);
      } else if (key.toLowerCase() === 'gtin' && val) {
        attributes['01'] = decodeURIComponent(val);
      }
    }

    // 2. Check query params: ?17=270415&10=LOT123
    url.searchParams.forEach((value, key) => {
      if (/^\d{2,4}$/.test(key)) {
        attributes[key] = value;
      }
    });

    if (/^\d{14}$/.test(attributes['01'] || '') && /^\/(01|gtin)\//i.test(url.pathname)) {
      return attributes;
    }
  } catch {
    // Not a valid URL
  }
  return null;
}

/**
 * Parse raw GS1 Element String with GS / \x1d delimiters and known fixed lengths
 */
function parseGS1RawDelimitedSyntax(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  // Replace ASCII 29 (Group Separator GS) or FNC1 representations
  const GS = '\x1d';
  let remaining = text.replace(/<GS>/g, GS).replace(/\[GS\]/g, GS);

  // Common fixed-length AIs: AI code -> value character length
  const fixedLengthAIs: Record<string, number> = {
    '00': 18, // SSCC
    '01': 14, // GTIN
    '02': 14, // Content GTIN
    '11': 6,  // Production Date
    '12': 6,  // Due Date
    '13': 6,  // Packaging Date
    '15': 6,  // Best Before Date
    '17': 6,  // Expiration Date
    '20': 2,  // Internal Variant
  };

  // Common variable-length AIs: AI code -> max length
  const variableLengthAIs: Record<string, number> = {
    '10': 20, // Batch / Lot
    '21': 20, // Serial Number
    '30': 8,  // Variable count
    '37': 8,  // Count of trade items
    '240': 30, // Additional product ID
    '400': 30, // Customer PO
    '410': 13, // Ship-to EAN/GLN
  };

  let loopLimit = 0;
  while (remaining.length > 0 && loopLimit < 20) {
    loopLimit++;

    // Strip leading GS
    if (remaining.startsWith(GS)) {
      remaining = remaining.substring(1);
      continue;
    }

    let foundAI = '';
    let isFixed = false;
    let fixedLen = 0;

    // Check 2-digit AI
    const ai2 = remaining.substring(0, 2);
    if (fixedLengthAIs[ai2]) {
      foundAI = ai2;
      isFixed = true;
      fixedLen = fixedLengthAIs[ai2];
    } else if (variableLengthAIs[ai2]) {
      foundAI = ai2;
      isFixed = false;
    } else {
      // Check 3-digit AI
      const ai3 = remaining.substring(0, 3);
      if (variableLengthAIs[ai3]) {
        foundAI = ai3;
        isFixed = false;
      }
    }

    if (!foundAI) {
      break;
    }

    remaining = remaining.substring(foundAI.length);

    if (isFixed) {
      if (remaining.length >= fixedLen) {
        const val = remaining.substring(0, fixedLen);
        result[foundAI] = sanitizeBarcodeText(val);
        remaining = remaining.substring(fixedLen);
      } else {
        break;
      }
    } else {
      // Variable length: read until next GS or end
      const nextGS = remaining.indexOf(GS);
      let val = '';
      if (nextGS !== -1) {
        val = remaining.substring(0, nextGS);
        remaining = remaining.substring(nextGS + 1);
      } else {
        val = remaining;
        remaining = '';
      }
      result[foundAI] = sanitizeBarcodeText(val);
    }
  }

  return result;
}

/**
 * Main barcode parser function.
 * Accepts raw text and optional hint format, returning structured product & GS1 information.
 */
export function parseBarcode(rawText: string, formatHint?: string): ParsedBarcodeResult {
  const sanitized = sanitizeBarcodeText(rawText);
  const isUrl = /^https?:\/\//i.test(sanitized);

  let rawAttributes: Record<string, string> = {};
  let detectedFormat = formatHint || 'BARCODE';

  // 1. Try GS1 Digital Link if it's a URL
  if (isUrl) {
    const dlAttrs = parseGS1DigitalLink(sanitized);
    if (dlAttrs) {
      rawAttributes = dlAttrs;
      detectedFormat = 'GS1_DIGITAL_LINK';
    } else {
      detectedFormat = 'URL_QR';
    }
  }

  // 2. Try Parentheses syntax "(01)...(17)..."
  if (Object.keys(rawAttributes).length === 0 && /\(\d{2,4}\)/.test(sanitized)) {
    rawAttributes = parseGS1ParenthesesSyntax(sanitized);
    if (Object.keys(rawAttributes).length > 0) {
      detectedFormat = detectedFormat.includes('QR') ? 'GS1_QR' : 'GS1_BARCODE';
    }
  }

  // 3. Try Raw GS1 Delimited syntax if starts with standard AI like 01
  if (Object.keys(rawAttributes).length === 0 && (/^01\d{14}/.test(sanitized) || sanitized.includes('\x1d'))) {
    rawAttributes = parseGS1RawDelimitedSyntax(sanitized);
    if (Object.keys(rawAttributes).length > 0) {
      detectedFormat = detectedFormat.includes('DATA_MATRIX') ? 'GS1_DATAMATRIX' : 'GS1_128';
    }
  }

  const isGS1 = Object.keys(rawAttributes).length > 0;
  let gs1Data: ParsedGS1Data | undefined;

  let primaryCode = sanitized;
  const alternativeCodes: string[] = [];

  if (isGS1) {
    const gtin = rawAttributes['01'];
    let ean13: string | undefined;

    if (gtin) {
      // If 14-digit GTIN starts with 0, 13-digit EAN-13 is gtin.substring(1)
      if (gtin.length === 14 && gtin.startsWith('0')) {
        ean13 = gtin.substring(1);
      }
      primaryCode = ean13 || gtin;
      if (gtin && !alternativeCodes.includes(gtin)) alternativeCodes.push(gtin);
      if (ean13 && !alternativeCodes.includes(ean13)) alternativeCodes.push(ean13);
    }

    gs1Data = {
      gtin,
      ean13,
      batchNumber: rawAttributes['10'],
      productionDate: rawAttributes['11'] ? parseGS1Date(rawAttributes['11']) || undefined : undefined,
      packagingDate: rawAttributes['13'] ? parseGS1Date(rawAttributes['13']) || undefined : undefined,
      bestBeforeDate: rawAttributes['15'] ? parseGS1Date(rawAttributes['15']) || undefined : undefined,
      expirationDate: rawAttributes['17'] ? parseGS1Date(rawAttributes['17']) || undefined : undefined,
      serialNumber: rawAttributes['21'],
      rawAttributes,
    };
  } else {
    // 1D Barcode format identification if not provided
    if (/^\d{13}$/.test(sanitized)) {
      detectedFormat = 'EAN_13';
      // If starts with 0, UPC-A is 12 digits
      if (sanitized.startsWith('0')) {
        alternativeCodes.push(sanitized.substring(1));
      }
      alternativeCodes.push(`0${sanitized}`); // 14-digit GTIN variation
    } else if (/^\d{8}$/.test(sanitized)) {
      detectedFormat = 'EAN_8';
    } else if (/^\d{12}$/.test(sanitized)) {
      detectedFormat = 'UPC_A';
      alternativeCodes.push(`0${sanitized}`); // 13-digit EAN
      alternativeCodes.push(`00${sanitized}`); // 14-digit GTIN
    } else if (/^\d{6}$/.test(sanitized)) {
      detectedFormat = 'UPC_E';
    }
  }

  // Build Arabic Summary
  const summaryParts: string[] = [];
  if (primaryCode) {
    summaryParts.push(`كود الصنف: ${primaryCode}`);
  }
  if (gs1Data?.batchNumber) {
    summaryParts.push(`التشغيلة (Lot): ${gs1Data.batchNumber}`);
  }
  if (gs1Data?.expirationDate) {
    summaryParts.push(`تاريخ الصلاحية: ${formatArabicDate(gs1Data.expirationDate)}`);
  }
  if (gs1Data?.productionDate) {
    summaryParts.push(`تاريخ الإنتاج: ${formatArabicDate(gs1Data.productionDate)}`);
  }
  if (gs1Data?.serialNumber) {
    summaryParts.push(`الرقم التسلسلي: ${gs1Data.serialNumber}`);
  }

  const formattedSummaryArabic = summaryParts.length > 0
    ? summaryParts.join(' | ')
    : `باركود: ${sanitized}`;

  return {
    rawText,
    isGS1,
    isUrl,
    detectedFormat,
    primaryCode,
    alternativeCodes,
    gs1Data,
    formattedSummaryArabic,
    sanitizedText: sanitized,
  };
}
