import React from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { AssetSlot } from '../../components/common/AssetSlot';
import { LanguageSwitcher } from '../../components/common/LanguageSwitcher';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { AuthErrorCode } from '../../context/AuthContext';
import { usePageMeta } from '../../utils/usePageMeta';

export function useAuthErrorMessage() {
  const { t, locale } = useLocale();
  return (code?: AuthErrorCode | string, retryAfterSeconds?: number): string => {
    if (!code) return t('auth.error.server_error');
    const key = `auth.error.${code}`;
    const base = t(key, t('auth.error.server_error'));
    if (code === 'rate_limited' && retryAfterSeconds) {
      return locale === 'ar'
        ? `${base} (${retryAfterSeconds} ثانية)`
        : `${base} (${retryAfterSeconds}s)`;
    }
    return base;
  };
}

export function evaluatePasswordStrength(password: string): {
  validLength: boolean;
  level: 'weak' | 'fair' | 'strong';
} {
  const validLength = password.length >= 8 && password.length <= 72;
  if (!validLength) return { validLength: false, level: 'weak' };
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);
  const score = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  if (password.length >= 12 && score >= 3) return { validLength: true, level: 'strong' };
  if (score >= 2) return { validLength: true, level: 'fair' };
  return { validLength: true, level: 'weak' };
}

export const PasswordStrengthHint: React.FC<{ password: string }> = ({ password }) => {
  const { t } = useLocale();
  const { level } = evaluatePasswordStrength(password);
  const bars = level === 'strong' ? 3 : level === 'fair' ? 2 : password.length > 0 ? 1 : 0;
  const label =
    level === 'strong'
      ? t('auth.password.strengthStrong')
      : level === 'fair'
        ? t('auth.password.strengthFair')
        : t('auth.password.strengthWeak');
  const barTone =
    level === 'strong'
      ? 'bg-success'
      : level === 'fair'
        ? 'bg-warning'
        : 'bg-danger';

  return (
    <div className="space-y-1.5 text-start">
      <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
        {[1, 2, 3].map(step => (
          <span
            key={step}
            className={`h-1.5 rounded-full transition-colors ${
              bars >= step ? barTone : 'bg-border-default'
            }`}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
        <span className="ltr-isolate">{t('auth.password.rules')}</span>
        {password.length > 0 && <span className="font-medium text-text-body">{label}</span>}
      </div>
    </div>
  );
};

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  formError?: string;
  className?: string;
  children: React.ReactNode;
}

export const AuthLayout: React.FC<AuthLayoutProps> = ({
  title,
  subtitle,
  formError,
  className,
  children,
}) => {
  const { dir, t } = useLocale();
  const { navigate } = useRouter();

  usePageMeta({
    title: `${title} — Hesabi`,
    description: subtitle || t('web.meta.homeDesc'),
  });

  return (
    <div className={`min-h-screen bg-surface-page flex flex-col font-sans ${className ?? ''}`.trim()} dir={dir}>
      <header className="w-full border-b border-border-default bg-surface-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a
            href="/"
            onClick={e => {
              e.preventDefault();
              navigate('/');
            }}
            className="inline-flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <BrandLogo variant="light-bg" size="sm" showTagline={false} />
          </a>
          <LanguageSwitcher variant="pill" />
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2">
        {/* Form column (start side) */}
        <main className="flex items-center justify-center px-4 py-10 sm:px-8 lg:px-12 bg-surface-card">
          <div className="w-full max-w-md space-y-6">
            <div className="space-y-1.5 text-start">
              <h1 className="text-2xl sm:text-3xl font-bold text-text-heading tracking-tight">
                {title}
              </h1>
              {subtitle && (
                <p className="text-sm text-text-muted leading-relaxed">
                  {subtitle}
                </p>
              )}
            </div>

            <div aria-live="polite" aria-atomic="true">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-bg p-3.5 text-xs font-semibold text-danger-text"
                >
                  <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-relaxed">{formError}</p>
                </div>
              )}
            </div>

            {children}
          </div>
        </main>

        {/* Brand column (end side — hidden on mobile) */}
        <aside className="hidden lg:flex flex-col justify-center bg-brand-50 border-s border-border-default px-10 py-12 xl:px-16">
          <div className="mx-auto w-full max-w-lg space-y-8">
            <div className="space-y-4 text-start">
              <h2 className="text-2xl xl:text-3xl font-bold text-text-heading leading-snug">
                {t('auth.brand.headline')}
              </h2>
              <ul className="space-y-3 text-sm text-text-body">
                {[t('auth.brand.point1'), t('auth.brand.point2'), t('auth.brand.point3')].map((point, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <CheckCircle2 className="size-4.5 shrink-0 text-brand-600 mt-0.5" aria-hidden="true" />
                    <span className="leading-relaxed">{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <AssetSlot
              name="auth-illustration"
              aspectRatio="451 / 450"
              fit="contain"
              bare
              className="max-w-md mx-auto rounded-2xl shadow-md"
              priority
            />
          </div>
        </aside>
      </div>
    </div>
  );
};
