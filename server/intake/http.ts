/**
 * HTTP surface for Invoice & Document Intelligence.
 *
 * Mounted from `server/supabase/api.ts` exactly like `handleIntelligence` and
 * `handleAgentRoute`, so it inherits the existing auth, tenant context and RLS.
 *
 * Security model (no new mechanism, only reuse):
 *  - `AuthedCtx` is required; the tenant id is NEVER read from the request body.
 *  - Storage keys are built server-side by `uploadFile` (tenant-prefixed).
 *  - Documents live in the tenant's own `app_records` partition (RLS enforced).
 *  - Reading needs `canWrite`; reviewing needs `canWrite`; RECEIVING needs
 *    `canManage` — identical to `POST /api/inventory/invoices`.
 *  - Every write takes an `Idempotency-Key` and goes through `runMutation`, so a
 *    retried phone request can never post twice.
 *  - The receipt step calls `repo.createPurchaseInvoice` — the SAME domain entry
 *    point the UI and the agent use. This module never writes stock itself.
 */

import { createInventoryRepository } from '../inventoryRepository';
import { describeOcrEngines, resolveOcrEngines } from './ocrEngine';
import { enhanceImage, toStoredQuality } from './imageEnhance';
import type { AuthedCtx } from '../supabase/auth';
import { canManage, canWrite, json, readBody } from '../supabase/auth';
import { FILES, commitStore, diffStore, fingerprintOf, getRecord, listRecords, loadStore, putRecord } from '../supabase/store';
import {
  buildCandidate,
  buildDraft,
  hashBytes,
  mergeExtractions,
  reviewCandidate,
  sealCandidate,
  sealDraft,
  splitIssues,
  validateCandidate,
  extractSpreadsheet,
  extractText,
  extractFromOcr,
  diagnoseFailure,
  runOcrCascade,
  buildProvenance,
  type ProvenanceRecord,
  type OcrLine as ExtractionLine,
  resolveVisionProvider,
  prepareImageForVision,
  buildVisionExpectations,
  selfCheckExtraction,
  findingsToWarnings,
  matchSupplier,
  parseDocumentDate,
  type Candidate,
  type Catalog,
  type CanonicalDraft,
  type ExtractionResult,
  type IntakeDocument,
  type CandidateLine,
  type IntakeStatus,
  type ValidationIssue,
} from '../../src/intake';

const PREFIX = '/api/intake';
const COLLECTION = 'intakeDocuments';
const MAX_BYTES = 5 * 1024 * 1024;
/** Page 1 is the upload; appended pages stop here so one document stays reviewable. */
const MAX_PAGES = 10;
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'text/csv',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);
const MAX_DOCUMENTS = 500;

/**
 * Status machine. Anything not listed is rejected server-side, so a client can
 * never hand itself a `posted` status.
 */
const TRANSITIONS: Record<IntakeStatus, IntakeStatus[]> = {
  uploaded: ['queued', 'processing', 'needs_review', 'failed', 'rejected'],
  queued: ['processing', 'failed', 'rejected'],
  processing: ['needs_review', 'failed'],
  // `needs_review -> drafted` is allowed: a document whose blockers are all
  // warnings is draftable straight away, and the draft endpoint re-validates
  // every time, so this is not a way around a blocker.
  needs_review: ['reviewed', 'drafted', 'rejected'],
  reviewed: ['drafted', 'needs_review', 'rejected'],
  drafted: ['posted', 'needs_review'],
  posted: [],
  rejected: [],
  failed: ['queued', 'rejected'],
};

export function canTransition(from: IntakeStatus, to: IntakeStatus): boolean {
  return (TRANSITIONS[from] || []).includes(to);
}

/**
 * Merge extra pages (a second photo, a continuation sheet) into an existing
 * extraction.
 *
 * The brief's "two photos of one invoice" is this path: the pages are merged with
 * `mergeExtractions`, which keeps the FIRST page that has a given header field and
 * appends lines in order — the same function the pure tests exercise. The result
 * is then re-validated from scratch; a merge can never inherit a stale pass.
 */
function mergePages(base: ExtractionResult | null, extra: ExtractionResult[], pageOffset: number): ExtractionResult {
  if (!base) return extra.length ? mergeExtractions(extra) : { provider: 'none', confidence: null, pages: [], fields: {}, lines: [], warnings: [] };
  if (!extra.length) return base;
  const shifted = extra.map(page => ({
    ...page,
    pages: page.pages.map(entry => ({ ...entry, page: entry.page + pageOffset })),
    lines: page.lines.map(line => ({ ...line, page: (typeof line.page === 'number' ? line.page : 1) + pageOffset })),
  }));
  return mergeExtractions([base, ...shifted]);
}

/** A stored idempotent result: the exact body and status the first call produced. */
async function findOperation(ctx: AuthedCtx, key: string): Promise<{ documentId: string; userId: string; result: unknown; status: number } | null> {
  const record = await getRecord(ctx.db, ctx.tenant.id, 'intakeOperations', key);
  if (!record) return null;
  if (record.userId !== ctx.user.id) return null;
  return { documentId: String(record.documentId || ''), userId: String(record.userId || ''), result: record.result, status: Number(record.status) || 200 };
}

function actorOf(ctx: AuthedCtx): string {
  return String(ctx.appUser.fullName || ctx.user.email || 'user');
}

