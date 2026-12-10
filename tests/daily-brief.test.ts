import test from 'node:test';
import assert from 'node:assert/strict';
import type { AttentionItem } from '../server/analytics/types';
import { selectDailyBriefItems } from '../src/intelligence/dailyBrief';

const attention = (id: string, severity: AttentionItem['severity']): AttentionItem => ({
  id,
  type: 'low_stock',
  category: 'stock',
  title: id,
  subtitle: '',
  severity,
  href: `/inventory/items/${id}`,
});

test('daily brief prioritizes critical items and limits the list without mutating its source', () => {
  const source = [attention('info', 'info'), attention('warning', 'warning'), attention('danger', 'danger')];
  const selected = selectDailyBriefItems(source, 2);

  assert.deepEqual(selected.map(item => item.id), ['danger', 'warning']);
  assert.deepEqual(source.map(item => item.id), ['info', 'warning', 'danger']);
});

test('daily brief returns fewer items when the source is shorter than the limit', () => {
  assert.deepEqual(selectDailyBriefItems([attention('only', 'info')], 3).map(item => item.id), ['only']);
});
