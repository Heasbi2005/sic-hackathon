import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { WebsiteHeader } from '../../components/website/WebsiteHeader';
import { WebsiteFooter } from '../../components/website/WebsiteFooter';
import { Card } from '../../components/ui';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { usePageMeta } from '../../utils/usePageMeta';

export const TermsPage: React.FC = () => {
  const { dir, locale, t } = useLocale();
  const { navigate } = useRouter();

  usePageMeta({
    title: t('web.meta.termsTitle'),
    description: t('web.meta.termsDesc'),
    canonicalPath: '/terms',
  });

  const sections = locale === 'ar'
    ? [
        {
          heading: '1. نطاق الخدمة',
          body: 'توفر منصة V-Inventory أدوات لإدارة المخزون والتشغيلات والفواتير والمرتجعات والخزينة لكل متجر في بيئة متعددة المستأجرين معزولة.',
        },
        {
          heading: '2. الحسابات والأدوار',
          body: 'يتحمل مالك المتجر مسؤولية إدارة صلاحيات الأعضاء (مالك، مدير، موظف، مشاهد) والحفاظ على سرية بيانات الدخول.',
        },
        {
          heading: '3. المساعد الذكي والمراجعة البشرية',
          body: 'يقدّم المساعد الذكي مقترحات تشغيلية فقط، ويظل اعتماد أي تعديل على المخزون أو القيود المالية مسؤولية المستخدم المخول.',
        },
        {
          heading: '4. الاشتراكات والإتاحة',
          body: 'تخضع الباقات والحدود التشغيلية للخطة المختارة لكل متجر وفق الضوابط المعلنة.',
        },
      ]
    : [
        {
          heading: '1. Scope of Service',
          body: 'V-Inventory provides tools for managing inventory, batches, invoices, returns, and treasury within an isolated multi-tenant store workspace.',
        },
        {
          heading: '2. Accounts and Roles',
          body: 'Store owners are responsible for managing member permissions (owner, admin, staff, viewer) and safeguarding account access.',
        },
        {
          heading: '3. AI Assistant and Human Approval',
          body: 'The AI assistant prepares proposed actions only; authorized store users remain responsible for approving or rejecting every change.',
        },
        {
          heading: '4. Plans and Availability',
          body: 'Operational limits and subscription terms apply per store according to the selected plan.',
        },
      ];

  return (
    <div className="min-h-screen bg-surface-page font-sans flex flex-col" dir={dir}>
      <WebsiteHeader />
      <main className="flex-1 mx-auto w-full max-w-[880px] px-4 py-12 sm:px-6 lg:py-16 space-y-6 text-start">
        <a
          href="/"
          onClick={e => {
            e.preventDefault();
            navigate('/');
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
        >
          <ArrowLeft className="size-4 rtl-flip" aria-hidden="true" />
          <span>{t('web.legal.backHome')}</span>
        </a>

        <div className="space-y-2">
          <h1 className="text-3xl font-bold text-text-heading">{t('web.terms.title')}</h1>
          <p className="text-xs text-text-muted">{t('web.terms.updated')}</p>
        </div>

        <Card variant="cream" className="text-xs font-semibold text-warning-text">
          {t('web.legal.placeholderNotice')}
        </Card>

        <Card className="space-y-6 p-6 sm:p-8">
          {sections.map(section => (
            <section key={section.heading} className="space-y-2">
              <h2 className="text-base font-bold text-text-heading">{section.heading}</h2>
              <p className="text-sm leading-relaxed text-text-body">{section.body}</p>
            </section>
          ))}
        </Card>
      </main>
      <WebsiteFooter />
    </div>
  );
};

export default TermsPage;
