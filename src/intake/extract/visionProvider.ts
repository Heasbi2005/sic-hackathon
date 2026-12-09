/**
 * src/intake/extract/visionProvider.ts — reading an invoice photo.
 *
 * ## Shape of the thing
 *
 * The model is asked for JSON and nothing else; the response is validated here
 * and converted into the same `ExtractionResult` the text and spreadsheet
 * extractors produce, so every downstream stage (normalise → match → validate →
 * review) is unchanged and already tested.
 *
 * The model is a *reader*, never a decision maker. It may not choose a product,
 * invent a price, or compute a total: it transcribes what the paper shows, and the
 * deterministic pipeline decides what that means. Every number it returns is kept
 * as a STRING, exactly as printed, so a European "1.234,50" cannot be silently
 * read as 1.234 by a JSON number parser — the existing normalize stage owns that
 * interpretation and has tests for it.
 *
 * ## Low-quality photos
 *
 * Handled in three places, because one is not enough:
 *  1. `imagePrep` scales, rotates and pushes contrast before the model sees it;
 *  2. the prompt tells the model what to do when it is unsure — mark the line
 *     `uncertain` and leave the field null instead of guessing a digit;
 *  3. the returned confidence and the per-line uncertainty become review warnings,
 *     so a shaky read is loudly reviewable rather than quietly wrong.
 *
 * A wrong digit in a stock receipt is worse than a gap: a gap is visibly missing,
 * a wrong number is invisible. The prompt and the validation both lean that way.
 *
 * ## When it is not configured
 *
 * `resolveVisionProvider()` returns the `NOT_CONFIGURED` answer when there is no
 * key, so the deployment keeps telling the truth rather than pretending.
 */

import type { ExtractionResult, RawLine } from '../types';

export interface VisionRequest {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
  tenantId: string;
  languages: string[];
  /**
   * What this tenant's invoices are expected to look like (product vocabulary,
   * pack sizes, the arithmetic invariants). Built by visionExpectations.ts and
   * appended to the prompt so the model can check itself while reading.
   */
  expectations?: { prompt: string; summary?: Record<string, unknown> };
}

export type VisionOutcome =
  | { ok: true; result: ExtractionResult }
  | { ok: false; code: 'NOT_CONFIGURED' | 'PROVIDER_ERROR' | 'UNSUPPORTED_TYPE' | 'UNREADABLE'; message: string };

export interface VisionProvider {
  readonly name: string;
  /** True only when this provider can actually read a file right now. */
  readonly available: boolean;
  extract(request: VisionRequest): Promise<VisionOutcome>;
}

// ---------------------------------------------------------------------------
// The prompt
// ---------------------------------------------------------------------------

export const INVOICE_VISION_PROMPT = `أنت تقرأ فاتورة شراء مصوّرة وتُخرج بياناتها فقط.

أخرج JSON فقط بهذا الشكل بالضبط، بدون أي شرح أو علامات إضافية:
{
  "fields": {
    "supplierName": string|null, "letterhead": string|null, "invoiceNumber": string|null,
    "date": string|null, "currency": string|null, "subtotal": string|null,
    "discountTotal": string|null, "netTotal": string|null, "totalPieces": string|null
  },
  "lines": [
    { "description": string, "barcode": string|null, "quantity": string|null,
      "quantityMode": "cartons"|"pieces"|null, "piecesPerCarton": string|null,
      "unitPrice": string|null, "cartonPrice": string|null, "lineTotal": string|null,
      "discount": string|null, "expiryDate": string|null, "uncertain": boolean,
      "rawText": string }
  ],
  "confidence": number,
  "warnings": string[]
}

قواعد إلزامية:
1. الأرقام كسلاسل نصية كما هي مطبوعة تماماً، بلا تحويل ولا تقريب ولا فواصل من الآلاف من اختراعك. اتركها null إن لم تكن واضحة.
2. التاريخ بصيغة YYYY-MM-DD فقط إن كان واضحاً.
3. لا تخترع أصنافاً ولا أسعاراً. السطر الذي لا تقرأه بوضوح: ضع uncertain=true واترك الحقول غير الواضحة null، واكتب ما رأيته في rawText.
4. لا تحسب الإجماليات ولا تتحقق من الحساب. انقل المطبوع فقط.
5. لا تختَر منتجاً من أي كتالوج. الوصف كما هو مكتوب.
6. confidence بين 0 و 1 عن مدى ثقتك بقراءة الصورة كلها.
7. الصور الرديئة أو المائلة أو الظليلة: قلّل confidence وكثّر التحذيرات، ولا تعوّض النقص بالتخمين.`;

