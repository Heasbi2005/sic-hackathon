/**
 * Deterministic text, number and date normalization for Arabic-first documents.
 *
 * Why this file exists rather than `parseFloat`:
 *  - Egyptian invoices mix Arabic-Indic digits (٠١٢), Persian digits (۰۱۲),
 *    Latin digits, the Arabic decimal separator (٫), Arabic thousands
 *    separators (٬ ,), and currency words (ج.م / EGP / LE).
 *  - `parseFloat('١٢٣')` is `NaN`; `Number('12,5')` is `NaN`; `parseFloat('12.5
 *    ج.م')` is 12.5 but `parseFloat('1.234,56')` is 1.234 — silently wrong.
 *  - A wrong number is worse than a missing number: missing is a blocker the
 *    reviewer sees, wrong is a silent inventory error.
 *
 * So: anything this file cannot parse becomes `null`. Never `0`, never a guess.
 */

/** Arabic-Indic and Persian digits → Latin. */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, char => String(char.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, char => String(char.charCodeAt(0) - 0x06F0));
}

/**
 * Arabic normalization for matching only (never for display):
 * strips tashkeel and tatweel, unifies alef/ya/ta-marbuta, removes the
 * definite article and punctuation. Deterministic: no locale, no Intl.
 */
export function normalizeArabic(input: string): string {
  return normalizeDigits(String(input ?? ''))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // tashkeel + tatweel
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627') // أ إ آ ٱ → ا
    .replace(/\u0649/g, '\u064A') // ى → ي
    .replace(/\u0629/g, '\u0647') // ة → ه
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064A')
    .toLowerCase();
}

const COMBINING_MARKS = /[\u0300-\u036F\u064B-\u065F\u0670]/g;

