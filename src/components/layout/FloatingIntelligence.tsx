import React, { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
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
 * Compact dock for the assistant. Icon opens a side drawer on chat,
 * with quieter tabs for recommendations and approvals.
 */
export const FloatingIntelligence: React.FC = () => {
  const { dir, t } = useLocale();
  const { path } = useRouter();
  const mention = useOptionalAiMention();
  const [isOpen, setIsOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<IntelTab>('assistant');
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hideLauncher = path.startsWith('/intelligence');

  useEffect(() => {
    if (!mention || mention.assistantOpenNonce === 0) return;
    if (path.startsWith('/intelligence')) return;
    setPanelTab('assistant');
    setIsOpen(true);
    // Open only when a new mention is created.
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

  const close = () => setIsOpen(false);
  const openChat = () => {
    setPanelTab('assistant');
    setIsOpen(true);
  };

  const tabs: Array<{ id: IntelTab; label: string; count?: number }> = [
    { id: 'assistant', label: t('intel.tabAssistant') },
    { id: 'plan', label: t('intel.tabPlan') },
    {
      id: 'approvals',
      label: t('intel.tabApprovals'),
      count: pendingApprovals > 0 ? pendingApprovals : undefined,
    },
  ];

  const panel = isOpen
    ? createPortal(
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
                />
              </Suspense>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  if (hideLauncher && !isOpen) return null;

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={openChat}
          aria-haspopup="dialog"
          aria-expanded={false}
          aria-label={t('intel.launcher')}
          title={t('intel.launcher')}
          className="relative fixed bottom-[5.25rem] end-4 z-[55] inline-flex size-12 cursor-pointer items-center justify-center rounded-md bg-navy text-text-on-dark shadow-md transition-colors duration-150 hover:bg-navy-hover md:bottom-6 md:end-6"
        >
          <HesabiAgentMark className="size-7" />
          {pendingApprovals > 0 && (
            <span className="absolute -top-1 -start-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-bold text-text-on-brand ltr-isolate">
              {pendingApprovals > 9 ? '9+' : pendingApprovals}
            </span>
          )}
        </button>
      )}
      {panel}
    </>
  );
};
