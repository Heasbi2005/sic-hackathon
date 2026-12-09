/**
 * The fixed Arabic messages for every deterministic issue code.
 *
 * Rules:
 *  - one code → exactly one message, resolved at render time (never stored
 *    twice, never overwritten by an LLM),
 *  - every message names what is wrong AND what the person must do,
 *  - no message ever claims something succeeded.
 */

import type { IssueCode, IssueSeverity } from './types';

interface MessageSpec {
  severity: IssueSeverity;
  message: string;
}

export const ISSUE_MESSAGES: Record<IssueCode, MessageSpec> = {
  SOURCE_UNREADABLE: {
    severity: 'blocker',
    message: 'لم يتم استخراج أي بيانات من الملف. أعد تصوير الفاتورة في إضاءة جيدة أو أدخل البيانات يدوياً.',
  },
  PAGE_UNREADABLE: {
    severity: 'warning',
    message: 'أُضيفت الصفحة لكن لم يُقرأ منها أي بيانات؛ لم تتغير أصناف المستند أو إجمالياته.',
  },
  NO_LINES: {
    severity: 'blocker',
    message: 'لم يتم العثور على أي بند في الفاتورة. تأكد من ظهور جدول الأصناف بالكامل في الصورة.',
  },
  MISSING_SUPPLIER: {
    severity: 'blocker',
    message: 'اسم المورد غير موجود في المستند. أدخل اسم المورد قبل حفظ المسودة.',
  },
  SUPPLIER_AMBIGUOUS: {
    severity: 'blocker',
    message: 'يوجد أكثر من مورد مطابق بنفس الدرجة. اختر المورد الصحيح بنفسك.',
  },
  SUPPLIER_UNKNOWN: {
    severity: 'blocker',
    message: 'المورد غير مسجل في النظام. أضف المورد أولاً أو اختر مورداً موجوداً.',
  },
  MISSING_INVOICE_NUMBER: {
    severity: 'warning',
    message: 'رقم فاتورة المورد غير مقروء. سيتم توليد رقم داخلي، وقد يصعب ربط الفاتحة الورقية بالنظام.',
  },
  MISSING_DATE: {
    severity: 'warning',
    message: 'تاريخ الفاتورة غير مقروء. سيتم استخدام تاريخ اليوم، راجع التاريخ قبل الترحيل.',
  },
  DUPLICATE_DOCUMENT: {
    severity: 'blocker',
    message: 'هذا الملف نفسه تم رفعه من قبل في نفس المتجر. لا يمكن إنشاء مسودة ثانية منه.',
  },
  DUPLICATE_INVOICE_NUMBER: {
    severity: 'blocker',
    message: 'رقم فاتورة التوريد هذا مسجل بالفعل لنفس المورد. المتابعة ستكرر المخزون والحساب.',
  },
  MISSING_LINE_DESCRIPTION: {
    severity: 'blocker',
    message: 'وصف الصنف في البند غير موجود. أدخل اسم الصنف أو الباركود.',
  },
  MISSING_LINE_QUANTITY: {
    severity: 'blocker',
    message: 'كمية البند غير موجودة. أدخل الكمية كما هي مطبوعة في الفاتورة.',
  },
  MISSING_LINE_PRICE: {
    severity: 'blocker',
    message: 'سعر البند غير موجود. أدخل سعر القطعة أو الكرتونة.',
  },
  LINE_PRODUCT_UNMATCHED: {
    severity: 'blocker',
    message: 'لم يتم العثور على الصنف في المخزن. اربط البند بصنف موجود أو أنشئ صنفاً جديداً.',
  },
  LINE_PRODUCT_AMBIGUOUS: {
    severity: 'blocker',
    message: 'أكثر من صنف يطابق هذا البند. اختر الصنف الصحيح من القائمة.',
  },
  QUANTITY_NOT_INTEGRAL: {
    severity: 'blocker',
    message: 'الكمية الناتجة ليست عدداً صحيحاً من القطع. راجع عدد القطع داخل الكرتونة.',
  },
  LINE_TAX_UNRESOLVED: {
    severity: 'warning',
    message:
      'الضريبة على هذا البند تنفع تُقرأ كنسبة أو كمبلغ، والقراءتين متسقتين مع الإجمالي المطبوع. ما اخترناش واحدة؛ راجع خانة الضريبة في الفاتورة قبل الحفظ.',
  },
  PROVIDER_UNAVAILABLE: {
    severity: 'blocker',
    message:
      'خدمة قراءة المستندات مش متاحة دلوقتي — المشكلة في الخدمة، مش في صورتك. جرّب ترفع الملف تاني بعد شوية، أو ألصق نص الفاتورة لإكمال المراجعة.',
  },
  LINE_TAX_RATE_INVALID: {
    severity: 'warning',
    message:
      'نسبة الضريبة المطبوعة خارج المدى المعقول (أكبر من ١٠٠٪ أو سالبة). تأكد من قراءة خانة الضريبة؛ لم تُستخدم النسبة في أي حساب.',
  },
  LINE_TOTAL_MISMATCH: {
    severity: 'warning',
    message: 'إجمالي البند المطبوع لا يساوي الكمية × السعر. راجع أحد الأرقام؛ سيتم استخدام الحساب الداخلي.',
  },
  SUBTOTAL_MISMATCH: {
    severity: 'warning',
    message: 'مجموع البنود لا يساوي الإجمالي المطبوع قبل الخصم. راجع البنود الناقصة أو المخفية.',
  },
  TOTAL_MISMATCH: {
    severity: 'warning',
    message: 'صافي الفاتورة المطبوع لا يساوي الحساب الداخلي. سيتم الاعتماد على الحساب الداخلي ومراجعة الفرق.',
  },
  EXPIRY_BEFORE_INVOICE: {
    severity: 'warning',
    message: 'تاريخ الصلاحية في البند يسبق تاريخ الفاتورة. تحقق من التاريخ قبل الاستلام.',
  },
  NEGATIVE_AMOUNT: {
    severity: 'blocker',
    message: 'يوجد مبلغ أو كمية سالبة في المستند. الفواتير الدائنة تحتاج مسار مرتجع وليس فاتورة توريد.',
  },
  NOT_CONFIGURED: {
    severity: 'blocker',
    message: 'لم يتم ربط خدمة قراءة المستندات في هذا التشغيل. يمكن إدخال البيانات يدوياً أو رفع ملف Excel.',
  },
  STATUS_TRANSITION_INVALID: {
    severity: 'blocker',
    message: 'لا يمكن تنفيذ هذه الخطوة في حالة المستند الحالية. أعد تحميل المستند.',
  },
  DRAFT_INCOMPLETE: {
    severity: 'blocker',
    message: 'المسودة غير مكتملة. راجع البنود والمواضع المعلَّمة قبل الاستلام.',
  },
};

export function issueOf(
  code: IssueCode,
  extra: Partial<{ field: string; lineIndex: number; details: Record<string, unknown>; message: string }> = {},
) {
  const spec = ISSUE_MESSAGES[code];
  return {
    code,
    severity: spec.severity,
    message: extra.message || spec.message,
    ...(extra.field ? { field: extra.field } : {}),
    ...(extra.lineIndex !== undefined ? { lineIndex: extra.lineIndex } : {}),
    ...(extra.details ? { details: extra.details } : {}),
  };
}

export function isBlocker(code: IssueCode): boolean {
  return ISSUE_MESSAGES[code].severity === 'blocker';
}
