/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  parseBarcode,
  parseGS1Date,
  sanitizeBarcodeText,
  formatArabicDate,
} from './barcodeParser.js';

test('Barcode and GS1 Parsing Engine', async (t) => {
  await t.test('parseGS1Date accurately parses standard YYMMDD and GS1 end-of-month (00) days', () => {
    // Normal date
    assert.strictEqual(parseGS1Date('270415'), '2027-04-15');
    assert.strictEqual(parseGS1Date('260930'), '2026-09-30');

    // Day '00' indicates last day of month in GS1 standard
    assert.strictEqual(parseGS1Date('260200'), '2026-02-28'); // Feb 2026 has 28 days
    assert.strictEqual(parseGS1Date('240200'), '2024-02-29'); // Feb 2024 leap year has 29 days
    assert.strictEqual(parseGS1Date('250400'), '2025-04-30'); // April has 30 days

    // Invalid dates
    assert.strictEqual(parseGS1Date('271301'), null); // Invalid month 13
    assert.strictEqual(parseGS1Date('270432'), null); // Invalid day 32
    assert.strictEqual(parseGS1Date('invalid'), null);
  });

  await t.test('sanitizeBarcodeText removes dangerous characters and strips HTML', () => {
    const malicious = '<script>alert("hack")</script>6221001010111\'';
    const clean = sanitizeBarcodeText(malicious);
    assert.strictEqual(clean.includes('<script>'), false);
    assert.strictEqual(clean.includes('alert(hack)6221001010111'), true);
  });

  await t.test('formatArabicDate produces clean readable Arabic date text', () => {
    const arabic = formatArabicDate('2027-04-15');
    assert.strictEqual(arabic, '15 إبريل 2027');
  });

  await t.test('parseBarcode extracts GS1 Element String with parentheses syntax', () => {
    const raw = '(01)06221001010111(17)270415(10)LOT-HOH-882(21)SN991';
    const result = parseBarcode(raw);

    assert.strictEqual(result.isGS1, true);
    assert.strictEqual(result.primaryCode, '6221001010111'); // Stripped leading zero for 13-digit EAN
    assert.strictEqual(result.gs1Data?.gtin, '06221001010111');
    assert.strictEqual(result.gs1Data?.expirationDate, '2027-04-15');
    assert.strictEqual(result.gs1Data?.batchNumber, 'LOT-HOH-882');
    assert.strictEqual(result.gs1Data?.serialNumber, 'SN991');
    assert.ok(result.formattedSummaryArabic.includes('LOT-HOH-882'));
  });

  await t.test('parseBarcode extracts GS1 Digital Link URI syntax', () => {
    const raw = 'https://id.gs1.eg/01/06221001010111/10/LOT-PEP-2026?17=261231';
    const result = parseBarcode(raw);

    assert.strictEqual(result.isGS1, true);
    assert.strictEqual(result.isUrl, true);
    assert.strictEqual(result.detectedFormat, 'GS1_DIGITAL_LINK');
    assert.strictEqual(result.primaryCode, '6221001010111');
    assert.strictEqual(result.gs1Data?.batchNumber, 'LOT-PEP-2026');
    assert.strictEqual(result.gs1Data?.expirationDate, '2026-12-31');
  });

  await t.test('parseBarcode correctly identifies Egyptian standard EAN-13 barcodes without GS1 headers', () => {
    const raw = '6221001010111'; // Hoho's EAN-13
    const result = parseBarcode(raw);

    assert.strictEqual(result.isGS1, false);
    assert.strictEqual(result.detectedFormat, 'EAN_13');
    assert.strictEqual(result.primaryCode, '6221001010111');
    assert.ok(result.alternativeCodes.includes('06221001010111')); // 14-digit GTIN variation
  });

  await t.test('parseBarcode correctly handles standard non-GS1 URLs', () => {
    const raw = 'https://kazyon.com/promotions/weekly';
    const result = parseBarcode(raw);

    assert.strictEqual(result.isGS1, false);
    assert.strictEqual(result.isUrl, true);
    assert.strictEqual(result.detectedFormat, 'URL_QR');
    assert.strictEqual(result.primaryCode, 'https://kazyon.com/promotions/weekly');
  });
});