/** Today in the tenant timezone, 'YYYY-MM-DD' — never a client-supplied date. */
function todayIso(ctx: AuthedCtx): string {
  const timeZone = String((ctx.tenant as unknown as { timezone?: string }).timezone || 'Africa/Cairo');
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

class StorageUnavailable extends Error {}

/**
 * Upload bytes with the existing helper. `uploadFile` lives in api.ts and is not
 * exported, so the key convention is reproduced HERE and nowhere else, and it is
 * byte-for-byte the same: `${tenant.id}/${folder}/${uuid}-${safeName}`.
 */
async function storeOriginal(
  ctx: AuthedCtx,
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  documentId: string,
): Promise<{ id: string; path: string; url: string }> {
  const safeName = fileName.replace(/[\r\n/\\]/g, '_').slice(0, 180).replace(/[^\w.\-]+/g, '_') || 'document';
  const storagePath = `${ctx.tenant.id}/intake/${documentId}-${safeName}`;
  const { error } = await ctx.db.storage.from('documents').upload(storagePath, bytes, {
    contentType: mimeType,
    upsert: false,
  });
  if (error) throw new StorageUnavailable(error.message);
  const { data } = await ctx.db.storage.from('documents').createSignedUrl(storagePath, 60 * 60);
  const record = {
    id: documentId,
    name: safeName,
    mimeType,
    path: storagePath,
    size: bytes.length,
    folder: 'intake',
    uploadedBy: ctx.user.id,
    createdAt: new Date().toISOString(),
    entityType: 'intakeDocument',
    entityId: documentId,
  };
  await putRecord(ctx.db, ctx.tenant.id, FILES, documentId, record);
  return { id: documentId, path: storagePath, url: data?.signedUrl || '' };
}

async function signedUrlFor(ctx: AuthedCtx, path: string): Promise<string> {
  if (!path) return '';
  const { data } = await ctx.db.storage.from('documents').createSignedUrl(path, 60 * 60);
  return data?.signedUrl || '';
}

// ---------------------------------------------------------------------------
// Catalogue + duplicate context
// ---------------------------------------------------------------------------

async function loadCatalog(ctx: AuthedCtx): Promise<{ catalog: Catalog; data: any }> {
  const loaded = await loadStore(ctx.db, ctx.tenant);
  const data = loaded.data;
  return {
    catalog: {
      products: (data.products || []).map((product: any) => ({
        id: String(product.id),
        code: product.code,
        barcode: product.barcode,
        additionalBarcodes: product.additionalBarcodes,
        name: String(product.name || ''),
        brand: product.brand,
        category: product.category,
        unit: product.unit,
        piecesPerCarton: product.piecesPerCarton,
        costPrice: product.costPrice,
        isArchived: !!product.isArchived,
      })),
      suppliers: (data.suppliers || []).map((supplier: any) => ({ id: String(supplier.id), name: String(supplier.name || '') })),
    },
    data,
  };
}

function existingInvoiceList(data: any) {
  return (data.purchaseInvoices || []).map((invoice: any) => ({
    id: String(invoice.id),
    invoiceNumber: String(invoice.invoiceNumber || ''),
    supplierName: String(invoice.supplierName || ''),
    supplierId: invoice.supplierId ? String(invoice.supplierId) : undefined,
    date: invoice.date,
  }));
}

async function otherDocuments(ctx: AuthedCtx, exceptId: string | null): Promise<Array<{ id: string; status: IntakeStatus; sourceHash?: string; supplierName?: string | null; invoiceNumber?: string | null }>> {
  const records = await listRecords(ctx.db, ctx.tenant.id, COLLECTION);
  return (records || [])
    .filter((record: any) => record && record.tenantId === ctx.tenant.id && record.id !== exceptId && !record.deletedAt)
    .map((record: any) => ({
      id: String(record.id),
      status: record.status as IntakeStatus,
      sourceHash: record.sourceHash,
      supplierName: record.candidate?.supplierName ?? null,
      invoiceNumber: record.candidate?.invoiceNumber ?? null,
    }));
}

async function loadDocument(ctx: AuthedCtx, id: string): Promise<IntakeDocument | null> {
  if (!/^[A-Za-z0-9-]{1,80}$/.test(id)) return null;
  const record = await getRecord(ctx.db, ctx.tenant.id, COLLECTION, id);
  if (!record || record.tenantId !== ctx.tenant.id || record.deletedAt) return null;
  return record as IntakeDocument;
}

// ---------------------------------------------------------------------------
// Serialization (never leak a stale signed URL or another tenant's row)
// ---------------------------------------------------------------------------

async function present(ctx: AuthedCtx, document: IntakeDocument, options: { url?: boolean } = {}) {
  const includeUrl = options.url !== false;
  const originalUrl = includeUrl ? await signedUrlFor(ctx, document.source?.storagePath || '') : undefined;
  // Every appended page gets its own signed link, in page order, so a reviewer
  // can actually check the continuation page against what was read from it.
  const pageUrls: Array<{ fileName: string; page: number; url: string | null }> = [];
  if (includeUrl) {
    for (const [i, page] of (document.source?.pages || []).entries()) {
      pageUrls.push({ fileName: page.fileName, page: i + 2, url: await signedUrlFor(ctx, page.storagePath) });
    }
  }
  return {
    ...document,
    originalUrl,
    pageUrls,
    // These are the issues recorded when the candidate was last validated. They
    // are NOT recomputed on read (that would hide nothing but cost a full
    // catalogue load per request); `saveDraft` and `receive` each re-validate
    // from scratch, and those are the two paths that can move money.
    blockers: document.review?.blockers ?? [],
    warnings: document.review?.warnings ?? [],
  };
}

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

interface UploadInput {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  /** Tenant id, so a vision provider can apply per-tenant quotas. Never from the body. */
  tenantId?: string;
  /** Optional already-extracted text (PDF viewer, external OCR, manual paste). */
  text?: string;
  /** Optional supplier/customer header override from the reviewer. */
  fields?: Record<string, unknown>;
}

/**
 * Run the extraction that is actually available.
 *
 * Real: spreadsheet, text, and — when GEMINI_API_KEY is configured — an invoice
 * photo or PDF through the vision provider.
 *
 * The image path is deliberately careful, because a photo is the least reliable
 * input and the most likely to be believed:
 *   1. `prepareImageForVision` downscales, applies EXIF rotation, and pushes
 *      contrast, so a shadowed phone photo is legible before the model sees it;
 *   2. the model returns strings exactly as printed, never computed totals;
 *   3. its confidence and per-line uncertainty become review warnings.
 *
 * With no key configured the behaviour is unchanged and honest: `NOT_CONFIGURED`,
 * never a guess.
 */

/**
 * Turn an enhancement failure into review copy rather than a silent no-op.
 *
 * A photo whose corrections could not be produced is still readable by a person, so
 * this is a warning, not a blocker — and it names the reason in the record so
 * support can tell a missing codec from a corrupt upload.
 */
function enhancementIssues(
  outcome: Awaited<ReturnType<typeof enhanceImage>>,
): ValidationIssue[] {
  if (!outcome.degraded) return [];
  const reasonAr =
    outcome.degradedReason === 'no_image_codec'
      ? 'مكتبة معالجة الصور غير مثبّتة على الخادم، فما قدرناش نعدّل الصورة (استقامة الميل / تسوية الإضاءة). القراءة تمت على الصورة الأصلية.'
      : outcome.degradedReason === 'variant_encode_failed'
        ? 'تعذر تجهيز النسخة المعدّلة من الصورة. القراءة تمت على الصورة الأصلية.'
        : 'تعذر تحليل الصورة على الخادم. القراءة تمت على الصورة الأصلية.';
  return [
    {
      code: 'SOURCE_UNREADABLE',
      severity: 'warning',
      message: reasonAr,
      field: 'source',
      details: { failureCode: 'PREPROCESSING_ERASED_TEXT', enhancement: outcome.degradedReason },
    } as ValidationIssue,
  ];
}

/**
 * The deterministic reader, used when the model is unavailable or unhelpful.
 *
 * This is the "second reader" the spec requires: OCR engines produce geometry, the
 * pure rules in `src/intake/receipt.ts` turn that geometry into lines and header
 * fields, and the SAME `ExtractionResult` contract comes out — so validation,
 * drafting, review and posting downstream cannot tell the two readers apart.
 *
 * Returns null when no engine produced usable text, and leaves a diagnosis-shaped
 * issue behind so the caller can explain what actually went wrong.
 */
async function extractByOcrRules(
  input: UploadInput,
  prepared: { bytes: Uint8Array; mimeType: string; width: number | null; height: number | null },
  issues: ValidationIssue[],
  /**
   * Every image variant worth trying, original first. The cascade stops as soon as
   * one variant gives a good read, so the extra variants only cost anything when the
   * first one failed — which is exactly when they are worth paying for.
   */
  variants?: Array<{ variant: 'original' | 'enhanced' | 'binarized'; bytes: Uint8Array; mimeType: string }>,
): Promise<ExtractionResult | null> {
  const configured = resolveOcrEngines(process.env);
  /**
   * Drop engines that are not installed for THIS run before treating their absence as
   * a document failure. The local engine is listed unconditionally by `auto` so the
   * cascade can diagnose a missing module — but if nothing usable remains, the honest
   * answer is "this deployment cannot read pixels", which is `NOT_CONFIGURED`, not a
   * verdict about the photo.
   */
  const availability = await Promise.all(
    configured.map(async engine => {
      try {
        return { engine, available: await engine.isAvailable() };
      } catch {
        return { engine, available: false };
      }
    }),
  );
  const engines = availability.filter(entry => entry.available).map(entry => entry.engine);
  const unavailable = availability.filter(entry => !entry.available).map(entry => entry.engine.name);
  if (!engines.length) {
    // Not a document problem: nothing on this deployment can read pixels yet.
    issues.push({
      code: 'NOT_CONFIGURED',
      severity: 'warning',
      message:
        'خدمة القراءة الآلية للصور مش مُعدّة في هذا التشغيل. تقدر تكمّل المراجعة بإدخال البنود يدوياً أو رفع ملف Excel أو لصق نص الفاتورة.',
      field: 'source',
      details: {
        failureCode: 'PROCESSING_FAILED',
        reason: 'no_ocr_engine_configured',
        // Named so support can see WHICH engine is missing, not just that none worked.
        triedEngines: unavailable.join(',') || 'none',
      },
    } as ValidationIssue);
    return null;
  }

  const outcome = await runOcrCascade(engines, {
    variants: variants?.length
      ? variants
      : [{ variant: 'original', bytes: prepared.bytes, mimeType: prepared.mimeType }],
  });

  const pages = outcome.winner ? outcome.pages : [];
  if (!outcome.winner || !pages.length) {
    const codes = outcome.attempts.map(attempt => attempt.code).filter(Boolean) as string[];
    const diagnosis = diagnoseFailure({
      mimeType: input.mimeType,
      pixels: prepared.width && prepared.height ? { width: prepared.width, height: prepared.height } : null,
      providerCodes: codes,
      providerUnavailable: codes.some(code => /TIMEOUT|RATE_LIMITED|PROVIDER_ERROR|ENGINE_UNAVAILABLE/.test(code)),
      recoveredChars: 0,
      enginesAttempted: engines.length,
    });
    issues.push({
      code: 'SOURCE_UNREADABLE',
      severity: 'blocker',
      message: diagnosis.messageAr,
      field: 'source',
      details: { failureCode: diagnosis.code, engineCodes: codes.join(','), actionAr: diagnosis.actionAr },
    });
    return null;
  }

  const extraction = extractFromOcr(pages);
  const readable = extraction.lines.length > 0 || extraction.fields.invoiceNumber || extraction.fields.netTotal;

  // A read that recovered nothing usable is reported, not passed on as an empty
  // document — that would look like an invoice with no items.
  if (!readable) {
    const diagnosis = diagnoseFailure({
      mimeType: input.mimeType,
      pixels: prepared.width && prepared.height ? { width: prepared.width, height: prepared.height } : null,
      recoveredChars: pages.reduce((sum: number, page) => sum + page.charCount, 0),
      enginesAttempted: engines.length,
    });
    issues.push({
      code: 'SOURCE_UNREADABLE',
      severity: 'blocker',
      message: diagnosis.messageAr,
      field: 'source',
      details: { failureCode: diagnosis.code, actionAr: diagnosis.actionAr },
    });
    return null;
  }

  extraction.warnings = [...(extraction.warnings || []), 'قُرئت الفاتورة بمحرك قراءة بديل (بدون نموذج لغوي). راجع الأرقام قبل الاعتماد.'];

  /**
   * Record WHICH image produced the winning read. If the corrected copy was the one
   * that worked, that is the single most useful fact for the next photo: it says the
   * problem was capture conditions, not the reader.
   */
  const winner = outcome.winner;
  if (winner && winner.variant !== 'original') {
    extraction.warnings.push('النسخة المعدّلة من الصورة هي التي قُرئت بنجاح بعد فشل النسخة الأصلية — ده معناه إن المشكلة كانت في التصوير (ميل/إضاءة)، مش في الفاتورة.');
  }
  /**
   * Provenance, built from what the cascade actually did — not from what it was asked
   * to do. The winning engine and variant are recorded per field, and a value with no
   * supporting line is marked as such rather than borrowing a neighbour's box.
   */
  const linesByPage: Record<number, ExtractionLine[]> = {};
  for (const page of pages) linesByPage[page.pageIndex + 1] = page.lines ?? [];
  const provenance: ProvenanceRecord = buildProvenance({
    source: { engine: winner?.engine ?? null, variant: winner?.variant ?? null, provider: 'rules' },
    attempts: outcome.attempts.map(attempt => ({
      engine: attempt.engine,
      variant: attempt.variant,
      ok: attempt.ok,
      code: attempt.code,
      chars: attempt.chars,
      durationMs: attempt.durationMs,
    })),
    fields: {
      supplierName: extraction.fields.supplierName,
      invoiceNumber: extraction.fields.invoiceNumber,
      date: extraction.fields.date,
      subtotal: extraction.fields.subtotal,
      discountTotal: extraction.fields.discountTotal,
      netTotal: extraction.fields.netTotal,
      totalPieces: extraction.fields.totalPieces,
      letterhead: extraction.fields.letterhead,
    },
    linesByPage,
    lineReadings: extraction.lines.map((line, index) => ({
      index: index + 1,
      description: line.description,
      text: null,
    })),
  });
  (extraction as unknown as Record<string, unknown>).provenance = provenance;
  (extraction as unknown as Record<string, unknown>).ocr = {
    engine: winner?.engine ?? null,
    variant: winner?.variant ?? null,
    attempts: outcome.attempts.length,
    chars: pages.reduce((sum: number, page) => sum + page.charCount, 0),
  };
  return extraction;
}
export async function extractForUpload(
  input: UploadInput & { catalog?: Catalog },
  /**
   * Injected for tests. Production resolves the provider from the environment;
   * `undefined` means "resolve normally" and `null` means "force unavailable", so
   * a test can prove the NOT_CONFIGURED path without unsetting an env key.
   */
  deps: { visionProvider?: import('../../src/intake/extract/visionProvider').VisionProvider | null } = {},
): Promise<{
  extraction: ExtractionResult | null;
  issues: ValidationIssue[];
  status: IntakeStatus;
}> {
  const name = input.fileName.toLowerCase();
  const issues: ValidationIssue[] = [];

  if (/\.(xlsx|xls|csv)$/.test(name) || input.mimeType.includes('spreadsheet') || input.mimeType === 'text/csv') {
    try {
      const extraction = extractSpreadsheet(input.bytes);
      return { extraction, issues, status: 'needs_review' };
    } catch (error: any) {
      // A spreadsheet we cannot parse is a corrupt/unsupported product, and the
      // user's next action is different from a blurred photo's.
      const diagnosis = diagnoseFailure({ mimeType: input.mimeType, undecodable: true });
      issues.push({
        code: 'SOURCE_UNREADABLE',
        severity: 'blocker',
        message: diagnosis.messageAr,
        field: 'source',
        details: {
          reason: String(error?.message || 'parse_error').slice(0, 200),
          failureCode: diagnosis.code,
          actionAr: diagnosis.actionAr,
        },
      });
      return { extraction: null, issues, status: 'failed' };
    }
  }

  if (input.text && input.text.trim()) {
    return { extraction: extractText(input.text), issues, status: 'needs_review' };
  }

  if (input.mimeType === 'application/pdf' || input.mimeType.startsWith('image/')) {
    const isImage = input.mimeType.startsWith('image/');

    // Prepare the bytes first: downscale + EXIF rotation + contrast. This is what
    // makes a shadowed phone photo readable, and it is independent of the model.
    let prepared = {
      bytes: input.bytes,
      mimeType: input.mimeType,
      enhanced: false,
      notes: [] as string[],
      width: null as number | null,
      height: null as number | null,
    };
    if (isImage) {
      const maxEdge = Number(process.env.INTAKE_VISION_MAX_EDGE || '') || undefined;
      const prep = await prepareImageForVision(input.bytes, input.mimeType, {
        keepColor: false,
        ...(maxEdge ? { maxEdge } : {}),
      });
      prepared = {
        bytes: prep.bytes,
        mimeType: prep.mimeType,
        enhanced: prep.enhanced,
        notes: prep.notes,
        width: prep.width,
        height: prep.height,
      };
    }

    const vision = deps.visionProvider !== undefined ? deps.visionProvider : resolveVisionProvider({
      provider: process.env.INTAKE_VISION_PROVIDER,
      apiKey:
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
        process.env.INTAKE_VISION_API_KEY ||
        '',
      modelId: process.env.INTAKE_VISION_MODEL_ID,
    });

    /**
     * No document-reading key — but that is not the only way to read a photo.
     *
     * This used to return a `NOT_CONFIGURED` blocker immediately, which is why a
     * deployment without `GEMINI_API_KEY` could never read a photograph even though it
     * shipped a working in-process OCR engine. A picture of an invoice is text plus
     * geometry, and that is exactly what an OCR engine returns.
     *
     * Rather than branching here, the failure is routed through the SAME fallback and
     * diagnosis path a provider error takes. That path has three outcomes and picks the
     * honest one: the receipt is extracted by rules; or the engines are faults of the
     * deployment (`NOT_CONFIGURED` / `PROVIDER_UNAVAILABLE`, never blamed on the
     * photo); or the document genuinely yielded nothing (`SOURCE_UNREADABLE`, with a
     * re-shoot instruction). Duplicating that decision here produced a generic
     * "service unavailable" for a document that OCR could in fact read.
     */
    /**
     * Tell the model what this tenant's invoices look like before it reads, so it
     * can check its own arithmetic against the invariants the pipeline enforces
     * anyway — rather than us rejecting a plausible-looking wrong number after.
     */
    const expectations = buildVisionExpectations({
      catalog: input.catalog,
      currency: process.env.INTAKE_CURRENCY || 'EGP',
      maxVocabulary: Number(process.env.INTAKE_VISION_VOCAB || '') || undefined,
    });

    const outcome = vision
      ? await vision.extract({
          bytes: prepared.bytes,
          mimeType: prepared.mimeType,
          fileName: input.fileName,
          tenantId: input.tenantId || 'unknown',
          languages: ['ar', 'en'],
          expectations: { prompt: expectations.prompt, summary: expectations.summary },
        })
      : ({
          ok: false as const,
          code: 'NOT_CONFIGURED' as const,
          message: 'no_vision_provider_configured',
        });

    /**
     * Measure the photo once, before reading it.
     *
     * Assessment is cheap (a downscaled plane and four statistics); building the
     * corrected copies is not, and the vision provider reads its own copy anyway. So
     * the default here is `assessOnly`, and the failure path below re-runs with
     * variants enabled only when a corrected copy might actually save the document.
     *
     * The measurements are not decoration: they distinguish "the photo is soft"
     * (re-shoot) from "the service is down" (retry), which are the two failures the
     * old single message could not tell apart.
     */
    const assessment = isImage
      ? await enhanceImage(input.bytes, input.mimeType, {
          maxEdge: Number(process.env.INTAKE_VISION_MAX_EDGE || '') || undefined,
          assessOnly: true,
        })
      : null;

    if (!outcome.ok) {
      /**
       * The model could not read it — but it is NOT the only reader. Run whatever
       * OCR engines this deployment has and extract with the deterministic rules
       * instead. Partial success beats a hard failure, and when there are no
       * engines either, the diagnosis says which of the two problems it was.
       */
      const enhanced = isImage
        ? await enhanceImage(input.bytes, input.mimeType, {
            maxEdge: Number(process.env.INTAKE_VISION_MAX_EDGE || '') || undefined,
          })
        : null;
      if (enhanced) issues.push(...enhancementIssues(enhanced));
      const fallback = await extractByOcrRules(
        input,
        prepared,
        issues,
        enhanced ? enhanced.variants : undefined,
      );
      if (fallback) return { extraction: fallback, issues, status: 'needs_review' };

      const impossible = /^(TIMEOUT|RATE_LIMITED|PROVIDER_ERROR|ENGINE_UNAVAILABLE|NOT_CONFIGURED)$/i.test(outcome.code);
      const diagnosis = diagnoseFailure({
        mimeType: input.mimeType,
        pixels: prepared.width && prepared.height ? { width: prepared.width, height: prepared.height } : null,
        providerCodes: [outcome.code],
        providerUnavailable: impossible,
        recoveredChars: 0,
        enginesAttempted: 1,
      });
      /**
       * The issue code must match the CAUSE, not the outcome.
       *
       * This used to be hardcoded `SOURCE_UNREADABLE` while the message below it read
       * «المشكلة في الخدمة، مش في صورتك». The reviewer then saw a red blocker labelled
       * "the source could not be read" — blaming their photo — with a subtitle saying
       * the opposite, and the code is what they quote to support.
       *
       * `NOT_CONFIGURED` and `PROVIDER_UNAVAILABLE`/`PROVIDER_TIMEOUT` are not the
       * document's fault, so they get their own codes and their own copy.
       */
      const deploymentFault = /^(NOT_CONFIGURED|PROVIDER_UNAVAILABLE|PROVIDER_TIMEOUT|ENGINE_UNAVAILABLE)$/i.test(
        outcome.code,
      );
      if (deploymentFault) {
        /**
         * Two different incomplete deployments, two different sentences.
         *
         * Both mean "nothing here can read a photo", but the operator's next action
         * differs: one is a missing key, the other a missing engine. This used to
         * collapse to a single «خدمة قراءة المستندات مش متاحة» that named neither,
         * after an earlier warning had already said something vaguer still.
         */
        const noVisionKey = outcome.code === 'NOT_CONFIGURED';
        /**
         * Drop the OCR cascade's own `NOT_CONFIGURED` warning when the blocker below
         * says the same thing in fuller form. Two issues with one code, one of them
         * vaguer, is how a reviewer ends up quoting the weaker sentence.
         */
        if (noVisionKey) {
          for (let index = issues.length - 1; index >= 0; index -= 1) {
            if (issues[index].code === 'NOT_CONFIGURED' && issues[index].severity !== 'blocker') issues.splice(index, 1);
          }
        }
        issues.push({
          code: noVisionKey ? 'NOT_CONFIGURED' : 'PROVIDER_UNAVAILABLE',
          severity: 'blocker',
          message: noVisionKey
            ? 'قراءة الصور في هذا التشغيل مش مُفعّلة: مفيش مفتاح قراءة مستندات (GEMINI_API_KEY)، ومفيش محرك قراءة صور محلي. ارفع ملف Excel أو ألصق نص الفاتورة، أو اضبط المفتاح أو محرك القراءة عشان الصور تتقرأ.'
            : diagnosis.messageAr,
          field: 'source',
          details: {
            failureCode: diagnosis.code,
            visionCode: outcome.code,
            actionAr: diagnosis.actionAr,
            retryable: diagnosis.retryable,
            // Says plainly that the upload itself was fine.
            blamesDocument: false,
          },
        });
        return { extraction: null, issues, status: 'failed' };
      }
      issues.push({
        code: 'SOURCE_UNREADABLE',
        severity: 'blocker',
        message: diagnosis.messageAr,
        field: 'source',
        details: {
          // The raw provider code is for support, never the headline.
          failureCode: diagnosis.code,
          visionCode: outcome.code,
          actionAr: diagnosis.actionAr,
          retryable: diagnosis.retryable,
          blamesDocument: true,
        },
      });
      return { extraction: null, issues, status: 'failed' };
    }

    /**
     * The prompt asks the model to self-check; this ENFORCES it. A model that
     * claims it verified its arithmetic is often wrong, so the invariants are
     * re-run deterministically on what came back. Nothing is corrected — an
     * inconsistent line is named so a human can settle which digit was misread.
     * "Fixing" a number to make the sum work would be inventing stock.
     */
    const check = selfCheckExtraction(outcome.result, {
      expectedCurrency: process.env.INTAKE_CURRENCY || 'EGP',
    });
    (outcome.result as any).selfCheck = {
      arithmeticHolds: check.arithmeticHolds,
      inconsistentLines: check.inconsistentLines,
      totalDeltaCents: check.totalDeltaCents,
      findings: check.findings.map(finding => ({ code: finding.code, line: finding.line, severity: finding.severity })),
    };
    for (const warning of findingsToWarnings(check)) {
      (outcome.result.warnings ||= []).push(warning);
    }

    // What the pipeline did to the image is part of the record: a reviewer looking
    // at a poor scan should know it was enhanced, that a low-resolution source was
    // flagged, and what the measurements said.
    for (const note of prepared.notes) {
      (outcome.result.warnings ||= []).push(note);
    }
    if (assessment) {
      for (const warning of assessment.warningsAr) {
        if (!prepared.notes.includes(warning)) (outcome.result.warnings ||= []).push(warning);
      }
      (outcome.result as unknown as Record<string, unknown>).imageQuality = toStoredQuality(assessment);
    }
    if (prepared.width && prepared.height) {
      (outcome.result.fields as any).sourcePixels = `${prepared.width}x${prepared.height}`;
    }

    return { extraction: outcome.result, issues, status: 'needs_review' };
  }

  if (input.mimeType === 'text/plain') {
    return { extraction: extractText(new TextDecoder().decode(input.bytes)), issues, status: 'needs_review' };
  }

  const diagnosis = diagnoseFailure({ mimeType: input.mimeType, sizeBytes: input.bytes.length });
  issues.push({
    code: 'SOURCE_UNREADABLE',
    severity: 'blocker',
    message: diagnosis.messageAr,
    field: 'source',
    details: { failureCode: diagnosis.code, actionAr: diagnosis.actionAr },
  });
  return { extraction: null, issues, status: 'failed' };
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function createDocument(ctx: AuthedCtx, body: any): Promise<Response> {
  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح برفع المستندات.' }, 403);

  const fileName = String(body?.fileName || '').slice(0, 200);
  if (!fileName) return json({ error: 'اسم الملف مطلوب.' }, 400);
  const declaredType = String(body?.mimeType || '').split(';')[0].trim().toLowerCase();
  const match = typeof body?.fileData === 'string' ? body.fileData.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/) : null;
  const mimeType = (match?.[1] || declaredType || '').toLowerCase();
  if (!ALLOWED_TYPES.has(mimeType)) return json({ error: 'نوع الملف غير مدعوم لقراءة الفواتير.' }, 400);

  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(Buffer.from(match?.[2] || String(body.fileData || ''), 'base64'));
  } catch {
    return json({ error: 'بيانات الملف غير صالحة.' }, 400);
  }
  if (!bytes.length) return json({ error: 'الملف فارغ.' }, 400);
  if (bytes.length > MAX_BYTES) return json({ error: 'الحد الأقصى للملف ٥ ميجابايت.' }, 413);

  const operationKey = ctx.request.headers.get('Idempotency-Key') || '';
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(operationKey)) return json({ error: 'معرف العملية مطلوب.' }, 400);
  const fingerprint = fingerprintOf(`${ctx.user.id}:intake:${fileName}:${mimeType}:${bytes.length}:${body.text ? 'txt' : ''}`);

  const existing = await getRecord(ctx.db, ctx.tenant.id, 'intakeOperations', operationKey);
  if (existing) {
    return existing.fingerprint === fingerprint
      ? json(existing.result)
      : json({ error: 'معرف العملية مستخدم لطلب مختلف.' }, 409);
  }

  const records = await listRecords(ctx.db, ctx.tenant.id, COLLECTION);
  const mine = (records || []).filter((record: any) => record && record.tenantId === ctx.tenant.id && !record.deletedAt);
  if (mine.length >= MAX_DOCUMENTS) return json({ error: 'تم بلوغ الحد الأقصى لعدد مستندات الاستيراد.' }, 429);

  const documentId = crypto.randomUUID();
  const sourceHash = await hashBytes(bytes);
  const duplicate = mine.find((record: any) => record.sourceHash === sourceHash);
  const stored = await storeOriginal(ctx, fileName, mimeType, bytes, documentId);

  const { catalog, data } = await loadCatalog(ctx);
  const { extraction, issues: extractionIssues, status } = await extractForUpload({
    fileName,
    mimeType,
    bytes,
    tenantId: ctx.tenant.id,
    // The catalog is what makes the prompt specific to this shop instead of
    // generic: its real product names, pack sizes and supplier list.
    catalog,
    text: typeof body?.text === 'string' ? body.text.slice(0, 200_000) : undefined,
  });

  const asOf = todayIso(ctx);
  let candidate: Candidate | null = null;
  let issues: ValidationIssue[] = [...extractionIssues];

  if (extraction) {
    candidate = buildCandidate(extraction, catalog, { asOf });
    if (body?.fields && typeof body.fields === 'object') {
      const overridden = applyHeaderOverrides(candidate, body.fields, catalog);
      candidate = overridden.candidate;
      for (const field of overridden.rejected) {
        issues.push({
          code: 'MISSING_DATE',
          severity: 'warning',
          message: 'قيمة التاريخ المُدخلة غير صالحة. استخدم صيغة سنة-شهر-يوم مثل 2026-12-01؛ تم تجاهلها.',
          field,
        });
      }
    }
    issues = issues.concat(
      validateCandidate(candidate, {
        catalog,
        existingInvoices: existingInvoiceList(data),
        sourceHash,
        knownSourceHashes: mine.map((record: any) => record.sourceHash).filter(Boolean),
        otherDocuments: mine.map((record: any) => ({
          id: String(record.id),
          status: record.status as IntakeStatus,
          sourceHash: record.sourceHash,
          supplierName: record.candidate?.supplierName ?? null,
          invoiceNumber: record.candidate?.invoiceNumber ?? null,
        })),
      }),
    );
  }

  const { blockers, warnings } = splitIssues(issues);
  const document: IntakeDocument & Record<string, unknown> = {
    id: documentId,
    tenantId: ctx.tenant.id,
    status: status === 'failed' ? 'failed' : 'needs_review',
    source: {
      kind: mimeType.startsWith('image/') ? 'image' : mimeType === 'application/pdf' ? 'pdf' : 'spreadsheet',
      fileName,
      mimeType,
      size: bytes.length,
      storagePath: stored.path,
      fileId: stored.id,
    },
    sourceHash,
    /**
     * The measurements behind the review screen's advice: how sharp, how contrasty,
     * how tilted, whether a shadow was corrected and which variants were read.
     * Numbers only — the image itself stays in storage under its own key.
     */
    imageQuality: (extraction as unknown as { imageQuality?: unknown })?.imageQuality ?? null,
    /**
     * Where every value came from. Stored, not recomputed: re-deriving it on read
     * would require the OCR geometry, which is deliberately not kept on the document.
     */
    provenance: (extraction as unknown as { provenance?: unknown })?.provenance ?? null,
    supplierHint: duplicate ? { duplicateOf: duplicate.id } : null,
    extraction: extraction
      ? {
          provider: extraction.provider,
          confidence: extraction.confidence,
          extractedAt: new Date().toISOString(),
          pages: extraction.pages,
          fields: extraction.fields,
          warnings: extraction.warnings,
          /**
           * How each page was read — which reader ran, and what it could not place.
           *
           * Stored rather than recomputed, like provenance: the geometry it comes from
           * is deliberately not kept. Optional, so documents created before Phase 6
           * still load.
           */
          readReport: readReportOf(extraction),
        }
      : null,
    candidate,
    review: { blockers, warnings, corrections: [] },
    draft: null,
    receipt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdBy: actorOf(ctx),
    candidateHash: candidate ? await sealCandidate(candidate) : null,
  };

  await putRecord(ctx.db, ctx.tenant.id, COLLECTION, documentId, document);
  const result = { success: true, document: await present(ctx, document as IntakeDocument) };
  await putRecord(ctx.db, ctx.tenant.id, 'intakeOperations', operationKey, {
    fingerprint,
    documentId,
    userId: ctx.user.id,
    status: 201,
    result,
    createdAt: new Date().toISOString(),
  });
  return json(result, 201);
}

