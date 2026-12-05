import React from 'react';
import { AssetSlot } from '../common/AssetSlot';
import { ScrollReveal, ScrollStagger, ScrollStaggerItem } from './ScrollReveal';
import { assetManifest } from '../../assets/manifest';
import { useLocale } from '../../context/LocaleContext';

const tickIcon = `${import.meta.env.BASE_URL}assets/icons/tick.svg`;

export const ShowcaseAndFeatures: React.FC = () => {
  const { t } = useLocale();
  const showcaseEntry = assetManifest['home-product-showcase'];

  const overviewMetrics = [
    { label: t('web.showcase.m1Label'), val: t('web.showcase.m1Val') },
    { label: t('web.showcase.m2Label'), val: t('web.showcase.m2Val') },
    { label: t('web.showcase.m3Label'), val: t('web.showcase.m3Val') },
    { label: t('web.showcase.m4Label'), val: t('web.showcase.m4Val') },
  ];

  const categories = [
    { title: t('web.features.cat1Title'), items: t('web.features.cat1Items').split('|') },
    { title: t('web.features.cat2Title'), items: t('web.features.cat2Items').split('|') },
    { title: t('web.features.cat3Title'), items: t('web.features.cat3Items').split('|') },
    { title: t('web.features.cat4Title'), items: t('web.features.cat4Items').split('|') },
    { title: t('web.features.cat5Title'), items: t('web.features.cat5Items').split('|') },
  ];

  return (
    <>
      {/* 3. Business Overview / Product showcase */}
      <section id="overview" className="scroll-mt-20 bg-surface-page py-14 lg:py-24">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 space-y-8 text-center">
          <ScrollReveal variant="fade-up" className="mx-auto max-w-2xl space-y-3">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.showcase.title')}
            </h2>
            <p className="text-base leading-7 text-text-muted">
              {t('web.showcase.subtitle')}
            </p>
          </ScrollReveal>

          <ScrollReveal variant="scale-in" delay={0.1} className="mx-auto max-w-md sm:max-w-lg">
            {showcaseEntry.videoUrl ? (
              <video
                src={showcaseEntry.videoUrl}
                controls
                playsInline
                className="w-full rounded-lg aspect-video bg-surface-dark shadow-md"
              />
            ) : (
              <AssetSlot
                name="home-product-showcase"
                aspectRatio="451 / 450"
                fit="contain"
                bare
                className="rounded-2xl shadow-md"
              />
            )}
          </ScrollReveal>

          <div className="mx-auto max-w-4xl space-y-2.5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-start">
              {overviewMetrics.map(m => (
                <div
                  key={m.label}
                  className="rounded-lg border border-border-default bg-surface-card p-3.5 shadow-xs"
                >
                  <p className="text-xs text-text-muted">{m.label}</p>
                  <p className="mt-1 text-base font-bold text-text-heading ltr-isolate">{m.val}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-text-muted">{t('web.showcase.sampleNote')}</p>
          </div>
        </div>
      </section>

      {/* 6. Core Product Features (brand-500 + overlapping white rounded card) */}
      <section id="features" className="scroll-mt-20 pb-14 lg:pb-24">
        <div className="bg-brand-500 pt-14 pb-24 lg:pt-20 lg:pb-28">
          <ScrollReveal variant="fade-up" className="mx-auto max-w-[1200px] px-4 sm:px-6 text-center space-y-3">
            <h2 className="mx-auto max-w-3xl text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-on-brand">
              {t('web.features.title')}
            </h2>
            <p className="mx-auto max-w-2xl text-sm sm:text-base text-text-on-brand/85">
              {t('web.features.subtitle')}
            </p>
          </ScrollReveal>
        </div>

        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 -mt-14 lg:-mt-16">
          <ScrollReveal variant="fade-up" delay={0.08} className="rounded-xl bg-surface-card border border-border-default shadow-md p-6 sm:p-10 space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-8 lg:gap-10">
              <div className="lg:col-span-4 flex items-center justify-center rounded-xl bg-surface-cream/65 p-6">
                <AssetSlot
                  name="home-features"
                  aspectRatio="1 / 1"
                  fit="contain"
                  bare
                  className="max-w-32 sm:max-w-36"
                />
              </div>
              <ScrollStagger className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6 text-start">
                {categories.slice(0, 2).map(cat => (
                  <ScrollStaggerItem key={cat.title} className="space-y-3">
                    <h3 className="text-base font-semibold text-text-heading">{cat.title}</h3>
                    <ul className="space-y-2">
                      {cat.items.map(item => (
                        <li key={item} className="flex items-start gap-2 text-sm text-text-body">
                          <img src={tickIcon} alt="" aria-hidden="true" className="size-4.5 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </ScrollStaggerItem>
                ))}
              </ScrollStagger>
            </div>

            <div className="border-t border-border-default pt-8 grid grid-cols-1 md:grid-cols-3 gap-6 text-start">
              {categories.slice(2).map(cat => (
                <div key={cat.title} className="space-y-3">
                  <h3 className="text-base font-semibold text-text-heading">{cat.title}</h3>
                  <ul className="space-y-2">
                    {cat.items.map(item => (
                      <li key={item} className="flex items-start gap-2 text-sm text-text-body">
                        <img src={tickIcon} alt="" aria-hidden="true" className="size-4.5 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </ScrollReveal>
        </div>
      </section>
    </>
  );
};
