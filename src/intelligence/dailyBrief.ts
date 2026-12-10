import type { AttentionItem } from '../../server/analytics/types';

const severityRank: Record<AttentionItem['severity'], number> = {
  danger: 0,
  warning: 1,
  info: 2,
};

export function selectDailyBriefItems(
  items: readonly AttentionItem[],
  limit = 3
): AttentionItem[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 3;
  return [...items]
    .sort((left, right) => severityRank[left.severity] - severityRank[right.severity])
    .slice(0, safeLimit);
}
