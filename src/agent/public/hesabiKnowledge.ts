/**
 * src/agent/public/hesabiKnowledge.ts — Shared product & pricing knowledge base
 * for the public Hesabi HomePage AI Concierge.
 *
 * Isomorphic (zero Node-only or browser-only APIs) so both the server route
 * (`src/api/agent/publicAssistant.ts`) and the client fallback can use the
 * exact same grounded pricing and capability facts.
 */

import { brandConfig } from '../../config/brand.ts';
import {
  PLANS,
  formatPlanCount,
  formatPlanMoney,
  getEffectiveMonthlyPrice,
  type PlanDefinition,
} from '../../config/plans.ts';
import type { Locale } from '../../i18n/dictionary.ts';

export interface HesabiPublicAction {
  readonly label: string;
  readonly href: string;
  readonly external?: boolean;
}

export interface HesabiPublicReply {
  readonly reply: string;
  readonly suggestions: readonly string[];
  readonly action?: HesabiPublicAction;
}

function arFold(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .trim();
}

function matchesAny(folded: string, keywords: readonly string[]): boolean {
  return keywords.some((kw) => folded.includes(arFold(kw)));
}

function formatPlanLine(plan: PlanDefinition, locale: Locale): string {
  const yearly = getEffectiveMonthlyPrice(plan, 'yearly');
  const monthly = plan.monthlyPrice;
  const users =
    plan.limits.users === null
      ? locale === 'ar'
        ? 'غير محدود'
        : 'Unlimited'
      : formatPlanCount(plan.limits.users, locale);
  const locations =
    plan.limits.locations === null
      ? locale === 'ar'
        ? 'غير محدود'
        : 'Unlimited'
      : formatPlanCount(plan.limits.locations, locale);
  const invoices =
    plan.limits.invoicesPerMonth === null
      ? locale === 'ar'
        ? 'غير محدود'
        : 'Unlimited'
      : formatPlanCount(plan.limits.invoicesPerMonth, locale);
  const aiActions =
    plan.limits.aiActionsPerMonth === null
      ? locale === 'ar'
        ? 'غير محدود'
        : 'Unlimited'
      : formatPlanCount(plan.limits.aiActionsPerMonth, locale);

  if (locale === 'ar') {
    const priceText =
      monthly !== null && yearly !== null
        ? `${formatPlanMoney(yearly, plan.currency, 'ar')} شهرياً (سنوياً بخصم ${plan.yearlyDiscountPercent}%) أو ${formatPlanMoney(monthly, plan.currency, 'ar')} شهرياً`
        : 'حسب الاتفاق (تسعير مخصص)';
    const badge = plan.featured ? ' (الأكثر اختياراً)' : '';
    return `• **${plan.displayName.ar}**${badge}: ${priceText} — ${users} مستخدمين، ${locations} مخازن/فروع، ${invoices} فاتورة/شهر، ${aiActions} إجراء ذكي/شهر. (${plan.tagline.ar})`;
  }

  const priceText =
    monthly !== null && yearly !== null
      ? `${formatPlanMoney(yearly, plan.currency, 'en')}/mo billed annually (${plan.yearlyDiscountPercent}% off) or ${formatPlanMoney(monthly, plan.currency, 'en')}/mo monthly`
      : 'Custom pricing';
  const badge = plan.featured ? ' (Most Popular)' : '';
  return `• **${plan.displayName.en}**${badge}: ${priceText} — ${users} users, ${locations} locations, ${invoices} invoices/mo, ${aiActions} AI actions/mo. (${plan.tagline.en})`;
}

