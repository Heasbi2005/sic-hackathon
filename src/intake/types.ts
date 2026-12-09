/**
 * Types for the Invoice & Document Intelligence intake pipeline.
 *
 * Everything in `src/intake/` is PURE: no network, no storage, no clock, no
 * locale lookups. Input is plain JSON (what a spreadsheet reader or a vision
 * model produced); output is a normalized candidate plus deterministic issues.
 * That is what lets the acceptance scenario be tested without a camera or a
 * vendor, and what stops an LLM from moving a number the validators disagree
 * with.
 *
 * Money is ALWAYS integer minor units (cents). Quantity is ALWAYS integer
 * pieces. A missing value is `null`, never `0` and never a guess.
 */

export type IntakeSourceKind = 'image' | 'pdf' | 'spreadsheet' | 'csv' | 'text';

export type IntakeStatus =
  | 'uploaded'
  | 'queued'
  | 'processing'
  | 'needs_review'
  | 'reviewed'
  | 'drafted'
  | 'posted'
  | 'rejected'
  | 'failed';

export type IssueSeverity = 'blocker' | 'warning';

/** Deterministic, machine-readable validation output. */
export interface ValidationIssue {
  /** Stable code; the Arabic message is derived from it, never stored twice. */
  code: IssueCode;
  severity: IssueSeverity;
  /** Arabic message, resolved from `messages.ts` for the given code. */
  message: string;
  /** Which part of the document: 'supplier' | 'invoiceNumber' | 'date' | 'line[3].quantity' … */
  field?: string;
  /** 1-based printed line number, when the issue belongs to a line. */
  lineIndex?: number;
  /** Extra machine-readable facts (both numbers of a mismatch, candidates…). */
  details?: Record<string, unknown>;
}

/**
 * How a printed line total was built, when the reader could state it.
 * Kept in its own union so the validator can branch without string matching.
 */
export type TotalBasis = 'net' | 'plus_tax' | 'less_discount' | 'less_discount_plus_tax';

export type IssueCode =
  | 'SOURCE_UNREADABLE'
  | 'LINE_TAX_UNRESOLVED'
  | 'LINE_TAX_RATE_INVALID'
  /**
   * The reader was reachable-but-failing, or timed out. NOT the document's fault, and
   * deliberately its own code: reporting it as `SOURCE_UNREADABLE` told the reviewer to
   * re-shoot a photo that was fine.
   */
  | 'PROVIDER_UNAVAILABLE'
  | 'NO_LINES'
  | 'MISSING_SUPPLIER'
  | 'SUPPLIER_AMBIGUOUS'
  | 'SUPPLIER_UNKNOWN'
  | 'MISSING_INVOICE_NUMBER'
  | 'MISSING_DATE'
  | 'DUPLICATE_DOCUMENT'
  | 'DUPLICATE_INVOICE_NUMBER'
  | 'MISSING_LINE_DESCRIPTION'
  | 'MISSING_LINE_QUANTITY'
  | 'MISSING_LINE_PRICE'
  | 'LINE_PRODUCT_UNMATCHED'
  | 'LINE_PRODUCT_AMBIGUOUS'
  | 'QUANTITY_NOT_INTEGRAL'
  | 'LINE_TOTAL_MISMATCH'
  | 'SUBTOTAL_MISMATCH'
  | 'TOTAL_MISMATCH'
  | 'EXPIRY_BEFORE_INVOICE'
  | 'NEGATIVE_AMOUNT'
  | 'NOT_CONFIGURED'
  | 'PAGE_UNREADABLE'
  | 'STATUS_TRANSITION_INVALID'
  | 'DRAFT_INCOMPLETE';

/** A page of recovered text; `box` is normalized 0..1 when the provider has it. */
export interface ExtractedPage {
  page: number;
  text?: string;
  box?: [number, number, number, number];
}

export type MatchMethod = 'barcode' | 'code' | 'name' | 'tokens' | 'none';

export interface MatchAlternative {
  id: string;
  name: string;
  score: number;
}

export interface MatchResult {
  id: string | null;
  method: MatchMethod;
  /** 0..100, deterministic integer. */
  score: number;
  alternatives: MatchAlternative[];
}