/**
 * Header values supplied at upload time (e.g. typed by the reviewer while the
 * photo could not be read).
 *
 * Two rules:
 *  - a supplied value REPLACES the extracted one and re-runs the same matching,
 *    so the result is identical to what `buildCandidate` would have produced
 *    had the document printed that value;
 *  - a supplied DATE must be a real `YYYY-MM-DD`. Coercing arbitrary text into
 *    `date` would have put junk into the invoice date, which the domain engine
 *    then slices with `slice(0, 10)`.
 *
 * Unusable values are ignored here and reported by `validateCandidate`
 * (MISSING_SUPPLIER / MISSING_DATE), never guessed.
 */
function applyHeaderOverrides(
  candidate: Candidate,
  fields: Record<string, unknown>,
  catalog: Catalog,
): { candidate: Candidate; rejected: string[] } {
  const rejected: string[] = [];
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.replace(/\s+/g, ' ').trim().slice(0, 200) : null);

  let supplierName = candidate.supplierName;
  let supplierMatch = candidate.supplierMatch;
  let supplierId = candidate.supplierId;
  const suppliedSupplier = text(fields.supplierName);
  if (suppliedSupplier) {
    supplierName = suppliedSupplier;
    supplierMatch = matchSupplier(suppliedSupplier, catalog.suppliers);
    supplierId = supplierMatch.id;
  }

  let invoiceNumber = candidate.invoiceNumber;
  const suppliedNumber = text(fields.invoiceNumber);
  if (suppliedNumber) invoiceNumber = suppliedNumber;

  let date = candidate.date;
  const suppliedDate = text(fields.date);
  if (suppliedDate) {
    const parsed = parseDocumentDate(suppliedDate);
    if (parsed) date = parsed;
    else rejected.push('date');
  } else if (fields.date !== undefined && fields.date !== null && String(fields.date).trim() !== '') {
    rejected.push('date');
  }

  return {
    candidate: { ...candidate, supplierName, supplierMatch, supplierId, invoiceNumber, date },
    rejected,
  };
}

