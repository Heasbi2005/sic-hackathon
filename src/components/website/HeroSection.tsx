import React from 'react';
import { AlertTriangle, Clock, FileText, TrendingUp } from 'lucide-react';
import { AssetSlot } from '../common/AssetSlot';
import { Button, StatusPill } from '../ui';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

export const HeroSection: React.FC = () => {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();

  return (
    <section className="bg-brand-50 py-14 lg:py-24">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12">
        {/* Start column */}
        <div className="lg:col-span-6 space-y-6 text-start">
          <h1 className="text-[36px] leading-[44px] sm:text-[50px] sm:leading-[58px] font-bold text-text-heading tracking-tight">
            {t('web.hero.h1Lead')}{' '}
            <span className="text-brand-600">{t('web.hero.h1Accent')}</span>
          </h1>
          <p className="text-base leading-7 text-text-body max-w-xl">
            {t('web.hero.subtitle')}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button variant="primary" size="lg" onClick={() => navigate('/signup')}>
              {t('web.hero.primaryCta')}
            </Button>
            <Button
              variant="outline"
              size="lg"
              onClick={() => navigate('/#how-it-works')}
            >
              {t('web.hero.secondaryCta')}
            </Button>
          </div>
        </div>

        {/* End column: AssetSlot + floating decorative stat cards */}
        <div className="lg:col-span-6 relative">
          <AssetSlot name="home-hero" aspectRatio="4 / 3" priority className="shadow-sm" />

          {/* Decorative stat overlay cards */}
          <div
            aria-hidden="true"
            className="mt-4 grid grid-cols-2 gap-3 sm:mt-0 sm:block"
          >
            {/* Card 1: Mini sales invoice */}
            <div className="sm:absolute sm:-top-4 sm:start-4 sm:w-56 rounded-lg bg-surface-card p-3.5 shadow-sm border border-border-default">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="size-7 rounded-full bg-brand-50 text-brand-600 inline-flex items-center justify-center shrink-0">
                    <FileText className="size-3.5" />
                  </span>
                  <span className="text-xs font-bold text-text-heading truncate ltr-isolate">
                    {t('web.hero.cardInvoice')}
                  </span>
                </div>
                <StatusPill status="closed" label={t('web.hero.cardInvoiceStatus')} showDot={false} />
              </div>
              <div className="space-y-1 text-[11px] text-text-muted">
                <div className="flex items-center justify-between">
                  <span>{locale === 'ar' ? 'كرتونة مشروبات' : 'Beverage carton'}</span>
                  <span className="font-semibold text-text-heading ltr-isolate">12 × 180</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>{locale === 'ar' ? 'زيت طعام 1 لتر' : 'Cooking oil 1L'}</span>
                  <span className="font-semibold text-text-heading ltr-isolate">24 × 85</span>
                </div>
              </div>
            </div>

            {/* Card 2: Total sales SVG donut */}
            <div className="sm:absolute sm:top-6 sm:-end-3 sm:w-44 rounded-lg bg-surface-card p-3.5 shadow-sm border border-border-default flex items-center gap-3">
              <svg viewBox="0 0 36 36" className="size-11 shrink-0 -rotate-90">
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="var(--color-border-default)"
                  strokeWidth="4.5"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="var(--color-brand-600)"
                  strokeWidth="4.5"
                  strokeDasharray="56 88"
                  strokeLinecap="round"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="var(--color-success)"
                  strokeWidth="4.5"
                  strokeDasharray="22 88"
                  strokeDashoffset="-58"
                  strokeLinecap="round"
                />
              </svg>
              <div className="min-w-0 text-start">
                <div className="flex items-center gap-1 text-[11px] text-text-muted">
                  <TrendingUp className="size-3 text-success-text shrink-0" />
                  <span className="truncate">{t('web.hero.cardSales')}</span>
                </div>
                <p className="text-sm font-bold text-text-heading ltr-isolate">48,250 EGP</p>
              </div>
            </div>

            {/* Card 3: Near-expiry batches */}
            <div className="sm:absolute sm:-bottom-4 sm:start-6 rounded-lg bg-surface-card px-3.5 py-2.5 shadow-sm border border-border-default flex items-center gap-2.5">
              <span className="size-8 rounded-full bg-warning-bg text-warning-text inline-flex items-center justify-center shrink-0">
                <Clock className="size-4" />
              </span>
              <div className="text-start">
                <p className="text-[11px] text-text-muted">{t('web.hero.cardExpiring')}</p>
                <p className="text-sm font-bold text-text-heading ltr-isolate">12</p>
              </div>
            </div>

            {/* Card 4: Low-stock items */}
            <div className="sm:absolute sm:bottom-4 sm:end-4 rounded-lg bg-surface-card px-3.5 py-2.5 shadow-sm border border-border-default flex items-center gap-2.5">
              <span className="size-8 rounded-full bg-danger-bg text-danger-text inline-flex items-center justify-center shrink-0">
                <AlertTriangle className="size-4" />
              </span>
              <div className="text-start">
                <p className="text-[11px] text-text-muted">{t('web.hero.cardLowStock')}</p>
                <p className="text-sm font-bold text-text-heading ltr-isolate">7</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
