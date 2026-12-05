import React, { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { motion, useReducedMotion, useScroll, useSpring } from 'motion/react';
import { BrandLogo } from '../brand/BrandLogo';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { Button } from '../ui';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

export const WebsiteHeader: React.FC = () => {
  const { t } = useLocale();
  const { path, navigate } = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 28,
    restDelta: 0.001,
  });

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const navItems = [
    { href: '/#overview', label: t('web.nav.overview') },
    { href: '/#features', label: t('web.nav.features') },
    { href: '/#ai-intelligence', label: t('web.nav.ai') },
    { href: '/#how-it-works', label: t('web.nav.howItWorks') },
    { href: '/#pricing', label: t('web.nav.pricing') },
    { href: '/#faq', label: t('web.nav.faq') },
  ];

  const go = (target: string) => {
    setMobileOpen(false);
    navigate(target);
  };

  return (
    <header
      className={`sticky top-0 z-40 h-[72px] w-full border-b border-border-default transition-all duration-200 ${scrolled
        ? 'bg-surface-card/95 backdrop-blur-md shadow-sm'
        : 'bg-surface-card'
        }`}
    >
      <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <a
          href="/"
          onClick={e => {
            e.preventDefault();
            go('/');
          }}
          className="inline-flex items-center rounded-md shrink-0"
        >
          <BrandLogo variant="light-bg" size="md" showTagline />
        </a>

        <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-5">
          {navItems.map(item => (
            <a
              key={item.href}
              href={item.href}
              onClick={e => {
                e.preventDefault();
                go(item.href);
              }}
              className={`text-sm font-semibold transition-colors hover:text-brand-600 ${path === '/' ? 'text-text-body' : 'text-text-muted'
                }`}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden lg:flex items-center gap-3">
          <LanguageSwitcher variant="pill" />
          <a
            href="/login"
            onClick={e => {
              e.preventDefault();
              go('/login');
            }}
            className="px-3 py-2 text-sm font-semibold text-brand-600 hover:text-brand-700 transition-colors"
          >
            {t('web.nav.login')}
          </a>
          <Button variant="primary" size="md" onClick={() => go('/signup')}>
            {t('web.nav.startFree')}
          </Button>
        </div>

        <div className="flex lg:hidden items-center gap-2">
          <LanguageSwitcher variant="compact" />
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={mobileOpen ? t('web.nav.closeMenu') : t('web.nav.openMenu')}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(prev => !prev)}
          >
            {mobileOpen ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
          </Button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-b border-border-default bg-surface-card shadow-md px-4 py-4 space-y-3">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {navItems.map(item => (
              <a
                key={item.href}
                href={item.href}
                onClick={e => {
                  e.preventDefault();
                  go(item.href);
                }}
                className="rounded-md px-3 py-2 text-sm font-semibold text-text-heading hover:bg-surface-muted"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="flex flex-col gap-2 pt-2 border-t border-border-default">
            <Button variant="outline" size="md" onClick={() => go('/login')} className="w-full text-brand-600">
              {t('web.nav.login')}
            </Button>
            <Button variant="primary" size="md" onClick={() => go('/signup')} className="w-full">
              {t('web.nav.startFree')}
            </Button>
          </div>
        </div>
      )}
      {!shouldReduceMotion && (
        <motion.div
          aria-hidden="true"
          style={{ scaleX }}
          className="pointer-events-none absolute bottom-0 inset-x-0 h-[2px] origin-start bg-brand-600/80"
        />
      )}
    </header>
  );
};
