/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeBarcodeText,
  parseGS1Date,
  formatArabicDate,
  parseBarcode,
} from '../../src/utils/barcodeParser';

describe('Phase 1: Barcode Parsing & GS1 Element String Unit Tests', () => {
  // ==========================================================================
  // INPUT SANITIZATION & SECURITY
  // ==========================================================================
  describe('sanitizeBarcodeText Security Guardrails', () => {
    test('sanitizeBarcodeText: strips HTML tags, script tags, quotes, and null bytes', () => {
      assert.equal(
        sanitizeBarcodeText('<b>6221000999012</b>'),
        '6221000999012'
      );
      assert.equal(
        sanitizeBarcodeText('<script>alert("XSS")</script>'),
        'alert(XSS)'
      );
      assert.equal(
        sanitizeBarcodeText(" 'OR'1'='1' 6224000123456\0 "),
        'OR1=1 6224000123456'
      );
      assert.equal(sanitizeBarcodeText(''), '');
    });
  });

  // ==========================================================================
  // GS1 DATE DECODING (YYMMDD & LAST-DAY-OF-MONTH RULE)
  // ==========================================================================
  describe('parseGS1Date Standards Verification', () => {
    test('parseGS1Date: decodes standard YYMMDD with 2000s rollover', () => {
      // 270415 => 2027-04-15
      assert.equal(parseGS1Date('270415'), '2027-04-15');
      // 261231 => 2026-12-31
      assert.equal(parseGS1Date('261231'), '2026-12-31');
    });

    test('parseGS1Date: handles 1900s century rollover for year >= 51', () => {
      // 990115 => 1999-01-15
      assert.equal(parseGS1Date('990115'), '1999-01-15');
    });

    test('parseGS1Date: DD=00 correctly resolves to last calendar day of the given month', () => {
      // 270200 (February 2027) => 2027-02-28
      assert.equal(parseGS1Date('270200'), '2027-02-28');
      // 280200 (February 2028, Leap Year) => 2028-02-29
      assert.equal(parseGS1Date('280200'), '2028-02-29');
      // 260400 (April 2026, 30 days) => 2026-04-30
      assert.equal(parseGS1Date('260400'), '2026-04-30');
    });

    test('parseGS1Date: rejects invalid format, out-of-range months or impossible days', () => {
      assert.equal(parseGS1Date('271301'), null); // Month 13
      assert.equal(parseGS1Date('270001'), null); // Month 00
      assert.equal(parseGS1Date('270431'), null); // April 31st does not exist
      assert.equal(parseGS1Date('SHORT'), null);
      assert.equal(parseGS1Date('1234567'), null);
    });
  });

  // ==========================================================================
  // ARABIC DATE LOCALIZATION
  // ==========================================================================
  describe('formatArabicDate Localization', () => {
    test('formatArabicDate: formats ISO date to full Arabic string', () => {
      assert.equal(formatArabicDate('2027-04-15'), '15 إبريل 2027');
      assert.equal(formatArabicDate('2026-12-31'), '31 ديسمبر 2026');
      assert.equal(formatArabicDate('2026-01-01'), '1 يناير 2026');
    });

    test('formatArabicDate: returns original string if format is invalid', () => {
      assert.equal(formatArabicDate('invalid-date'), 'invalid-date');
      assert.equal(formatArabicDate(''), '');
    });
  });

  // ==========================================================================
  // PARSE BARCODE (1D, GS1 PARENTHESES, DIGITAL LINK, RAW DELIMITED)
  // ==========================================================================
  describe('parseBarcode Full Decoding Matrix', () => {
    test('1D EAN-13: identifies standard 13-digit barcode and generates 14-digit GTIN alternative', () => {
      const res = parseBarcode('6221000999012');
      assert.equal(res.isGS1, false);
      assert.equal(res.detectedFormat, 'EAN_13');
      assert.equal(res.primaryCode, '6221000999012');
      assert.ok(res.alternativeCodes.includes('06221000999012'));
      assert.ok(res.formattedSummaryArabic.includes('6221000999012'));
    });

    test('1D UPC-A: identifies 12-digit barcode and generates 13 and 14-digit GTIN alternatives', () => {
      const res = parseBarcode('012345678905');
      assert.equal(res.isGS1, false);
      assert.equal(res.detectedFormat, 'UPC_A');
      assert.equal(res.primaryCode, '012345678905');
      assert.ok(res.alternativeCodes.includes('0012345678905'));
    });

    test('1D EAN-8: identifies 8-digit compact barcode', () => {
      const res = parseBarcode('96385074');
      assert.equal(res.isGS1, false);
      assert.equal(res.detectedFormat, 'EAN_8');
      assert.equal(res.primaryCode, '96385074');
    });

    test('GS1 Parentheses Syntax: extracts GTIN (01), Expiry (17), Batch (10), and Serial (21)', () => {
      // (01)06221001010111(17)270415(10)LOT-EG-882(21)SN-99881
      const raw = '(01)06221001010111(17)270415(10)LOT-EG-882(21)SN-99881';
      const res = parseBarcode(raw);

      assert.equal(res.isGS1, true);
      assert.equal(res.detectedFormat, 'GS1_BARCODE');
      assert.ok(res.gs1Data);
      assert.equal(res.gs1Data.gtin, '06221001010111');
      assert.equal(res.gs1Data.ean13, '6221001010111');
      assert.equal(res.primaryCode, '6221001010111'); // Prefers clean EAN-13
      assert.equal(res.gs1Data.batchNumber, 'LOT-EG-882');
      assert.equal(res.gs1Data.expirationDate, '2027-04-15');
      assert.equal(res.gs1Data.serialNumber, 'SN-99881');

      // Check Arabic summary
      assert.ok(res.formattedSummaryArabic.includes('كود الصنف: 6221001010111'));
      assert.ok(res.formattedSummaryArabic.includes('التشغيلة (Lot): LOT-EG-882'));
      assert.ok(res.formattedSummaryArabic.includes('تاريخ الصلاحية: 15 إبريل 2027'));
      assert.ok(res.formattedSummaryArabic.includes('الرقم التسلسلي: SN-99881'));
    });

    test('GS1 Digital Link URI: parses URL segments and query parameters into GS1 attributes', () => {
      const url = 'https://id.gs1.org/01/06221001010111/10/BATCH99?17=261231';
      const res = parseBarcode(url);

      assert.equal(res.isGS1, true);
      assert.equal(res.isUrl, true);
      assert.equal(res.detectedFormat, 'GS1_DIGITAL_LINK');
      assert.ok(res.gs1Data);
      assert.equal(res.gs1Data.gtin, '06221001010111');
      assert.equal(res.gs1Data.batchNumber, 'BATCH99');
      assert.equal(res.gs1Data.expirationDate, '2026-12-31');
    });

    test('GS1 Raw Delimited Syntax: parses ASCII 29 / [GS] delimited DataMatrix barcodes', () => {
      const raw = '01062210010101111727041510LOT998[GS]21SN77';
      const res = parseBarcode(raw, 'DATA_MATRIX');

      assert.equal(res.isGS1, true);
      assert.equal(res.detectedFormat, 'GS1_DATAMATRIX');
      assert.ok(res.gs1Data);
      assert.equal(res.gs1Data.gtin, '06221001010111');
      assert.equal(res.gs1Data.expirationDate, '2027-04-15');
      assert.equal(res.gs1Data.batchNumber, 'LOT998');
      assert.equal(res.gs1Data.serialNumber, 'SN77');
    });
  });
});
