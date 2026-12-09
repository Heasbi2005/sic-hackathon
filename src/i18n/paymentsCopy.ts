import type { Locale } from './dictionary';
import type { PaymentMethod } from '../types/inventory';

export function paymentsCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    methodCash: en ? 'Cash' : 'نقدي (كاش)',
    methodCashDrawer: en ? 'Cash (till)' : 'نقدي (كاش بالدرج)',
    methodWallet: en ? 'E-wallet / InstaPay' : 'محفظة إلكترونية / إنستاباي',
    methodBankTransfer: en ? 'Bank transfer' : 'تحويل بنكي',
    methodCheque: en ? 'Cheque' : 'شيك',
    methodChequeBank: en ? 'Bank cheque' : 'شيك بنكي',
    methodCredit: en ? 'On credit' : 'آجل',
    voucherSubtitleIn: en ? 'Collect cash into treasury' : 'تحصيل نقدية إلى الخزينة',
    voucherSubtitleOut: en ? 'Pay cash from treasury' : 'صرف نقدية من الخزينة',
    issueDoc: (docTitle: string) => (en ? `Issue ${docTitle}` : `إصدار ${docTitle}`),
    receiptIn: en ? 'Receipt voucher (IN)' : 'سند قبض (وارد)',
    paymentOut: en ? 'Payment voucher (OUT)' : 'سند صرف (صادر)',
    party: en ? 'Party' : 'الطرف',
    chooseParty: en ? 'Choose party…' : 'اختر الطرف...',
    linkedInvoice: en ? 'Linked invoice' : 'الفاتورة المرتبطة',
    generalFifo: en ? 'General payment — FIFO allocation' : 'سداد عام — توزيع FIFO',
    invoiceRemaining: (number: string, remaining: string, currency: string) =>
      en
        ? `${number} · remaining ${remaining} ${currency}`
        : `${number} · متبقي ${remaining} ${currency}`,
    amount: (currency: string) => (en ? `Amount (${currency})` : `المبلغ (${currency})`),
    paymentMethod: en ? 'Payment method' : 'طريقة الدفع',
    overpaymentHandling: en ? 'Overpayment handling' : 'معالجة المبلغ الزائد',
    overpayFifo: en ? 'Apply to next oldest invoice (FIFO)' : 'ترحيل لأقدم فاتورة تالية FIFO',
    overpayCredit: en ? 'Record as party credit balance' : 'تسجيله رصيداً دائناً للطرف',
    overpayReject: en ? 'Reject overpayment and warn' : 'رفض الزيادة والتنبيه',
    balanceBefore: en ? 'Balance before' : 'الرصيد قبل',
    balanceAfter: en ? 'Balance after' : 'الرصيد بعد',
    notes: en ? 'Notes' : 'ملاحظات',
    statementTitle: (kind: 'supplier' | 'customer', name: string) =>
      en
        ? `Account statement — ${kind === 'supplier' ? 'supplier' : 'customer'}: ${name}`
        : `كشف حساب ${kind === 'supplier' ? 'مورد' : 'عميل'}: ${name}`,
    statementBadge: en ? 'Statement' : 'كشف حساب',
    partyLabelSupplier: en ? 'Supplier' : 'المورد',
    partyLabelCustomer: en ? 'Customer' : 'العميل',
    totalDebit: (currency: string) => (en ? `Total debit (${currency})` : `إجمالي مدين (${currency})`),
    totalCredit: (currency: string) => (en ? `Total credit (${currency})` : `إجمالي دائن (${currency})`),
    closingBalance: (currency: string) => (en ? `Closing balance (${currency})` : `الرصيد الختامي (${currency})`),
    colDate: en ? 'Date' : 'التاريخ',
    colDoc: en ? 'Document' : 'المستند',
    colDescription: en ? 'Description' : 'البيان',
    debit: en ? 'Debit' : 'مدين',
    credit: en ? 'Credit' : 'دائن',
    balance: en ? 'Balance' : 'الرصيد',
    statementPdfName: (name: string) => (en ? `statement_${name}.pdf` : `كشف_حساب_${name}.pdf`),
    statementExported: en ? 'Account statement exported successfully.' : 'تم تصدير كشف الحساب بنجاح',
    accountSupplier: en ? 'Supplier account' : 'حساب مورد',
    accountCustomer: en ? 'Customer account' : 'حساب عميل',
    print: en ? 'Print' : 'طباعة',
    totalDebitShort: en ? 'Total debit' : 'إجمالي مدين',
    totalCreditShort: en ? 'Total credit' : 'إجمالي دائن',
    currentBalance: en ? 'Current balance' : 'الرصيد الحالي',
    noStatementLines: en ? 'No transactions recorded for this party yet.' : 'لا توجد حركات مسجلة لهذا الطرف بعد.',
    settlementTitleIn: en ? 'Cash receipt (treasury IN)' : 'إيصال تحصيل نقدية (وارد للخزينة +IN)',
    settlementTitleOut: en ? 'Cash payment (treasury OUT)' : 'إيصال صرف نقدية (سداد من الخزينة -OUT)',
    settlementLinked: (invoiceNumber: string) =>
      en ? `Settlement linked to invoice ${invoiceNumber}` : `تسوية مرتبطة بالفاتورة ${invoiceNumber}`,
    settlementInstant: en ? 'Instant cash settlement and receipt' : 'تسوية حركة نقدية وإيصال مالي لحظي',
    closeAria: en ? 'Close' : 'إغلاق',
    invoiceNumberLabel: en ? 'Invoice number:' : 'رقم الفاتورة:',
    purchaseInvoiceSupplier: en ? 'Purchase invoice (supplier)' : 'فاتورة مشتريات (مورد)',
    salesInvoiceCustomer: en ? 'Sales invoice (customer)' : 'فاتورة مبيعات (عميل)',
    partyLabel: en ? 'Party:' : 'الطرف:',
    remainingLabel: en ? 'Remaining:' : 'المتبقي:',
    movementType: en ? 'Movement type' : 'نوع الحركة',
    directionIn: en ? '+ IN' : '+ وارد IN',
    directionOut: en ? '- OUT' : '- صادر OUT',
    partyCategory: en ? 'Party category' : 'تصنيف الطرف',
    partySupplier: en ? 'Company / supplier' : 'شركة / مورد',
    partyCustomer: en ? 'Customer / trader' : 'عميل / تاجر',
    partyDelegate: en ? 'Sales rep' : 'مندوب مبيعات',
    partyOther: en ? 'Other party' : 'طرف آخر',
    partyNameRequired: en ? 'Party name (company / customer)' : 'اسم الطرف (الشركة / العميل)',
    searchPartyPlaceholder: en ? 'Search company or customer name…' : 'ابحث عن اسم الشركة أو العميل...',
    amountSettled: en ? 'Amount paid / collected' : 'المبلغ المسدد / المحصل',
    payFullRemaining: (amount: string) =>
      en ? `Pay full remaining (${amount})` : `سداد المتبقي كاملاً (${amount} ج)`,
    movementDate: en ? 'Transaction date' : 'تاريخ الحركة',
    settlementNotes: en ? 'Notes or payment description' : 'ملاحظات أو بيان السداد',
    settlementNotesPlaceholder: en
      ? 'e.g. cash on account / cheque collection…'
      : 'مثال: دفعة نقدية تحت الحساب / تحصيل شيك...',
    submitting: en ? 'Recording transaction…' : 'جاري تسجيل الحركة...',
    confirmReceipt: en ? 'Confirm and post receipt' : 'تأكيد وتسجيل الإيصال فوراً',
    errAmount: en ? 'Enter a valid amount greater than zero.' : 'يرجى إدخال مبلغ صحيح أكبر من الصفر',
    errParty: en
      ? 'Enter or select the party name (company or customer).'
      : 'يرجى تحديد أو إدخال اسم الطرف المعني (الشركة أو العميل)',
    errSaveFailed: en ? 'Could not complete the payment voucher.' : 'تعذر إتمام تسجيل فاتورة السداد',
    errUnexpected: en ? 'An unexpected error occurred while saving.' : 'حدث خطأ غير متوقع أثناء الحفظ',
    panelTitle: en ? 'Payment details & balance' : 'تفاصيل السداد والموقف المالي',
    panelHint: (counterparty: string) =>
      en
        ? `Actual paid and remaining amounts are saved and appear on ${counterparty}'s statement.`
        : `يُحفظ المدفوع الفعلي والمتبقي ويظهران في كشف حساب ${counterparty}`,
    netDue: en ? 'Net amount due' : 'الصافي المطلوب سداده',
    paidNow: en ? 'Amount paid now' : 'المبلغ المدفوع الآن',
    remainingAmount: en ? 'Remaining amount' : 'المبلغ المتبقي',
    overpaymentToParty: en ? 'Overpayment to party' : 'فلوس زيادة للطرف',
    payInFull: en ? 'Pay in full' : 'سداد بالكامل',
    creditInFull: en ? 'Fully on credit' : 'آجل بالكامل',
    statusPaid: en ? 'Settled — paid in full' : 'خالص - تم السداد بالكامل',
    statusPartial: (remaining: string) =>
      en ? `Partially paid — ${remaining} remaining` : `خالص جزئي - متبقي ${remaining} ج`,
    statusOverpaid: (amount: string) =>
      en ? `Overpayment to party ${amount}` : `فلوس زيادة للطرف ${amount} ج`,
    statusCredit: (due: string) =>
      en ? `Unpaid (credit) — ${due} due` : `لم يسدد (آجل) - مستحق ${due} ج`,
    currencyShort: en ? 'EGP' : 'ج',
    currencySuffix: en ? 'EGP' : 'ج.م',
  };
}

export function voucherMethodLabels(locale: Locale): Record<Exclude<PaymentMethod, 'credit'>, string> {
  const c = paymentsCopy(locale);
  return {
    cash: c.methodCash,
    wallet: c.methodWallet,
    bank_transfer: c.methodBankTransfer,
    cheque: c.methodCheque,
  };
}

export function settlementMethodOptions(locale: Locale): Array<{ value: PaymentMethod; label: string }> {
  const c = paymentsCopy(locale);
  return [
    { value: 'cash', label: c.methodCashDrawer },
    { value: 'wallet', label: c.methodWallet },
    { value: 'bank_transfer', label: c.methodBankTransfer },
    { value: 'cheque', label: c.methodChequeBank },
  ];
}

export function panelMethodOptions(locale: Locale): Array<{ value: PaymentMethod; label: string }> {
  const c = paymentsCopy(locale);
  return [
    { value: 'cash', label: c.methodCash },
    { value: 'wallet', label: c.methodWallet },
    { value: 'bank_transfer', label: c.methodBankTransfer },
    { value: 'cheque', label: c.methodCheque },
    { value: 'credit', label: c.methodCredit },
  ];
}