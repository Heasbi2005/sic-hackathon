import React from 'react';
import { AssetSlot } from '../common/AssetSlot';
import { Button } from '../ui';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

export const HeroSection: React.FC = () => {
  const { t } = useLocale();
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

        {/* End column: Hero illustration */}
        <div className="lg:col-span-6 relative">
          <AssetSlot name="home-hero" aspectRatio="3 / 2" fit="contain" bare priority />
        </div>
      </div>
    </section>
  );
};