/** Grounded system prompt used when a live LLM provider (Gemini/Grok) is configured. */
export function buildHesabiSystemPrompt(locale: Locale): string {
  const plansBlock = PLANS.map((p) => formatPlanLine(p, locale)).join('\n');
  const contactEmail = brandConfig.contact.email || 'sales@hesabi.example';

  if (locale === 'ar') {
    return [
      'أنت المساعد الذكي الرسمي لمنصة **Hesabi (حسابي)** على الصفحة الرئيسية للموقع.',
      'مهمتك مساعدة الزوار والعملاء المحتملين والإجابة عن استفساراتهم حول منصة Hesabi وخدماتها ومميزاتها والأسعار والباقات وطريقة العمل والأمان.',
      '',
      'قواعد صارمة:',
      '1. أجب باللغة العربية (لهجة مصرية مهذبة ومباشرة أو عربية واضحة) ما لم يسأل الزائر بالإنجليزية، عندها أجب بالإنجليزية.',
      '2. التزم حصراً بالحقائق المذكورة أدناه ولا تخترع أسعاراً أو خصومات أو ميزات غير موجودة.',
      '3. اجعل ردودك واضحة ومرتبة ومختصرة (٣ إلى ٧ أسطر أو نقاط منظمة) دون استخدام أي إيموجي أو رموز تعبيرية.',
      '4. هذا المساعد للزوار قبل تسجيل الدخول؛ إذا طلب المستخدم بيانات مخزونه الشخصية أو تنفيذ عملية على متجر معين، وضّح له بلطف أن عليه تسجيل الدخول أولاً واستخدام المساعد الداخلي داخل لوحة التحكم.',
      '5. اذكر بوضوح عند السؤال عن الأسعار أن الأسعار الحالية مبدئية وقيد الاعتماد النهائي، وأن الاشتراك السنوي يوفر خصماً 20%.',
      '',
      '=== ما هي منصة Hesabi؟ ===',
      'Hesabi منصة سحابية متكاملة لإدارة الأعمال والمخزون والمبيعات والمشتريات والعمليات المالية للشركات والمتاجر والمخازن، مع مساعد ذكاء اصطناعي يساعد على تقليل الخسائر واكتشاف الفرص واتخاذ قرارات أذكى.',
      '',
      '=== الخدمات والمميزات الأساسية ===',
      '• **إدارة المخزون والتشغيلات:** تتبع الأصناف والكميات، مسح الباركود (بما في ذلك GS1)، إدارة التشغيلات وتواريخ الصلاحية، الصرف التلقائي للأقرب انتهاءً أولاً (FEFO)، التحويل بين الكرتونة والقطعة، تنبيهات انخفاض المخزون وقرب الانتهاء، الجرد الفعلي والمطابقة، وعزل التالف والحجر الصحي.',
      '• **المبيعات والمشتريات والفواتير:** فواتير شراء وبيع بالقطعة أو الكرتونة، إدارة الموردين والعملاء والشركات، مرتجعات العملاء والموردين المرتبطة بصافي سعر الفاتورة الأصلية، احتساب التكلفة بالمتوسط المرجح، توزيع خصم الفاتورة تناسبياً، وحماية من البيع بأقل من التكلفة بدون موافقة إدارية.',
      '• **المالية والخزينة:** سندات القبض والصرف، إدارة الخزينة، الملخصات المالية وحساب الأرباح والخسائر، ومتابعة سداد الفواتير (نقدي، جزئي، آجل).',
      '• **الذكاء الاصطناعي الآمن (Human-in-the-Loop):** يقرأ مؤشرات المتجر ويجيب عن الأسئلة ويقترح تعديلات وخطط عمل، لكنه لا ينفذ أي تغيير حساس تلقائياً دون موافقة بشرية من المستخدم المخوّل، مع سجل تدقيق كامل ومفتاح إيقاف فوري (Kill Switch).',
      '• **الفريق والأمان:** صلاحيات متعددة (مالك، مدير، موظف، مشاهد)، عزل كامل لبيانات كل متجر عبر سياسات Postgres RLS، وواجهة عربية (RTL) وإنجليزية (LTR).',
      '• **بدء الاستخدام:** يدعم استيراد البيانات الأولية للأصناف والأرصدة عند إنشاء متجر جديد.',
      '',
      '=== الباقات والأسعار (بالجنيه المصري EGP لكل متجر شهرياً) ===',
      plansBlock,
      'ملاحظة: يُحتسب "الإجراء الذكي" عند إرسال طلب أو معالجة اقتراح عبر المساعد الذكي. الأسعار الحالية مبدئية وقيد الاعتماد النهائي.',
      '',
      `=== التواصل ===`,
      `البريد الإلكتروني للمبيعات: ${contactEmail}`,
    ].join('\n');
  }

  return [
    'You are the official AI Concierge for **Hesabi** on the public homepage.',
    'Help visitors and prospective customers understand what Hesabi is, its services, features, pricing plans, AI safety model, and how to get started.',
    '',
    'Strict Rules:',
    '1. Reply in clear, concise, friendly English (or switch to Arabic if the visitor writes in Arabic).',
    '2. Rely strictly on the verified facts below. Never invent prices, discounts, or unsupported features.',
    '3. Keep responses well-structured and concise (3–7 lines or short bullet points) without using emojis or emoticons.',
    '4. You are the public pre-login concierge; if someone asks about their own private store inventory or wants to run store mutations, politely guide them to log in and use the in-app AI Assistant.',
    '5. When discussing pricing, note that current prices are introductory/subject to final confirmation and annual billing saves 20%.',
    '',
    '=== What is Hesabi? ===',
    'Hesabi is an all-in-one business, inventory, sales, purchasing, and treasury platform built for stores, warehouses, and distributors, paired with a human-approved AI assistant that surfaces risks, opportunities, and actionable plans.',
    '',
    '=== Core Services & Capabilities ===',
    '• **Inventory & FEFO Batches:** Item & quantity tracking, barcode & GS1 scanning, batch & expiry tracking, automatic FEFO (First-Expired, First-Out) dispatch, carton-to-piece conversion, low-stock & expiry alerts, physical stock audits, and quarantine/damaged stock isolation.',
    '• **Sales, Purchasing & Invoices:** Purchase & sales invoices by piece or carton, customer/supplier/company ledgers, returns linked to original net invoice prices, weighted-average cost tracking, proportional invoice discount allocation, and below-cost sale protection.',
    '• **Finance & Treasury:** Receipt & payment vouchers, treasury tracking, profit & loss summaries, and full/partial/credit invoice settlement.',
    '• **Human-Approved AI Assistant:** Analyzes business data, spots risks/opportunities, and drafts adjustments or plans—never executing sensitive writes without explicit authorized human approval, backed by a full audit trail and instant kill switch.',
    '• **Team & Security:** Owner, Admin, Staff, and Viewer roles; strict per-tenant isolation via Postgres Row-Level Security (RLS); full Arabic (RTL) and English (LTR) support; initial product & opening-balance import.',
    '',
    '=== Pricing Plans (EGP per store / month) ===',
    plansBlock,
    'Note: An AI action is counted when submitting a request or processing a proposal through the AI assistant. Current prices are introductory and subject to final confirmation.',
    '',
    `=== Contact ===`,
    `Sales email: ${contactEmail}`,
  ].join('\n');
}