/** Collapse whitespace, strip punctuation and the Arabic definite article. */
export function normalizeWords(input: string): string[] {
  const cleaned = normalizeArabic(input)
    .replace(COMBINING_MARKS, '')
    .replace(/[\u060C\u061B\u061F.,:;!?"'`()[\]{}\/\\|*_+=<>~^#$%&@-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(' ')
    .filter(Boolean)
    .map(word => (word.length > 3 && word.startsWith('\u0627\u0644') ? word.slice(2) : word))
    .filter(word => word.length > 0);
}

/** Stable comparison key for a supplier/product name. */
export function nameKey(input: string): string {
  return normalizeWords(input).join(' ');
}

const CURRENCY_WORDS = /(?:ج\.?\s*م|جم|جنيه(?:\s*مصري)?|EGP|LE|L\.E|E£|£|USD|\$|ريال|SAR)/gi;
const THOUSANDS = /[\u066C\u2019'\s](?=\d{3}\b)/g;

export interface ParsedAmount {
  /** Integer minor units (cents). `null` when the text is not a number. */
  cents: number | null;
  /** What was removed/normalized, for the audit trail. */
  normalized: string;
  negative: boolean;
}

/**
 * Parse a money amount to integer cents.
 *
 * Handles: Arabic-Indic/Persian digits, comma or dot or Arabic decimal comma,
 * thousands separators, trailing/leading currency words, parentheses for
 * negatives (accounting style), and a leading minus.
 *
 * Returns `cents: null` for anything ambiguous (`"12.5.3"`, `"--"`, `""`).
 */
export function parseAmountCents(input: unknown): ParsedAmount {
  const raw = input === null || input === undefined ? '' : String(input);
  const negativeParens = /^\s*[(\uFF08].*[)\uFF09]\s*$/.test(raw);
  let text = normalizeDigits(raw).replace(CURRENCY_WORDS, ' ').trim();
  if (negativeParens) text = text.replace(/^\s*[(\uFF08]|[)\uFF09]\s*$/g, '');

  const negative = negativeParens || /^\s*-/.test(text) || /-\s*$/.test(text);
  text = text
    .replace(/-/g, '')
    .replace(/[\u2212\u2013\u2014]/g, '')
    // Arabic decimal separator U+066B → '.', Arabic thousands U+066C → ','
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',')
    .trim();

  // Drop everything that is not a digit or a separator.
  text = text.replace(/[^\d.,]/g, '').trim();
  if (!text) return { cents: null, normalized: '', negative };
  const unparsable = { cents: null, normalized: text, negative };

  const dots = text.split('.').length - 1;
  const commas = text.split(',').length - 1;

  // ---- decide which separator is the decimal point ------------------------
  // Rule (documented, deterministic):
  //   both separators present  → the LAST one is decimal, the other groups
  //   one separator, repeated  → it groups
  //   one separator, one use   → 1–2 digits after  ⇒ decimal
  //                              3 digits after    ⇒ thousands (invoice habit)
  //                              anything else     ⇒ unparsable
  let decimalSep = '';
  if (dots > 0 && commas > 0) {
    decimalSep = text.lastIndexOf('.') > text.lastIndexOf(',') ? '.' : ',';
  } else if (dots > 1) {
    decimalSep = '';
  } else if (commas > 1) {
    decimalSep = '';
  } else if (dots === 1 || commas === 1) {
    const sep = dots === 1 ? '.' : ',';
    const tail = text.slice(text.lastIndexOf(sep) + 1);
    if (tail.length === 0) return unparsable;
    decimalSep = tail.length <= 2 ? sep : '';
    if (!decimalSep && tail.length !== 3) return unparsable;
  }

  let integerPart: string;
  let fractionPart = '';
  if (decimalSep) {
    const at = text.lastIndexOf(decimalSep);
    integerPart = text.slice(0, at);
    fractionPart = text.slice(at + 1);
    if (!/^\d+$/.test(fractionPart)) return unparsable;
  } else {
    integerPart = text;
  }

  // ---- validate the grouping in the integer part --------------------------
  // Accept either the other separator, or the same one when it was decided to
  // be a grouping character.
  const groupSep = integerPart.includes(',') ? ',' : integerPart.includes('.') ? '.' : '';
  if (groupSep) {
    if (decimalSep && groupSep === decimalSep) return unparsable; // "12.5.3"
    const groups = integerPart.split(groupSep);
    if (groups.some(group => !/^\d+$/.test(group))) return unparsable;
    if (groups.length > 1) {
      const [head, ...rest] = groups;
      if (head.length < 1 || head.length > 3) return unparsable;
      if (rest.some(group => group.length !== 3)) return unparsable;
      if (!decimalSep && groups.length > 2) {
        // "1.234.567" is fine; the grouping loop above already validated it.
      }
    }
    integerPart = groups.join('');
  }

  if (!integerPart && !fractionPart) return unparsable;
  if (!/^\d*$/.test(integerPart)) return unparsable;
  fractionPart = (fractionPart + '00').slice(0, 2);

  const integerValue = integerPart === '' ? 0 : Number(integerPart);
  if (!Number.isSafeInteger(integerValue)) return unparsable;
  const value = integerValue * 100 + Number(fractionPart);
  if (!Number.isSafeInteger(value)) return unparsable;
  return { cents: negative ? -value : value, normalized: text, negative };
}

export interface ParsedQuantity {
  /** Integer units. `null` when the text is not a whole number. */
  value: number | null;
  /** True when the text was numeric but not a whole number. */
  nonIntegral: boolean;
  negative: boolean;
}

/** Parse a quantity to an integer count of pieces/cartons. */
export function parseQuantity(input: unknown): ParsedQuantity {
  const parsed = parseAmountCents(input);
  if (parsed.cents === null) return { value: null, nonIntegral: false, negative: false };
  const units = parsed.cents / 100;
  const negative = parsed.cents < 0;
  if (!Number.isInteger(units)) {
    return { value: null, nonIntegral: true, negative };
  }
  return { value: units, nonIntegral: false, negative };
}

const MONTHS_AR: Record<string, string> = {
  'يناير': '01', 'فبراير': '02', 'مارس': '03', 'ابريل': '04', 'أبريل': '04',
  'مايو': '05', 'يونيو': '06', 'يونيه': '06', 'يوليو': '07', 'يوليه': '07',
  'اغسطس': '08', 'أغسطس': '08', 'سبتمبر': '09', 'اكتوبر': '10', 'أكتوبر': '10',
  'نوفمبر': '11', 'ديسمبر': '12',
  'jan': '01', 'feb': '02', 'mar': '03', 'apr': '04', 'may': '05', 'jun': '06',
  'jul': '07', 'aug': '08', 'sep': '09', 'sept': '09', 'oct': '10', 'nov': '11', 'dec': '12',
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function validIso(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 2000 || year > 2100) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Parse a printed date to `YYYY-MM-DD`, or `null`.
 *
 * Accepts: 2026-12-01, 01/12/2026, 1-12-2026, 2026/12/01, 1 ديسمبر 2026,
 * 1 Dec 2026. Ambiguous `dd/mm` vs `mm/dd` is resolved by `prefer`:
 * Egyptian invoices are day-first, so `prefer: 'dmy'` is the default and is
 * also used when only that reading is a valid date.
 */
export function parseDocumentDate(input: unknown, prefer: 'dmy' | 'mdy' = 'dmy'): string | null {
  if (!input) return null;
  const text = normalizeDigits(String(input)).trim();
  if (!text) return null;

  // ISO
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return validIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  // dd/mm/yyyy or mm/dd/yyyy
  const numeric = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[2]);
    let year = Number(numeric[3]);
    if (year < 100) year += 2000;
    const dayFirst = validIso(year, b, a);
    const monthFirst = validIso(year, a, b);
    if (prefer === 'dmy') return dayFirst || monthFirst;
    return monthFirst || dayFirst;
  }

  // 1 ديسمبر 2026  |  1 Dec 2026  |  ديسمبر 1, 2026
  const lower = normalizeArabic(text).replace(/,/g, ' ');
  const words = lower.split(/\s+/).filter(Boolean);
  if (words.length >= 2 && words.length <= 4) {
    const monthWord = words.find(word => MONTHS_AR[word] !== undefined);
    const numbers = words.filter(word => /^\d+$/.test(word)).map(Number);
    if (monthWord && numbers.length >= 2) {
      const month = Number(MONTHS_AR[monthWord]);
      const yearRaw = numbers.find(value => value > 31);
      const dayRaw = numbers.find(value => value <= 31 && value !== yearRaw);
      const year = yearRaw === undefined ? null : yearRaw < 100 ? yearRaw + 2000 : yearRaw;
      if (year !== null && dayRaw !== undefined) return validIso(year, month, dayRaw);
    }
  }
  return null;
}

/** True when `date` (YYYY-MM-DD) is a real calendar date. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return !!match && validIso(Number(match[1]), Number(match[2]), Number(match[3])) === value;
}

/** Trim, collapse inner whitespace, cap length. Empty → null. */
export function cleanText(input: unknown, maxLength = 300): string | null {
  if (input === null || input === undefined) return null;
  const text = String(input).replace(/[\u200B-\u200F\u202A-\u202E]/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.slice(0, maxLength);
}

/** Normalize an invoice number for comparison (case, spaces, leading zeros). */
export function invoiceNumberKey(input: unknown): string {
  const text = cleanText(input, 60);
  if (!text) return '';
  return normalizeDigits(text)
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toUpperCase()
    .replace(/\d+/g, run => run.replace(/^0+(?=\d)/, ''));
}

const BARCODE_RE = /^[0-9]{6,14}$/;

/** A usable barcode: 6–14 digits after normalization, no letters. */
export function normalizeBarcode(input: unknown): string | null {
  const text = cleanText(input, 40);
  if (!text) return null;
  const digits = normalizeDigits(text).replace(/[\s-]/g, '');
  return BARCODE_RE.test(digits) ? digits : null;
}
