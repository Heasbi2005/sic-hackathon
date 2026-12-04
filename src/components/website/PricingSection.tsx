import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { Badge, Button, Switch } from '../ui';
import {
  PLANS,
  formatPlanCount,
  formatPlanMoney,
  getEffectiveMonthlyPrice,
  type PlanDefinition,
} from '../../config/plans';
import { brandConfig } from '../../config/brand';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

function getContactHref(): string {
  if (brandConfig.contact.whatsapp) {
    const digits = brandConfig.contact.whatsapp.replace(/[^\d]/g, '');
    return `https://wa.me/${digits}`;
  }
  if (brandConfig.contact.email) {
    return `mailto:${brandConfig.contact.email}`;
  }
  return '/signup';
}

export const PricingSection: React.FC = () => {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const [billing, setBilling] = useState<'monthly' | 'yearly'>('yearly');

  const orderedPlans: PlanDefinition[] = [...PLANS].sort((a, b) => {
    if (a.featured && !b.featured) return -1;
    if (!a.featured && b.featured) return 1;
    return 0;
  });

  const maxDiscount = PLANS[0]?.yearlyDiscountPercent ?? 20;

  return (
    <section id="pricing" className="bg-surface-cream py-14 lg:py-24">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3 text-start max-w-xl">
            <h2 className="text-[28px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-semibold text-text-heading">
              {t('web.pricing.title')}
            </h2>
            <p className="text-base leading-7 text-text-body">
              {t('web.pricing.subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start md:self-end">
            <Switch
              checked={billing === 'yearly'}
              onCheckedChange={checked => setBilling(checked ? 'yearly' : 'monthly')}
              startLabel={t('web.pricing.monthly')}
              endLabel={t('web.pricing.yearly')}
              aria-label={`${t('web.pricing.monthly')} / ${t('web.pricing.yearly')}`}
            />
            {billing === 'yearly' && (
              <Badge variant="brand">
                <span className="ltr-isolate">
                  {t('web.pricing.save')} {maxDiscount}% · {t('web.pricing.billedAnnually')}
                </span>
              </Badge>
            )}
          </div>
        </div>

        {/* Desktop 4-column unified container; mobile stacked with featured first */}
        <div className="rounded-xl border border-border-default bg-surface-card shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x md:rtl:divide-x-reverse divide-border-default">
          {orderedPlans.map(plan => {
            const effectivePrice = getEffectiveMonthlyPrice(plan, billing);
            const isFeatured = plan.featured;
            const limitRows = [
              {
                label: t('web.pricing.users'),
                val: plan.limits.users === null ? t('web.pricing.unlimited') : formatPlanCount(plan.limits.users, locale),
              },
              {
                label: t('web.pricing.locations'),
                val: plan.limits.locations === null ? t('web.pricing.unlimited') : formatPlanCount(plan.limits.locations, locale),
              },
              {
                label: t('web.pricing.invoices'),
                val: plan.limits.invoicesPerMonth === null ? t('web.pricing.unlimited') : formatPlanCount(plan.limits.invoicesPerMonth, locale),
              },
              {
                label: t('web.pricing.aiActions'),
                val: plan.limits.aiActionsPerMonth === null ? t('web.pricing.unlimited') : formatPlanCount(plan.limits.aiActionsPerMonth, locale),
              },
            ];

            return (
              <div
                key={plan.key}
                className={`relative flex flex-col justify-between p-6 sm:p-7 text-start ${
                  isFeatured
                    ? 'bg-surface-dark text-text-on-dark order-first lg:order-none'
                    : 'bg-surface-card text-text-body'
                } ${plan.key === 'starter' ? 'lg:order-1' : plan.key === 'professional' ? 'lg:order-2' : plan.key === 'business' ? 'lg:order-3' : 'lg:order-4'}`}
              >
                {isFeatured && (
                  <span className="absolute top-4 end-4 rounded-full bg-accent-yellow px-3 py-0.5 text-[11px] font-bold text-text-heading">
                    {t('web.pricing.popular')}
                  </span>
                )}

                <div className="space-y-5">
                  <div className="space-y-2 pt-2">
                    <h3
                      className={`text-xs font-bold ${
                        locale === 'en' ? 'uppercase tracking-widest' : ''
                      } ${isFeatured ? 'text-text-on-dark-muted' : 'text-text-muted'}`}
                    >
                      {plan.displayName[locale]}
                    </h3>
                    <p
                      className={`text-xs leading-relaxed min-h-[2.5rem] ${
                        isFeatured ? 'text-text-on-dark-muted' : 'text-text-muted'
                      }`}
                    >
                      {plan.tagline[locale]}
                    </p>
                  </div>

                  <div className="space-y-1">
                    {effectivePrice !== null ? (
                      <>
                        <p
                          className={`text-3xl font-bold ltr-isolate ${
                            isFeatured ? 'text-text-on-dark' : 'text-text-heading'
                          }`}
                        >
                          {formatPlanMoney(effectivePrice, plan.currency, locale)}
                        </p>
                        <p className={`text-xs ${isFeatured ? 'text-text-on-dark-muted' : 'text-text-muted'}`}>
                          {t('web.pricing.perStoreMonth')}
                          {billing === 'yearly' ? ` · ${t('web.pricing.billedAnnually')}` : ''}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-2xl font-bold text-text-heading">
                          {t('web.pricing.customPrice')}
                        </p>
                        <p className="text-xs text-text-muted">{t('web.pricing.perStoreMonth')}</p>
                      </>
                    )}
                  </div>

                  <div>
                    {plan.cta === 'signup' ? (
                      <Button
                        variant={isFeatured ? 'primary' : 'secondary'}
                        size="md"
                        className="w-full"
                        onClick={() => navigate(`/signup?plan=${plan.key}`)}
                      >
                        {t('web.pricing.signupCta')}
                      </Button>
                    ) : (
                      <a
                        href={getContactHref()}
                        target={brandConfig.contact.whatsapp ? '_blank' : undefined}
                        rel={brandConfig.contact.whatsapp ? 'noopener noreferrer' : undefined}
                        className="inline-flex w-full min-h-10 items-center justify-center rounded-md border border-brand-50 bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700 shadow-xs transition-colors hover:bg-brand-50/80"
                      >
                        {t('web.pricing.contactCta')}
                      </a>
                    )}
                  </div>

                  <ul className="space-y-2.5 pt-2 border-t border-border-default/20">
                    {limitRows.map(item => (
                      <li key={item.label} className="flex items-center gap-2 text-xs">
                        <Check
                          className={`size-4 shrink-0 ${
                            isFeatured ? 'text-accent-yellow' : 'text-brand-600'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="ltr-isolate font-semibold">{item.val}</span>
                        <span className={isFeatured ? 'text-text-on-dark-muted' : 'text-text-muted'}>
                          {item.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>

        <p className="text-center text-xs text-text-muted">{t('web.pricing.placeholderNote')}</p>
      </div>
    </section>
  );
};
