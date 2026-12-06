/**
 * Conversation-history construction for the chat surface.
 *
 * The server owns identity and authorization; this module only prepares a
 * bounded, chronological context. It must never be treated as authorization or
 * as a source of current operational facts.
 */

export interface HistorySourceMessage {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  /** Compact context extracted from real tool results in that turn. */
  readonly toolSummary?: string;
}

export interface ConversationHistoryTurn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly toolSummary?: string;
}

export interface HistoryLimits {
  readonly maxTurns?: number;
  readonly maxChars?: number;
  readonly maxToolSummaryChars?: number;
}

const DEFAULT_MAX_TURNS = 20;
const DEFAULT_MAX_CHARS = 12_000;
const DEFAULT_MAX_TOOL_SUMMARY = 1_500;

function normalizeToolSummary(value: string | undefined, limit: number): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > limit ? `${trimmed.slice(0, limit)}…` : trimmed;
}

/**
 * Builds chronological history from all visible turns. Bounds by both turn
 * count and size; when older turns are dropped, a compact summary is kept so
 * the model still sees intent and references.
 */
export function buildConversationHistory(
  messages: readonly HistorySourceMessage[],
  limits: HistoryLimits = {},
): ConversationHistoryTurn[] {
  const maxTurns = limits.maxTurns ?? DEFAULT_MAX_TURNS;
  const maxChars = limits.maxChars ?? DEFAULT_MAX_CHARS;
  const maxToolSummaryChars = limits.maxToolSummaryChars ?? DEFAULT_MAX_TOOL_SUMMARY;

  const all: ConversationHistoryTurn[] = messages
    .filter((message) => message.text.trim().length > 0 || (message.toolSummary || '').trim().length > 0)
    .map((message) => ({
      role: message.role,
      text: message.text,
      toolSummary: normalizeToolSummary(message.toolSummary, maxToolSummaryChars),
    }));

  if (all.length === 0) return [];

  const sizeOf = (turn: ConversationHistoryTurn) => turn.text.length + (turn.toolSummary?.length ?? 0);
  // Reserve one slot for the dropped-turn summary so the payload never exceeds
  // maxTurns (the API rejects oversize history outright).
  const retained = Math.max(1, maxTurns - 1);
  let start = Math.max(0, all.length - retained);
  let total = all.slice(start).reduce((sum, turn) => sum + sizeOf(turn), 0);
  while (start < all.length - 1 && total > maxChars) {
    total -= sizeOf(all[start]);
    start += 1;
  }

  const kept = all.slice(start);
  const dropped = all.slice(0, start);
  if (dropped.length > 0) {
    const summary = dropped
      .filter((turn) => turn.text.trim().length > 0)
      .map((turn) => `${turn.role === 'user' ? 'المستخدم' : 'المساعد'}: ${turn.text.trim()}`)
      .join(' | ');
    if (summary) {
      const used = kept.reduce((sum, turn) => sum + sizeOf(turn), 0);
      const prefix = '[ملخص المحادثة السابقة — مرجعي فقط] ';
      const room = Math.max(0, maxChars - used - prefix.length);
      if (room > 0) {
        kept.unshift({ role: 'assistant', text: `${prefix}${summary.slice(0, room)}` });
      }
    }
  }
  return kept;
}

/** Compact tool-result context for one prior assistant turn. */
export interface ToolResultLike {
  readonly tool: string;
  readonly result?: unknown;
}

function rowCount(result: unknown): number | null {
  if (Array.isArray(result)) return result.length;
  if (result && typeof result === 'object') {
    for (const key of ['rows', 'items', 'products', 'batches', 'data']) {
      const value = (result as Record<string, unknown>)[key];
      if (Array.isArray(value)) return value.length;
    }
  }
  return null;
}

function rowNames(result: unknown, limit = 3): string[] {
  const rows = Array.isArray(result)
    ? result
    : result && typeof result === 'object'
      ? (['rows', 'items', 'products', 'batches', 'data']
          .map((key) => (result as Record<string, unknown>)[key])
          .find(Array.isArray) as unknown[] | undefined)
      : undefined;
  if (!rows) return [];
  return rows
    .slice(0, limit)
    .map((row) => {
      if (!row || typeof row !== 'object') return '';
      const record = row as Record<string, unknown>;
      return String(record.name ?? record.product_name ?? record.item_name ?? record.record_id ?? '').trim();
    })
    .filter(Boolean);
}

/**
 * Summarizes real tool output into a small, labelled context block. Names and
 * counts only: no credentials, no raw JSON and no unbounded rows.
 */
export function summarizeToolResults(
  reads: readonly ToolResultLike[],
  limit = 1_500,
): string | undefined {
  if (!reads.length) return undefined;
  const parts = reads.map((read) => {
    const count = rowCount(read.result);
    const names = rowNames(read.result);
    const suffix = names.length ? ` (${names.join('، ')})` : '';
    return `${read.tool}${count === null ? '' : `: ${count} نتيجة`}${suffix}`;
  });
  const text = parts.join(' | ');
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}
