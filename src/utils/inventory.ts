/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Product,
  StockStatus,
  InventoryStats,
  StockMovement,
  ReturnDisposition,
  ReorderAlert,
  ReorderUrgency,
} from '../types/inventory';

/**
 * يحدد حالة الصنف بناءً على الكمية المتاحة وحد إعادة الطلب
 */
export function determineStockStatus(quantity: number, minStockLimit: number): StockStatus {
  if (quantity <= 0) {
    return 'out_of_stock';
  }
  if (quantity <= minStockLimit) {
    return 'low_stock';
  }
  return 'available';
}

/**
 * تقييم حالة الصنف الفردي ومقارنته بحد الطلب (Reorder Point)
 */
export function evaluateProductReorder(product: Product): ReorderAlert | null {
  const currentQuantity = Number(product.quantity) || 0;
  const minLimit = Math.max(0, Number(product.minStockLimit ?? product.reorderPoint) || 0);

  // إذا كان الرصيد أكبر من حد الطلب، ولا يوجد نفاد تام
  if (currentQuantity > minLimit && currentQuantity > 0) {
    return null;
  }

  // تحديد درجة الخطورة / الأولوية
  let urgency: ReorderUrgency = 'warning';
  if (currentQuantity <= 0) {
    urgency = 'out_of_stock';
  } else if (currentQuantity <= Math.max(1, Math.floor(minLimit * 0.35))) {
    urgency = 'critical';
  }

  const deficitPieces = Math.max(0, minLimit - currentQuantity);
  const piecesPerCarton = Math.max(1, Number(product.piecesPerCarton) || 24);
  const deficitCartons = Math.ceil(deficitPieces / piecesPerCarton);

  // الكمية المقترحة لإعادة التموين لضمان تغطية حد الأمان
  const targetStockPieces = Math.max(minLimit * 2, minLimit + piecesPerCarton);
  const neededPieces = Math.max(piecesPerCarton, targetStockPieces - currentQuantity);
  const suggestedOrderCartons = Math.max(1, Math.ceil(neededPieces / piecesPerCarton));
  const suggestedOrderPieces = suggestedOrderCartons * piecesPerCarton;
  const costPrice = Number(product.costPrice) || 0;
  const estimatedReorderCost = suggestedOrderPieces * costPrice;

  return {
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    barcode: product.barcode,
    category: product.category,
    brand: product.brand,
    unit: product.unit || 'قطعة',
    currentQuantity,
    minStockLimit: minLimit,
    deficitPieces,
    deficitCartons,
    suggestedOrderPieces,
    suggestedOrderCartons,
    piecesPerCarton,
    urgency,
    supplierName: product.supplierName,
    costPrice,
    estimatedReorderCost,
  };
}

/**
 * فحص وتقييم كافة الأصناف لاستخراج تنبيهات حد الطلب وترتيبها حسب الخطورة
 */
export function evaluateReorderAlerts(products: Product[]): ReorderAlert[] {
  const alerts: ReorderAlert[] = [];

  for (const product of products) {
    const alert = evaluateProductReorder(product);
    if (alert) {
      alerts.push(alert);
    }
  }

  // الترتيب: النفاذ التام أولاً، ثم شديد الحرج، ثم التنبيه، ومع الرصيد الأقل نسبة
  const urgencyWeight: Record<ReorderUrgency, number> = {
    out_of_stock: 1,
    critical: 2,
    warning: 3,
  };

  return alerts.sort((a, b) => {
    const weightDiff = urgencyWeight[a.urgency] - urgencyWeight[b.urgency];
    if (weightDiff !== 0) return weightDiff;
    const ratioA = a.currentQuantity / (a.minStockLimit || 1);
    const ratioB = b.currentQuantity / (b.minStockLimit || 1);
    return ratioA - ratioB;
  });
}

/**
 * تشغيل نغمة تنبيه صوتية ذكية باستخدام Web Audio API للمخازن
 */
