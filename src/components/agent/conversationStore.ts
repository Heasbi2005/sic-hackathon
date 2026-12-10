import type { ActiveTask, RunResponse } from './client';

export interface StoredChatMessage {
  readonly id: string;
  readonly role: 'user' | 'agent';
  readonly text: string;
  readonly ts: number;
  readonly run?: RunResponse;
  readonly error?: string;
}

export interface StoredConversation {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly messages: StoredChatMessage[];
  readonly undoTokens: Record<string, string>;
  readonly activeRunId: string | null;
  readonly activeTask?: ActiveTask | null;
}

export interface ConversationArchive {
  readonly version: 1;
  readonly activeId: string | null;
  readonly conversations: StoredConversation[];
}

export const ARCHIVE_VERSION = 1;
export const MAX_CONVERSATIONS = 40;
export const MAX_MESSAGES = 80;

const EMPTY_ARCHIVE: ConversationArchive = {
  version: ARCHIVE_VERSION,
  activeId: null,
  conversations: [],
};

export function archiveStorageKey(ownerId: string): string {
  return `hesabi_agent_archive_${ownerId || 'anon'}`;
}

export function createConversationId(): string {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function titleFromMessages(
  messages: readonly StoredChatMessage[],
  emptyTitle = 'محادثة جديدة',
): string {
  const firstUser = messages.find(message => message.role === 'user' && message.text.trim());
  if (!firstUser) return emptyTitle;
  const compact = firstUser.text.replace(/\s+/g, ' ').trim();
  return compact.length > 48 ? `${compact.slice(0, 48)}…` : compact;
}

function compactRun(run: RunResponse | undefined): RunResponse | undefined {
  if (!run) return undefined;
  return { ...run, events: [] };
}

export function compactMessages(messages: readonly StoredChatMessage[]): StoredChatMessage[] {
  return messages.slice(-MAX_MESSAGES).map(message => ({
    ...message,
    run: compactRun(message.run),
  }));
}

export function pruneArchive(archive: ConversationArchive): ConversationArchive {
  const conversations = [...archive.conversations]
    .filter(item => item.messages.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CONVERSATIONS)
    .map(item => ({ ...item, messages: compactMessages(item.messages) }));
  const activeId =
    archive.activeId && conversations.some(item => item.id === archive.activeId)
      ? archive.activeId
      : conversations[0]?.id ?? null;
  return { version: ARCHIVE_VERSION, activeId, conversations };
}

export function parseArchive(raw: string | null): ConversationArchive {
  if (!raw) return EMPTY_ARCHIVE;
  try {
    const parsed = JSON.parse(raw) as Partial<ConversationArchive>;
    if (parsed.version !== ARCHIVE_VERSION || !Array.isArray(parsed.conversations)) {
      return EMPTY_ARCHIVE;
    }
    const conversations = parsed.conversations.filter(
      (item): item is StoredConversation =>
        Boolean(item && typeof item.id === 'string' && Array.isArray(item.messages)),
    );
    return pruneArchive({
      version: ARCHIVE_VERSION,
      activeId: typeof parsed.activeId === 'string' ? parsed.activeId : null,
      conversations,
    });
  } catch {
    return EMPTY_ARCHIVE;
  }
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadArchive(ownerId: string, storage?: KeyValueStorage | null): ConversationArchive {
  const store = storage ?? (typeof localStorage === 'undefined' ? null : localStorage);
  if (!store) return EMPTY_ARCHIVE;
  try {
    return parseArchive(store.getItem(archiveStorageKey(ownerId)));
  } catch {
    return EMPTY_ARCHIVE;
  }
}

export function saveArchive(
  ownerId: string,
  archive: ConversationArchive,
  storage?: KeyValueStorage | null,
): void {
  const store = storage ?? (typeof localStorage === 'undefined' ? null : localStorage);
  if (!store) return;
  const pruned = pruneArchive(archive);
  try {
    store.setItem(archiveStorageKey(ownerId), JSON.stringify(pruned));
  } catch {
    const tighter: ConversationArchive = {
      ...pruned,
      conversations: pruned.conversations.slice(0, 12).map(item => ({
        ...item,
        messages: compactMessages(item.messages.slice(-24)),
      })),
    };
    try {
      store.setItem(archiveStorageKey(ownerId), JSON.stringify(pruneArchive(tighter)));
    } catch {
      /* quota exhausted */
    }
  }
}

export function upsertConversation(
  archive: ConversationArchive,
  conversation: StoredConversation,
): ConversationArchive {
  if (conversation.messages.length === 0) {
    return {
      ...archive,
      activeId: conversation.id,
      conversations: archive.conversations.filter(item => item.id !== conversation.id),
    };
  }
  const next = archive.conversations.filter(item => item.id !== conversation.id);
  next.unshift(conversation);
  return pruneArchive({ version: ARCHIVE_VERSION, activeId: conversation.id, conversations: next });
}