/** One line as recovered from the document, BEFORE catalog matching. */
export interface RawLine {
  description: string;
  barcode?: string | null;
  /** Quantity as printed, in the unit the document uses. */
  quantity?: string | number | null;
  /** 'cartons' when the printed quantity counts cartons, 'pieces' otherwise. */
  quantityMode?: 'cartons' | 'pieces' | null;
  piecesPerCarton?: string | number | null;
  unitPrice?: string | number | null;
  cartonPrice?: string | number | null;
  lineTotal?: string | number | null;
  discount?: string | number | null;
  /**
   * VAT as printed on the LINE, and whether it is a rate or an amount.
   *
   * `taxText` keeps the printed form («14%», «14.00») so the reviewer sees what the
   * paper said; `taxRatePercent` and `taxCents` are the two ways it can be read, and
   * at most one of them is set. A line where BOTH readings are possible carries
   * neither — the ambiguity is reported instead of resolved.
   */
  taxText?: string | null;
  taxRatePercent?: number | null;
  taxCents?: number | null;
  /**
   * How the printed line total was built, when the reader could determine it.
   * `null` means "not stated", which the validator treats as "do not accept any
   * total that does not equal quantity × unit price".
   */
  totalBasis?: 'net' | 'plus_tax' | 'less_discount' | 'less_discount_plus_tax' | null;
  /**
   * The line total as RECOMPUTED from the stated basis, printed form unchanged.
   *
   * Omitted when the reader could not state the basis, or when two bases produced the
   * same printed number. The validator compares this to `lineTotal` and treats a
   * difference as a finding, never as a correction.
   */
  expectedLineTotal?: string | number | null;
  expiryDate?: string | null;
  unit?: string | null;
  page?: number | null;
}

/** One line after normalization + catalog matching. */
export interface CandidateLine {
  /** 1-based printed line number. */
  index: number;
  description: string;
  barcode: string | null;
  quantityMode: 'cartons' | 'pieces';
  cartons: number | null;
  piecesPerCarton: number | null;
  /** Total pieces (integer). Derived from cartons × pack when quantityMode is cartons. */
  quantityPieces: number | null;
  /** Price per PIECE in cents (what the domain engine consumes). */
  unitPriceCents: number | null;
  cartonPriceCents: number | null;
  /** Line total as PRINTED, for comparison only. */
  printedLineTotalCents: number | null;
  /**
   * Discount as a MONEY amount, or null when the document printed a percentage.
   *
   * A percentage is NOT converted to money here. `unitPriceCents × quantityPieces`
   * is the gross, and a rate can be applied to it at validation time — but converting
   * it into a stored amount would mean the record contains a number the paper never
   * printed.
   */
  discountCents: number | null;
  /** Discount as a printed percentage, when the document stated one. */
  discountRatePercent: number | null;
  /** VAT as printed, and the at-most-one interpretation of it. */
  taxText: string | null;
  taxRatePercent: number | null;
  taxCents: number | null;
  /** Basis for the printed line total, when the reader could state it. */
  totalBasis: TotalBasis | null;
  /** Line total recomputed from `totalBasis`; null when no basis was stated. */
  expectedLineTotalCents: number | null;
  expiryDate: string | null;
  unit: string | null;
  productId: string | null;
  productName: string | null;
  match: MatchResult;
  sourcePage: number | null;
  rawText: string;
}

export interface CandidateTotals {
  subtotalCents: number | null;
  discountCents: number | null;
  /** VAT printed at document level, when the invoice states one. */
  taxCents: number | null;
  netTotalCents: number | null;
  totalPieces: number | null;
}

export interface Candidate {
  supplierName: string | null;
  supplierId: string | null;
  supplierMatch: MatchResult;
  invoiceNumber: string | null;
  date: string | null;
  currency: string | null;
  lines: CandidateLine[];
  printed: CandidateTotals;
  provider: string;
  confidence: number | null;
  status: 'extracted' | 'unreadable';
  notes: string | null;
}

/** What the extraction layer hands to the validator. */
export interface ExtractionResult {
  provider: string;
  confidence: number | null;
  pages: ExtractedPage[];
  fields: {
    supplierName?: string | null;
    /**
     * A bare letterhead line (the supplier name printed as a header, with no
     * "المورد:" label). Kept separate from `supplierName` because it is only a
     * GUESS: `buildCandidate` adopts it solely when it actually matches a
     * registered supplier, and otherwise ignores it and reports MISSING_SUPPLIER.
     */
    letterhead?: string | null;
    invoiceNumber?: string | null;
    date?: string | null;
    currency?: string | null;
    subtotal?: string | number | null;
    discountTotal?: string | number | null;
    taxTotal?: string | number | null;
    netTotal?: string | number | null;
    totalPieces?: string | number | null;
    notes?: string | null;
  };
  lines: RawLine[];
  warnings: string[];
}

/** A catalog snapshot the matcher works against (no I/O). */
export interface CatalogProduct {
  id: string;
  code?: string;
  barcode?: string;
  additionalBarcodes?: string[];
  name: string;
  brand?: string;
  category?: string;
  unit?: string;
  piecesPerCarton?: number;
  costPrice?: number;
  isArchived?: boolean;
}

export interface CatalogSupplier {
  id: string;
  name: string;
}