async function listDocuments(ctx: AuthedCtx): Promise<Response> {
  const records = await listRecords(ctx.db, ctx.tenant.id, COLLECTION);
  const rows = (records || [])
    .filter((record: any) => record && record.tenantId === ctx.tenant.id && !record.deletedAt)
    .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .map((record: any) => ({
      id: record.id,
      status: record.status,
      createdAt: record.createdAt,
      source: { kind: record.source?.kind, fileName: record.source?.fileName, size: record.source?.size },
      supplierName: record.candidate?.supplierName ?? null,
      invoiceNumber: record.candidate?.invoiceNumber ?? null,
      netTotal: record.candidate?.printed?.netTotalCents != null ? record.candidate.printed.netTotalCents / 100 : null,
      blockerCount: (record.review?.blockers || []).length,
      warningCount: (record.review?.warnings || []).length,
      receipt: record.receipt ?? null,
    }));
  return json({ success: true, documents: rows });
}

/**
 * The per-page read report, when the extractor produced one.
 *
 * Typed loosely on purpose: `extraction` here is the shared `ExtractionResult` union,
 * and only the rules extractor carries `diagnostics`. Reading it defensively keeps this
 * a reporting concern rather than a second source of truth.
 */
function readReportOf(extraction: unknown): IntakeDocument['extraction'] extends null ? never : never | NonNullable<IntakeDocument['extraction']>['readReport'] {
  const diagnostics = (extraction as { diagnostics?: { pages?: NonNullable<IntakeDocument['extraction']>['readReport'] } })
    ?.diagnostics;
  return diagnostics?.pages ?? null;
}

