import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { WebsiteHeader } from '../../components/website/WebsiteHeader';
import { WebsiteFooter } from '../../components/website/WebsiteFooter';
import { Card } from '../../components/ui';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { usePageMeta } from '../../utils/usePageMeta';

export const PrivacyPage: React.FC = () => {
  const { dir, locale, t } = useLocale();
  const { navigate } = useRouter();

  usePageMeta({
    title: t('web.meta.privacyTitle'),
    description: t('web.meta.privacyDesc'),
    canonicalPath: '/privacy',
  });

  const sections = locale === 'ar'
    ? [
        {
          heading: '1. البيانات التي نجمعها',
          body: 'نجمع بيانات الحساب الأساسية (البريد الإلكتروني، الاسم الاختياري، واسم المتجر) إضافةً إلى السجلات التشغيلية التي يدخلها فريق متجرك.',
        },
        {
          heading: '2. عزل بيانات المتاجر',
          body: 'تُعزل بيانات كل متجر على مستوى قاعدة البيانات باستخدام سياسات أمان الصفوف (RLS) ولا تتم مشاركتها مع أي متاجر أخرى.',
        },
        {
          heading: '3. الجلسات وملفات تعريف الارتباط',
          body: 'تُدار جلسات الدخول عبر ملفات تعريف ارتباط HttpOnly آمنة من جانب الخادم ولا تُخزن رموز الدخول في ذاكرة المتصفح.',
        },
        {
          heading: '4. الاستفسارات وحذف البيانات',
          body: 'يمكن لمديري المتاجر طلب تصدير البيانات أو إغلاق الحساب عبر بيانات التواصل الرسمية.',
        },
      ]
    : [
        {
          heading: '1. Data We Collect',
          body: 'We collect core account details (email, optional full name, and store name) as well as the operational inventory and invoice records your team enters.',
        },
        {
          heading: '2. Store Data Isolation',
          body: 'Each store’s records are isolated in Postgres with Row Level Security (RLS) and are never accessible to other tenants.',
        },
        {
          heading: '3. Sessions and Cookies',
          body: 'Authentication sessions are managed server-side via secure HttpOnly cookies; tokens are never stored in browser localStorage or sessionStorage.',
        },
        {
          heading: '4. Inquiries and Deletion',
          body: 'Store administrators can request data exports or account closure using the official contact channels.',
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
          <h1 className="text-3xl font-bold text-text-heading">{t('web.privacy.title')}</h1>
          <p className="text-xs text-text-muted">{t('web.privacy.updated')}</p>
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

export default PrivacyPage;
