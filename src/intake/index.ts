/**
 * Public entry point for the Invoice & Document Intelligence intake pipeline.
 *
 * No I/O happens in this module tree: callers own storage, authorization and
 * persistence. That is the same contract as `src/intelligence/`, and it is what
 * makes the acceptance scenario testable without a camera or a vendor.
 *
 * Trust boundary, stated once:
 *   extraction (spreadsheet/text/fixture/vendor) → candidate → validated draft
 *   → POST .../receipt → the EXISTING purchase-invoice domain engine.
 *
 * Nothing in this tree writes stock, money or a ledger row.
 */

export * from './types';
export * from './messages';
export * from './normalize';
export * from './matching';
export * from './candidate';
export * from './draft';
export * from './hashing';
export { extractSpreadsheet } from './extract/spreadsheet';
export type { SpreadsheetExtractionOptions } from './extract/spreadsheet';
export { extractText, mergeExtractions, parseTextLine } from './extract/text';
export {
  notConfiguredProvider,
  fixtureProvider,
  resolveOcrProvider,
} from './extract/ocrProvider';
export {
  resolveVisionProvider,
  createGeminiVisionProvider,
  parseVisionResponse,
  stripCodeFence,
  INVOICE_VISION_PROMPT,
} from './extract/visionProvider';
export { prepareImageForVision, readImageSize, DEFAULT_MAX_EDGE, DEFAULT_QUALITY } from './extract/imagePrep';
export { buildVisionExpectations, withExpectations } from './extract/visionExpectations';
export { selfCheckExtraction, checkLineMath, findingsToWarnings } from './extract/visionSelfCheck';
export type { VisionExpectations, ExpectationInput } from './extract/visionExpectations';
export type { SelfCheckFinding, SelfCheckResult, SelfCheckCode } from './extract/visionSelfCheck';
export type { OcrProvider, OcrRequest, OcrOutcome, OcrConfig } from './extract/ocrProvider';
export type {
  VisionProvider,
  VisionRequest,
  VisionOutcome,
  VisionConfig,
  GeminiVisionConfig,
} from './extract/visionProvider';
export type { PrepOptions, PrepResult } from './extract/imagePrep';

// ---------------------------------------------------------------------------
// Invoice intelligence engine (staged pipeline)
// ---------------------------------------------------------------------------
// Pure stages. The transport and the optional native image/OCR adapters live
// under `server/intake/`; nothing below this line touches the network, the disk
// or the clock.
export * from './degradation';
export * from './diagnostics';
export * from './layout';
export * from './labels';
export * from './fields';
export * from './consensus';
export * from './receipt';
export * from './reconcile';
export * from './pipeline';
export * from './provenance';
export * from './ocr/types';
export { runOcrCascade, isGoodEnough } from './ocr/orchestrator';
export * from './enhance/gray';
export * from './enhance/operations';
export * from './enhance/quality';
export * from './enhance/plan';
export * from './enhance/apply';
export type { OrchestratorOptions, OrchestratorResult, AttemptRecord } from './ocr/orchestrator';
