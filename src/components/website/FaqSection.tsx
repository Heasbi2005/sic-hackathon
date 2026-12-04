import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';

export const FaqSection: React.FC = () => {
  const { t } = useLocale();
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const items = [
    { q: t('web.faq.q1'), a: t('web.faq.a1') },
    { q: t('web.faq.q2'), a: t('web.faq.a2') },
    { q: t('web.faq.q3'), a: t('web.faq.a3') },
    { q: t('web.faq.q4'), a: t('web.faq.a4') },
    { q: t('web.faq.q5'), a: t('web.faq.a5') },
    { q: t('web.faq.q6'), a: t('web.faq.a6') },
  ];

  return (
    <section id="faq" className="bg-surface-page py-14 lg:py-24">
      <div className="mx-auto max-w-[880px] px-4 sm:px-6 space-y-8">
        <h2 className="text-center text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
          {t('web.faq.title')}
        </h2>

        <div className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-card shadow-xs">
          {items.map((item, idx) => {
            const isOpen = openIndex === idx;
            const panelId = `faq-panel-${idx}`;
            const buttonId = `faq-button-${idx}`;

            return (
              <div key={idx}>
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenIndex(prev => (prev === idx ? null : idx))}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5 text-start font-semibold text-sm sm:text-base text-text-heading hover:bg-surface-muted/50 transition-colors cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`size-4.5 shrink-0 text-text-muted transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-brand-600' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  hidden={!isOpen}
                  className="px-5 pb-5 sm:px-6 text-sm leading-relaxed text-text-body text-start"
                >
                  {item.a}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