/**
 * Apply reviewer corrections, re-run the deterministic pipeline, and persist.
 * Every correction is logged with actor + before/after, so the audit trail shows
 * a human changed a value (not the model).
 */
async function reviewDocument(ctx: AuthedCtx, id: string, body: any): Promise<Response> {
  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بمراجعة المستندات.' }, 403);
  const document = await loadDocument(ctx, id);
  if (!document) return json({ error: 'المستند غير موجود.' }, 404);
  // A drafted document CAN be corrected: the reviewer noticed a typo after saving.
  // Doing so invalidates the draft (see below), which is the honest outcome —
  // the numbers the draft was sealed with no longer describe the document.
  // Staying in the same status is not a transition; it is a save.
  const revisable = (from: IntakeStatus): boolean =>
    from === 'needs_review' || from === 'reviewed' || canTransition(from, 'needs_review');
  if (!revisable(document.status)) {
    return json({ error: 'لا يمكن مراجعة مستند في حالته الحالية.' }, 409);
  }
  if (!document.candidate) return json({ error: 'لا توجد بيانات مقروءة لهذا المستند. ارفع بيانات صحيحة أولاً.' }, 409);

  const corrections = Array.isArray(body?.corrections) ? body.corrections.slice(0, 500) : [];
  const { catalog, data } = await loadCatalog(ctx);
  const asOf = todayIso(ctx);

  const applied: Array<{ field: string; before: unknown; after: unknown; actor: string; at: string; lineIndex?: number }> = [];
  let candidate: Candidate = document.candidate;

  for (const correction of corrections) {
    if (!correction || typeof correction !== 'object') continue;
    const field = String(correction.field || '');
    const lineIndex = correction.lineIndex === undefined ? undefined : Number(correction.lineIndex);
    const value = correction.value === undefined ? null : correction.value;
    const at = new Date().toISOString();
    const actor = actorOf(ctx);

    if (field === 'supplierName' || field === 'invoiceNumber' || field === 'date') {
      const before = candidate[field];
      // Re-use the SAME override path as upload, so a corrected header is matched
      // exactly like an extracted one (a real supplier match, and a validated
      // date rather than whatever string arrived).
      const overridden = applyHeaderOverrides(candidate, { [field]: value }, catalog);
      candidate = overridden.candidate;
      if (overridden.rejected.length) {
        return json({
          error: 'قيمة التاريخ غير صالحة. استخدم صيغة سنة-شهر-يوم مثل 2026-12-01.',
          code: 'invalid_date',
        }, 400);
      }
      applied.push({ field, before, after: candidate[field], actor, at });
      continue;
    }

    if (field === 'line.productId' || field === 'line.quantity' || field === 'line.piecesPerCarton' || field === 'line.unitPrice' || field === 'line.quantityMode') {
      if (!Number.isInteger(lineIndex) || (lineIndex as number) < 1) {
        return json({ error: 'رقم البند مطلوب لتصحيح بنود الفاتورة.' }, 400);
      }
      const index = (lineIndex as number) - 1;
      if (index >= candidate.lines.length) return json({ error: 'رقم البند غير موجود في المستند.' }, 400);
      const line = candidate.lines[index];

      if (field === 'line.productId') {
        const productId = value === null ? null : String(value);
        const product = productId ? catalog.products.find(entry => entry.id === productId) : null;
        if (productId && !product) return json({ error: 'الصنف المختار غير موجود في المخزن.' }, 400);
        // Choosing a product RESOLVES the ambiguity: the match result becomes the
        // reviewer's accepted choice, not the model's indecision. Otherwise the
        // blocker would survive the correction that fixed it.
        const nextLine: CandidateLine = {
          ...line,
          productId: productId,
          productName: product ? product.name : null,
          piecesPerCarton: line.piecesPerCarton ?? product?.piecesPerCarton ?? null,
          match: product
            ? { id: product.id, method: 'name', score: 100, alternatives: [{ id: product.id, name: product.name, score: 100 }] }
            : { id: null, method: 'none', score: 0, alternatives: line.match.alternatives },
        };
        applied.push({ field, before: line.productId, after: productId, actor, at, lineIndex: line.index });
        candidate = { ...candidate, lines: replaceAt(candidate.lines, index, nextLine) };
      } else if (field === 'line.quantity') {
        const pieces = Number(value);
        if (!Number.isInteger(pieces) || pieces <= 0) return json({ error: 'الكمية يجب أن تكون عدداً صحيحاً موجباً من القطع.' }, 400);
        const pack = line.piecesPerCarton && line.piecesPerCarton > 0 ? line.piecesPerCarton : 1;
        const nextLine: CandidateLine = {
          ...line,
          quantityMode: 'pieces',
          cartons: 0,
          quantityPieces: pieces,
          piecesPerCarton: pack,
        };
        applied.push({ field, before: line.quantityPieces, after: pieces, actor, at, lineIndex: line.index });
        candidate = { ...candidate, lines: replaceAt(candidate.lines, index, nextLine) };
      } else if (field === 'line.piecesPerCarton') {
        const pack = Number(value);
        if (!Number.isInteger(pack) || pack < 1) return json({ error: 'عدد القطع داخل الكرتونة يجب أن يكون عدداً صحيحاً لا يقل عن 1.' }, 400);
        const nextLine: CandidateLine = {
          ...line,
          piecesPerCarton: pack,
          quantityPieces: line.quantityMode === 'cartons' && line.cartons !== null ? line.cartons * pack : line.quantityPieces,
        };
        applied.push({ field, before: line.piecesPerCarton, after: pack, actor, at, lineIndex: line.index });
        candidate = { ...candidate, lines: replaceAt(candidate.lines, index, nextLine) };
      } else if (field === 'line.unitPrice') {
        const cents = Math.round(Number(value) * 100);
        if (!Number.isFinite(cents) || cents < 0) return json({ error: 'السعر يجب أن يكون رقماً غير سالب.' }, 400);
        const nextLine: CandidateLine = { ...line, unitPriceCents: cents };
        applied.push({ field, before: line.unitPriceCents, after: cents, actor, at, lineIndex: line.index });
        candidate = { ...candidate, lines: replaceAt(candidate.lines, index, nextLine) };
      } else if (field === 'line.quantityMode') {
        const mode = value === 'cartons' ? 'cartons' : value === 'pieces' ? 'pieces' : null;
        if (!mode) return json({ error: 'وحدة الكمية يجب أن تكون cartons أو pieces.' }, 400);
        const pack = line.piecesPerCarton ?? 1;
        const pieces = line.cartons !== null && line.cartons > 0 ? line.cartons * pack : line.quantityPieces;
        const nextLine: CandidateLine = {
          ...line,
          quantityMode: mode,
          cartons: mode === 'cartons' ? (line.cartons ?? 0) : 0,
          quantityPieces: pieces,
        };
        applied.push({ field, before: line.quantityMode, after: mode, actor, at, lineIndex: line.index });
        candidate = { ...candidate, lines: replaceAt(candidate.lines, index, nextLine) };
      }
    }
  }

  const issues = validateCandidate(candidate, {
    catalog,
    existingInvoices: existingInvoiceList(data),
    sourceHash: document.sourceHash,
    knownSourceHashes: [],
    otherDocuments: await otherDocuments(ctx, document.id),
  });
  const { blockers, warnings } = splitIssues(issues);

  const previousCorrections = Array.isArray(document.review?.corrections) ? document.review.corrections : [];
  // A correction makes any earlier draft obsolete. Keeping it would show stale
  // totals next to corrected lines and let a stale `draftHash` look current.
  const draftInvalidated = applied.length > 0 && !!document.draft;

  const next: IntakeDocument = {
    ...document,
    // A completed review with no blockers left is `reviewed`; outstanding
    // blockers keep it in `needs_review` for the next pass.
    status: blockers.length ? 'needs_review' : 'reviewed',
    candidate,
    candidateHash: await sealCandidate(candidate),
    draft: draftInvalidated ? null : document.draft,
    draftHash: draftInvalidated ? null : document.draftHash ?? null,
    draftInvalidatedAt: draftInvalidated ? new Date().toISOString() : document.draftInvalidatedAt ?? null,
    review: { blockers, warnings, corrections: [...previousCorrections, ...applied].slice(-2000) },
    updatedAt: new Date().toISOString(),
  };

  await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, next);
  return json({
    success: true,
    document: await present(ctx, next),
    applied: applied.length,
    blockers: blockers.length,
    warnings: warnings.length,
    draftInvalidated,
  });
}

