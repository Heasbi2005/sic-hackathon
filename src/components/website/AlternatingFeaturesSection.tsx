import React from 'react';
import { ArrowRight, Bot, ShieldCheck } from 'lucide-react';
import { Button, StatusPill } from '../ui';
import { ScrollReveal } from './ScrollReveal';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

const tickIcon = `${import.meta.env.BASE_URL}assets/icons/tick.svg`;

export const AlternatingFeaturesSection: React.FC = () => {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();

  const batches = [
    {
      code: 'BATCH-2409',
      product: locale === 'ar' ? 'لبن كامل الدسم 1 لتر' : 'Whole Milk 1L',
      date: '2027-04-15',
      qty: '140',
      tone: 'closed' as const,
      status: locale === 'ar' ? 'آمن' : 'Safe',
    },
    {
      code: 'BATCH-2318',
      product: locale === 'ar' ? 'زبادي طبيعي' : 'Plain Yogurt',
      date: '2026-12-22',
      qty: '36',
      tone: 'pending' as const,
      status: locale === 'ar' ? 'قريب الانتهاء' : 'Near expiry',
    },
    {
      code: 'BATCH-2204',
      product: locale === 'ar' ? 'عصير تفاح 250 مل' : 'Apple Juice 250ml',
      date: '2026-11-30',
      qty: '18',
      tone: 'cancelled' as const,
      status: locale === 'ar' ? 'منتهي' : 'Expired',
    },
  ];

  const invoices = [
    {
      id: 'INV-1042',
      party: locale === 'ar' ? 'أسواق السلام' : 'Al-Salam Market',
      amount: '12,400 EGP',
      tone: 'closed' as const,
      status: locale === 'ar' ? 'مدفوعة' : 'Paid',
    },
    {
      id: 'INV-1041',
      party: locale === 'ar' ? 'شركة الهدى للتجارة' : 'Al-Huda Trading',
      amount: '8,750 EGP',
      tone: 'pending' as const,
      status: locale === 'ar' ? 'جزئية' : 'Partial',
    },
    {
      id: 'INV-1040',
      party: locale === 'ar' ? 'مخزن النصر' : 'Al-Nasr Store',
      amount: '19,200 EGP',
      tone: 'confirmed' as const,
      status: locale === 'ar' ? 'آجل' : 'Credit',
    },
  ];

  const steps = [
    { num: '1', title: t('web.how.s1Title'), desc: t('web.how.s1Desc') },
    { num: '2', title: t('web.how.s2Title'), desc: t('web.how.s2Desc') },
    { num: '3', title: t('web.how.s3Title'), desc: t('web.how.s3Desc') },
    { num: '4', title: t('web.how.s4Title'), desc: t('web.how.s4Desc') },
    { num: '5', title: t('web.how.s5Title'), desc: t('web.how.s5Desc') },
  ];

  const trustPoints = [
    t('web.trust.t1'),
    t('web.trust.t2'),
    t('web.trust.t3'),
    t('web.trust.t4'),
    t('web.trust.t5'),
  ];

  return (
    <section id="how-it-works" className="scroll-mt-20 bg-surface-page py-14 lg:py-24">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 space-y-20 lg:space-y-28">
        {/* 7. How It Works — 5-Step Journey */}
        <div className="space-y-10">
          <ScrollReveal variant="fade-up" className="mx-auto max-w-2xl text-center">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.how.title')}
            </h2>
          </ScrollReveal>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5 text-start">
            {steps.map(step => (
              <div
                key={step.num}
                className="rounded-xl border border-border-default bg-surface-card p-5 shadow-xs space-y-2.5"
              >
                <span className="inline-flex size-7 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700 ltr-isolate">
                  {step.num}
                </span>
                <h3 className="text-sm font-semibold text-text-heading">{step.title}</h3>
                <p className="text-xs leading-relaxed text-text-muted">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* A. Reduce Waste Before Expiry */}
        <div id="feature-batches" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-14">
          <ScrollReveal variant="scale-in" className="lg:col-span-6 rounded-xl bg-surface-cream p-6 sm:p-8 border border-border-default">
            <div className="rounded-lg bg-surface-card border border-border-default shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-border-default pb-3">
                <span className="text-sm font-bold text-text-heading">
                  {locale === 'ar' ? 'حالة التشغيلات (FEFO)' : 'Batch Expiry Queue (FEFO)'}
                </span>
                <span className="text-xs font-medium text-text-muted ltr-isolate">3 batches</span>
              </div>
              <div className="divide-y divide-border-default">
                {batches.map(batch => (
                  <div key={batch.code} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 text-start">
                      <p className="text-sm font-semibold text-text-heading truncate">{batch.product}</p>
                      <p className="text-xs text-text-muted ltr-isolate">
                        {batch.code} · {batch.date} · {batch.qty} pcs
                      </p>
                    </div>
                    <StatusPill status={batch.tone} label={batch.status} />
                  </div>
                ))}
              </div>
            </div>
          </ScrollReveal>

          <ScrollReveal variant="fade-up" delay={0.1} className="lg:col-span-6 space-y-5 text-start">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.alt1.title')}
            </h2>
            <p className="text-base leading-7 text-text-body">{t('web.alt1.body')}</p>
            <ul className="space-y-2.5">
              {(['web.alt1.b1', 'web.alt1.b2', 'web.alt1.b3', 'web.alt1.b4'] as const).map(key => (
                <li key={key} className="flex items-start gap-2.5 text-sm text-text-body">
                  <img src={tickIcon} alt="" aria-hidden="true" className="size-4.5 shrink-0 mt-0.5" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
            <a
              href="/#feature-invoices"
              onClick={e => {
                e.preventDefault();
                navigate('/#feature-invoices');
              }}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
            >
              <span>{t('web.alt.learnMore')}</span>
              <ArrowRight className="size-4 rtl-flip" aria-hidden="true" />
            </a>
          </ScrollReveal>
        </div>

        {/* B. Invoices, payments and returns (mirrored on desktop) */}
        <div id="feature-invoices" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-14">
          <ScrollReveal variant="scale-in" className="lg:col-span-6 lg:order-2 rounded-xl bg-surface-cream p-6 sm:p-8 border border-border-default">
            <div className="rounded-lg bg-surface-card border border-border-default shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-border-default pb-3">
                <span className="text-sm font-bold text-text-heading">
                  {locale === 'ar' ? 'جميع الفواتير' : 'All Invoices'}
                </span>
                <span className="text-xs font-medium text-text-muted">
                  {locale === 'ar' ? 'آخر العمليات' : 'Recent'}
                </span>
              </div>
              <div className="divide-y divide-border-default">
                {invoices.map(inv => (
                  <div key={inv.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 text-start">
                      <p className="text-sm font-semibold text-text-heading truncate">{inv.party}</p>
                      <p className="text-xs text-text-muted ltr-isolate">
                        {inv.id} · {inv.amount}
                      </p>
                    </div>
                    <StatusPill status={inv.tone} label={inv.status} />
                  </div>
                ))}
              </div>
            </div>
          </ScrollReveal>

          <ScrollReveal variant="fade-up" delay={0.1} className="lg:col-span-6 lg:order-1 space-y-5 text-start">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.alt2.title')}
            </h2>
            <p className="text-base leading-7 text-text-body">{t('web.alt2.body')}</p>
            <ul className="space-y-2.5">
              {(['web.alt2.b1', 'web.alt2.b2', 'web.alt2.b3', 'web.alt2.b4'] as const).map(key => (
                <li key={key} className="flex items-start gap-2.5 text-sm text-text-body">
                  <img src={tickIcon} alt="" aria-hidden="true" className="size-4.5 shrink-0 mt-0.5" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
            <a
              href="/#feature-ai"
              onClick={e => {
                e.preventDefault();
                navigate('/#feature-ai');
              }}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
            >
              <span>{t('web.alt.learnMore')}</span>
              <ArrowRight className="size-4 rtl-flip" aria-hidden="true" />
            </a>
          </ScrollReveal>
        </div>

        {/* C. AI Assistant that proposes. You approve. */}
        <div id="feature-ai" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-14">
          <ScrollReveal variant="scale-in" className="lg:col-span-6 rounded-xl bg-surface-cream p-6 sm:p-8 border border-border-default">
            <div className="rounded-lg bg-surface-card border border-border-default shadow-sm p-5 space-y-4 text-start">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="size-8 rounded-md bg-brand-50 text-brand-600 inline-flex items-center justify-center">
                    <Bot className="size-4.5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-text-heading">
                      {locale === 'ar' ? 'اقتراح تسوية مخزون' : 'Proposed Stock Adjustment'}
                    </p>
                    <p className="text-xs text-text-muted">
                      {locale === 'ar' ? 'بانتظار مراجعة المدير' : 'Awaiting admin review'}
                    </p>
                  </div>
                </div>
                <StatusPill status="pending" label={locale === 'ar' ? 'معلّق' : 'Pending'} />
              </div>

              <div className="rounded-md bg-surface-page border border-border-default p-3 text-xs space-y-1">
                <p className="font-semibold text-text-heading">
                  {locale === 'ar' ? 'الصنف: مياه معدنية 1.5 لتر' : 'Item: Mineral Water 1.5L'}
                </p>
                <p className="text-text-muted ltr-isolate">
                  {locale === 'ar' ? 'الرصيد الحالي: 20 ← المقترح: 18 (-2 قطعة تالفة)' : 'Current: 20 -> Proposed: 18 (-2 damaged)'}
                </p>
              </div>

              <div aria-hidden="true" className="flex items-center gap-2.5 pt-1">
                <Button variant="primary" size="sm" tabIndex={-1} className="pointer-events-none">
                  {locale === 'ar' ? 'اعتماد وتنفيذ' : 'Approve'}
                </Button>
                <Button variant="outline" size="sm" tabIndex={-1} className="pointer-events-none">
                  {locale === 'ar' ? 'رفض' : 'Reject'}
                </Button>
              </div>
            </div>
          </ScrollReveal>

          <ScrollReveal variant="fade-up" delay={0.1} className="lg:col-span-6 space-y-5 text-start">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.alt3.title')}
            </h2>
            <p className="text-base leading-7 text-text-body">{t('web.alt3.body')}</p>
            <ul className="space-y-2.5">
              {(['web.alt3.b1', 'web.alt3.b2', 'web.alt3.b3', 'web.alt3.b4'] as const).map(key => (
                <li key={key} className="flex items-start gap-2.5 text-sm text-text-body">
                  <img src={tickIcon} alt="" aria-hidden="true" className="size-4.5 shrink-0 mt-0.5" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
            <a
              href="/#pricing"
              onClick={e => {
                e.preventDefault();
                navigate('/#pricing');
              }}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
            >
              <span>{t('web.alt.learnMore')}</span>
              <ArrowRight className="size-4 rtl-flip" aria-hidden="true" />
            </a>
          </ScrollReveal>
        </div>

        {/* 8. Human Control, Trust & Security */}
        <ScrollReveal
          variant="fade-up"
          className="rounded-2xl border border-border-default bg-surface-cream p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 items-center gap-8"
        >
          <div className="lg:col-span-6 space-y-4 text-start">
            <span className="inline-flex size-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </span>
            <h2 className="text-[26px] leading-[34px] sm:text-[34px] sm:leading-[42px] font-semibold text-text-heading">
              {t('web.trust.title')}
            </h2>
            <p className="text-base leading-7 text-text-body">
              {t('web.trust.subtitle')}
            </p>
          </div>
          <ul className="lg:col-span-6 space-y-3 text-start">
            {trustPoints.map(point => (
              <li
                key={point}
                className="flex items-start gap-2.5 rounded-lg border border-border-default bg-surface-card p-3.5 text-sm font-medium text-text-heading shadow-xs"
              >
                <img src={tickIcon} alt="" aria-hidden="true" className="size-4.5 shrink-0 mt-0.5" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </ScrollReveal>
      </div>
    </section>
  );
};
