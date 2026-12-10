import React from 'react';
import {
  Bot,
  CheckCircle2,
  Compass,
  FileSpreadsheet,
  Lightbulb,
  ListChecks,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Badge, StatusPill } from '../ui';
import { ScrollReveal, ScrollStagger, ScrollStaggerItem } from './ScrollReveal';
import { useLocale } from '../../context/LocaleContext';

export const AiIntelligenceSection: React.FC = () => {
  const { t } = useLocale();

  const capabilities = [
    {
      icon: Compass,
      title: t('web.ai.cap1Title'),
      desc: t('web.ai.cap1Desc'),
    },
    {
      icon: Lightbulb,
      title: t('web.ai.cap2Title'),
      desc: t('web.ai.cap2Desc'),
    },
    {
      icon: ListChecks,
      title: t('web.ai.cap3Title'),
      desc: t('web.ai.cap3Desc'),
    },
  ];

  const examples = [
    {
      title: t('web.ai.ex1Title'),
      issue: t('web.ai.ex1Issue'),
      rec: t('web.ai.ex1Rec'),
      status: t('web.ai.ex1Status'),
    },
    {
      title: t('web.ai.ex2Title'),
      issue: t('web.ai.ex2Issue'),
      rec: t('web.ai.ex2Rec'),
      status: t('web.ai.ex2Status'),
    },
    {
      title: t('web.ai.ex3Title'),
      issue: t('web.ai.ex3Issue'),
      rec: t('web.ai.ex3Rec'),
      status: t('web.ai.ex3Status'),
    },
  ];

  const outcomes = [
    {
      icon: ShieldAlert,
      title: t('web.outcomes.o1Title'),
      desc: t('web.outcomes.o1Desc'),
    },
    {
      icon: ShoppingCart,
      title: t('web.outcomes.o2Title'),
      desc: t('web.outcomes.o2Desc'),
    },
    {
      icon: TrendingUp,
      title: t('web.outcomes.o3Title'),
      desc: t('web.outcomes.o3Desc'),
    },
    {
      icon: Wallet,
      title: t('web.outcomes.o4Title'),
      desc: t('web.outcomes.o4Desc'),
    },
  ];

  return (
    <>
      {/* 4. AI Intelligence */}
      <section id="ai-intelligence" className="scroll-mt-20 bg-surface-dark text-text-on-dark py-16 lg:py-24">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 space-y-12">
          <ScrollReveal variant="fade-up" className="mx-auto max-w-3xl text-center space-y-4">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-600/20 border border-brand-500/30 px-3 py-1 text-xs font-semibold text-accent-yellow">
              <Bot className="size-3.5" aria-hidden="true" />
              <span>{t('web.ai.eyebrow')}</span>
            </span>
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-on-dark">
              {t('web.ai.title')}
            </h2>
            <p className="text-base leading-7 text-text-on-dark-muted">
              {t('web.ai.subtitle')}
            </p>
          </ScrollReveal>

          {/* 4-Stage Product Loop: Capture → Analyze → Recommend → Approve */}
          <div className="space-y-4">
            <p className="text-center text-xs font-semibold uppercase tracking-wide text-text-on-dark-muted">
              {t('web.ai.loopTitle')}
            </p>
            <ScrollStagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { icon: FileSpreadsheet, title: t('web.ai.loop1Title'), desc: t('web.ai.loop1Desc') },
                { icon: SlidersHorizontal, title: t('web.ai.loop2Title'), desc: t('web.ai.loop2Desc') },
                { icon: Lightbulb, title: t('web.ai.loop3Title'), desc: t('web.ai.loop3Desc') },
                { icon: ShieldCheck, title: t('web.ai.loop4Title'), desc: t('web.ai.loop4Desc') },
              ].map(step => {
                const Icon = step.icon;
                return (
                  <ScrollStaggerItem
                    key={step.title}
                    className="rounded-xl border border-border-dark bg-surface-card/5 p-5 text-start space-y-2.5"
                  >
                    <span className="size-9 rounded-lg bg-brand-600/20 text-accent-yellow inline-flex items-center justify-center">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="text-sm font-semibold text-text-on-dark">{step.title}</h3>
                    <p className="text-xs leading-relaxed text-text-on-dark-muted">{step.desc}</p>
                  </ScrollStaggerItem>
                );
              })}
            </ScrollStagger>
          </div>

          {/* 3 Capabilities: Understand, Recommend, Plan */}
          <ScrollStagger className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {capabilities.map(cap => {
              const Icon = cap.icon;
              return (
                <ScrollStaggerItem
                  key={cap.title}
                  className="rounded-xl border border-border-dark bg-surface-card/5 p-6 text-start space-y-3"
                >
                  <span className="size-10 rounded-lg bg-brand-600/20 text-accent-yellow inline-flex items-center justify-center">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="text-lg font-semibold text-text-on-dark">{cap.title}</h3>
                  <p className="text-sm leading-relaxed text-text-on-dark-muted">{cap.desc}</p>
                </ScrollStaggerItem>
              );
            })}
          </ScrollStagger>

          {/* 3 Illustrative AI Example Cards */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-text-on-dark-muted">{t('web.ai.exLabel')}</p>
              <Badge variant="neutral">{t('web.hero.sampleBadge')}</Badge>
            </div>
            <ScrollStagger className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {examples.map(ex => (
                <ScrollStaggerItem
                  key={ex.title}
                  className="rounded-xl border border-border-default bg-surface-card text-text-body p-5 shadow-sm flex flex-col justify-between gap-4 text-start"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-text-heading">{ex.title}</h4>
                      <StatusPill status="pending" label={ex.status} />
                    </div>
                    <p className="text-xs text-text-muted leading-relaxed">{ex.issue}</p>
                    <div className="rounded-lg bg-brand-50/70 border border-brand-500/15 p-3 text-xs text-text-heading leading-relaxed">
                      {ex.rec}
                    </div>
                  </div>
                </ScrollStaggerItem>
              ))}
            </ScrollStagger>
          </div>

          {/* Trust & Proof Strip: Every recommendation has a reason */}
          <div className="rounded-xl border border-border-dark bg-surface-card/5 p-6">
            <h3 className="text-center text-base font-semibold text-text-on-dark">
              {t('web.ai.proofTitle')}
            </h3>
            <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-start text-xs text-text-on-dark-muted">
              {[t('web.ai.proof1'), t('web.ai.proof2'), t('web.ai.proof3'), t('web.ai.proof4')].map(item => (
                <li key={item} className="flex items-start gap-2 rounded-lg border border-border-dark/60 px-3 py-2.5">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent-yellow" aria-hidden="true" />
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 5. Business Outcomes */}
      <section className="bg-surface-cream py-14 lg:py-24">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 space-y-10">
          <ScrollReveal variant="fade-up" className="mx-auto max-w-2xl text-center">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.outcomes.title')}
            </h2>
          </ScrollReveal>

          <ScrollStagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {outcomes.map(item => {
              const Icon = item.icon;
              return (
                <ScrollStaggerItem
                  key={item.title}
                  className="rounded-xl border border-border-default bg-surface-card p-6 shadow-xs text-start space-y-3"
                >
                  <span className="size-10 rounded-lg bg-brand-50 text-brand-600 inline-flex items-center justify-center">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="text-base font-semibold text-text-heading">{item.title}</h3>
                  <p className="text-sm leading-relaxed text-text-muted">{item.desc}</p>
                </ScrollStaggerItem>
              );
            })}
          </ScrollStagger>
        </div>
      </section>
    </>
  );
};