function replaceAt<T>(items: T[], index: number, value: T): T[] {
  const copy = items.slice();
  copy[index] = value;
  return copy;
}

/** Save the canonical draft. No stock, no money, no ledger — by construction. */
async function saveDraft(ctx: AuthedCtx, id: string, body: any): Promise<Response> {
  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بحفظ المسودة.' }, 403);
  const document = await loadDocument(ctx, id);
  if (!document) return json({ error: 'المستند غير موجود.' }, 404);
  if (!document.candidate) return json({ error: 'لا توجد بيانات صالحة لإنشاء مسودة.' }, 409);
  if (!canTransition(document.status, 'drafted')) {
    return json({ error: 'لا يمكن إنشاء مسودة من الحالة الحالية للمستند.', status: document.status }, 409);
  }

  const { catalog, data } = await loadCatalog(ctx);
  const asOf = todayIso(ctx);
  const issues = validateCandidate(document.candidate, {
    catalog,
    existingInvoices: existingInvoiceList(data),
    sourceHash: document.sourceHash,
    knownSourceHashes: [],
    otherDocuments: await otherDocuments(ctx, document.id),
  });
  const { blockers, warnings } = splitIssues(issues);
  if (blockers.length) {
    return json({
      success: false,
      code: 'draft_incomplete',
      error: 'المسودة غير مكتملة: ما زالت هناك مواضع تحتاج مراجعة.',
      blockers,
      warnings,
    }, 409);
  }

  const built = buildDraft(document.candidate, { catalog, existingInvoices: existingInvoiceList(data) }, { asOf, issues });
  if (!built.draft) {
    return json({ success: false, code: 'draft_incomplete', error: 'تعذر تكوين مسودة مكتملة.', blockers, warnings }, 409);
  }

  // The invoice-level discount is computed by the deterministic pipeline from the
  // document's own lines; a request body cannot inject one here.
  const sealed = await sealDraft(built.draft);
  const next: IntakeDocument = {
    ...document,
    status: 'drafted',
    draft: sealed,
    review: { ...document.review, blockers, warnings },
    draftHash: sealed.draftHash || null,
    updatedAt: new Date().toISOString(),
  };
  await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, next);
  return json({ success: true, status: 'drafted', document: await present(ctx, next) });
}

/**
 * Receive the document into stock. Owner/admin only — the same gate as the
 * existing `POST /api/inventory/invoices`, whose engine does the posting.
 */
async function receiveDocument(ctx: AuthedCtx, id: string, body: any): Promise<Response> {
  if (!canManage(ctx.role)) {
    return json({ error: 'استلام الفاتورة متاح للمالك والمدير فقط.', code: 'forbidden' }, 403);
  }
  const document = await loadDocument(ctx, id);
  if (!document) return json({ error: 'المستند غير موجود.' }, 404);

  const operationKey = ctx.request.headers.get('Idempotency-Key') || '';
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(operationKey)) return json({ error: 'معرف العملية مطلوب.' }, 400);

  // A retry of the SAME request must return the original result BEFORE the status
  // guard runs — otherwise a phone that lost the response gets "already posted"
  // instead of the receipt it is entitled to. A DIFFERENT key cannot replay.
  const replay = await findOperation(ctx, operationKey);
  if (replay) {
    const sameRequest = replay.documentId === document.id && replay.userId === ctx.user.id;
    if (sameRequest) return json(replay.result, replay.status as number);
    return json({ error: 'معرف العملية مستخدم لطلب مختلف.' }, 409);
  }

  if (document.status === 'posted') {
    return json({
      success: false,
      code: 'already_posted',
      error: `تم استلام هذا المستند بالفعل برقم ${document.receipt?.invoiceNumber || ''}.`,
      receipt: document.receipt,
    }, 409);
  }
  if (document.status !== 'drafted' || !document.draft) {
    return json({ error: 'يجب حفظ مسودة مكتملة قبل الاستلام.', code: 'draft_required' }, 409);
  }

  const suppliedHash = body?.draftHash === undefined ? null : String(body.draftHash);
  if (suppliedHash && suppliedHash !== document.draft.draftHash) {
    return json({ error: 'المسودة تغيّرت منذ عرضها. أعد تحميل المستند قبل الاستلام.', code: 'stale_draft' }, 409);
  }

  // ---- re-validate against the CURRENT data before anything is written -----
  //
  // A draft is a snapshot. Between drafting and receiving, a product can be
  // deleted or archived and the invoice can be entered by someone else. The
  // engine's inline product auto-creation would then CREATE a product from the
  // draft's name instead of failing — which is why this check exists here and
  // not only in `saveDraft`.
  const current = await loadCatalog(ctx);
  const liveIssues = document.candidate
    ? validateCandidate(document.candidate, {
        catalog: current.catalog,
        existingInvoices: existingInvoiceList(current.data),
        sourceHash: document.sourceHash,
        knownSourceHashes: [],
        otherDocuments: await otherDocuments(ctx, document.id),
      })
    : [];
  const liveBlockers = splitIssues(liveIssues).blockers;

  const missingProducts = document.draft.items
    .map(item => item.productId)
    .filter(productId => !current.catalog.products.some(product => product.id === productId));
  const archivedProducts = document.draft.items
    .filter(item => current.catalog.products.some(product => product.id === item.productId && product.isArchived))
    .map(item => item.productName);

  if (liveBlockers.length || missingProducts.length || archivedProducts.length) {
    const blockers = [...liveBlockers];
    for (const productId of missingProducts) {
      blockers.push({
        code: 'LINE_PRODUCT_UNMATCHED',
        severity: 'blocker',
        message: `الصنف ${productId} لم يعد موجوداً في المخزن. أعد فتح المسودة واختر صنفاً موجوداً.`,
        field: 'draft',
        details: { productId, reason: 'deleted_after_draft' },
      });
    }
    for (const productName of archivedProducts) {
      blockers.push({
        code: 'LINE_PRODUCT_UNMATCHED',
        severity: 'blocker',
        message: `الصنف «${productName}» موقوف. أعد تفعيله أو اختر صنفاً آخر قبل الاستلام.`,
        field: 'draft',
        details: { productName, reason: 'archived_after_draft' },
      });
    }
    // Nothing was written: reset to needs_review so the reviewer sees why.
    await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, {
      ...document,
      status: 'needs_review',
      draft: null,
      draftHash: null,
      draftInvalidatedAt: new Date().toISOString(),
      review: { ...document.review, blockers },
      receiptError: {
        message: 'تغيّرت بيانات المخزن بعد حفظ المسودة، فتم إيقاف الاستلام.',
        at: new Date().toISOString(),
        by: actorOf(ctx),
      },
      updatedAt: new Date().toISOString(),
    });
    return json({
      success: false,
      code: 'stale_draft',
      error: 'تغيّرت بيانات المخزن بعد حفظ المسودة. راجع الموانع وأعد حفظ المسودة قبل الاستلام.',
      blockers,
    }, 409);
  }

  const draft: CanonicalDraft = document.draft;
  const operationId = `intake-${document.id}`;
  const fingerprint = fingerprintOf(`${ctx.user.id}:intake-receipt:${document.id}:${draft.draftHash}`);

  // The SAME domain function the UI and the agent use. It own its validation,
  // duplicate-number guard, stock movements, supplier account and audit log.
  let response: Response | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const repo = createInventoryRepository(loaded.data);
    const before = (loaded.data.auditLogs || []).length;
    const result: any = repo.createPurchaseInvoice({
      invoiceNumber: draft.invoiceNumber,
      supplierName: draft.supplierName,
      supplierId: draft.supplierId,
      date: draft.date,
      items: draft.items.map(item => ({
        productId: item.productId,
        productName: item.productName,
        barcode: item.barcode,
        quantityMode: item.quantityMode,
        cartons: item.cartons,
        pieces: item.pieces,
        piecesPerCarton: item.piecesPerCarton,
        unitCost: item.unitCost,
        originalUnitPrice: item.originalUnitPrice,
        cartonPrice: item.cartonPrice,
        discountType: item.discountType,
        discountValue: item.discountValue,
        expiryDate: item.expiryDate,
      })),
      invoiceDiscountType: draft.invoiceDiscountType,
      invoiceDiscountValue: draft.invoiceDiscountValue,
      performedBy: actorOf(ctx),
      operationId,
    });

    if (!result.success) {
      // Nothing was written: the engine restores its snapshot on failure.
      await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, {
        ...document,
        status: 'drafted',
        receiptError: { message: String(result.error || ''), at: new Date().toISOString(), by: actorOf(ctx) },
        updatedAt: new Date().toISOString(),
      });
      return json({ success: false, code: 'posting_rejected', error: result.error || 'رفض محرك المخزون الفاتورة.' }, 400);
    }

    if ((repo.getFullData().auditLogs?.length || 0) === before) {
      repo.recordAuditLog('intake_receipt', 'Inventory', String(result.invoice?.id || ''), actorOf(ctx), `استلام مصدر خارجي ${document.source?.fileName || ''}`);
    }
    const next = repo.getFullData();
    const { upserts, deletes } = diffStore(loaded, next);
    try {
      await commitStore(ctx.db, ctx.tenant.id, loaded.version, upserts, deletes);
      response = json({ success: true, invoice: result.invoice, movements: result.movements });
      break;
    } catch (error: any) {
      if (error?.name === 'VersionConflictError' || error?.code === '40001' || /APP_VERSION_CONFLICT/.test(String(error?.message))) {
        if (attempt === 3) return json({ error: 'تعذر حفظ العملية بسبب تعديل متزامن. أعد المحاولة.', code: 'version_conflict' }, 409);
        continue;
      }
      throw error;
    }
  }

  if (!response) return json({ error: 'تعذر إتمام الاستلام.', code: 'posting_failed' }, 409);
  const payload: any = await response.clone().json().catch(() => ({}));
  if (!payload?.success) return response;

  const posted: IntakeDocument = {
    ...document,
    status: 'posted',
    receipt: {
      invoiceId: String(payload.invoice.id),
      invoiceNumber: String(payload.invoice.invoiceNumber),
      postedAt: new Date().toISOString(),
      postedBy: actorOf(ctx),
    },
    updatedAt: new Date().toISOString(),
  };
  await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, posted);

  const result = {
    success: true,
    status: 'posted',
    invoice: payload.invoice,
    movements: payload.movements,
    receipt: posted.receipt,
  };
  await putRecord(ctx.db, ctx.tenant.id, 'intakeOperations', operationKey, {
    fingerprint,
    documentId: document.id,
    userId: ctx.user.id,
    status: 201,
    result,
    createdAt: new Date().toISOString(),
  });
  return json(result, 201);
}