export function playReorderAlertSound(urgency: 'warning' | 'critical' | 'chime' = 'warning'): void {
  try {
    if (typeof window === 'undefined') return;
    const isMuted = localStorage.getItem('v_inventory_sound_muted') === 'true';
    if (isMuted) return;

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (urgency === 'critical') {
      // نغمة تحذيرية حادة للسلع ذات النقص الحرج
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(440, now + 0.15);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    } else {
      // نغمة جرس متناغمة للتنبيه العام
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.15);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.4);
    }
  } catch {
    // عدم التأثير في حال كان المتصفح يقيد تشغيل الصوت التلقائي
  }
}

/**
 * تحويل الكراتين إلى قطع وفق معدل التعبئة
 */
export function convertCartonsToPieces(cartons: number, piecesPerCarton: number): number {
  const c = Math.max(0, Number(cartons) || 0);
  const p = Math.max(1, Number(piecesPerCarton) || 1);
  return c * p;
}

/**
 * حساب أثر مرتجع العميل وفق حالة المنتج (صالح لإعادة البيع مقابل تالف أو تحت الفحص)
 */
export function calculateCustomerReturn(
  currentSaleableStock: number,
  currentDamagedStock: number,
  returnQty: number,
  disposition: ReturnDisposition
): {
  newSaleableStock: number;
  newDamagedStock: number;
  addedToSaleable: boolean;
  message: string;
} {
  const qty = Math.max(0, Number(returnQty) || 0);

  if (disposition === 'resaleable') {
    // صالح لإعادة البيع -> يزيد الرصيد المتاح للبيع
    return {
      newSaleableStock: currentSaleableStock + qty,
      newDamagedStock: currentDamagedStock,
      addedToSaleable: true,
      message: `تم إضافة ${qty} قطعة إلى المخزون المتاح للبيع لسلامة حالتها.`,
    };
  } else if (disposition === 'damaged') {
    // تالف أو هالك -> يُسجل في رصيد التوالف فقط، ولا يدخل المخزون المتاح للبيع
    return {
      newSaleableStock: currentSaleableStock,
      newDamagedStock: currentDamagedStock + qty,
      addedToSaleable: false,
      message: `تم تسجيل ${qty} قطعة في مخزن التوالف والهالك دون إضافتها للمخزون الصالح للبيع.`,
    };
  } else {
    // تحت الفحص والحجر -> لا يضاف للمتاح حتى انتهاء الفحص
    return {
      newSaleableStock: currentSaleableStock,
      newDamagedStock: currentDamagedStock,
      addedToSaleable: false,
      message: `تم حجز ${qty} قطعة تحت الفحص المخبري/الجودة لحين اتخاذ القرار.`,
    };
  }
}

/**
 * التحقق من صلاحية عملية صرف البضاعة والتأكد من عدم تجاوز الرصيد المتاح
 */
export function validateStockOut(
  currentStock: number,
  requestedQty: number
): { valid: boolean; error?: string } {
  if (!Number.isSafeInteger(requestedQty) || requestedQty <= 0) {
    return {
      valid: false,
      error: 'الكمية المطلوبة لازم تكون رقم صحيح أكبر من الصفر',
    };
  }

  if (requestedQty > currentStock) {
    return {
      valid: false,
      error: `الكمية المطلوبة (${requestedQty}) أكبر من الرصيد المتوفر في المخزن (${currentStock})!`,
    };
  }

  return { valid: true };
}

/**
 * حساب إحصائيات المخزون الإجمالية
 */
export function calculateStockMetrics(products: Product[]): InventoryStats {
  let totalQuantity = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalValuation = 0;
  let totalDamagedCount = 0;

  for (const product of products) {
    totalQuantity += product.quantity;
    totalValuation += product.quantity * (product.costPrice || 0);
    totalDamagedCount += product.damagedQuantity || 0;

    if (product.quantity <= 0) {
      outOfStockCount++;
    } else if (product.quantity <= product.minStockLimit) {
      lowStockCount++;
    }
  }

  return {
    totalProducts: products.length,
    totalQuantity,
    lowStockCount,
    outOfStockCount,
    totalValuation: Math.round(totalValuation * 100) / 100,
    totalDamagedCount,
  };
}

