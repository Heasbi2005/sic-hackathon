import React, { lazy, Suspense } from 'react';
import { WebsiteHeader } from '../../components/website/WebsiteHeader';
import { HeroSection } from '../../components/website/HeroSection';
import { Skeleton } from '../../components/ui';
import { useLocale } from '../../context/LocaleContext';
import { usePageMeta } from '../../utils/usePageMeta';

const ShowcaseAndFeatures = lazy(() =>
  import('../../components/website/ShowcaseAndFeatures').then(m => ({ default: m.ShowcaseAndFeatures }))
);
const AiIntelligenceSection = lazy(() =>
  import('../../components/website/AiIntelligenceSection').then(m => ({ default: m.AiIntelligenceSection }))
);
const AlternatingFeaturesSection = lazy(() =>
  import('../../components/website/AlternatingFeaturesSection').then(m => ({
    default: m.AlternatingFeaturesSection,
  }))
);
const PricingSection = lazy(() =>
  import('../../components/website/PricingSection').then(m => ({ default: m.PricingSection }))
);
const FaqSection = lazy(() =>
  import('../../components/website/FaqSection').then(m => ({ default: m.FaqSection }))
);
const FinalCtaSection = lazy(() =>
  import('../../components/website/WebsiteFooter').then(m => ({ default: m.FinalCtaSection }))
);
const WebsiteFooter = lazy(() =>
  import('../../components/website/WebsiteFooter').then(m => ({ default: m.WebsiteFooter }))
);
const FloatingHesabiAssistant = lazy(() =>
  import('../../components/website/FloatingHesabiAssistant').then(m => ({
    default: m.FloatingHesabiAssistant,
  }))
);

const SectionFallback = (
  <div className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6" aria-hidden="true">
    <Skeleton className="h-64 w-full rounded-xl" />
  </div>
);

export const HomePage: React.FC = () => {
  const { dir, t } = useLocale();

  usePageMeta({
    title: t('web.meta.homeTitle'),
    description: t('web.meta.homeDesc'),
    canonicalPath: '/',
  });

  return (
    <div className="min-h-screen bg-surface-page font-sans font-public-display text-text-body" dir={dir}>
      <WebsiteHeader />
      <main>
        <HeroSection />
        <Suspense fallback={SectionFallback}>
          <ShowcaseAndFeatures />
          <AiIntelligenceSection />
          <AlternatingFeaturesSection />
          <PricingSection />
          <FaqSection />
          <FinalCtaSection />
        </Suspense>
      </main>
      <Suspense fallback={null}>
        <WebsiteFooter />
        <FloatingHesabiAssistant />
      </Suspense>
    </div>
  );
};

export default HomePage;