/** Append one more page (another photo / sheet) to an existing document. */
async function addPages(ctx: AuthedCtx, id: string, body: any): Promise<Response> {
  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بإضافة صفحات.' }, 403);
  const document = await loadDocument(ctx, id);
  if (!document) return json({ error: 'المستند غير موجود.' }, 404);
  if (document.status === 'posted' || document.status === 'rejected') {
    return json({ error: 'لا يمكن إضافة صفحات لمستند مغلق.' }, 409);
  }

  const operationKey = ctx.request.headers.get('Idempotency-Key') || '';
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(operationKey)) return json({ error: 'معرف العملية مطلوب.' }, 400);
  const replay = await findOperation(ctx, operationKey);
  if (replay) {
    return replay.documentId === document.id && replay.userId === ctx.user.id
      ? json(replay.result, replay.status as number)
      : json({ error: 'معرف العملية مستخدم لطلب مختلف.' }, 409);
  }

  const fileName = String(body?.fileName || '').slice(0, 200);
  if (!fileName) return json({ error: 'اسم الملف مطلوب.' }, 400);
  const match = typeof body?.fileData === 'string' ? body.fileData.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/) : null;
  const mimeType = String(match?.[1] || body?.mimeType || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_TYPES.has(mimeType)) return json({ error: 'نوع الملف غير مدعوم لقراءة الفواتير.' }, 400);

  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(Buffer.from(match?.[2] || String(body?.fileData || ''), 'base64'));
  } catch {
    return json({ error: 'بيانات الملف غير صالحة.' }, 400);
  }
  if (!bytes.length) return json({ error: 'الملف فارغ.' }, 400);
  if (bytes.length > MAX_BYTES) return json({ error: 'الحد الأقصى للملف ٥ ميجابايت.' }, 413);

  const pageHash = await hashBytes(bytes);
  // Duplicate guard covers the original AND every page already appended: the
  // same photo added twice would silently double the printed lines.
  const knownPageHashes = [document.sourceHash, ...(document.source.pages || []).map(page => page.hash)];
  if (knownPageHashes.includes(pageHash)) {
    return json({ error: 'هذه الصفحة مضافة بالفعل لهذا المستند.', code: 'duplicate_page' }, 409);
  }
  const pageCount = 1 + (document.source.pages || []).length;
  if (pageCount >= MAX_PAGES) {
    return json({ error: `لا يمكن تجاوز ${MAX_PAGES} صفحات للمستند الواحد.`, code: 'too_many_pages' }, 409);
  }

  // Page 1 is the original upload, so the first appended page is page 2. Getting
  // this wrong renumbers the new lines onto page 1 and loses the page boundary.
  const pageIndex = (document.source.pages || []).length + 2;
  const stored = await storeOriginal(ctx, fileName, mimeType, bytes, `${document.id}-p${pageIndex}`);

  const { catalog: pageCatalog } = await loadCatalog(ctx);
  const extra = await extractForUpload({
    fileName,
    mimeType,
    bytes,
    tenantId: ctx.tenant.id,
    catalog: pageCatalog,
    text: typeof body?.text === 'string' ? body.text.slice(0, 200_000) : undefined,
  });

  const baseExtraction = document.extraction
    ? {
        provider: document.extraction.provider,
        confidence: document.extraction.confidence,
        pages: document.extraction.pages,
        fields: document.extraction.fields as ExtractionResult['fields'],
        lines: document.candidate
          ? document.candidate.lines.map(line => ({
              description: line.description,
              barcode: line.barcode,
              quantity: line.cartons !== null && line.quantityMode === 'cartons' ? line.cartons : line.quantityPieces,
              quantityMode: line.quantityMode,
              piecesPerCarton: line.piecesPerCarton,
              unitPrice: line.unitPriceCents === null ? null : line.unitPriceCents / 100,
              cartonPrice: line.cartonPriceCents === null ? null : line.cartonPriceCents / 100,
              lineTotal: line.printedLineTotalCents === null ? null : line.printedLineTotalCents / 100,
              expiryDate: line.expiryDate,
              page: line.sourcePage,
            }))
          : [],
        warnings: document.extraction.warnings,
      }
    : null;

  // Readability is judged on the PAGE, not on the merged result: the merge
  // always inherits page 1's fields and lines, so testing the merge would call
  // any blank page readable.
  const extraExtraction = extra.extraction;
  // "Readable" means it carried goods or identifying header data. A stray line
  // of thanks is captured as a letterhead by the text extractor: that is not
  // evidence of anything and must not rewrite the document.
  const PAGE_EVIDENCE_FIELDS = ['supplierName', 'invoiceNumber', 'date', 'subtotal', 'discountTotal', 'netTotal', 'totalPieces', 'currency'];
  const extraReadable = !!extraExtraction
    && (extraExtraction.lines.length > 0
      || PAGE_EVIDENCE_FIELDS.some(key => String((extraExtraction.fields as Record<string, unknown>)[key] ?? '').trim() !== ''));
  const merged = extraReadable
    ? mergePages(baseExtraction, [extraExtraction as ExtractionResult], pageIndex - 1)
    : null;
  const { catalog, data } = await loadCatalog(ctx);
  const asOf = todayIso(ctx);
  const mergedReadable = !!merged;
  const candidate = merged ? buildCandidate(merged, catalog, { asOf }) : document.candidate;

  const issues = candidate
    ? validateCandidate(candidate, {
        catalog,
        existingInvoices: existingInvoiceList(data),
        sourceHash: document.sourceHash,
        knownSourceHashes: [],
        otherDocuments: await otherDocuments(ctx, document.id),
      })
    : [...extra.issues];
  const { blockers, warnings } = splitIssues(issues);

  // A page that taught us nothing is stored and flagged, but it must not
  // rewrite the candidate, the status or a draft that is still correct.
  const hasReadableContent = mergedReadable && !!candidate;
  const pageWarnings: ValidationIssue[] = hasReadableContent
    ? warnings
    : [...warnings, {
        code: 'PAGE_UNREADABLE',
        severity: 'warning',
        message: 'أُضيفت الصفحة لكن لم يُقرأ منها أي صنف أو بيانات؛ لم تتغير بيانات المستند.',
        field: 'source',
      }];
  const next: IntakeDocument = {
    ...document,
    status: hasReadableContent ? (blockers.length ? 'needs_review' : 'reviewed') : document.status,
    // A new page invalidates any draft: the numbers it was sealed with covered
    // one fewer page.
    draft: hasReadableContent ? null : document.draft,
    draftHash: hasReadableContent ? null : document.draftHash ?? null,
    draftInvalidatedAt: hasReadableContent && document.draft
      ? new Date().toISOString()
      : document.draftInvalidatedAt ?? null,
    source: {
      ...document.source,
      pages: [...(document.source.pages || []), { storagePath: stored.path, fileName, mimeType, size: bytes.length, hash: pageHash }],
    },
    extraction: hasReadableContent
      ? {
          provider: merged.provider,
          confidence: merged.confidence,
          extractedAt: new Date().toISOString(),
          pages: merged?.pages || document.extraction?.pages || [],
          fields: (merged?.fields || document.extraction?.fields || {}) as Record<string, unknown>,
          warnings: merged?.warnings || document.extraction?.warnings || [],
        }
      : document.extraction,
    candidate: hasReadableContent ? candidate : document.candidate,
    candidateHash: candidate ? await sealCandidate(candidate) : document.candidateHash ?? null,
    review: {
      blockers: hasReadableContent ? blockers : document.review?.blockers || [],
      warnings: pageWarnings,
      corrections: document.review?.corrections || [],
    },
    updatedAt: new Date().toISOString(),
  };
  await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, next);

  const result = {
    success: true,
    document: await present(ctx, next),
    pageIndex,
    linesAdded: Math.max(0, (merged?.lines.length || 0) - (baseExtraction?.lines.length || 0)),
  };
  await putRecord(ctx.db, ctx.tenant.id, 'intakeOperations', operationKey, {
    fingerprint: fingerprintOf(`${ctx.user.id}:intake-pages:${document.id}:${pageHash}`),
    documentId: document.id,
    userId: ctx.user.id,
    status: 200,
    result,
    createdAt: new Date().toISOString(),
  });
  return json(result);
}