// ---------------------------------------------------------------------------
// Response parsing (pure — this is what the tests exercise)
// ---------------------------------------------------------------------------

const text = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  return str === '' ? null : str;
};

/** Strip a ```json fence some models add despite instructions. */
export function stripCodeFence(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1] : trimmed;
}

/**
 * Validate a model response into the shared extraction shape.
 *
 * Deliberately strict about the container and forgiving about individual fields:
 * a malformed field becomes null (visible, reviewable) rather than throwing away
 * the whole invoice the user just photographed.
 */
export function parseVisionResponse(
  raw: string,
  options: { provider?: string; page?: number } = {},
): { result: ExtractionResult | null; error?: string } {
  let parsed: any;
  try {
    parsed = JSON.parse(stripCodeFence(raw));
  } catch {
    return { result: null, error: 'ردّ النموذج ليس JSON صالحاً.' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { result: null, error: 'ردّ النموذج فارغ.' };
  }

  const rawFields = parsed.fields && typeof parsed.fields === 'object' ? parsed.fields : {};
  const fields: ExtractionResult['fields'] = {
    supplierName: text(rawFields.supplierName),
    letterhead: text(rawFields.letterhead),
    invoiceNumber: text(rawFields.invoiceNumber),
    date: text(rawFields.date),
    currency: text(rawFields.currency),
    subtotal: text(rawFields.subtotal),
    discountTotal: text(rawFields.discountTotal),
    netTotal: text(rawFields.netTotal),
    totalPieces: text(rawFields.totalPieces),
  };

  const warnings: string[] = [];
  const rawWarnings = Array.isArray(parsed.warnings) ? parsed.warnings : [];
  for (const warning of rawWarnings.slice(0, 20)) {
    const line = text(warning);
    if (line) warnings.push(line.slice(0, 300));
  }

  const rawLines = Array.isArray(parsed.lines) ? parsed.lines : [];
  const lines: RawLine[] = [];
  let uncertainCount = 0;

  for (const [index, entry] of rawLines.entries()) {
    if (!entry || typeof entry !== 'object') continue;
    const description = text((entry as any).description) || text((entry as any).rawText);
    if (!description) continue;

    const uncertain = Boolean((entry as any).uncertain);
    if (uncertain) uncertainCount += 1;

    const quantityModeRaw = String((entry as any).quantityMode ?? '').toLowerCase();
    const quantityMode = quantityModeRaw === 'cartons' || quantityModeRaw === 'pieces' ? quantityModeRaw : null;

    lines.push({
      description: description.slice(0, 400),
      barcode: text((entry as any).barcode),
      quantity: text((entry as any).quantity),
      quantityMode,
      piecesPerCarton: text((entry as any).piecesPerCarton),
      unitPrice: text((entry as any).unitPrice),
      cartonPrice: text((entry as any).cartonPrice),
      lineTotal: text((entry as any).lineTotal),
      discount: text((entry as any).discount),
      expiryDate: text((entry as any).expiryDate),
      unit: null,
      page: options.page ?? 1,
    });

    // Keep the reviewer's attention on the lines the model was unsure about.
    if (uncertain) {
      warnings.push(`السطر ${index + 1} («${description.slice(0, 60)}») قراءته غير مؤكدة — راجعه قبل الاستلام.`);
    }
  }

  if (lines.length === 0) {
    return {
      result: null,
      error: 'لم يُقرأ أي سطر من الصورة. جرّب تصويراً أقرب أو أوضح، أو الصق نص الفاتورة.',
    };
  }

  const rawConfidence = Number(parsed.confidence);
  const confidence = Number.isFinite(rawConfidence)
    ? Math.min(1, Math.max(0, rawConfidence))
    : null;

  if (confidence !== null && confidence < 0.6) {
    warnings.push(
      'ثقة قراءة الصورة منخفضة. راجع كل سطر وكل رقم يدوياً قبل الاستلام — لا تعتمد على القراءة وحدها.',
    );
  }
  if (uncertainCount > 0) {
    warnings.push(`${uncertainCount} من ${lines.length} سطور قراءتها غير مؤكدة.`);
  }

  const pages = [
    {
      page: options.page ?? 1,
      // Not OCR text: the model returns structure, not a transcription of every
      // pixel. Kept empty rather than fabricated.
      text: undefined,
    },
  ];

  return {
    result: {
      provider: options.provider || 'vision',
      confidence,
      pages,
      fields,
      lines,
      warnings,
    },
  };
}

// ---------------------------------------------------------------------------
// The live provider (Gemini via the ai SDK already in the dependency tree)
// ---------------------------------------------------------------------------

export interface GeminiVisionConfig {
  apiKey: string;
  /** Default: a fast multimodal model. */
  modelId?: string;
  /** Timeout in ms so a hung provider cannot hold the upload open forever. */
  timeoutMs?: number;
}

const DEFAULT_VISION_MODEL = 'gemini-2.0-flash';

export function createGeminiVisionProvider(config: GeminiVisionConfig): VisionProvider {
  const modelId = config.modelId || DEFAULT_VISION_MODEL;
  const timeoutMs = config.timeoutMs ?? 45_000;

  return {
    name: `gemini-vision:${modelId}`,
    available: Boolean(config.apiKey),

    async extract(request: VisionRequest): Promise<VisionOutcome> {
      if (!config.apiKey) {
        return { ok: false, code: 'NOT_CONFIGURED', message: 'مفتاح قراءة المستندات غير مُعدّ.' };
      }
      if (!request.mimeType.startsWith('image/') && request.mimeType !== 'application/pdf') {
        return { ok: false, code: 'UNSUPPORTED_TYPE', message: 'النوع غير مدعوم للقراءة بالصور.' };
      }

      try {
        const { generateText } = await import('ai');
        const { createGoogleGenerativeAI } = await import('@ai-sdk/google');
        const google = createGoogleGenerativeAI({ apiKey: config.apiKey });

        const promptText = request.expectations?.prompt
          ? `${INVOICE_VISION_PROMPT}\n\n${request.expectations.prompt}`
          : INVOICE_VISION_PROMPT;

        const message = [
          { type: 'text' as const, text: promptText },
          {
            type: 'image' as const,
            image: request.bytes,
            mediaType: request.mimeType,
          },
        ];

        const run = generateText({
          model: google(modelId),
          messages: [{ role: 'user', content: message }],
          temperature: 0,
          maxOutputTokens: 4000,
        } as any);

        const response = await Promise.race([
          run,
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('vision_timeout')), timeoutMs)),
        ]);

        const raw = String((response as any)?.text ?? '');
        const parsed = parseVisionResponse(raw, { provider: `gemini-vision:${modelId}` });
        if (parsed.result && request.expectations?.summary) {
          (parsed.result as any).expectationsApplied = request.expectations.summary;
        }
        if (!parsed.result) {
          return {
            ok: false,
            code: 'UNREADABLE',
            message: parsed.error || 'لم تُقرأ الفاتورة. جرّب صورة أوضح.',
          };
        }
        return { ok: true, result: parsed.result };
      } catch (error: any) {
        const reason = String(error?.message || 'vision_error');
        if (reason === 'vision_timeout') {
          return {
            ok: false,
            code: 'PROVIDER_ERROR',
            message: 'تأخرت قراءة الصورة. حاول مرة أخرى أو ارفع صورة أصغر.',
          };
        }
        if (/api key|unauthorized|401|403/i.test(reason)) {
          return {
            ok: false,
            code: 'PROVIDER_ERROR',
            message: 'مفتاح قراءة المستندات مرفوض — تحقق من GEMINI_API_KEY في إعدادات الخادم.',
          };
        }
        return {
          ok: false,
          code: 'PROVIDER_ERROR',
          message: 'تعذر الاتصال بخدمة قراءة المستندات. أعد المحاولة.',
        };
      }
    },
  };
}

export interface VisionConfig {
  provider?: string;
  apiKey?: string;
  modelId?: string;
}

/**
 * Choose a vision provider from configuration.
 *
 * Precedence: an explicit gemini/google selection with a key, else any key present
 * (so a deployment that already set GEMINI_API_KEY for the agent gets invoice
 * reading for free), else NOT_CONFIGURED.
 */
export function resolveVisionProvider(config: VisionConfig = {}): VisionProvider | null {
  const requested = (config.provider || '').trim().toLowerCase();
  const key = (config.apiKey || '').trim();

  if (key && (!requested || requested === 'gemini' || requested === 'google' || requested === 'auto')) {
    return createGeminiVisionProvider({ apiKey: key, modelId: config.modelId });
  }
  return null;
}