export interface Catalog {
  products: CatalogProduct[];
  suppliers: CatalogSupplier[];
}

/** Existing invoices, used only to detect a duplicate business document. */
export interface ExistingInvoice {
  id: string;
  invoiceNumber: string;
  supplierName: string;
  supplierId?: string;
  date?: string;
}

/** Context the validator needs that is NOT in the document. */
export interface ValidationContext {
  catalog: Catalog;
  existingInvoices?: ExistingInvoice[];
  /** SHA-256 of the uploaded bytes, and the hashes already seen in this tenant. */
  sourceHash?: string;
  knownSourceHashes?: string[];
  /** Hash + supplier/number of other intake documents in the same tenant. */
  otherDocuments?: Array<{
    id: string;
    status: IntakeStatus;
    sourceHash?: string;
    supplierName?: string | null;
    invoiceNumber?: string | null;
  }>;
}

/** The canonical draft: the ONLY thing the receipt step will accept. */
export interface DraftItem {
  productId: string;
  productName: string;
  productCode: string;
  barcode: string;
  unit: string;
  quantityMode: 'cartons' | 'pieces';
  cartons: number;
  pieces: number;
  piecesPerCarton: number;
  unitCost: number;
  originalUnitPrice: number;
  cartonPrice?: number;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  expiryDate?: string;
}

export interface DraftTotals {
  totalGross: number;
  totalItemsDiscount: number;
  invoiceDiscountAmount: number;
  totalDiscounts: number;
  netTotal: number;
  totalPieces: number;
}

export interface DraftComparison {
  /** Printed values, in cents. `null` when the document did not show them. */
  printedSubtotalCents: number | null;
  printedDiscountCents: number | null;
  printedNetTotalCents: number | null;
  /** Difference printed − computed, in cents (null when not printed). */
  subtotalDeltaCents: number | null;
  netTotalDeltaCents: number | null;
}

export interface CanonicalDraft {
  supplierName: string;
  supplierId?: string;
  invoiceNumber?: string;
  date: string;
  currency: string;
  items: DraftItem[];
  invoiceDiscountType: 'percentage' | 'fixed';
  invoiceDiscountValue: number;
  totals: DraftTotals;
  comparison: DraftComparison;
  /** Decision content hash (SHA-256 over canonical JSON). Filled by `sealDraft`. */
  draftHash?: string;
}

export interface ValidationResult {
  candidate: Candidate;
  issues: ValidationIssue[];
  blockers: ValidationIssue[];
  warnings: ValidationIssue[];
  draft: CanonicalDraft | null;
}

/** A reviewed correction, kept for the audit trail. */
export interface Correction {
  field: string;
  before: unknown;
  after: unknown;
  actor: string;
  at: string;
  lineIndex?: number;
}

/** The stored document row (collection `intakeDocuments`). */
export interface IntakeDocument {
  id: string;
  tenantId: string;
  status: IntakeStatus;
  source: {
    kind: IntakeSourceKind;
    fileName: string;
    mimeType: string;
    size: number;
    /** Storage key, tenant-prefixed and server-generated. */
    storagePath: string;
    fileId: string;
    /**
     * Extra pages appended after the first (a second photo of the same invoice).
     * The first page lives in the four fields above; this array is empty for a
     * single-page document.
     */
    pages?: Array<{ storagePath: string; fileName: string; mimeType: string; size: number; hash: string }>;
  };
  /** SHA-256 of the uploaded bytes — the duplicate-upload guard. */
  sourceHash: string;
  supplierHint?: { duplicateOf: string } | null;
  extraction: {
    provider: string;
    confidence: number | null;
    extractedAt: string;
    pages: ExtractedPage[];
    fields: Record<string, unknown>;
    warnings: string[];
    /**
     * How each page was read. Present on documents read since Phase 6; absent (not
     * empty) on older ones, so the review screen must treat `undefined` as "unknown
     * method" rather than "read as a receipt".
     */
    readReport?: Array<{
      page: number;
      tableReport: {
        roles: string[];
        unknownHeaders: string[];
        unplacedRows: string[];
        merges: number;
      } | null;
      skippedRows: string[];
      labelsWithNoValue: string[];
    }> | null;
  } | null;
  candidate: Candidate | null;
  review: { blockers: ValidationIssue[]; warnings: ValidationIssue[]; corrections: Correction[] };
  draft: CanonicalDraft | null;
  draftHash?: string | null;
  /** When a correction nulled an earlier draft (the draft is no longer current). */
  draftInvalidatedAt?: string | null;
  candidateHash?: string | null;
  receipt: { invoiceId: string; invoiceNumber: string; postedAt: string; postedBy: string } | null;
  receiptError?: { message: string; at: string; by: string };
  rejectReason?: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}
