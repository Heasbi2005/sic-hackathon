import React from 'react';
import { AssetSlot } from '../common/AssetSlot';
import { assetManifest } from '../../assets/manifest';
import { useLocale } from '../../context/LocaleContext';

const tickIcon = `${import.meta.env.BASE_URL}assets/icons/tick.svg`;

export const ShowcaseAndFeatures: React.FC = () => {
  const { t } = useLocale();
  const showcaseEntry = assetManifest['home-product-showcase'];

  const featureKeys = [
    'web.features.f1',
    'web.features.f2',
    'web.features.f3',
    'web.features.f4',
    'web.features.f5',
    'web.features.f6',
    'web.features.f7',
    'web.features.f8',
    'web.features.f9',
    'web.features.f10',
  ] as const;

  return (
    <>
      {/* 3. Product showcase */}
      <section className="bg-surface-page py-14 lg:py-24">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 space-y-8 text-center">
          <div className="mx-auto max-w-2xl space-y-3">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.showcase.title')}
            </h2>
            <p className="text-base leading-7 text-text-muted">
              {t('web.showcase.subtitle')}
            </p>
          </div>

          <div className="mx-auto max-w-md sm:max-w-lg">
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
          </div>
        </div>
      </section>

      {/* 4. Features band (brand-500 + overlapping white rounded card) */}
      <section id="features" className="pb-14 lg:pb-24">
        <div className="bg-brand-500 pt-14 pb-24 lg:pt-20 lg:pb-28">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 text-center">
            <h2 className="mx-auto max-w-3xl text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-on-brand">
              {t('web.features.title')}
            </h2>
          </div>
        </div>

        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 -mt-14 lg:-mt-16">
          <div className="rounded-xl bg-surface-card border border-border-default shadow-md p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 items-center gap-8 lg:gap-10">
            <div className="lg:col-span-4 flex items-center justify-center rounded-xl bg-surface-cream/65 p-6">
              <AssetSlot
                name="home-features"
                aspectRatio="1 / 1"
                fit="contain"
                bare
                className="max-w-32 sm:max-w-36"
              />
            </div>
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-start">
              {featureKeys.map(key => (
                <div key={key} className="flex items-start gap-2.5">
                  <img
                    src={tickIcon}
                    alt=""
                    aria-hidden="true"
                    className="size-5 shrink-0 mt-0.5"
                  />
                  <span className="text-sm font-medium text-text-body leading-relaxed">
                    {t(key)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