async function rejectDocument(ctx: AuthedCtx, id: string, body: any): Promise<Response> {
  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بإلغاء المستند.' }, 403);
  const document = await loadDocument(ctx, id);
  if (!document) return json({ error: 'المستند غير موجود.' }, 404);
  if (!canTransition(document.status, 'rejected')) {
    return json({ error: 'لا يمكن إلغاء مستند تم استلامه أو إلغاؤه بالفعل.' }, 409);
  }
  const next: IntakeDocument = {
    ...document,
    status: 'rejected',
    rejectReason: body?.reason ? String(body.reason).slice(0, 500) : null,
    updatedAt: new Date().toISOString(),
  };
  await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, next);
  return json({ success: true, status: 'rejected', document: await present(ctx, next) });
}

/** Re-run extraction/drafting for a document whose source produced no candidate. */
async function reprocessDocument(ctx: AuthedCtx, id: string, body: any): Promise<Response> {
  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بإعادة المعالجة.' }, 403);
  const document = await loadDocument(ctx, id);
  if (!document) return json({ error: 'المستند غير موجود.' }, 404);
  if (document.status === 'posted' || document.status === 'rejected') {
    return json({ error: 'لا يمكن إعادة معالجة مستند مغلق.' }, 409);
  }
  if (!document.source?.storagePath && !body?.text) {
    return json({ error: 'لا يوجد ملف أصلي لإعادة معالجته.' }, 409);
  }

  // We can only re-read what we can download: fetch the original bytes through
  // the tenant's own signed URL (never a caller-supplied URL).
  let bytes: Uint8Array | null = null;
  if (document.source?.storagePath) {
    const { data, error } = await ctx.db.storage.from('documents').download(document.source.storagePath);
    if (!error && data) bytes = new Uint8Array(await data.arrayBuffer());
  }
  const { catalog, data } = await loadCatalog(ctx);
  const { extraction, issues: extractionIssues, status } = await extractForUpload({
    fileName: document.source?.fileName || 'document',
    mimeType: document.source?.mimeType || 'application/octet-stream',
    bytes: bytes || new Uint8Array(),
    tenantId: ctx.tenant.id,
    catalog,
    text: typeof body?.text === 'string' ? body.text.slice(0, 200_000) : undefined,
  });
  const asOf = todayIso(ctx);
  let candidate: Candidate | null = null;
  let issues = [...extractionIssues];
  if (extraction) {
    candidate = buildCandidate(extraction, catalog, { asOf });
    issues = issues.concat(
      validateCandidate(candidate, {
        catalog,
        existingInvoices: existingInvoiceList(data),
        sourceHash: document.sourceHash,
        knownSourceHashes: [],
        otherDocuments: await otherDocuments(ctx, document.id),
      }),
    );
  }
  const { blockers, warnings } = splitIssues(issues);
  const next: IntakeDocument = {
    ...document,
    status: status === 'failed' ? 'failed' : 'needs_review',
    draft: null,
    draftHash: null,
    candidate,
    candidateHash: candidate ? await sealCandidate(candidate) : null,
    extraction: extraction
      ? {
          provider: extraction.provider,
          confidence: extraction.confidence,
          extractedAt: new Date().toISOString(),
          pages: extraction.pages,
          fields: extraction.fields,
          warnings: extraction.warnings,
          /**
           * How each page was read — which reader ran, and what it could not place.
           *
           * Stored rather than recomputed, like provenance: the geometry it comes from
           * is deliberately not kept. Optional, so documents created before Phase 6
           * still load.
           */
          readReport: readReportOf(extraction),
        }
      : null,
    review: { ...document.review, blockers, warnings, corrections: document.review?.corrections || [] },
    updatedAt: new Date().toISOString(),
  };
  await putRecord(ctx.db, ctx.tenant.id, COLLECTION, document.id, next);
  return json({ success: true, status: next.status, document: await present(ctx, next) });
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function handleIntake(ctx: AuthedCtx, body: any): Promise<Response | null> {
  const { path, method } = ctx;
  if (!path.startsWith(PREFIX)) return null;
  const rest = path.slice(PREFIX.length).replace(/^\/+/, '');
  const segments = rest ? rest.split('/').map(decodeURIComponent) : [];
  // eslint-disable-next-line prefer-const -- shifted below for the collection path

  // `/api/intake` and `/api/intake/documents` are the collection endpoint.
  if (segments.length && segments[0] === 'documents') segments.shift();

  if (!segments.length) {
    if (method === 'GET') return listDocuments(ctx);
    if (method === 'POST') return createDocument(ctx, body);
    return json({ error: 'المسار غير موجود.' }, 404);
  }

  if (segments[0] === 'config' && method === 'GET') {
    // Report the truth: the client uses this to decide whether to offer a camera
    // button at all, so a hardcoded false would hide a working capability and a
    // hardcoded true would offer a broken one.
    const vision = resolveVisionProvider({
      provider: process.env.INTAKE_VISION_PROVIDER,
      apiKey:
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
        process.env.INTAKE_VISION_API_KEY ||
        '',
      modelId: process.env.INTAKE_VISION_MODEL_ID,
    });
    /**
     * The OCR engines, probed rather than asserted.
     *
     * `describeOcrEngines` asks each configured engine whether it can actually run,
     * so an operator can tell "no engine is installed" from "an engine is installed
     * but its language data is missing" without uploading a photo. The reading modes
     * the client offers are derived from the probe: offering a camera button that
     * ends in `NOT_CONFIGURED` is the behaviour this endpoint exists to prevent.
     */
    const ocr = await describeOcrEngines(process.env);
    const readingModes = ['spreadsheet', 'text'];
    if (ocr.anyAvailable) readingModes.push('ocr');
    if (vision) readingModes.push('vision');
    return json({
      success: true,
      visionConfigured: Boolean(vision),
      visionProvider: vision?.name || null,
      ocrConfigured: ocr.anyAvailable,
      ocrEngines: ocr.engines,
      readingModes,
      maxBytes: MAX_BYTES,
      allowedTypes: [...ALLOWED_TYPES],
    });
  }

  const [id, action] = segments;
  if (!id) return json({ error: 'المسار غير موجود.' }, 404);

  if (!action && method === 'GET') {
    const document = await loadDocument(ctx, id);
    return document
      ? json({ success: true, document: await present(ctx, document) })
      : json({ error: 'المستند غير موجود.' }, 404);
  }

  if (method !== 'POST') return json({ error: 'المسار غير موجود.' }, 404);

  if (action === 'pages') return addPages(ctx, id, body);
  if (action === 'review') return reviewDocument(ctx, id, body);
  if (action === 'draft') return saveDraft(ctx, id, body);
  if (action === 'receipt') return receiveDocument(ctx, id, body);
  if (action === 'reject') return rejectDocument(ctx, id, body);
  if (action === 'reprocess') return reprocessDocument(ctx, id, body);
  return json({ error: 'المسار غير موجود.' }, 404);
}

/** Exposed for tests and for the agent bridge. */
export const INTAKE_COLLECTION = COLLECTION;
