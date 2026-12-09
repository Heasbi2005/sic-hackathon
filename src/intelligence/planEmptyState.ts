/**
 * src/intelligence/planEmptyState.ts — why a plan produced no recommendations.
 *
 * A plan with `actions: []` is not an error, but the screen used to render it as
 * "لا توجد توصيات في هذا التصنيف" — a *filter* message. That sentence is only
 * true when a filter is hiding rows. When the engine genuinely proposed nothing,
 * the user needs the other answer: what did we actually look at, and why did
 * every rule stay quiet?
 *
 * The facts needed to answer that are already in the plan (`summary.{products
 * Analyzed,batchesAnalyzed,dataQualityWarnings}`) and were simply never read.
 *
 * Two different empty states, therefore:
 *
 *   noInventory      → there was nothing to analyse (no products in the store)
 *   filterHidesRows  → recommendations exist, just not under the chosen chip
 *   nothingToDo      → we analysed real data and every rule stayed quiet
 *
 * Pure: no I/O, no clock, no arithmetic beyond comparing counts the server sent.
 */

export type PlanEmptyKind = 'noInventory' | 'filterHidesRows' | 'nothingToDo';

export interface PlanFacts {
  readonly summary?: {
    productsAnalyzed?: number;
    batchesAnalyzed?: number;
    productsRequiringAttention?: number;
    criticalIssues?: number;
    dataQualityWarnings?: number;
    expiredBatchCount?: number;
  } | null;
  readonly dataQuality?: ReadonlyArray<{ severity?: string; code?: string; message?: string }>;
  readonly actions?: ReadonlyArray<unknown>;
}

export interface PlanEmptyVerdict {
  kind: PlanEmptyKind;
  headline: string;
  detail: string;
  /** Facts to show under the headline, already formatted for display. */
  facts: Array<{ label: string; value: string }>;
  /** Blocking data-quality messages, which explain most "nothing happened" cases. */
  blockers: Array<{ code: string; message: string }>;
}

const number = (value: number | undefined): string =>
  typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en-US') : '—';

/**
 * @param facts      the plan
 * @param allCount   actions in the plan, before filtering
 * @param shownCount actions visible under the current filter
 */
export function explainEmptyPlan(facts: PlanFacts | null, allCount: number, shownCount: number): PlanEmptyVerdict {
  const summary = facts?.summary ?? {};
  const blockers = (facts?.dataQuality ?? [])
    .filter(warning => warning?.severity === 'blocking')
    .map(warning => ({ code: String(warning.code ?? 'UNKNOWN'), message: String(warning.message ?? '') }));

  const baseFacts = [
    { label: 'أصناف تم تحليلها', value: number(summary.productsAnalyzed) },
    { label: 'تشغيلات تم تحليلها', value: number(summary.batchesAnalyzed) },
    { label: 'تحذيرات جودة البيانات', value: number(summary.dataQualityWarnings) },
  ];

  if (allCount === 0 && shownCount === 0) {
    const analysed = summary.productsAnalyzed ?? 0;
    if (analysed === 0) {
      return {
        kind: 'noInventory',
        // An empty catalogue is not good news, so this case does not get a check
        // mark. The UI keys the icon off `kind`, not off the headline text.
        headline: 'لا يوجد ما يمكن تحليله',
        detail:
          'الخطة لم تجد أي صنف في المخزون. أضف الأصناف أو استلم بضاعة أولاً، ثم أنشئ الخطة من جديد.',
        facts: baseFacts,
        blockers,
      };
    }
    return {
      kind: 'nothingToDo',
      headline: 'تم تحليل المخزون ولم يخرج بتوصية',
      detail:
        `تم فحص ${number(analysed)} صنفاً مقابل قواعد الصلاحية والتكدس والبطء والتموين، ولم يتحقق شرط أي قاعدة. ` +
        'هذا يعني أن المخزون داخل الحدود المعتمدة — وليس أن التحليل فشل.',
      facts: baseFacts,
      blockers,
    };
  }

  if (allCount > 0 && shownCount === 0) {
    return {
      kind: 'filterHidesRows',
      headline: 'لا توجد توصيات في هذا التصنيف',
      detail: `توجد ${number(allCount)} توصية في الخطة، لكن لا شيء منها في التصنيف المختار. اختر «الكل» لعرضها.`,
      facts: baseFacts,
      blockers,
    };
  }

  return {
    kind: 'nothingToDo',
    headline: 'لا توجد توصيات',
    detail: 'لم يتحقق شرط أي قاعدة على البيانات الحالية.',
    facts: baseFacts,
    blockers,
  };
}
