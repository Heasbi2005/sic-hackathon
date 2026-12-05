import React from 'react';
import { Globe, MessageCircle } from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { AssetSlot } from '../common/AssetSlot';
import { Button } from '../ui';
import { ScrollReveal } from './ScrollReveal';
import { assetManifest } from '../../assets/manifest';
import { brandConfig } from '../../config/brand';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

export const FinalCtaSection: React.FC = () => {
  const { t } = useLocale();
  const { navigate } = useRouter();
  const hasCtaImage = Boolean(assetManifest['home-cta'].src);

  return (
    <section className="bg-brand-50 py-14 lg:py-24 border-t border-border-default">
      <ScrollReveal
        variant="fade-up"
        className={`mx-auto max-w-[1200px] px-4 sm:px-6 ${hasCtaImage
          ? 'grid grid-cols-1 lg:grid-cols-12 items-center gap-10'
          : 'flex flex-col items-center text-center'
          }`}
      >
        <div
          className={
            hasCtaImage
              ? 'lg:col-span-7 space-y-5 text-start'
              : 'max-w-2xl space-y-5 text-center'
          }
        >
          <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
            {t('web.cta.title')}
          </h2>
          <p className={`text-base leading-7 text-text-body max-w-xl ${hasCtaImage ? '' : 'mx-auto'}`}>
            {t('web.cta.subtitle')}
          </p>
          <div>
            <Button variant="primary" size="lg" onClick={() => navigate('/signup')}>
              {t('web.cta.button')}
            </Button>
          </div>
        </div>
        {hasCtaImage && (
          <div className="lg:col-span-5">
            <AssetSlot name="home-cta" aspectRatio="16 / 10" />
          </div>
        )}
      </ScrollReveal>
    </section>
  );
};

export const WebsiteFooter: React.FC = () => {
  const { locale, t, toggleLocale } = useLocale();
  const { navigate } = useRouter();
  const headingStyle = `text-xs font-bold text-text-on-dark-muted ${locale === 'en' ? 'uppercase tracking-widest' : ''
    }`;

  const contactHref = brandConfig.contact.whatsapp
    ? `https://wa.me/${brandConfig.contact.whatsapp.replace(/[^\d]/g, '')}`
    : brandConfig.contact.email
      ? `mailto:${brandConfig.contact.email}`
      : null;

  return (
    <footer className="bg-surface-sunken text-text-on-dark pt-14 pb-8">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 space-y-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-start">
          {/* Column 1: Brand blurb */}
          <div className="space-y-3">
            <BrandLogo variant="dark-bg" size="sm" showTagline />
            <p className="text-xs leading-relaxed text-text-on-dark-muted">
              {t('web.footer.desc')}
            </p>
          </div>

          {/* Column 2: Product */}
          <div className="space-y-3">
            <h3 className={headingStyle}>{t('web.footer.product')}</h3>
            <ul className="space-y-2 text-sm text-text-on-dark-muted">
              <li>
                <a
                  href="/#overview"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/#overview');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.nav.overview')}
                </a>
              </li>
              <li>
                <a
                  href="/#features"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/#features');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.nav.features')}
                </a>
              </li>
              <li>
                <a
                  href="/#ai-intelligence"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/#ai-intelligence');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.nav.ai')}
                </a>
              </li>
              <li>
                <a
                  href="/#how-it-works"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/#how-it-works');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.nav.howItWorks')}
                </a>
              </li>
              <li>
                <a
                  href="/#pricing"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/#pricing');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.nav.pricing')}
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3: Help */}
          <div className="space-y-3">
            <h3 className={headingStyle}>{t('web.footer.company')}</h3>
            <ul className="space-y-2 text-sm text-text-on-dark-muted">
              <li>
                <a
                  href="/#faq"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/#faq');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.nav.faq')}
                </a>
              </li>
              <li>
                <a
                  href="/login"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/login');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.nav.login')}
                </a>
              </li>
              {contactHref && (
                <li>
                  <a
                    href={contactHref}
                    target={brandConfig.contact.whatsapp ? '_blank' : undefined}
                    rel={brandConfig.contact.whatsapp ? 'noopener noreferrer' : undefined}
                    className="hover:text-text-on-dark transition-colors"
                  >
                    {t('web.footer.contact')}
                  </a>
                </li>
              )}
            </ul>
          </div>

          {/* Column 4: Legal */}
          <div className="space-y-3">
            <h3 className={headingStyle}>{t('web.footer.legal')}</h3>
            <ul className="space-y-2 text-sm text-text-on-dark-muted">
              <li>
                <a
                  href="/terms"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/terms');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.footer.terms')}
                </a>
              </li>
              <li>
                <a
                  href="/privacy"
                  onClick={e => {
                    e.preventDefault();
                    navigate('/privacy');
                  }}
                  className="hover:text-text-on-dark transition-colors"
                >
                  {t('web.footer.privacy')}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-border-dark pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-text-on-dark-muted">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="ltr-isolate">© 2026 {brandConfig.name}</span>
            <span>•</span>
            <span>{t('web.footer.rights')}</span>
          </div>

          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t('locale.label')}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-dark px-3 py-1.5 text-xs font-semibold text-text-on-dark-muted hover:text-text-on-dark hover:border-border-dark-subtle transition-colors cursor-pointer"
          >
            <Globe className="size-3.5" aria-hidden="true" />
            <span className="ltr-isolate">{t('locale.switch')}</span>
          </button>
        </div>
      </div>
    </footer>
  );
};

export const FloatingContactBubble: React.FC = () => {
  const { t } = useLocale();
  const { email, whatsapp } = brandConfig.contact;
  if (!email && !whatsapp) return null;

  const href = whatsapp
    ? `https://wa.me/${whatsapp.replace(/[^\d]/g, '')}`
    : `mailto:${email}`;

  return (
    <a
      href={href}
      target={whatsapp ? '_blank' : undefined}
      rel={whatsapp ? 'noopener noreferrer' : undefined}
      aria-label={t('web.contact.bubble')}
      className="fixed bottom-5 end-5 z-30 inline-flex items-center gap-2 rounded-full bg-brand-600 px-4 py-2.5 text-xs font-semibold text-text-on-brand shadow-md transition-colors hover:bg-brand-700"
    >
      <MessageCircle className="size-4" aria-hidden="true" />
      <span>{t('web.contact.bubble')}</span>
    </a>
  );
};
