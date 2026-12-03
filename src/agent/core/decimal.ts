/**
 * src/agent/core/decimal.ts — exact decimal arithmetic for agent money/stock.
 *
 * The blueprint bans `Number(...)`, `parseFloat`, `Math.round` anywhere under
 * `src/agent/`: quantities and prices travel as canonical decimal STRINGS
 * (`^-?(0|[1-9][0-9]*)(\.[0-9]+)?$`, matching SQL `agent_require_decimal`) and
 * every computation here is integer-based. No float ever touches an amount.
 *
 * The public API mirrors the SQL semantics one-for-one:
 *   `normalizeDecimalText`  ≡ `public.agent_normalize_decimal_text`
 *   `compareDecimal`        ≡ numeric comparison
 *   `addDecimal` / `scaleDecimal` / `absDecimal`
 */

/**
 * Canonical decimal-string grammar — the TOOL-PARAM contract
 * (≡ `private.agent_require_decimal`): no exponent, no `+`, no leading zeros
 * in the integer part, at least one fraction digit.
 */
export const CANONICAL_DECIMAL_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;

/**
 * Loose decimal grammar accepted by `public.agent_normalize_decimal_text`
 * (≡ the SQL regex): a leading `+`, leading zeros, and trailing-dot forms are
 * all normalisable. Used ONLY by the normaliser — tool params must still
 * match CANONICAL_DECIMAL_RE.
 */
export const NORMALIZABLE_DECIMAL_RE = /^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$/;

/** Returns true when `s` is a canonical decimal string. */
export function isCanonicalDecimal(s: unknown): s is string {
  return typeof s === 'string' && CANONICAL_DECIMAL_RE.test(s);
}

interface DecimalParts {
  neg: boolean;
  /** Absolute digit string (no sign, no point). */
  digits: string;
  /** Number of fraction digits (point position from the right). */
  scale: number;
}

/** Splits a canonical decimal string into sign/digits/scale. */
function split(s: string): DecimalParts {
  let neg = false;
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1);
  }
  const dot = s.indexOf('.');
  const intPart = dot === -1 ? s : s.slice(0, dot);
  const fracPart = dot === -1 ? '' : s.slice(dot + 1);
  return { neg, digits: intPart + fracPart, scale: fracPart.length };
}

/** Strips leading zeros; all-zero becomes '0' (≡ `private.agent_lstrip_zeros`). */
function lstripZeros(d: string): string {
  if (d === '') return '0';
  const stripped = d.replace(/^0+/, '');
  return stripped === '' ? '0' : stripped;
}

/**
 * Normalises a decimal text exactly like `public.agent_normalize_decimal_text`:
 * removes leading zeros, strips a redundant fraction, drops the sign of zero,
 * never emits exponent notation. Invalid input is returned unchanged (the SQL
 * function is `strict` + regex-guarded and also returns the input untouched).
 *
 *   normalizeDecimalText('007.500') → '7.5'
 *   normalizeDecimalText('-0.0')    → '0'
 *   normalizeDecimalText('1E+3')    → '1E+3'   (invalid per the grammar)
 */
export function normalizeDecimalText(input: string): string {
  if (input === '') return '0';
  if (!NORMALIZABLE_DECIMAL_RE.test(input)) return input;

  let s = input;
  let neg = false;
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1);
  }

  // Split off the exponent (SQL: position('e' in lower(s))).
  const eIdx = s.toLowerCase().indexOf('e');
  let mant = s;
  let expVal = 0;
  if (eIdx > 0) {
    mant = s.slice(0, eIdx);
    expVal = parseInt(s.slice(eIdx + 1), 10);
    if (!Number.isFinite(expVal)) return input; // overflow guard
  }

  // Split mantissa into integer/fraction digits.
  let frac = '';
  const dot = mant.indexOf('.');
  let intPart = mant;
  if (dot > 0) {
    frac = mant.slice(dot + 1);
    intPart = mant.slice(0, dot);
  } else if (dot === 0) {
    frac = mant.slice(1);
    intPart = '';
  }
  let digits = intPart + frac;
  // The decimal point sits `pointFromRight` digits from the right end.
  let pointFromRight = frac.length - expVal;
  if (pointFromRight < 0) {
    digits += '0'.repeat(-pointFromRight);
    pointFromRight = 0;
  } else if (pointFromRight > digits.length) {
    digits = '0'.repeat(pointFromRight - digits.length) + digits;
    pointFromRight = digits.length;
  }

  let intOut =
    pointFromRight === 0 ? digits : digits.slice(0, digits.length - pointFromRight);
  let fracOut = pointFromRight === 0 ? '' : digits.slice(digits.length - pointFromRight);
  intOut = lstripZeros(intOut);
  fracOut = /^0*$/.test(fracOut) ? '' : fracOut.replace(/0+$/, '');
  if (intOut === '0' && fracOut === '') return '0';
  return `${neg ? '-' : ''}${intOut}${fracOut === '' ? '' : `.${fracOut}`}`;
}

/**
 * Three-way comparison of two decimal strings (≡ numeric `cmp`).
 * Returns -1, 0 or 1. `0` and `-0` and differing scales compare equal.
 * Accepts any normalisable decimal (exponents included) — values are
 * normalised first, then compared as sign + scale-aligned magnitude.
 */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const pa = split(normalizeDecimalText(a));
  const pb = split(normalizeDecimalText(b));
  if (pa.neg !== pb.neg) {
    // Different signs: the negative one is smaller (unless both are zero,
    // which normalizeDecimalText already collapsed to '0').
    return pa.neg ? -1 : 1;
  }
  const sign = pa.neg ? -1 : 1;
  const maxScale = Math.max(pa.scale, pb.scale);
  const va = alignScale(pa.digits, pa.scale, maxScale);
  const vb = alignScale(pb.digits, pb.scale, maxScale);
  const cmp = compareMagnitude(va, vb);
  return (cmp * sign) as -1 | 0 | 1;
}