function starterSuggestions(locale: Locale): readonly string[] {
  return locale === 'ar'
    ? [
        'إيه هي الباقات والأسعار؟',
        'إيه الخدمات اللي بيقدمها Hesabi؟',
        'الذكاء الاصطناعي بيشتغل إزاي؟',
        'إزاي أبدأ مجاناً؟',
      ]
    : [
        'What are the pricing plans?',
        'What services does Hesabi provide?',
        'How does the AI assistant work?',
        'How do I get started?',
      ];
}

/** Deterministic knowledge engine — guarantees fast, accurate replies even without an external LLM key. */
export function answerHesabiQuestion(rawMessage: string, locale: Locale): HesabiPublicReply {
  const folded = arFold(rawMessage);
  const contactEmail = brandConfig.contact.email || 'sales@hesabi.example';

  // Detect if user wrote primarily in English even if UI is Arabic, or vice versa.
  const hasArabic = /[\u0600-\u06FF]/.test(rawMessage);
  const hasLatin = /[a-zA-Z]{3,}/.test(rawMessage);
  const replyLocale: Locale = hasArabic ? 'ar' : hasLatin ? 'en' : locale;

  // 1. Private store / live data queries (cannot inspect private tenant data from public homepage)
  if (
    matchesAny(folded, [
      'مخزوني', 'اصنافي', 'فواتيري', 'رصيدي', 'جرد متجري', 'اخصم', 'اضف صنف',
      'my stock', 'my inventory', 'my invoices', 'my store data', 'deduct',
    ])
  ) {
    return replyLocale === 'ar'
      ? {
          reply:
            'أنا المساعد التعريفي على الصفحة الرئيسية ومقدرش أوصل لبيانات متجرك الخاصة من هنا حفاظاً على الخصوصية.\n\nبعد **تسجيل الدخول**، تقدر تستخدم **المساعد الذكي الداخلي** (`/agent`) للاستعلام المباشر عن مخزونك وفواتيرك وتجهيز العمليات.',
          suggestions: ['إيه الخدمات اللي بيقدمها Hesabi؟', 'إيه هي الباقات والأسعار؟', 'البيانات متأمنة إزاي؟'],
          action: { label: 'تسجيل الدخول', href: '/login' },
        }
      : {
          reply:
            'I am the public website concierge, so I cannot access private store data here for security.\n\nOnce you **log in**, the in-app **AI Assistant** can query your live inventory, invoices, and prepare approved actions.',
          suggestions: ['What are the pricing plans?', 'What services does Hesabi provide?', 'How is my data secured?'],
          action: { label: 'Log in', href: '/login' },
        };
  }

  // 2. Specific plan inquiry or general pricing
  const askingYearly = matchesAny(folded, ['سنوي', 'خصم', 'سنه', 'annual', 'yearly', 'discount']);
  const askingAiAction = matchesAny(folded, ['اجراء ذكي', 'اجراءات', 'ai action', 'quota']);
  const askingPricing = matchesAny(folded, [
    'سعر', 'اسعار', 'بكام', 'بكم', 'باقه', 'باقات', 'خطه', 'خطط', 'تكلف', 'تكلفته', 'اشتراك', 'فلوس', 'جنيه',
    'price', 'pricing', 'plan', 'plans', 'cost', 'tier', 'package', 'subscription', 'egp',
    'البدايه', 'النمو', 'الاعمال', 'المؤسسات', 'starter', 'growth', 'business', 'enterprise',
  ]);

  if (askingPricing || askingYearly || askingAiAction) {
    const lines = PLANS.map((p) => formatPlanLine(p, replyLocale)).join('\n');
    if (replyLocale === 'ar') {
      return {
        reply: [
          'تتوفر **4 باقات** في Hesabi (والاشتراك السنوي يمنحك **خصماً 20%** على السعر الشهري):',
          '',
          lines,
          '',
          'ملاحظة: يُحتسب الإجراء الذكي عند إرسال طلب أو معالجة اقتراح عبر المساعد الذكي، والأسعار الحالية مبدئية وقيد الاعتماد النهائي.',
        ].join('\n'),
        suggestions: ['الذكاء الاصطناعي بيشتغل إزاي؟', 'مناسب لشركات التوزيع؟', 'إزاي أبدأ مجاناً؟'],
        action: { label: 'عرض قسم الأسعار', href: '/#pricing' },
      };
    }
    return {
      reply: [
        'Hesabi offers **4 plans** (annual billing saves **20%** off the monthly rate):',
        '',
        lines,
        '',
        'Note: An AI action is counted per assistant request or proposal. Current prices are introductory and subject to final confirmation.',
      ].join('\n'),
      suggestions: ['How does the AI assistant work?', 'What services does Hesabi provide?', 'How do I get started?'],
      action: { label: 'View Pricing Section', href: '/#pricing' },
    };
  }

  // 3. AI Assistant & Human-in-the-loop safety
  if (
    matchesAny(folded, [
      'ذكاء', 'اصطناعي', 'مساعد', 'بوت', 'تلقائي', 'موافقه', 'اعتماد', 'ايقاف',
      'ai', 'assistant', 'automatic', 'approve', 'approval', 'kill switch', 'agent',
    ])
  ) {
    return replyLocale === 'ar'
      ? {
          reply: [
            'المساعد الذكي في **Hesabi** يشتغل معاك كمحلل ومجهّز عمليات، مع تحكم بشري كامل:',
            '• **يفهم ويحلل:** يقرأ المخزون، الأصناف القريبة من الانتهاء، الناقص، وحركة الفواتير.',
            '• **يقترح ولا يغيّر وحده:** أي تعديل حساس أو عملية مالية بتتجهز كـ **مقترح بانتظار موافقتك** ومش بتتنفذ إلا بعد اعتماد الشخص المخوّل.',
            '• **أمان كامل:** سجل تدقيق لكل خطوة + مفتاح إيقاف فوري (Kill Switch) متاح للمدير والمالك في أي وقت.',
          ].join('\n'),
          suggestions: ['إيه هي الباقات والأسعار؟', 'إزاي بيتابع تواريخ الصلاحية؟', 'إزاي أبدأ مجاناً؟'],
          action: { label: 'استكشف قسم الذكاء الاصطناعي', href: '/#ai-intelligence' },
        }
      : {
          reply: [
            'The **Hesabi AI Assistant** acts as an analyst and operations drafter while keeping humans in full control:',
            '• **Understands & Surfaces Insights:** Monitors stock levels, near-expiry batches, low-stock deficits, and invoice activity.',
            '• **Proposes, Never Mutates Blindly:** Sensitive edits and financial operations are staged as **pending approvals** and only execute once an authorized user approves.',
            '• **Built-in Governance:** Full audit log of every proposal plus an instant **Kill Switch** for owners and admins.',
          ].join('\n'),
          suggestions: ['What are the pricing plans?', 'How does batch expiry tracking work?', 'How do I get started?'],
          action: { label: 'Explore AI Intelligence', href: '/#ai-intelligence' },
        };
  }

  // 4. Inventory, Batches, Expiry (FEFO), Barcode
  if (
    matchesAny(folded, [
      'مخزون', 'مخزن', 'مخازن', 'صلاحيه', 'انتهاء', 'تشغيله', 'تشغيلات', 'باركود', 'كرتونه', 'جرد', 'تالف', 'هدر', 'توزيع',
      'inventory', 'warehouse', 'batch', 'batches', 'expiry', 'fefo', 'barcode', 'gs1', 'carton', 'audit', 'damaged', 'waste',
    ])
  ) {
    return replyLocale === 'ar'
      ? {
          reply: [
            '**إدارة المخزون والتشغيلات في Hesabi** مصممة لتقليل الهدر ومنع أخطاء الصرف:',
            '• **نظام FEFO التلقائي:** صرف الكميات الأقرب لانتهاء الصلاحية أولاً ومنع بيع أي تشغيلة منتهية.',
            '• **تنبيهات مبكرة وعزل التالف:** إشعارات قبل انتهاء الصلاحية، وعزل رصيد التوالف والحجر الصحي عن المخزون القابل للبيع.',
            '• **دقة تشغيلية كاملة:** مسح الباركود (GS1)، التحويل بين الكرتونة والقطعة، تسويات المخزون، والجرد الفعلي والمطابقة.',
          ].join('\n'),
          suggestions: ['إيه نظام الفواتير والمرتجعات؟', 'إيه هي الباقات والأسعار؟', 'الذكاء الاصطناعي بيشتغل إزاي؟'],
          action: { label: 'شاهد المميزات كاملة', href: '/#features' },
        }
      : {
          reply: [
            '**Hesabi Inventory & Batch Control** is built to eliminate waste and stock mistakes:',
            '• **Automatic FEFO Dispatch:** Prioritizes nearest-expiry batches first and blocks expired batches at checkout.',
            '• **Early Alerts & Quarantine:** Configurable expiry warnings and strict separation of damaged/quarantined stock from sellable inventory.',
            '• **Operational Speed:** Barcode & GS1 scanning, carton-to-piece conversion, stock adjustments, and physical inventory audits.',
          ].join('\n'),
          suggestions: ['How do invoices and returns work?', 'What are the pricing plans?', 'How does the AI assistant work?'],
          action: { label: 'See Full Features', href: '/#features' },
        };
  }

  // 5. Sales, Purchases, Invoices, Returns, Finance / Treasury
  if (
    matchesAny(folded, [
      'فاتور', 'مبيعات', 'مشتريات', 'بيع', 'شراء', 'مرتجع', 'خزينه', 'مالي', 'محاسب', 'ربح', 'سداد', 'قبض', 'صرف', 'مورد', 'عميل', 'تكلفه',
      'invoice', 'sales', 'purchase', 'return', 'treasury', 'finance', 'accounting', 'profit', 'payment', 'voucher', 'supplier', 'customer', 'cost',
    ])
  ) {
    return replyLocale === 'ar'
      ? {
          reply: [
            'في **Hesabi** المبيعات والمشتريات والمالية مترابطة لحظياً مع المخزون:',
            '• **الفواتير والتسعير:** فواتير بيع وشراء بالقطعة أو الكرتونة، توزيع خصم الفاتورة تناسبياً، وتحديث تلقائي للتكلفة بالمتوسط المرجح.',
            '• **حماية الربحية والمرتجعات:** حماية من البيع بأقل من التكلفة بدون موافقة إدارية، وربط سعر المرتجع بصافي سعر الفاتورة الأصلية.',
            '• **الخزينة والسندات:** سندات القبض والصرف، متابعة السداد (مدفوع/جزئي/آجل)، وحسابات العملاء والموردين والأرباح والخسائر.',
          ].join('\n'),
          suggestions: ['إيه هي الباقات والأسعار؟', 'الذكاء الاصطناعي بيشتغل إزاي؟', 'مناسب لأكتر من موظف؟'],
          action: { label: 'ابدأ مجاناً', href: '/signup' },
        }
      : {
          reply: [
            'In **Hesabi**, sales, purchasing, and treasury stay synchronized with every stock movement:',
            '• **Invoices & Costing:** Sales and purchase invoices by piece or carton, proportional discount distribution, and automatic weighted-average cost updates.',
            '• **Margin & Return Integrity:** Protection against selling below cost without admin approval, and returns tied directly to net original invoice prices.',
            '• **Treasury & Ledgers:** Receipt and payment vouchers, paid/partial/credit tracking, customer/supplier ledgers, and P&L visibility.',
          ].join('\n'),
          suggestions: ['What are the pricing plans?', 'Can multiple employees use Hesabi?', 'How do I get started?'],
          action: { label: 'Start Free', href: '/signup' },
        };
  }

  // 6. Security, Team Roles, Multi-user, Language
  if (
    matchesAny(folded, [
      'امان', 'حمايه', 'عزل', 'خصوصيه', 'فريق', 'موظف', 'صلاحيات', 'دور', 'ادوار', 'لغه', 'عربي', 'انجليزي',
      'security', 'secure', 'rls', 'isolation', 'privacy', 'team', 'employee', 'role', 'roles', 'permission', 'language', 'arabic', 'english',
    ])
  ) {
    return replyLocale === 'ar'
      ? {
          reply: [
            '**الأمان وصلاحيات الفريق في Hesabi:**',
            '• **صلاحيات واضحة:** يدعم 4 أدوار (مالك، مدير، موظف، مشاهد) لتنظيم مسؤوليات كل فرد في الفريق.',
            '• **عزل كامل للبيانات:** كل متجر معزول بمعرف مستقل وسياسات حماية على مستوى الصف في قاعدة البيانات (**Postgres RLS**).',
            '• **ثنائي اللغة:** يدعم العربية بواجهة RTL والإنجليزية بواجهة LTR مع إمكانية التبديل بسهولة.',
          ].join('\n'),
          suggestions: ['إيه هي الباقات والأسعار؟', 'أقدر أستورد بياناتي الحالية؟', 'إزاي أبدأ مجاناً؟'],
        }
      : {
          reply: [
            '**Security & Team Access in Hesabi:**',
            '• **Role-Based Access:** Supports Owner, Admin, Staff, and Viewer roles with clear operational boundaries.',
            '• **Tenant Isolation:** Every store is strictly isolated via unique tenant IDs and **Postgres Row-Level Security (RLS)**.',
            '• **Bilingual Interface:** Native Arabic (RTL) and English (LTR) support with instant switching.',
          ].join('\n'),
          suggestions: ['What are the pricing plans?', 'Can I import my existing products?', 'How do I get started?'],
        };
  }

  // 7. Onboarding / Start / Import / Contact
  if (
    matchesAny(folded, [
      'ابدا', 'بدايه', 'تسجيل', 'حساب', 'استيراد', 'تواصل', 'دعم', 'مبيعات', 'واتساب', 'ايميل', 'شرح', 'ديمو',
      'start', 'signup', 'sign up', 'register', 'import', 'contact', 'support', 'demo', 'email', 'onboard',
    ])
  ) {
    return replyLocale === 'ar'
      ? {
          reply: [
            'تقدر تبدأ على **Hesabi** في دقائق بخطوات بسيطة:',
            '1. **أنشئ حساب ومتجر جديد** من صفحة التسجيل واختر الباقة المناسبة.',
            '2. **استورد أصنافك وأرصدتك الحالية** بسهولة قبل بدء العمليات الفعلية.',
            '3. **ابدأ بتسجيل الفواتير وحركة المخزون** واستفد من المساعد الذكي.',
            '',
            `للاستفسارات المؤسسية أو طلب عرض توضيحي، تقدر تتواصل مع فريقنا على: ${contactEmail}`,
          ].join('\n'),
          suggestions: ['إيه هي الباقات والأسعار؟', 'إيه الخدمات اللي بيقدمها Hesabi؟', 'الذكاء الاصطناعي بيشتغل إزاي؟'],
          action: { label: 'ابدأ مجاناً الآن', href: '/signup' },
        }
      : {
          reply: [
            'Getting started with **Hesabi** takes just a few steps:',
            '1. **Create your account and store** on the signup page and pick a plan.',
            '2. **Import your existing products and opening balances** before live operations begin.',
            '3. **Record daily invoices and movements** with built-in AI insights.',
            '',
            `For enterprise inquiries or a guided walkthrough, reach our team at: ${contactEmail}`,
          ].join('\n'),
          suggestions: ['What are the pricing plans?', 'What services does Hesabi provide?', 'How is my data secured?'],
          action: { label: 'Start Free Now', href: '/signup' },
        };
  }

  // 8. General overview ("what is Hesabi", "what services", greetings)
  if (
    matchesAny(folded, [
      'ايه هو', 'ما هو', 'حسابي', 'hesabi', 'خدمات', 'مميزات', 'بيعمل ايه', 'بيقدم ايه', 'نظره عامه',
      'سلام', 'اهلا', 'مرحبا', 'ازيك', 'صباح', 'مساء',
      'what is', 'services', 'features', 'overview', 'about', 'hello', 'hi', 'hey', 'help',
    ])
  ) {
    return replyLocale === 'ar'
      ? {
          reply: [
            'أهلاً بك في **Hesabi (حسابي)**',
            'Hesabi هو نظام سحابي متكامل لإدارة **المخزون، المبيعات، المشتريات، والمالية** مع **مساعد ذكاء اصطناعي** بيساعدك تكتشف المخاطر والفرص وتقلل الهدر.',
            '',
            '**أبرز الخدمات اللي بيوفرها:**',
            '• **إدارة المخزون والتشغيلات:** تتبع الصلاحية (FEFO)، الباركود، الجرد، وعزل التالف.',
            '• **الفواتير والحسابات:** فواتير البيع والشراء، المرتجعات، العملاء والموردين، وحماية هامش الربح.',
            '• **الخزينة والتقارير:** سندات القبض والصرف، الأرباح والخسائر، ولوحة تحكم لحظية.',
            '• **مساعد ذكاء اصطناعي آمن:** يحلل البيانات ويقترح خطط عمل بعد موافقتك.',
          ].join('\n'),
          suggestions: ['إيه هي الباقات والأسعار؟', 'الذكاء الاصطناعي بيشتغل إزاي؟', 'إزاي أبدأ مجاناً؟'],
          action: { label: 'استعرض المميزات', href: '/#features' },
        }
      : {
          reply: [
            'Welcome to **Hesabi**',
            'Hesabi is an all-in-one cloud platform for **Inventory, Sales, Purchasing, and Financial Operations**, paired with a **human-approved AI Assistant** that helps reduce waste and improve margins.',
            '',
            '**Core Services:**',
            '• **Inventory & FEFO Batches:** Expiry tracking, barcode/GS1 scanning, physical audits, and damaged stock isolation.',
            '• **Invoices & Ledgers:** Sales/purchase invoicing, invoice-linked returns, supplier & customer accounts, and below-cost protection.',
            '• **Treasury & Reports:** Payment/receipt vouchers, P&L summaries, and real-time KPIs.',
            '• **Safe AI Assistant:** Analyzes store data and drafts actionable plans for human approval.',
          ].join('\n'),
          suggestions: ['What are the pricing plans?', 'How does the AI assistant work?', 'How do I get started?'],
          action: { label: 'Explore Features', href: '/#features' },
        };
  }

  // Fallback for unrecognized questions
  return replyLocale === 'ar'
    ? {
        reply:
          'أقدر أساعدك في أي استفسار يخص **منصة Hesabi** — سواء عن الخدمات والمميزات، تفاصيل الباقات والأسعار، طريقة عمل الذكاء الاصطناعي، الأمان وصلاحيات الفريق، أو طريقة البدء.\n\nاختار سؤال من الاقتراحات تحت أو اكتب سؤالك بالتفصيل!',
        suggestions: starterSuggestions('ar'),
      }
    : {
        reply:
          'I can help answer any question about **Hesabi** — including our features, pricing plans, how the AI assistant works, team permissions & security, or getting started.\n\nPick a topic below or ask your question directly!',
        suggestions: starterSuggestions('en'),
      };
}
