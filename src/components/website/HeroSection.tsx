import React from 'react';
import { Bot } from 'lucide-react';
import { AssetSlot } from '../common/AssetSlot';
import { Badge, Button } from '../ui';
import { ScrollReveal } from './ScrollReveal';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

export const HeroSection: React.FC = () => {
  const { t } = useLocale();
  const { navigate } = useRouter();

  return (
    <section className="bg-brand-50 py-14 lg:py-24 overflow-hidden">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12">
        {/* Start column */}
        <ScrollReveal variant="fade-up" immediate className="lg:col-span-6 space-y-6 text-start">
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

          {/* Illustrative AI insight preview */}
          <div className="rounded-xl border border-border-default bg-surface-card p-4 shadow-xs space-y-2 max-w-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="size-7 rounded-md bg-brand-50 text-brand-600 inline-flex items-center justify-center shrink-0">
                  <Bot className="size-4" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-text-heading truncate">
                  {t('web.hero.aiCardTitle')}
                </span>
              </div>
              <Badge variant="neutral">{t('web.hero.sampleBadge')}</Badge>
            </div>
            <p className="text-xs text-text-body leading-relaxed">
              {t('web.hero.aiCardDesc')} {t('web.hero.aiCardRec')}
            </p>
            <p className="text-[11px] font-semibold text-brand-700">
              {t('web.hero.aiCardStatus')}
            </p>
          </div>
        </ScrollReveal>

        {/* End column: Hero illustration */}
        <ScrollReveal variant="scale-in" delay={0.12} immediate className="lg:col-span-6 relative">
          <AssetSlot name="home-hero" aspectRatio="3 / 2" fit="contain" bare priority />
        </ScrollReveal>
      </div>
    </section>
  );
};
