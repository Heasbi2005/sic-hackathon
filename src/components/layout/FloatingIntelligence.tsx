import React, { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X } from 'lucide-react';
import { HesabiAgentMark } from '../brand/HesabiAgentMark';
import { useLocale } from '../../context/LocaleContext';
import { useOptionalAiMention } from '../../context/AiMentionContext';
import { useRouter } from '../../router/Router';
import { Skeleton } from '../ui';
import { fetchApprovals } from '../agent/client';
import type { IntelTab } from '../../pages/IntelligencePage';

const IntelligencePage = lazy(() =>
  import('../../pages/IntelligencePage').then(m => ({ default: m.IntelligencePage }))
);

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/**
 * Assistant drawer. Opened from the sidebar (and mention actions), not a floating FAB.
 */
export const FloatingIntelligence: React.FC = () => {
  const { dir, t } = useLocale();
  const { path, navigate } = useRouter();
  const mention = useOptionalAiMention();
  const [panelTab, setPanelTab] = useState<IntelTab>('assistant');
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [readyCount, setReadyCount] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const isOpen = Boolean(mention?.isAssistantOpen);

  useEffect(() => {
    if (!mention || mention.assistantOpenNonce === 0) return;
    setPanelTab('assistant');
    if (path.startsWith('/intelligence')) {
      navigate('/intelligence');
      mention.setAssistantOpen(false);
      return;
    }
    mention.setAssistantOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nonce is the trigger
  }, [mention?.assistantOpenNonce]);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    let alive = true;
    void fetchApprovals('pending_approval')
      .then(res => {
        if (alive) setPendingApprovals((res.items ?? []).length);
      })
      .catch(() => {
        /* badge is best-effort */
      });
    return () => {
      alive = false;
    };
  }, [isOpen, panelTab]);

  const close = () => mention?.setAssistantOpen(false);

  const tabs: Array<{ id: IntelTab; label: string; count?: number }> = [
    { id: 'assistant', label: t('intel.tabAssistant') },
    { id: 'plan', label: t('intel.tabPlan') },
    {
      id: 'approvals',
      label: t('intel.tabApprovals'),
      count: pendingApprovals + readyCount > 0 ? pendingApprovals + readyCount : undefined,
    },
  ];

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[55]" dir={dir}>
      <button
        type="button"
        aria-label={t('intel.launcherClose')}
        className="absolute inset-0 cursor-pointer bg-black/30"
        onClick={close}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="absolute inset-0 flex flex-col bg-surface-page outline-none md:inset-y-3 md:end-3 md:start-auto md:w-[min(640px,calc(100vw-1.5rem))] md:rounded-lg md:border md:border-border-default md:shadow-lg"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
            return;
          }
          if (event.key !== 'Tab' || !panelRef.current) return;
          const controls = Array.from(
            panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
          ).filter(el => el.offsetParent !== null);
          if (controls.length === 0) return;
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
      >
        <div className="shrink-0 border-b border-border-default bg-surface-card">
          <div className="flex items-center gap-3 px-4 py-2.5">
            <HesabiAgentMark className="size-8 shrink-0" />
            <div className="min-w-0 flex-1 text-start">
              <h2 id={titleId} className="truncate text-[15px] font-semibold text-text-heading">
                {t('intel.launcherName')}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                close();
                navigate('/intelligence');
              }}
              className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border-default px-2.5 text-xs font-medium text-text-body transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading"
              aria-label={t('intel.ws.openWorkspace')}
              title={t('intel.ws.openWorkspace')}
            >
              <Maximize2 className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('intel.ws.openWorkspace')}</span>
            </button>
            <button
              type="button"
              onClick={close}
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading"
              aria-label={t('intel.launcherClose')}
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <nav
            role="tablist"
            aria-label={t('intel.launcherName')}
            className="flex items-center gap-5 overflow-x-auto px-4"
          >
            {tabs.map(tab => {
              const active = panelTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPanelTab(tab.id)}
                  className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-0.5 text-sm transition-colors duration-150 ${
                    active
                      ? 'border-text-heading font-semibold text-text-heading'
                      : 'border-transparent font-medium text-text-muted hover:text-text-heading'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-text-muted ltr-isolate">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-3 md:px-4">
          <Suspense
            fallback={
              <div role="status" aria-label={t('shell.pageLoading')} className="space-y-4 p-4">
                <Skeleton className="h-10 w-56" />
                <Skeleton className="h-56 w-full" />
              </div>
            }
          >
            <IntelligencePage
              embedded
              panelTab={panelTab}
              onPanelTabChange={setPanelTab}
              onReadyCount={setReadyCount}
            />
          </Suspense>
        </div>
      </div>
    </div>,
    document.body
  );
};
