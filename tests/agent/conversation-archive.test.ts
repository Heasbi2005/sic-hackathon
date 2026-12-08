import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArchive,
  pruneArchive,
  titleFromMessages,
  upsertConversation,
  type StoredConversation,
} from '../../src/components/agent/conversationStore.ts';

function convo(partial: Partial<StoredConversation> & Pick<StoredConversation, 'id' | 'messages'>): StoredConversation {
  return {
    title: 'محادثة',
    updatedAt: Date.now(),
    undoTokens: {},
    activeRunId: null,
    ...partial,
  };
}

describe('agent conversation archive', () => {
  test('titles a thread from the first user message', () => {
    assert.equal(titleFromMessages([]), 'محادثة جديدة');
    assert.equal(
      titleFromMessages([{ id: '1', role: 'user', text: 'اعرض الأصناف تحت حد الطلب', ts: 1 }]),
      'اعرض الأصناف تحت حد الطلب',
    );
  });

  test('keeps the open thread when upserting', () => {
    const first = convo({
      id: 'c1',
      messages: [{ id: 'm1', role: 'user', text: 'سؤال', ts: 1 }],
    });
    const next = upsertConversation({ version: 1, activeId: null, conversations: [] }, first);
    assert.equal(next.activeId, 'c1');
    assert.equal(next.conversations[0].id, 'c1');
  });

  test('drops empty threads from the archive', () => {
    const withEmpty = upsertConversation(
      {
        version: 1,
        activeId: 'c1',
        conversations: [convo({ id: 'c1', messages: [{ id: 'm1', role: 'user', text: 'سؤال', ts: 1 }] })],
      },
      convo({ id: 'c2', messages: [] }),
    );
    assert.equal(withEmpty.conversations.some(item => item.id === 'c2'), false);
    assert.equal(withEmpty.activeId, 'c2');
  });

  test('rejects corrupt storage payloads', () => {
    assert.equal(parseArchive('{').conversations.length, 0);
    assert.equal(parseArchive('{"version":2,"conversations":[]}').conversations.length, 0);
  });

  test('prunes empty conversations', () => {
    const pruned = pruneArchive({
      version: 1,
      activeId: 'empty',
      conversations: [convo({ id: 'empty', messages: [] })],
    });
    assert.equal(pruned.conversations.length, 0);
    assert.equal(pruned.activeId, null);
  });
});
