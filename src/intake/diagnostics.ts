/**
 * src/intake/diagnostics.ts — one generic error is not a diagnosis.
 *
 * `SOURCE_UNREADABLE` currently means at least six different things: the file is
 * corrupt, the type is unsupported, the OCR provider is down, the provider
 * answered with nothing, the image was too small to read, or our own
 * preprocessing destroyed the text (see `degradation.ts`). Those need different
 * user actions and different engineering responses, so they get different codes.
 *
 * This module is the decision table plus the Arabic copy. It is pure: it takes the
 * facts the pipeline already collected and returns a code and a sentence. It never
 * invents a fact it was not given — an unknown failure stays `PROCESSING_FAILED`.
 */

import type { IssueCode } from './types';

export type IntakeFailureCode =
  | 'SOURCE_UNREADABLE'
  | 'UNSUPPORTED_FILE'
  | 'CORRUPT_FILE'
  | 'IMAGE_TOO_SMALL'
  | 'PREPROCESSING_ERASED_TEXT'
  | 'NO_TEXT_DETECTED'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_TIMEOUT'
  | 'PROCESSING_FAILED';

export interface FailureEvidence {
  mimeType?: string | null;
  /** File size in bytes, when known. */
  sizeBytes?: number | null;
  /** Decoded pixel dimensions of the source, when known. */
  pixels?: { width: number; height: number } | null;
  /** Estimated glyph height from `planLongEdge`. */
  glyphHeightPx?: number | null;
  /** True when preprocessing planned to (or did) downscale below legibility. */
  downscaleDestroysText?: boolean | null;
  /** Characters recovered by every OCR attempt combined. */
  recoveredChars?: number | null;
  /** How many OCR engines ran. */
  enginesAttempted?: number | null;
  /** Codes reported by the engines/providers. */
  providerCodes?: string[] | null;
  /** True when the provider answered 5xx / rate limited / timed out. */
  providerUnavailable?: boolean | null;
  /** True when the bytes could not be decoded at all. */
  undecodable?: boolean | null;
}

export interface Diagnosis {
  code: IntakeFailureCode;
  /** What happened, in the user's language. */
  messageAr: string;
  /** What the user should do next, as an imperative sentence. */
  actionAr: string;
  /** Whether re-uploading the same file could ever help. */
  retryable: boolean;
  /** Machine-readable facts, for the diagnostics log only. */
  evidence: Record<string, unknown>;
}

const SUPPORTED_MIME = /^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf|text\/plain|text\/csv|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|application\/vnd\.ms-excel)$/i;

/**
 * Classify a failure from evidence. The order of the checks is the priority:
 * a file we could not decode is a corrupt-file story, not an OCR story, and
 * saying "the photo is unclear" about a truncated JPEG sends the user to
 * re-shoot a perfectly good photo.
 */
