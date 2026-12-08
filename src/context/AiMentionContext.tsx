import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from '../router/Router';

export interface AiMentionSection {
  title: string;
  summary: string;
  path: string;
}

interface AiMentionContextValue {
  mentionMode: boolean;
  setMentionMode: (next: boolean) => void;
  mentionedSection: AiMentionSection | null;
  setMentionedSection: (section: AiMentionSection | null) => void;
  assistantOpenNonce: number;
  isAssistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  openAssistant: (section?: AiMentionSection | null) => void;
  openAssistantWithSection: (section: AiMentionSection) => void;
}

const AiMentionContext = createContext<AiMentionContextValue | null>(null);

function isMentionUi(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('[data-ai-mention-ui]'));
}

function findMentionRegion(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  if (isMentionUi(target)) return null;
  if (target.closest('header, aside, [role="dialog"]')) return null;
  return target.closest<HTMLElement>(
    '[data-ai-section], [data-ai-page], section, article, form, table, [role="region"]'
  );
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function extractSection(el: HTMLElement, path: string): AiMentionSection {
  const title =
    el.getAttribute('data-ai-title') ||
    el.querySelector('h1, h2, h3, [data-ai-heading]')?.textContent ||
    document.querySelector('h1')?.textContent ||
    'هذا الجزء من الشاشة';
  const explicit = el.getAttribute('data-ai-summary');
  const summary = cleanText(explicit || el.innerText || '').slice(0, 900);
  return {
    title: cleanText(title).slice(0, 80),
    summary,
    path,
  };
}

export const AiMentionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { path } = useRouter();
  const [mentionMode, setMentionMode] = useState(false);
  const [mentionedSection, setMentionedSection] = useState<AiMentionSection | null>(null);
  const [assistantOpenNonce, setAssistantOpenNonce] = useState(0);
  const [isAssistantOpen, setAssistantOpen] = useState(false);
  const [hoverEl, setHoverEl] = useState<HTMLElement | null>(null);

  const openAssistant = useCallback((section?: AiMentionSection | null) => {
    setMentionedSection(section ?? null);
    setMentionMode(false);
    setHoverEl(null);
    if (!path.startsWith('/intelligence')) {
      setAssistantOpen(true);
    }
    setAssistantOpenNonce(n => n + 1);
  }, [path]);

  const openAssistantWithSection = useCallback(
    (section: AiMentionSection) => {
      openAssistant(section);
    },
    [openAssistant]
  );

  useEffect(() => {
    if (!mentionMode) {
      setHoverEl(null);
      return;
    }

    const onMove = (event: MouseEvent) => {
      setHoverEl(findMentionRegion(event.target));
    };
    const onClick = (event: MouseEvent) => {
      if (isMentionUi(event.target)) return;
      const region = findMentionRegion(event.target);
      if (!region) return;
      event.preventDefault();
      event.stopPropagation();
      openAssistantWithSection(extractSection(region, path));
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMentionMode(false);
        setHoverEl(null);
      }
    };

    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = 'crosshair';
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.cursor = previousCursor;
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [mentionMode, openAssistantWithSection, path]);

  const hoverBox = hoverEl?.getBoundingClientRect();

  const value = useMemo(
    () => ({
      mentionMode,
      setMentionMode,
      mentionedSection,
      setMentionedSection,
      assistantOpenNonce,
      isAssistantOpen,
      setAssistantOpen,
      openAssistant,
      openAssistantWithSection,
    }),
    [
      mentionMode,
      mentionedSection,
      assistantOpenNonce,
      isAssistantOpen,
      openAssistant,
      openAssistantWithSection,
    ]
  );

  return (
    <AiMentionContext.Provider value={value}>
      {children}
      {mentionMode && hoverBox && (
        <div
          data-ai-mention-ui="highlight"
          aria-hidden="true"
          className="pointer-events-none fixed z-[70] rounded-lg border-2 border-brand-600 bg-brand-600/8"
          style={{
            top: hoverBox.top - 4,
            left: hoverBox.left - 4,
            width: hoverBox.width + 8,
            height: hoverBox.height + 8,
          }}
        />
      )}
    </AiMentionContext.Provider>
  );
};

export function useAiMention(): AiMentionContextValue {
  const ctx = useContext(AiMentionContext);
  if (!ctx) {
    throw new Error('useAiMention must be used inside AiMentionProvider');
  }
  return ctx;
}

export function useOptionalAiMention(): AiMentionContextValue | null {
  return useContext(AiMentionContext);
}
