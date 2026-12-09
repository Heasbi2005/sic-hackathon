/**
 * src/intake/pipeline.ts — the stages a document actually goes through.
 *
 * ## Why a stage list and not a status
 *
 * Today a document has `status: 'failed'` and one blocker code, so the screen can
 * only say "we could not read it". That collapses: the file was corrupt / the
 * provider was down / the photo was too small / the model read it but found no
 * items / the items were read but the arithmetic disagrees. Each of those has a
 * different owner and a different next action, and the user is entitled to the
 * distinction.
 *
 * A stage list also makes the progress screen honest: every stage here is one the
 * pipeline actually ran, with the duration it took, so the UI shows real steps
 * rather than a fake percentage.
 *
 * Pure: no I/O, no clock (the caller stamps the times).
 */

export type StageName =
  | 'received'
  | 'file_validated'
  | 'image_analyzed'
  | 'image_prepared'
  | 'ocr'
  | 'layout'
  | 'fields_extracted'
  | 'reconciled'
  | 'validated'
  | 'draft';

export type StageState = 'skipped' | 'running' | 'ok' | 'partial' | 'failed';

export interface StageRecord {
  stage: StageName;
  state: StageState;
  /** Milliseconds spent, 0 when skipped/not run. */
  durationMs: number;
  /** One line the user can read, in their language. */
  detailAr: string;
  /** Structured facts for the diagnostics log. */
  data?: Record<string, unknown>;
}

/**
 * The Arabic label for a stage as it is RUNNING (imperfect tense) and once DONE.
 * Two forms because "we are improving the image" and "we improved the image" are
 * different sentences, and a progress list that mixes them reads like a lie.
 */
export const STAGE_COPY: Record<StageName, { running: string; done: string }> = {
  received: { running: 'استلمنا الملف', done: 'تم استلام الملف' },
  file_validated: { running: 'بنفحص نوع الملف وحجمه', done: 'الملف سليم للنوع والحجم' },
  image_analyzed: { running: 'بنفحص وضوح الصورة واتجاهها', done: 'اتفحصت وضوح الصورة' },
  image_prepared: { running: 'بنحسّن الصورة علشان القراءة', done: 'اتحسّنت الصورة' },
  ocr: { running: 'بنقرأ البيانات المكتوبة في الفاتورة', done: 'تم استخراج النصوص' },
  layout: { running: 'بنرتّب السطور والأعمدة', done: 'اترتّبت سطور الفاتورة' },
  fields_extracted: { running: 'بنحدّد المورد والتاريخ والأرقام', done: 'اتحدّدت بيانات الفاتورة' },
  reconciled: { running: 'بنطابق قراءة الأجزاء اللي اتقريت أكتر من مرة', done: 'اتطابقت القراءات' },
  validated: { running: 'بنراجع الكميات والأسعار والإجمالي', done: 'اتراجعت الحسابات' },
  draft: { running: 'بنجهّز المسودة للمراجعة', done: 'المسودة جاهزة للمراجعة' },
};

export interface PipelineTrace {
  stages: StageRecord[];
  /** The stage that stopped the document, if any. */
  failedStage: StageName | null;
}

export function startTrace(): PipelineTrace {
  return { stages: [], failedStage: null };
}

export function recordStage(
  trace: PipelineTrace,
  stage: StageName,
  state: StageState,
  detailAr: string,
  durationMs = 0,
  data?: Record<string, unknown>,
): PipelineTrace {
  const stages = trace.stages.filter(record => record.stage !== stage);
  stages.push({ stage, state, detailAr, durationMs: Math.max(0, Math.round(durationMs)), data });
  return {
    stages: sortStages(stages),
    failedStage: state === 'failed' ? stage : trace.failedStage,
  };
}

const STAGE_ORDER: StageName[] = [
  'received',
  'file_validated',
  'image_analyzed',
  'image_prepared',
  'ocr',
  'layout',
  'fields_extracted',
  'reconciled',
  'validated',
  'draft',
];

function sortStages(stages: StageRecord[]): StageRecord[] {
  return [...stages].sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage));
}

/**
 * How much of the pipeline got through, for a progress bar that is not lying.
 * Failed stages do not count as complete.
 */
export function completion(trace: PipelineTrace): { done: number; total: number; ratio: number } {
  const total = STAGE_ORDER.length;
  const done = trace.stages.filter(record => record.state === 'ok' || record.state === 'skipped').length;
  return { done, total, ratio: Math.min(1, done / total) };
}

/** The one sentence the upload screen shows: what happened, in order. */
export function traceSummaryAr(trace: PipelineTrace): string {
  const failed = trace.stages.find(record => record.state === 'failed');
  if (failed) return failed.detailAr;
  const partial = trace.stages.filter(record => record.state === 'partial');
  if (partial.length) return partial[partial.length - 1].detailAr;
  const last = trace.stages[trace.stages.length - 1];
  return last ? last.detailAr : 'لم تبدأ المعالجة.';
}