export function diagnoseFailure(evidence: FailureEvidence): Diagnosis {
  const e = { ...evidence };
  const base = { evidence: e as Record<string, unknown> };

  if (e.mimeType && !SUPPORTED_MIME.test(String(e.mimeType).split(';')[0].trim())) {
    return {
      ...base,
      code: 'UNSUPPORTED_FILE',
      messageAr: 'نوع الملف ده غير مدعوم للقراءة الآلية.',
      actionAr: 'ارفع صورة (JPG أو PNG) أو ملف PDF أو Excel، أو ألصق نص الفاتورة.',
      retryable: false,
    };
  }

  if (e.undecodable) {
    return {
      ...base,
      code: 'CORRUPT_FILE',
      messageAr: 'الملف نفسه تالف أو ناقص، فمقدرناش نفتح الصورة أصلاً.',
      actionAr: 'افتح الصورة على جهازك للتأكد أنها تظهر، ثم ارفعها مرة تانية.',
      retryable: false,
    };
  }

  if (e.providerUnavailable) {
    const timeout = (e.providerCodes || []).some(code => /timeout/i.test(code));
    return {
      ...base,
      code: timeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UNAVAILABLE',
      messageAr: timeout
        ? 'خدمة قراءة المستندات استغرقت وقتاً أطول من المسموح ولم ترد.'
        : 'خدمة قراءة المستندات مش متاحة دلوقتي — المشكلة في الخدمة، مش في صورتك.',
      actionAr: 'جرّب ترفع الملف تاني بعد شوية، أو ألصق نص الفاتورة لإكمال المراجعة.',
      retryable: true,
    };
  }

  if (e.pixels && (e.glyphHeightPx ?? Number.POSITIVE_INFINITY) < 18) {
    return {
      ...base,
      code: 'IMAGE_TOO_SMALL',
      messageAr: `الصورة صغيرة جداً للقراءة (${e.pixels.width}×${e.pixels.height}). الحروف فيها أصغر من إن أي محرك يقراها.`,
      actionAr: 'صوّر الفاتورة من مسافة أقرب بحيث تملأ الصورة، أو ارفع نسخة أكبر.',
      retryable: false,
    };
  }

  if (e.downscaleDestroysText && (e.recoveredChars ?? 0) < 40) {
    return {
      ...base,
      code: 'PREPROCESSING_ERASED_TEXT',
      messageAr: 'القراءة فشلت بعد ما صغّرنا الصورة لتقليل الحجم — يعني التفاصيل ضاعت في المعالجة مش في التصوير.',
      actionAr: 'ارفع الصورة تاني؛ هنجربها بدقتها الأصلية من غير تصغير. لو فضلت غير واضحة، صوّرها أقرب.',
      retryable: true,
    };
  }

  if ((e.recoveredChars ?? 0) === 0 && (e.enginesAttempted ?? 0) > 0) {
    return {
      ...base,
      code: 'NO_TEXT_DETECTED',
      messageAr: 'الصورة اتقرأت لكن مفيش أي حروف ظهرت فيها — غالباً الصورة مطموسة أو الضوء واقع عليها.',
      actionAr: 'افرد الفاتورة، زوّد الإضاءة، وصوّرها من فوق مباشرة بدل ما تكون مايلة.',
      retryable: true,
    };
  }

  if ((e.enginesAttempted ?? 0) === 0) {
    return {
      ...base,
      code: 'PROCESSING_FAILED',
      messageAr: 'المعالجة ما اشتغلتش لأي محرك قراءة، فالملف اتحفظ من غير قراءة.',
      actionAr: 'ألصق نص الفاتورة أو ارفع ملف Excel لإكمال المراجعة، وبلّغ الدعم لو تكرر.',
      retryable: true,
    };
  }

  return {
    ...base,
    code: 'SOURCE_UNREADABLE',
    messageAr: 'المحركات اشتغلت لكن مفيش بيانات كافية تتستخرج منها بثقة.',
    actionAr: 'راجع الأجزاء المقروءة تحت، وارفع صورة أقرب للجزء اللي مش واضح.',
    retryable: true,
  };
}

/** Map to the existing issue vocabulary so stored documents stay readable. */
export function toIssueCode(code: IntakeFailureCode): IssueCode {
  switch (code) {
    case 'UNSUPPORTED_FILE':
    case 'CORRUPT_FILE':
    case 'IMAGE_TOO_SMALL':
    case 'PREPROCESSING_ERASED_TEXT':
    case 'NO_TEXT_DETECTED':
      // These are all "the file could not yield data", which is what the existing
      // pipeline and UI already understand. The specific code lives in
      // `details.failureCode` so a support engineer can tell them apart without a
      // migration of stored documents.
      return 'SOURCE_UNREADABLE';
    case 'PROVIDER_UNAVAILABLE':
    case 'PROVIDER_TIMEOUT':
    case 'PROCESSING_FAILED':
      return 'SOURCE_UNREADABLE';
    default:
      return 'SOURCE_UNREADABLE';
  }
}
