/**
 * src/intake/extract/visionExpectations.ts — telling the model what we expect to
 * find, so it can check itself while reading instead of us rejecting afterwards.
 *
 * ## The problem this solves
 *
 * The pipeline already knows a lot about what a valid invoice looks like:
 *
 *   - every line should satisfy `quantity × unitPrice ≈ lineTotal` (within a
 *     piastre or two of rounding);
 *   - the sum of the lines should reconcile with the printed net total;
 *   - a quantity is an INTEGER and almost always small (1–500 cartons);
 *   - this tenant's products have known names, barcodes and pack sizes;
 *   - this tenant's suppliers are a closed list of a dozen names.
 *
 * But all of that is applied AFTER the model has read the page. So the model is
 * free to return `quantity: 8` for a digit that was actually `3`, and the pipeline
 * cannot tell — 8 × price still multiplies out to a plausible total.
 *
 * This module turns those invariants into instructions the model can check itself
 * against *during* reading: "the numbers you produce must multiply; if they do not,
 * say which value you are unsure about rather than adjusting one to fit."
 *
 * ## The hard rule
 *
 * The model is never told what answer to give. It is told what SHAPE a correct
 * answer has, and that a self-inconsistent line must be flagged rather than
 * repaired. Arithmetic is a detector here, not a source of truth: a model that
 * "fixes" a quantity to make the total work has invented stock.
 *
 * Pure: builds strings and data, no I/O.
 */

import type { Catalog } from '../types';

/** What the caller knows about the tenant and the document. */
export interface ExpectationInput {
  catalog?: Catalog;
  /** Currency the tenant trades in; default EGP. */
  currency?: string;
  /** True when this tenant's invoices usually price by the carton. */
  cartonsLikely?: boolean;
  /** Max products to list as a vocabulary hint. */
  maxVocabulary?: number;
  /** Max suppliers to names. */
  maxSuppliers?: number;
}

export interface VisionExpectations {
  /** Extra instruction block appended to the extraction prompt. */
  prompt: string;
  /** Machine-readable summary, carried onto the result for debugging/audit. */
  summary: {
    productCount: number;
    supplierCount: number;
    curatedProducts: number;
    packSizes: Array<{ pack: number; count: number }>;
    currency: string;
  };
}

const money = (value: number | undefined): string => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
  return value.toFixed(2);
};

/**
 * Build the "what we expect" block for the prompt.
 *
 * Deliberately short. A prompt stuffed with 400 product names costs tokens,
 * distracts the model from the page in front of it, and biases the read toward
 * the vocabulary (a hallucination risk in itself: the model starts seeing products
 * that are not printed). So the vocabulary is capped, and it is framed as
 * "these are the names we know — use them only to disambiguate letters you can
 * actually see".
 */
