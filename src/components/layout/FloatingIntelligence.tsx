import React, { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { HesabiAgentMark } from '../brand/HesabiAgentMark';
import { useLocale } from '../../context/LocaleContext';
import { useOptionalAiMention } from '../../context/AiMentionContext';
import { useRouter } from '../../router/Router';
import { Skeleton } from '../ui';

const IntelligencePage = lazy(() =>
  import('../../pages/IntelligencePage').then(m => ({ default: m.IntelligencePage }))
);

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/**
 * Always-available entry to the assistant and inventory plan.
 * Stays outside the sidebar so the current section remains underneath.
 */
export const FloatingIntelligence: React.FC = () => {
  const { dir, t } = useLocale();
  const { path, navigate } = useRouter();
  const mention = useOptionalAiMention();
  const [isOpen, setIsOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!mention || mention.assistantOpenNonce === 0) return;
    if (path.startsWith('/intelligence')) {
      navigate('/intelligence?tab=assistant');
      return;
    }
    setIsOpen(true);
    // Open only when a new mention is created, not on every route change.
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

  const close = () => setIsOpen(false);

  const panel = isOpen
    ? createPortal(
        <div className="fixed inset-0 z-[55]" dir={dir}>
          <button
            type="button"
            aria-label={t('intel.launcherClose')}
            className="absolute inset-0 cursor-pointer bg-black/45"
            onClick={close}
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className="absolute inset-0 flex flex-col bg-surface-page shadow-lg outline-none md:inset-y-3 md:end-3 md:start-auto md:w-[min(960px,calc(100vw-1.5rem))] md:rounded-xl md:border md:border-border-default"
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
            <div className="flex items-center justify-between gap-3 border-b border-border-dark-subtle bg-surface-sidebar px-4 py-3 text-text-on-dark">
              <div className="flex min-w-0 items-center gap-3">
                <HesabiAgentMark className="size-11 shrink-0" />
                <div className="min-w-0 text-start">
                  <h2 id={titleId} className="truncate text-base font-semibold leading-5">
                    {t('intel.launcherName')}
                  </h2>
                  <p className="truncate text-xs font-medium text-text-on-dark-muted">
                    {t('intel.launcherHint')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={close}
                className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-on-dark-muted transition-colors duration-150 hover:bg-surface-sidebar-hover hover:text-text-on-dark"
                aria-label={t('intel.launcherClose')}
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6">
              <Suspense
                fallback={
                  <div role="status" aria-label={t('shell.pageLoading')} className="space-y-4">
                    <Skeleton className="h-10 w-56" />
                    <Skeleton className="h-56 w-full" />
                  </div>
                }
              >
                <IntelligencePage embedded />
              </Suspense>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={false}
          aria-label={t('intel.launcher')}
          className="fixed bottom-[4.75rem] end-4 z-[55] flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-border-dark-subtle bg-surface-sidebar text-text-on-dark shadow-lg transition-colors duration-150 hover:bg-surface-sidebar-hover md:bottom-6 md:end-6"
        >
          <span className="flex items-center gap-3 py-2 ps-2 pe-4">
            <HesabiAgentMark className="size-12 shrink-0" />
            <span className="flex min-w-0 flex-col items-start text-start">
              <span className="text-sm font-semibold leading-5">{t('intel.launcherName')}</span>
              <span className="text-xs font-medium leading-4 text-text-on-dark-muted">
                {t('intel.launcherHint')}
              </span>
            </span>
          </span>
          <span aria-hidden="true" className="h-1 w-full bg-accent-yellow" />
        </button>
      )}
      {panel}
    </>
  );
};