/**
 * تنسيق الأرقام باللغة الإنجليزية (الأرقام العربية القياسية 0-9)
 */
export function formatNumber(
  value: number | string | null | undefined,
  maximumFractionDigits: number = 2
): string {
  if (value === null || value === undefined || value === '') return '0';
  const num = typeof value === 'number' ? value : parseFloat(String(value));
  if (isNaN(num)) return '0';
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits,
  }).format(num);
}

/**
 * تنسيق المبالغ بالجنيه المصري بالأرقام الإنجليزية
 */
export function formatEGP(amount: number, locale: 'ar' | 'en' = 'ar'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(amount);
  return locale === 'en' ? `EGP ${formatted}` : `${formatted} ج.م`;
}

/**
 * تنسيق التاريخ والوقت بالعربية
 */
export function formatDateArabic(isoString?: string, locale: 'ar' | 'en' = 'ar'): string {
  if (!isoString) return '—';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return isoString;

    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return isoString;
  }
}

/**
 * ترجمة اسم نوع الحركة إلى العربية
 */
export function getMovementLabel(type: StockMovement['type'], locale: 'ar' | 'en' = 'ar'): {
  title: string;
  badgeClass: string;
  sign: string;
} {
  const en = locale === 'en';
  switch (type) {
    case 'stock_in':
    case 'purchase':
      return {
        title: en ? 'Goods received' : 'استلام بضاعة',
        badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        sign: '+',
      };
    case 'stock_out':
    case 'sale':
      return {
        title: en ? 'Goods issued' : 'صرف بضاعة',
        badgeClass: 'text-rose-700 bg-rose-50 border-rose-200',
        sign: '-',
      };
    case 'customer_return':
      return {
        title: en ? 'Customer return' : 'مرتجع عميل',
        badgeClass: 'text-blue-700 bg-blue-50 border-blue-200',
        sign: '+',
      };
    case 'supplier_return':
      return {
        title: en ? 'Supplier return' : 'مرتجع لمورد',
        badgeClass: 'text-purple-700 bg-purple-50 border-purple-200',
        sign: '-',
      };
    case 'initial':
      return {
        title: en ? 'Opening balance' : 'رصيد افتتاحي',
        badgeClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
        sign: '+',
      };
    case 'adjustment':
      return {
        title: en ? 'Stocktake adjustment' : 'تسوية جردية',
        badgeClass: 'text-amber-700 bg-amber-50 border-amber-200',
        sign: '±',
      };
    default:
      return {
        title: en ? 'Stock movement' : 'حركة مخزون',
        badgeClass: 'text-slate-700 bg-slate-50 border-slate-200',
        sign: '',
      };
  }
}

/**
 * تسميات حالات المرتجعات بالعربية
 */
export function getReturnDispositionLabel(disposition?: ReturnDisposition): {
  label: string;
  colorClass: string;
} {
  switch (disposition) {
    case 'resaleable':
      return {
        label: 'صالح لإعادة البيع',
        colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      };
    case 'damaged':
      return {
        label: 'تالف / هالك',
        colorClass: 'text-rose-700 bg-rose-50 border-rose-200',
      };
    case 'quarantine':
      return {
        label: 'تحت الفحص والحجر',
        colorClass: 'text-amber-700 bg-amber-50 border-amber-200',
      };
    default:
      return {
        label: 'غير محدد',
        colorClass: 'text-slate-600 bg-slate-50 border-slate-200',
      };
  }
}

/**
 * تصدير البيانات إلى ملف CSV متوافق مع Excel واللغة العربية (UTF-8 with BOM)
 */
export function exportToCSV(
  headers: string[],
  rows: (string | number)[][],
  fileName: string
): void {
  const bom = '\uFEFF';
  const csvContent =
    bom +
    [
      headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
      ...rows.map(row =>
        row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
      ),
    ].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${fileName}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