export function buildVisionExpectations(input: ExpectationInput = {}): VisionExpectations {
  const currency = input.currency || 'EGP';
  const maxVocabulary = input.maxVocabulary ?? 60;
  const maxSuppliers = input.maxSuppliers ?? 40;
  const products = (input.catalog?.products || []).filter(product => !product.isArchived);
  const suppliers = (input.catalog?.suppliers || []).slice(0, maxSuppliers);

  // Pack sizes that actually occur, most common first: this is what lets the model
  // decide whether "12" is 12 cartons or 12 pieces on a line.
  const packCounts = new Map<number, number>();
  for (const product of products) {
    const pack = product.piecesPerCarton;
    if (typeof pack === 'number' && pack > 1) packCounts.set(pack, (packCounts.get(pack) ?? 0) + 1);
  }
  const packSizes = [...packCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 12)
    .map(([pack, count]) => ({ pack, count }));

  // Vocabulary: prefer products with a barcode (they are the ones a printed line
  // can be matched to) then the rest, alphabetically for determinism.
  const curated = [...products]
    .sort((a, b) => {
      const aHasBarcode = a.barcode ? 0 : 1;
      const bHasBarcode = b.barcode ? 0 : 1;
      return aHasBarcode - bHasBarcode || a.name.localeCompare(b.name);
    })
    .slice(0, maxVocabulary);

  const vocabularyLines = curated.map(product => {
    const bits = [product.name];
    if (product.piecesPerCarton && product.piecesPerCarton > 1) bits.push(`عبوة ${product.piecesPerCarton}`);
    if (product.barcode) bits.push(`باركود ${product.barcode}`);
    const cost = money(product.costPrice);
    if (cost) bits.push(`آخر تكلفة ${cost}`);
    return `- ${bits.join(' · ')}`;
  });

  const supplierList = suppliers.map(supplier => supplier.name).filter(Boolean);

  const sections: string[] = [];

  sections.push(
    [
      '## ما يعرفه النظام عن هذا المتجر (استخدمه للتحقق، لا للتخمين)',
      `العملة المتوقعة: ${currency}.`,
      'الكمية عدد صحيح صغير عادةً (١ إلى ٥٠٠). أي كمية كسرية أو ضخمة جداً خطأ في القراءة.',
      'للفاتورة الواحدة: صنف واحد قد يتكرر، لكن لا تخترع أصنافاً غير مطبوعة.',
    ].join('\n'),
  );

  // The self-check. This is the whole point of the module.
  sections.push(
    [
      '## تحقّق ذاتي قبل أن تُخرج النتيجة',
      'لكل سطر: الكمية × سعر الوحدة يجب أن يساوي إجمالي السطر (مع فرق تقريب مقبول piastre أو اثنين).',
      'الإجمالي الكلي يجب أن يساوي مجموع إجماليات السطور بعد الخصم.',
      'إن لم يتحقق الحساب، لا تُعدّل أي رقم ليجعل الحساب يتوازن.',
      'بدلاً من ذلك: ضع uncertain=true على السطر، واذكر في warnings أي الأرقام غير متسقة (مثل: «السطر ٣: ١٢ × ٨٫٠٠ = ٩٦٫٠٠ لكن المطبوع ٨٦٫٠٠»)، واترك الرقم الذي لا تراه بوضوح null.',
      'التخمين رقم ليتوازن الحساب أسوأ من تركه فارغاً: الفارغ يُراجع، والخطأ يمر.',
    ].join('\n'),
  );

  if (packSizes.length > 0) {
    sections.push(
      [
        '## أحجام العبوات الشائعة في هذا المتجر',
        packSizes.map(entry => `${entry.pack} قطعة/كرتونة (${entry.count} صنف)`).join(' · '),
        'إن كتبت الفاتورة كمية بالكراتين، اكتب quantityMode="cartons" واملأ piecesPerCarton بحجم العبوة المطبوع إن وُجد.',
      ].join('\n'),
    );
  }

  if (input.cartonsLikely) {
    sections.push('هذا المورد يفوتر غالباً بالكراتين. انتبه للعمود الذي تعنيه الكمية.');
  }

  if (supplierList.length > 0) {
    sections.push(
      [
        '## الموردون المسجّلون',
        supplierList.join(' · '),
        'إن طابق اسم المورد المطبوع أحد هذه الأسماء فاكتبه كما هو. لا تستبدله باسم غير مطبوع.',
      ].join('\n'),
    );
  }

  if (vocabularyLines.length > 0) {
    sections.push(
      [
        '## أصناف يعرفها المتجر (لاستكمال الحروف غير الواضحة فقط)',
        vocabularyLines.join('\n'),
        'استخدم هذه القائمة فقط لتأكيد حروف تراها فعلاً في الصورة — لا تكتب اسماً من القائمة لمجرد أنه محتمل.',
      ].join('\n'),
    );
  }

  return {
    prompt: sections.join('\n\n'),
    summary: {
      productCount: products.length,
      supplierCount: suppliers.length,
      curatedProducts: curated.length,
      packSizes,
      currency,
    },
  };
}

/** Join the base extraction prompt with the expectation block. */
export function withExpectations(basePrompt: string, expectations: VisionExpectations): string {
  return expectations.prompt ? `${basePrompt}\n\n${expectations.prompt}` : basePrompt;
}