/** Pads a digit string with trailing zeros to reach `targetScale`. */
function alignScale(digits: string, scale: number, targetScale: number): string {
  const pad = targetScale - scale;
  return digits + '0'.repeat(pad);
}

/**
 * Exact addition of two canonical decimal strings. Result is a canonical
 * decimal string (trailing zeros stripped, `-0` → `0`).
 *
 *   addDecimal('105.000', '22.00') → '127'
 *   addDecimal('-3.5', '3.5')      → '0'
 */
export function addDecimal(a: string, b: string): string {
  const pa = split(normalizeDecimalText(a));
  const pb = split(normalizeDecimalText(b));
  const scale = Math.max(pa.scale, pb.scale);
  const da = alignScale(pa.digits, pa.scale, scale);
  const db = alignScale(pb.digits, pb.scale, scale);
  // Both values are non-negative digit strings at this point only when signs
  // agree; handle mixed signs with subtraction of magnitudes.
  if (pa.neg === pb.neg) {
    const sum = addDigitStrings(da, db);
    return renderDecimal(pa.neg, sum, scale);
  }
  const cmp = compareMagnitude(da, db);
  if (cmp === 0) return '0';
  if (cmp > 0) return renderDecimal(pa.neg, subDigitStrings(da, db), scale);
  return renderDecimal(pb.neg, subDigitStrings(db, da), scale);
}

/** Exact negation: `-x` → `x`, `x` → `-x`, `0` → `0`. */
export function negDecimal(a: string): string {
  const n = normalizeDecimalText(a);
  if (n === '0') return '0';
  return n.startsWith('-') ? n.slice(1) : `-${n}`;
}

/** Exact absolute value. */
export function absDecimal(a: string): string {
  const n = normalizeDecimalText(a);
  return n.startsWith('-') ? n.slice(1) : n;
}

/**
 * Multiplies a canonical decimal string by a small non-negative integer
 * multiplier (used for tier classification: qty × unit cost). Exact.
 */
export function scaleDecimalInt(a: string, mult: number): string {
  if (!Number.isInteger(mult) || mult < 0) {
    throw new Error(`scaleDecimalInt: mult must be a non-negative integer, got ${mult}`);
  }
  const n = normalizeDecimalText(a);
  const { neg, digits, scale } = split(n);
  if (digits === '0' || mult === 0) return '0';
  const prod = mulDigitString(digits, String(mult));
  const out = renderDecimal(neg, prod, scale);
  return out;
}

/** Renders sign + digits + point at `scale`, normalised. */
function renderDecimal(neg: boolean, digits: string, scale: number): string {
  const stripped = lstripZeros(digits);
  const intOut = scale === 0 ? stripped : lstripZeros(stripped.slice(0, stripped.length - scale));
  let fracOut = scale === 0 ? '' : stripped.slice(stripped.length - scale);
  fracOut = /^0*$/.test(fracOut) ? '' : fracOut.replace(/0+$/, '');
  if (intOut === '0' && fracOut === '') return '0';
  return `${neg ? '-' : ''}${intOut}${fracOut === '' ? '' : `.${fracOut}`}`;
}

/** Magnitude comparison of two equal-length-or-not digit strings (no sign). */
function compareMagnitude(a: string, b: string): -1 | 0 | 1 {
  const la = a.length;
  const lb = b.length;
  if (la !== lb) return la > lb ? 1 : -1;
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

/** Schoolbook addition on digit strings. */
function addDigitStrings(a: string, b: string): string {
  let i = a.length - 1;
  let j = b.length - 1;
  let carry = 0;
  let out = '';
  while (i >= 0 || j >= 0 || carry > 0) {
    const sum = (i >= 0 ? a.charCodeAt(i) - 48 : 0) + (j >= 0 ? b.charCodeAt(j) - 48 : 0) + carry;
    out = String(sum % 10) + out;
    carry = sum >= 10 ? 1 : 0;
    i--;
    j--;
  }
  return out;
}

/** Schoolbook subtraction; requires |a| ≥ |b|. */
function subDigitStrings(a: string, b: string): string {
  let i = a.length - 1;
  let j = b.length - 1;
  let borrow = 0;
  let out = '';
  while (i >= 0) {
    let d = a.charCodeAt(i) - 48 - borrow - (j >= 0 ? b.charCodeAt(j) - 48 : 0);
    if (d < 0) {
      d += 10;
      borrow = 1;
    } else {
      borrow = 0;
    }
    out = String(d) + out;
    i--;
    j--;
  }
  return lstripZeros(out);
}

/** Schoolbook multiplication on digit strings. */
function mulDigitString(a: string, b: string): string {
  const res = new Array<number>(a.length + b.length).fill(0);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const mul = (a.charCodeAt(i) - 48) * (b.charCodeAt(j) - 48);
      const p1 = i + j;
      const p2 = i + j + 1;
      const sum = mul + res[p2];
      res[p2] = sum % 10;
      res[p1] += Math.floor(sum / 10);
    }
  }
  let s = res.join('');
  s = s.replace(/^0+/, '');
  return s === '' ? '0' : s;
}