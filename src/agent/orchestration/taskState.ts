/**
 * src/agent/orchestration/taskState.ts — Conversational Task State & Guided Workflow Engine.
 *
 * Implements Layer 2 of Hesabi's AI Business Operator:
 *   Understand → Clarify → Prepare → Validate → Confirm → Execute → Verify
 *
 * Responsibilities:
 *  - Persist active multi-step workflow state across conversation turns
 *    (adding a company/supplier/customer, adding a product with carton/unit
 *    conversion, creating a purchase or sales invoice even when the product
 *    does not yet exist in the catalog).
 *  - Detect ambiguity (e.g. "ضيف شركة X" without specifying supplier vs customer,
 *    or "فاتورة لـ X" without clarifying purchase vs sale).
 *  - Perform real duplicate checks through existing read tools before creating
 *    any company, supplier, customer, or product.
 *  - Collect missing fields one clear question at a time with clickable smart
 *    reply options, never fabricating prices, quantities, or packaging sizes.
 *  - Support mid-flow edits ("خليهم 7 كراتين بدل 5", "غيّر السعر لـ 80") and
 *    clean cancellation ("إلغاء").
 *  - Produce a structured confirmation summary before executing writes through
 *    the existing authorized AgentCore / proposal / approval pipeline.
 *  - Track completedSteps so partial failures never repeat succeeded writes.
 */

import type { AgentCore, ToolCall } from '../core/agent.ts';
import type { AgentContext, ProposalEnvelope, ReadEnvelope } from '../core/types.ts';

export type PartyRoleChoice = 'supplier' | 'customer' | 'both' | 'company';
export type ActiveTaskKind = 'add_party' | 'purchase_invoice' | 'sales_invoice' | 'create_product';
export type ActiveTaskStatus = 'collecting' | 'confirming' | 'completed' | 'cancelled';

export interface SuggestedReply {
  readonly label: string;
  readonly value: string;
}

export interface TaskPartyState {
  readonly name: string | null;
  readonly role: PartyRoleChoice | null;
  readonly recordId: string | null;
  readonly supplierId?: string | null;
  readonly customerId?: string | null;
  readonly phone?: string | null;
  readonly city?: string | null;
  readonly optionalAsked?: boolean;
  readonly duplicateChecked?: boolean;
  readonly alreadyExists?: boolean;
}

export interface TaskLineItem {
  readonly queryName: string;
  readonly productId: string | null;
  readonly productName: string | null;
  readonly existsInCatalog: boolean | null;
  readonly quantity: number | null;
  readonly unitMode: 'cartons' | 'pieces' | null;
  readonly piecesPerCarton: number | null;
  readonly totalPieces: number | null;
  /** Purchase cost per carton (when unitMode === 'cartons') or per piece. NEVER invented. */
  readonly unitPrice: string | null;
  /** Optional selling price per piece/unit when creating a new product. NEVER invented. */
  readonly salePrice?: string | null;
  readonly salePriceAsked?: boolean;
  readonly category?: string | null;
  readonly pendingCreation: boolean;
}

export interface CompletedTaskStep {
  readonly step: string;
  readonly tool: string;
  readonly recordId?: string | null;
  readonly label: string;
}

export interface ActiveTask {
  readonly id: string;
  readonly kind: ActiveTaskKind;
  readonly status: ActiveTaskStatus;
  readonly locale: 'ar' | 'en';
  readonly party: TaskPartyState;
  readonly items: readonly TaskLineItem[];
  readonly paymentStatus: 'paid' | 'credit' | 'partial' | null;
  readonly goodsReceived: boolean | null;
  readonly awaitingField: string | null;
  readonly missingFields: readonly string[];
  readonly completedSteps: readonly CompletedTaskStep[];
  /** Preserved across tasks so the next turn ("اعملي ليها فاتورة") resolves anaphora. */
  readonly lastParty?: {
    readonly name: string;
    readonly role: PartyRoleChoice;
    readonly recordId: string | null;
  } | null;
  readonly updatedAt: string;
}

export interface TaskTurnOutcome {
  /** True when the guided workflow engine handled this turn directly. */
  readonly handled: boolean;
  readonly text: string;
  readonly reads: readonly ReadEnvelope[];
  readonly proposals: readonly ProposalEnvelope[];
  readonly activeTask: ActiveTask | null;
  readonly suggestedReplies: readonly SuggestedReply[];
  /** Optional tier-1 auto-executed proposals requested by a multi-step flow. */
  readonly pendingChainedInvoice?: boolean;
}

// ---------------------------------------------------------------------------
// Parsing & normalization helpers (Arabic + English)
// ---------------------------------------------------------------------------

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩]/g, (ch) => ARABIC_DIGITS[ch] ?? ch);
}

export function foldArabic(input: string): string {
  return normalizeDigits(input)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function detectLocale(text: string, fallback: 'ar' | 'en' = 'ar'): 'ar' | 'en' {
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[a-zA-Z]/.test(text)) return 'en';
  return fallback;
}

function extractFirstNumber(text: string): number | null {
  const norm = normalizeDigits(text);
  const m = norm.match(/\b(\d+(?:\.\d+)?)\b/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function extractArabicWordNumber(text: string): number | null {
  const f = foldArabic(text);
  const pairs: ReadonlyArray<[RegExp, number]> = [
    [/\b(?:عشره|عشر)\b/, 10],
    [/\b(?:تسعه|تسع)\b/, 9],
    [/\b(?:تمانيه|ثمانيه|ثمان|تمن)\b/, 8],
    [/\b(?:سبعه|سبع)\b/, 7],
    [/\b(?:سته|ست)\b/, 6],
    [/\b(?:خمسه|خمس)\b/, 5],
    [/\b(?:اربعه|اربع)\b/, 4],
    [/\b(?:تلاته|ثلاثه|ثلاث|تلات)\b/, 3],
    [/\b(?:اتنين|اثنين|كرتونتين|كرتونتان|زجاجتين|قطعتين)\b/, 2],
    [/\b(?:واحد|واحده|كرتونه واحده)\b/, 1],
  ];
  for (const [re, val] of pairs) {
    if (re.test(f)) return val;
  }
  return null;
}

function extractQuantityAndUnit(text: string): {
  quantity: number | null;
  unitMode: 'cartons' | 'pieces' | null;
} {
  const norm = normalizeDigits(text);
  const folded = foldArabic(norm);

  const cartonRe = /(\d+)\s*(?:كرتون[هة]?|كراتين|صندوق|صناديق|باكيت|علب[هة]?|cartons?|cases?|boxes?)/i;
  const pieceRe = /(\d+)\s*(?:قطع[هة]?|قطع|زجاج[هة]?|زجاجات|حبه|حبات|وحده|وحدات|عبوه|عبوات|pcs?|pieces?|bottles?|units?)/i;

  const cm = norm.match(cartonRe);
  if (cm) return { quantity: Number(cm[1]), unitMode: 'cartons' };

  const pm = norm.match(pieceRe);
  if (pm) return { quantity: Number(pm[1]), unitMode: 'pieces' };

  const hasCartonWord = /(كرتون|كراتين|صندوق|carton|case|box)/i.test(folded);
  const hasPieceWord = /(قطع|زجاج|حبه|وحده|عبوه|piece|bottle|unit|pcs)/i.test(folded);
  const wordNum = extractArabicWordNumber(folded);
  const rawNum = extractFirstNumber(norm);
  const qty = rawNum ?? wordNum;

  if (hasCartonWord) return { quantity: qty, unitMode: 'cartons' };
  if (hasPieceWord) return { quantity: qty, unitMode: 'pieces' };
  return { quantity: qty, unitMode: null };
}

function isCancelMessage(text: string): boolean {
  const f = foldArabic(text);
  return /^(الغاء|الغي|الغي العمليه|الغي المهمه|بطلت|وقف|كنسل|cancel|stop|abort|nevermind|never mind)$/.test(
    f,
  );
}

function isSkipMessage(text: string): boolean {
  const f = foldArabic(text);
  return /(كمل بدون|بدون رقم|بدون سعر|تخطي|مش دلوقتي|لاحقا|بعدين|لا يوجد|مفيش|لا|skip|no|none|continue without|later)/.test(
    f,
  );
}

function isConfirmMessage(text: string): boolean {
  const f = foldArabic(text);
  return /(اعتماد|تنفيذ|اكد|تأكيد|تاكيد|موافق|نفذ|تمام نفذ|نعم|ايوه|اه|صح|كمل|approve|confirm|execute|yes|proceed|go ahead)/.test(
    f,
  );
}

function parsePartyRole(text: string): PartyRoleChoice | null {
  const f = foldArabic(text);
  const hasSupplier = /(مورد|توريد|بشتري منه|بشتري منها|supplier|vendor)/.test(f);
  const hasCustomer = /(عميل|زبون|ببيع له|ببيع لها|customer|client)/.test(f);
  const hasBoth = /(عميل ومورد|مورد وعميل|الاثنين|الاتنين|كلاهما|both)/.test(f);
  const hasCompanyOnly = /(شركه مصنعه|علامه تجاريه|ماركه|مصنع|brand|manufacturer|company only)/.test(f);
  if (hasBoth || (hasSupplier && hasCustomer)) return 'both';
  if (hasSupplier) return 'supplier';
  if (hasCustomer) return 'customer';
  if (hasCompanyOnly) return 'company';
  return null;
}

function extractPhone(text: string): string | null {
  const norm = normalizeDigits(text);
  const m = norm.match(/(?:\+?\d[\d\s-]{6,15}\d)/);
  return m ? m[0].replace(/\s+/g, '') : null;
}

function cleanEntityName(raw: string): string {
  return raw
    .replace(/[«»"'"".,،؟?!]+/g, ' ')
    .replace(/\b(?:جديده|جديد|للمتجر|في النظام|بالنظام|عندي|عندنا|من فضلك|لو سمحت|please|new)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extracts company/party name from phrases like "ضيف شركة أحمد بن لادن" or "add company X". */
export function detectAddPartyIntent(message: string): {
  name: string;
  explicitRole: PartyRoleChoice | null;
} | null {
  // Don't hijack invoice requests that mention a company
  if (/(فاتور|اشتريت|شراء|بعت|بيع|كرتون|كراتين|invoice|buy|bought|purchase|sell|sold)/i.test(message)) {
    return null;
  }

  const trimmed = message.trim();
  // Arabic patterns: ضيف/أضف/اضف/أنشئ/انشئ/سجل + شركة/مورد/عميل + NAME
  const arMatch = trimmed.match(
    /(?:ضيف|أضف|اضف|أضيف|اضيف|انشئ|أنشئ|انشيء|سجل|سجّل|اعمل)\s+(?:لي\s+)?(شركة|شركه|مورد|عميل)\s+(?:اسمها\s+|اسمه\s+|باسم\s+)?(.+)/i,
  );
  if (arMatch) {
    const kindWord = foldArabic(arMatch[1]);
    const rawRest = arMatch[2];
    const explicitRole =
      kindWord === 'مورد'
        ? 'supplier'
        : kindWord === 'عميل'
          ? 'customer'
          : parsePartyRole(rawRest);
    // Strip trailing role phrases if user wrote "شركة X كمورد"
    const cleaned = cleanEntityName(
      rawRest.replace(/\b(?:كمورد|كعميل|مورد|عميل|عميل ومورد|مورد وعميل)\b/gi, ''),
    );
    if (cleaned.length >= 2) {
      return { name: cleaned, explicitRole };
    }
  }

  // English patterns: add/create/register + company/supplier/customer + NAME
  const enMatch = trimmed.match(
    /(?:add|create|register|new)\s+(?:a\s+)?(company|supplier|vendor|customer|client)\s+(?:named\s+|called\s+)?(.+)/i,
  );
  if (enMatch) {
    const kindWord = enMatch[1].toLowerCase();
    const rawRest = enMatch[2];
    const explicitRole: PartyRoleChoice | null =
      kindWord === 'supplier' || kindWord === 'vendor'
        ? 'supplier'
        : kindWord === 'customer' || kindWord === 'client'
          ? 'customer'
          : parsePartyRole(rawRest);
    const cleaned = cleanEntityName(rawRest.replace(/\b(?:as a supplier|as a customer)\b/gi, ''));
    if (cleaned.length >= 2) {
      return { name: cleaned, explicitRole };
    }
  }

  return null;
}

/** Detects invoice creation intent ("اعملي ليها فاتورة بـ 5 كراتين مياه", "أنا اشتريت 5 كراتين مياه"). */
export function detectInvoiceIntent(
  message: string,
  lastParty?: ActiveTask['lastParty'] | null,
): {
  kind: 'purchase_invoice' | 'sales_invoice' | 'ambiguous';
  partyName: string | null;
  usesAnaphora: boolean;
  itemQuery: string | null;
  quantity: number | null;
  unitMode: 'cartons' | 'pieces' | null;
} | null {
  const folded = foldArabic(message);
  const hasInvoiceCue =
    /(فاتور|اشتريت|شريت|مشتريات|بعت|مبيعات|توريد|purchase invoice|sales invoice|create invoice|make an invoice|i bought|i sold)/i.test(
      folded,
    );
  if (!hasInvoiceCue) return null;

  // Don't hijack read queries, intake draft requests, or utility/operating expense bills
  if (/(مسود|مرفوع|صوره الفاتور|مصروف|مصاريف|كهرباء|ايجار|انترنت|رواتب|draft|intake|expense|rent|electricity)/i.test(folded)) {
    return null;
  }
  if (/(اعرض|عرض|وريني|قائمه|كم|اجمالي|ابحث|list|show|get|how many)/i.test(folded) && !/(اعمل|انشئ|سجل|ضيف|اشتريت|بعت|create|make|new|bought|sold)/i.test(folded)) {
    return null;
  }

  const isPurchase = /(شراء|اشتريت|شريت|مشتريات|توريد|من المورد|من شركه|purchase|bought|buy from)/i.test(folded);
  const isSale = /(بيع|بعت|مبيعات|للعميل|sales|sold|sell to)/i.test(folded);
  const usesAnaphora = /(ليها|لها|ليه|له|منها|منه|نفس الشركه|نفس المورد|نفس العميل|for them|for it|for that company|from them)/i.test(folded);

  let kind: 'purchase_invoice' | 'sales_invoice' | 'ambiguous' = 'ambiguous';
  if (isPurchase && !isSale) kind = 'purchase_invoice';
  else if (isSale && !isPurchase) kind = 'sales_invoice';
  else if (usesAnaphora && lastParty?.role === 'supplier') kind = 'purchase_invoice';
  else if (usesAnaphora && lastParty?.role === 'customer') kind = 'sales_invoice';

  // Extract explicit party name if mentioned ("من شركة X" / "لشركة X" / "للعميل X" / "from X")
  let partyName: string | null = null;
  const partyAr = message.match(
    /(?:من|لـ|ل|إلى|الى)\s+(?:شركة|شركه|المورد|مورد|العميل|عميل)\s+([^\d،,\n]+?)(?=\s+(?:بـ|ب|عدد|كمية|بكمية|\d|خمس|اربع|ثلاث|تلات|ست|سبع|ثمان|تسع|عشر)|$)/i,
  );
  if (partyAr && partyAr[1]) {
    const candidate = cleanEntityName(partyAr[1]);
    if (candidate.length >= 2) partyName = candidate;
  }
  if (
    !partyName &&
    lastParty?.name &&
    (usesAnaphora ||
      (kind === 'purchase_invoice' && (lastParty.role === 'supplier' || lastParty.role === 'both')) ||
      (kind === 'sales_invoice' && (lastParty.role === 'customer' || lastParty.role === 'both')))
  ) {
    partyName = lastParty.name;
  }

  // Extract item quantity, unit, and product keyword
  const { quantity, unitMode } = extractQuantityAndUnit(message);

  // Try to extract product name right after unit word ("5 كراتين مياه" -> "مياه")
  let itemQuery: string | null = null;
  const afterUnitAr = normalizeDigits(message).match(
    /(?:كرتون[هة]?|كراتين|صندوق|صناديق|قطع[هة]?|قطع|زجاج[هة]?|زجاجات|علب[هة]?|حبه|حبات|وحد[هة]?|وحدات|cartons?|boxes?|pieces?|bottles?|units?)\s+(?:من\s+)?([^\d،,\n]+?)(?=\s+(?:من\s+شركة|من\s+المورد|لشركة|للعميل|بسعر|سعر|بـ\s*\d|ب\s*\d|at\s+\d)|$)/i,
  );
  if (afterUnitAr && afterUnitAr[1]) {
    const cleaned = cleanEntityName(afterUnitAr[1]);
    if (cleaned.length >= 2) itemQuery = cleaned;
  }

  return { kind, partyName, usesAnaphora, itemQuery, quantity, unitMode };
}

/** Detects mid-flow edits like "خليهم 7 كراتين بدل 5" or "غيّر السعر لـ 80". */
function applyMidFlowEdits(task: ActiveTask, message: string): { task: ActiveTask; editedNoteAr?: string; editedNoteEn?: string } | null {
  const folded = foldArabic(message);
  if (!/(خلي|خليهم|غير|غيّر|عدل|عدّل|بدل|change|make it|instead of|update qty|update price)/i.test(folded)) {
    return null;
  }

  const firstItem = task.items[0];
  if (!firstItem) return null;

  // Edit quantity (e.g. "خليهم 7 كراتين بدل 5")
  const qtyEdit = extractQuantityAndUnit(message);
  const priceCue = /(سعر|جنيه|ج\.م|ريال|price|cost|egp)/i.test(folded);

  if (priceCue) {
    const newPrice = extractFirstNumber(message);
    if (newPrice !== null && newPrice > 0) {
      const updatedItem: TaskLineItem = { ...firstItem, unitPrice: String(newPrice) };
      return {
        task: { ...task, items: [updatedItem, ...task.items.slice(1)], updatedAt: new Date().toISOString() },
        editedNoteAr: `تم تعديل السعر في المهمة الحالية إلى **${newPrice}**.`,
        editedNoteEn: `Updated the price in this task to **${newPrice}**.`,
      };
    }
  }

  if (qtyEdit.quantity !== null && qtyEdit.quantity > 0 && !priceCue) {
    const newUnitMode = qtyEdit.unitMode ?? firstItem.unitMode ?? 'pieces';
    const totalPieces =
      newUnitMode === 'cartons'
        ? firstItem.piecesPerCarton
          ? qtyEdit.quantity * firstItem.piecesPerCarton
          : null
        : qtyEdit.quantity;
    const updatedItem: TaskLineItem = {
      ...firstItem,
      quantity: qtyEdit.quantity,
      unitMode: newUnitMode,
      totalPieces,
    };
    const unitLabelAr = newUnitMode === 'cartons' ? 'كرتونة' : 'قطعة';
    const unitLabelEn = newUnitMode === 'cartons' ? 'carton(s)' : 'piece(s)';
    return {
      task: { ...task, items: [updatedItem, ...task.items.slice(1)], updatedAt: new Date().toISOString() },
      editedNoteAr: `تمام، عدّلت الكمية إلى **${qtyEdit.quantity} ${unitLabelAr}**${
        totalPieces !== null && newUnitMode === 'cartons' ? ` (${totalPieces} وحدة)` : ''
      }.`,
      editedNoteEn: `Updated quantity to **${qtyEdit.quantity} ${unitLabelEn}**${
        totalPieces !== null && newUnitMode === 'cartons' ? ` (${totalPieces} units)` : ''
      }.`,
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Read helpers through AgentCore (respects RBAC, tenant isolation & audit)
// ---------------------------------------------------------------------------

function extractRows(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  if (result && typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    for (const key of ['rows', 'items', 'products', 'suppliers', 'customers', 'companies', 'data']) {
      if (Array.isArray(obj[key])) return obj[key] as Array<Record<string, unknown>>;
    }
  }
  return [];
}

async function runSafeRead(
  core: AgentCore,
  ctx: AgentContext,
  runId: string,
  name: string,
  params: Record<string, unknown>,
  reads: ReadEnvelope[],
): Promise<Array<Record<string, unknown>>> {
  try {
    const outcome = await core.call({ name, params }, ctx, runId);
    if (outcome.kind === 'read') {
      reads.push(outcome.envelope);
      return extractRows(outcome.envelope.result);
    }
  } catch {
    // Non-fatal read check; caller handles empty results gracefully
  }
  return [];
}

async function runProposal(
  core: AgentCore,
  ctx: AgentContext,
  runId: string,
  call: ToolCall,
  proposals: ProposalEnvelope[],
): Promise<ProposalEnvelope> {
  const outcome = await core.call(call, ctx, runId);
  if (outcome.kind !== 'proposal') {
    throw new Error(`Expected write proposal for ${call.name}`);
  }
  proposals.push(outcome.envelope);
  return outcome.envelope;
}

function findExactOrCloseMatch(
  rows: readonly Record<string, unknown>[],
  query: string,
): Record<string, unknown> | null {
  const needle = foldArabic(query);
  if (!needle) return null;
  for (const row of rows) {
    const name = foldArabic(String(row.name ?? row.product_name ?? ''));
    if (!name) continue;
    if (name === needle || name.includes(needle) || needle.includes(name)) {
      return row;
    }
  }
  return null;
}

function computeMissingFields(task: ActiveTask): string[] {
  const missing: string[] = [];
  if (task.kind === 'add_party') {
    if (!task.party.name) missing.push('party_name');
    if (!task.party.role) missing.push('party_role');
    else if (!task.party.optionalAsked) missing.push('party_optional_contact');
    return missing;
  }

  if (task.kind === 'purchase_invoice' || task.kind === 'sales_invoice') {
    if (!task.party.name) missing.push('party_name');
    const item = task.items[0];
    if (!item) {
      missing.push('item');
      return missing;
    }
    if (item.existsInCatalog === false && !item.productName) {
      missing.push('product_name');
    }
    if (item.quantity === null || item.quantity <= 0) {
      missing.push('quantity');
    }
    if (item.unitMode === 'cartons' && (!item.piecesPerCarton || item.piecesPerCarton <= 0)) {
      missing.push('pieces_per_carton');
    }
    if (!item.unitPrice) {
      missing.push('unit_price');
    }
    if (item.pendingCreation && !item.salePriceAsked && !item.salePrice) {
      missing.push('sale_price_optional');
    }
    if (task.kind === 'purchase_invoice' && task.goodsReceived === null) {
      missing.push('goods_received');
    }
    return missing;
  }

  return missing;
}

function buildInvoiceReviewSummary(task: ActiveTask): {
  text: string;
  suggestedReplies: SuggestedReply[];
} {
  const item = task.items[0];
  const isPurchase = task.kind === 'purchase_invoice';
  const qty = item.quantity ?? 0;
  const priceNum = Number(item.unitPrice ?? 0);
  const lineTotal =
    item.unitMode === 'cartons'
      ? qty * priceNum
      : (item.totalPieces ?? qty) * priceNum;
  const totalPieces =
    item.unitMode === 'cartons' && item.piecesPerCarton
      ? qty * item.piecesPerCarton
      : item.totalPieces ?? qty;

  if (task.locale === 'en') {
    const lines = [
      `**Review before ${isPurchase ? 'creating purchase invoice' : 'creating sales invoice'}**`,
      `- ${isPurchase ? 'Supplier' : 'Customer'}: **${task.party.name}**`,
      `- Product: **${item.productName ?? item.queryName}**${
        item.pendingCreation ? ' (new product — will be created first)' : ''
      }`,
      item.unitMode === 'cartons' && item.piecesPerCarton
        ? `- Quantity: **${qty} cartons** (${item.piecesPerCarton} units/carton = **${totalPieces} units**)`
        : `- Quantity: **${totalPieces} units**`,
      `- Confirmed price: **${item.unitPrice}** per ${item.unitMode === 'cartons' ? 'carton' : 'unit'} · Estimated line total: **${lineTotal.toFixed(2)}**`,
      item.pendingCreation
        ? item.salePrice
          ? `- Catalog selling price: **${item.salePrice}**`
          : '- Catalog selling price: not set yet (can be added later)'
        : '',
      isPurchase
        ? task.goodsReceived
          ? '- Stock impact: **Goods already received** — approving the purchase invoice will add these units to inventory through the authorized workflow.'
          : '- Stock note: **Goods not received yet** — I will NOT increase inventory automatically. You can record the product now and create the purchase receipt once the shipment arrives.'
        : '- Stock impact: approving the sales invoice will deduct these units using FEFO.',
      '',
      'Would you like to proceed with these exact details?',
    ].filter(Boolean);

    return {
      text: lines.join('\n'),
      suggestedReplies: [
        { label: 'Confirm & proceed', value: 'Confirm and proceed' },
        { label: 'Edit quantity or price', value: 'I want to change the quantity or price' },
        { label: 'Cancel', value: 'Cancel' },
      ],
    };
  }

  const lines = [
    `**مراجعة البيانات قبل ${isPurchase ? 'إنشاء فاتورة الشراء' : 'إنشاء فاتورة البيع'}**`,
    `- ${isPurchase ? 'المورد' : 'العميل'}: **${task.party.name}**`,
    `- الصنف: **${item.productName ?? item.queryName}**${
      item.pendingCreation ? ' (صنف جديد — سيتم إضافته أولاً)' : ''
    }`,
    item.unitMode === 'cartons' && item.piecesPerCarton
      ? `- الكمية: **${qty} كراتين** (الكرتونة × ${item.piecesPerCarton} = **${totalPieces} وحدة**)`
      : `- الكمية: **${totalPieces} وحدة**`,
    `- السعر المؤكد: **${item.unitPrice}** ${item.unitMode === 'cartons' ? 'للكرتونة' : 'للوحدة'} · الإجمالي المحسوب: **${lineTotal.toFixed(2)}**`,
    item.pendingCreation
      ? item.salePrice
        ? `- سعر البيع المسجل للصنف: **${item.salePrice}**`
        : '- سعر البيع للصنف: غير محدد بعد (يمكن استكماله لاحقاً)'
      : '',
    isPurchase
      ? task.goodsReceived
        ? '- أثر المخزون: **البضاعة استُلمت بالفعل** — اعتماد فاتورة الشراء سيضيف الكمية للمخزون عبر مسار الموافقات المعتمد.'
        : '- ملاحظة هامة على المخزون: **البضاعة لم تُستلم بعد** — لن يتم زيادة المخزون تلقائياً قبل الاستلام الفعلي. يمكننا إضافة الصنف الآن وتسجيل فاتورة الاستلام عند وصول البضاعة.'
      : '- أثر المخزون: اعتماد فاتورة البيع سيخصم الكمية تلقائياً حسب الأقدم صلاحية.',
    '',
    'هل تحب نعتمد البيانات دي وننفذ؟',
  ].filter(Boolean);

  return {
    text: lines.join('\n'),
    suggestedReplies: [
      { label: 'اعتماد وتنفيذ', value: 'اعتماد وتنفيذ' },
      { label: 'تعديل الكمية أو السعر', value: 'عايز أعدل الكمية أو السعر' },
      { label: 'إلغاء العملية', value: 'إلغاء' },
    ],
  };
}

function nextPromptForTask(
  task: ActiveTask,
  prefixNote?: string,
): { task: ActiveTask; text: string; suggestedReplies: SuggestedReply[] } {
  const missing = computeMissingFields(task);
  const nextField = missing[0] ?? null;
  const isAr = task.locale === 'ar';
  const withPrefix = (body: string) => (prefixNote ? `${prefixNote}\n\n${body}` : body);

  if (task.kind === 'add_party') {
    if (nextField === 'party_role') {
      const updated: ActiveTask = { ...task, status: 'collecting', awaitingField: 'party_role', missingFields: missing };
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `أكيد! هضيف **${task.party.name}**. محتاج أعرف الأول هتتعامل معاها بصفتها إيه؟`
            : `Sure — I can add **${task.party.name}**. First, how will you work with them?`,
        ),
        suggestedReplies: isAr
          ? [
              { label: 'مورد', value: 'مورد' },
              { label: 'عميل', value: 'عميل' },
              { label: 'عميل ومورد', value: 'عميل ومورد' },
              { label: 'شركة مصنّعة / علامة تجارية', value: 'شركة مصنعة' },
            ]
          : [
              { label: 'Supplier', value: 'Supplier' },
              { label: 'Customer', value: 'Customer' },
              { label: 'Both', value: 'Customer and supplier' },
              { label: 'Brand / Manufacturer', value: 'Brand / Manufacturer' },
            ],
      };
    }

    if (nextField === 'party_optional_contact') {
      const roleAr =
        task.party.role === 'supplier'
          ? 'مورد'
          : task.party.role === 'customer'
            ? 'عميل'
            : task.party.role === 'both'
              ? 'عميل ومورد'
              : 'شركة مصنّعة';
      const roleEn =
        task.party.role === 'supplier'
          ? 'a supplier'
          : task.party.role === 'customer'
            ? 'a customer'
            : task.party.role === 'both'
              ? 'both a customer and supplier'
              : 'a company / brand';
      const updated: ActiveTask = {
        ...task,
        status: 'collecting',
        awaitingField: 'party_optional_contact',
        missingFields: missing,
      };
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `تمام، **${task.party.name}** هيكون **${roleAr}** عندك. هل عندك رقم تليفون أو مدينة/عنوان للشركة؟ تقدر تكتبهم دلوقتي أو نكمل من غيرهم.`
            : `Got it — **${task.party.name}** will be added as **${roleEn}**. Do you want to include a phone number or city, or continue without them?`,
        ),
        suggestedReplies: isAr
          ? [
              { label: 'كمّل بدون رقم أو عنوان', value: 'كمّل بدون رقم أو عنوان' },
              { label: 'إلغاء', value: 'إلغاء' },
            ]
          : [
              { label: 'Continue without phone/city', value: 'Continue without phone or city' },
              { label: 'Cancel', value: 'Cancel' },
            ],
      };
    }
  }

  if (task.kind === 'purchase_invoice' || task.kind === 'sales_invoice') {
    const item = task.items[0];
    const isPurchase = task.kind === 'purchase_invoice';

    if (nextField === 'party_name') {
      const updated: ActiveTask = { ...task, status: 'collecting', awaitingField: 'party_name', missingFields: missing };
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `تمام، هنجهّز **${isPurchase ? 'فاتورة شراء' : 'فاتورة بيع'}**. مين ${isPurchase ? 'المورد' : 'العميل'} المطلوب تسجيل الفاتورة باسمه؟`
            : `Sure — let's prepare a **${isPurchase ? 'purchase invoice' : 'sales invoice'}**. Who is the ${isPurchase ? 'supplier' : 'customer'}?`,
        ),
        suggestedReplies: isAr
          ? [{ label: 'إلغاء', value: 'إلغاء' }]
          : [{ label: 'Cancel', value: 'Cancel' }],
      };
    }

    if (nextField === 'product_name') {
      const updated: ActiveTask = { ...task, status: 'collecting', awaitingField: 'product_name', missingFields: missing };
      const isWater = /(مياه|ميه|ماء|water)/i.test(item.queryName);
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `تمام، هنجهّز ${isPurchase ? 'فاتورة شراء من' : 'فاتورة بيع لـ'} **${task.party.name}**.\n\nملقتش صنف مطابق لـ **«${item.queryName}»** في الأصناف المسجلة عندك. نقدر نضيف الصنف الأول ونكمل الفاتورة على طول — اكتب اسم الصنف بالكامل (والعلامة التجارية أو الحجم إن أمكن)${isWater ? '، تقصد مياه إيه؟' : ':'}`
            : `Preparing a ${isPurchase ? 'purchase invoice from' : 'sales invoice for'} **${task.party.name}**.\n\nI couldn't find **"${item.queryName}"** in your product catalog yet. We can add it first and finish the invoice right away — what is the full product name (and brand/size)?`,
        ),
        suggestedReplies: isWater
          ? isAr
            ? [
                { label: 'مياه معدنية', value: 'مياه معدنية' },
                { label: 'مياه غازية', value: 'مياه غازية' },
                { label: 'إلغاء العملية', value: 'إلغاء' },
              ]
            : [
                { label: 'Mineral water', value: 'Mineral water' },
                { label: 'Sparkling water', value: 'Sparkling water' },
                { label: 'Cancel', value: 'Cancel' },
              ]
          : isAr
            ? [{ label: 'إلغاء العملية', value: 'إلغاء' }]
            : [{ label: 'Cancel', value: 'Cancel' }],
      };
    }

    if (nextField === 'quantity') {
      const updated: ActiveTask = { ...task, status: 'collecting', awaitingField: 'quantity', missingFields: missing };
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `كم الكمية المطلوبة من **${item.productName ?? item.queryName}**؟ (مثال: 5 كراتين أو 20 قطعة)`
            : `What quantity of **${item.productName ?? item.queryName}**? (e.g. 5 cartons or 20 pieces)`,
        ),
        suggestedReplies: isAr
          ? [
              { label: '5 كراتين', value: '5 كراتين' },
              { label: '10 كراتين', value: '10 كراتين' },
              { label: '20 قطعة', value: '20 قطعة' },
            ]
          : [
              { label: '5 cartons', value: '5 cartons' },
              { label: '10 cartons', value: '10 cartons' },
              { label: '20 pieces', value: '20 pieces' },
            ],
      };
    }

    if (nextField === 'pieces_per_carton') {
      const updated: ActiveTask = {
        ...task,
        status: 'collecting',
        awaitingField: 'pieces_per_carton',
        missingFields: missing,
      };
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `تمام. قبل إضافة **${item.productName ?? item.queryName}** وحساب إجمالي الوحدات لـ **${item.quantity} كراتين**، الكرتونة فيها كام زجاجة أو قطعة؟`
            : `Before adding **${item.productName ?? item.queryName}** and calculating total units for **${item.quantity} cartons**, how many units/bottles are in 1 carton?`,
        ),
        suggestedReplies: isAr
          ? [
              { label: '12 وحدة في الكرتونة', value: '12' },
              { label: '24 وحدة في الكرتونة', value: '24' },
              { label: '6 وحدات في الكرتونة', value: '6' },
            ]
          : [
              { label: '12 per carton', value: '12' },
              { label: '24 per carton', value: '24' },
              { label: '6 per carton', value: '6' },
            ],
      };
    }

    if (nextField === 'unit_price') {
      const updated: ActiveTask = { ...task, status: 'collecting', awaitingField: 'unit_price', missingFields: missing };
      const unitLabelAr = item.unitMode === 'cartons' ? 'الكرتونة الواحدة' : 'القطعة الواحدة';
      const unitLabelEn = item.unitMode === 'cartons' ? 'carton' : 'piece';
      const totalInfoAr =
        item.unitMode === 'cartons' && item.piecesPerCarton && item.quantity
          ? ` (${item.quantity} كراتين × ${item.piecesPerCarton} = **${item.quantity * item.piecesPerCarton} وحدة**)`
          : '';
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `تمام${totalInfoAr}. كام **سعر ${isPurchase ? 'شراء' : 'بيع'} ${unitLabelAr}** من **${item.productName ?? item.queryName}**؟`
            : `Got it. What is the confirmed **${isPurchase ? 'purchase cost' : 'selling price'} per ${unitLabelEn}** for **${item.productName ?? item.queryName}**?`,
        ),
        suggestedReplies: isAr
          ? [{ label: 'إلغاء العملية', value: 'إلغاء' }]
          : [{ label: 'Cancel', value: 'Cancel' }],
      };
    }

    if (nextField === 'sale_price_optional') {
      const updated: ActiveTask = {
        ...task,
        status: 'collecting',
        awaitingField: 'sale_price_optional',
        missingFields: missing,
      };
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `تحب تسجل **سعر بيع الوحدة** لصنف **${item.productName}** دلوقتي، ولا نكمل ونتركه يتضاف لاحقاً؟`
            : `Would you like to set a **unit selling price** for **${item.productName}** now, or skip it for later?`,
        ),
        suggestedReplies: isAr
          ? [{ label: 'تخطي سعر البيع الآن', value: 'تخطي سعر البيع الآن' }]
          : [{ label: 'Skip selling price for now', value: 'Skip selling price for now' }],
      };
    }

    if (nextField === 'goods_received') {
      const updated: ActiveTask = {
        ...task,
        status: 'collecting',
        awaitingField: 'goods_received',
        missingFields: missing,
      };
      return {
        task: updated,
        text: withPrefix(
          isAr
            ? `سؤال أخير قبل المراجعة: هل **البضاعة استُلمت بالفعل في المخزن** ولا لسه في الطريق؟ (لأن فاتورة الشراء المعتمدة بتضيف الكمية للمخزون).`
            : `One last check before review: have the **goods already been received into stock**, or are they still on the way?`,
        ),
        suggestedReplies: isAr
          ? [
              { label: 'نعم، استُلمت في المخزن', value: 'نعم استلمت البضاعة' },
              { label: 'لا، لسه ما استُلمتش', value: 'لا لم استلمها بعد' },
            ]
          : [
              { label: 'Yes, already received', value: 'Yes, goods received' },
              { label: 'No, not received yet', value: 'No, not received yet' },
            ],
      };
    }

    // All required fields collected -> enter confirmation step!
    const confirmingTask: ActiveTask = {
      ...task,
      status: 'confirming',
      awaitingField: 'confirm',
      missingFields: [],
    };
    const review = buildInvoiceReviewSummary(confirmingTask);
    return {
      task: confirmingTask,
      text: withPrefix(review.text),
      suggestedReplies: review.suggestedReplies,
    };
  }

  return {
    task: { ...task, awaitingField: null, missingFields: [] },
    text: prefixNote ?? '',
    suggestedReplies: [],
  };
}

// ---------------------------------------------------------------------------
// Main Guided Workflow Turn Driver
// ---------------------------------------------------------------------------

export async function runGuidedTaskTurn(input: {
  message: string;
  activeTask: ActiveTask | null | undefined;
  core: AgentCore;
  ctx: AgentContext;
  runId: string;
}): Promise<TaskTurnOutcome> {
  const { message, core, ctx, runId } = input;
  const reads: ReadEnvelope[] = [];
  const proposals: ProposalEnvelope[] = [];
  const locale = detectLocale(message, input.activeTask?.locale ?? 'ar');
  const isAr = locale === 'ar';

  const currentTask =
    input.activeTask &&
    input.activeTask.status !== 'completed' &&
    input.activeTask.status !== 'cancelled'
      ? input.activeTask
      : null;

  // Carry forward last resolved party even after a task completes!
  const lastParty =
    input.activeTask?.lastParty ??
    (input.activeTask?.party?.name && input.activeTask.party.role
      ? {
          name: input.activeTask.party.name,
          role: input.activeTask.party.role,
          recordId: input.activeTask.party.recordId,
        }
      : null);

  // -------------------------------------------------------------------------
  // 1. Cancellation of active task
  // -------------------------------------------------------------------------
  if (currentTask && isCancelMessage(message)) {
    return {
      handled: true,
      text: isAr
        ? 'تم إلغاء المهمة الجارية بدون إجراء أي تعديلات على بيانات المتجر.'
        : 'Cancelled the current task — no changes were made to your store data.',
      reads,
      proposals,
      activeTask: lastParty
        ? {
            ...currentTask,
            status: 'cancelled',
            awaitingField: null,
            lastParty,
            updatedAt: new Date().toISOString(),
          }
        : null,
      suggestedReplies: [],
    };
  }

  // -------------------------------------------------------------------------
  // 2. Continue an IN-PROGRESS ActiveTask
  // -------------------------------------------------------------------------
  if (currentTask) {
    // Allow mid-flow edits ("خليهم 7 كراتين بدل 5", "غيّر السعر لـ 80")
    const editHit = applyMidFlowEdits(currentTask, message);
    if (editHit) {
      const next = nextPromptForTask(
        editHit.task,
        isAr ? editHit.editedNoteAr : editHit.editedNoteEn,
      );
      return {
        handled: true,
        text: next.text,
        reads,
        proposals,
        activeTask: next.task,
        suggestedReplies: next.suggestedReplies,
      };
    }

    // ---- Continue ADD PARTY ----
    if (currentTask.kind === 'add_party') {
      if (currentTask.awaitingField === 'party_role') {
        const chosenRole = parsePartyRole(message);
        if (!chosenRole) {
          const retry = nextPromptForTask(
            currentTask,
            isAr
              ? 'محتاج بس تحدد الصفة بوضوح عشان أسجلها في المكان الصحيح:'
              : 'Please pick how this company should be registered:',
          );
          return {
            handled: true,
            text: retry.text,
            reads,
            proposals,
            activeTask: retry.task,
            suggestedReplies: retry.suggestedReplies,
          };
        }
        const updated: ActiveTask = {
          ...currentTask,
          party: { ...currentTask.party, role: chosenRole },
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'party_optional_contact') {
        const skip = isSkipMessage(message);
        const phone = skip ? null : extractPhone(message);
        const cityCandidate = skip
          ? null
          : message
              .replace(/(?:\+?\d[\d\s-]{6,15}\d)/g, '')
              .replace(/(?:رقم|تليفون|موبايل|هاتف|عنوان|مدينة|مدينه|phone|tel|city|address|:|-)/gi, '')
              .trim() || null;

        const partyName = currentTask.party.name ?? '';
        const role = currentTask.party.role ?? 'supplier';

        // Prepare real tool proposal(s) — execution happens in runs.ts and is verified there!
        const baseParams: Record<string, unknown> = {
          name: partyName,
          ...(phone ? { phone } : {}),
          ...(cityCandidate ? { city: cityCandidate } : {}),
        };

        if (role === 'supplier' || role === 'both') {
          await runProposal(core, ctx, runId, { name: 'suppliers.create', params: baseParams }, proposals);
        }
        if (role === 'customer' || role === 'both') {
          await runProposal(core, ctx, runId, { name: 'customers.create', params: baseParams }, proposals);
        }
        if (role === 'company') {
          const companyParams: Record<string, unknown> = {
            name: partyName,
            ...(phone ? { phone } : {}),
            ...(cityCandidate ? { notes: cityCandidate } : {}),
          };
          await runProposal(core, ctx, runId, { name: 'companies.create', params: companyParams }, proposals);
        }

        const updatedTask: ActiveTask = {
          ...currentTask,
          status: 'completed',
          awaitingField: null,
          missingFields: [],
          party: {
            ...currentTask.party,
            phone,
            city: cityCandidate,
            optionalAsked: true,
          },
          lastParty: { name: partyName, role, recordId: null },
          updatedAt: new Date().toISOString(),
        };

        // Note: runs.ts will verify actual backend execution and replace/enrich this
        // text ONLY after ctx.ports.execute confirms success (never claiming done prematurely!).
        return {
          handled: true,
          text: isAr
            ? `جارٍ تنفيذ تسجيل **${partyName}** في النظام والتحقق من النتيجة…`
            : `Submitting **${partyName}** to the backend and verifying the result…`,
          reads,
          proposals,
          activeTask: updatedTask,
          suggestedReplies: [],
        };
      }
    }

    // ---- Continue PURCHASE / SALES INVOICE ----
    if (currentTask.kind === 'purchase_invoice' || currentTask.kind === 'sales_invoice') {
      const item = currentTask.items[0];

      if (currentTask.awaitingField === 'invoice_direction') {
        const folded = foldArabic(message);
        const isSale = /(بيع|مبيعات|عميل|sales|sell)/.test(folded);
        const isPurchase = /(شراء|مشتريات|مورد|purchase|buy)/.test(folded);
        if (!isSale && !isPurchase) {
          return {
            handled: true,
            text: isAr
              ? 'هل الفاتورة دي **فاتورة شراء من المورد** ولا **فاتورة بيع للعميل**؟'
              : 'Is this a **purchase invoice from a supplier** or a **sales invoice to a customer**?',
            reads,
            proposals,
            activeTask: currentTask,
            suggestedReplies: isAr
              ? [
                  { label: 'فاتورة شراء من المورد', value: 'فاتورة شراء' },
                  { label: 'فاتورة بيع للعميل', value: 'فاتورة بيع' },
                ]
              : [
                  { label: 'Purchase invoice', value: 'Purchase invoice' },
                  { label: 'Sales invoice', value: 'Sales invoice' },
                ],
          };
        }
        const resolvedKind: ActiveTaskKind = isPurchase ? 'purchase_invoice' : 'sales_invoice';
        const updated: ActiveTask = {
          ...currentTask,
          kind: resolvedKind,
          awaitingField: null,
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'party_name') {
        const cleaned = cleanEntityName(message);
        if (cleaned.length < 2) {
          const retry = nextPromptForTask(currentTask);
          return {
            handled: true,
            text: retry.text,
            reads,
            proposals,
            activeTask: retry.task,
            suggestedReplies: retry.suggestedReplies,
          };
        }
        const searchTool = currentTask.kind === 'purchase_invoice' ? 'suppliers.search' : 'customers.search';
        const rows = await runSafeRead(core, ctx, runId, searchTool, { query: cleaned, limit: 10 }, reads);
        const hit = findExactOrCloseMatch(rows, cleaned);
        const updated: ActiveTask = {
          ...currentTask,
          party: {
            ...currentTask.party,
            name: String(hit?.name ?? cleaned),
            recordId: hit ? String(hit.id ?? hit.record_id ?? '') || null : null,
            alreadyExists: Boolean(hit),
          },
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'product_name' && item) {
        const rawName = cleanEntityName(message);
        if (rawName.length < 2) {
          const retry = nextPromptForTask(currentTask);
          return {
            handled: true,
            text: retry.text,
            reads,
            proposals,
            activeTask: retry.task,
            suggestedReplies: retry.suggestedReplies,
          };
        }
        // Check catalog again for duplicates with the refined name!
        const matches = await runSafeRead(
          core,
          ctx,
          runId,
          'inventory.search_products',
          { query: rawName, limit: 10 },
          reads,
        );
        const existing = findExactOrCloseMatch(matches, rawName);
        let updatedItem: TaskLineItem;
        let prefixNote: string | undefined;

        if (existing) {
          const ppc = Number(existing.pieces_per_carton ?? existing.piecesPerCarton ?? 0) || null;
          const totalPieces =
            item.unitMode === 'cartons' && ppc && item.quantity
              ? item.quantity * ppc
              : item.unitMode === 'pieces'
                ? item.quantity
                : null;
          updatedItem = {
            ...item,
            productId: String(existing.record_id ?? existing.id ?? '') || null,
            productName: String(existing.name ?? rawName),
            existsInCatalog: true,
            pendingCreation: false,
            piecesPerCarton: ppc ?? item.piecesPerCarton,
            totalPieces,
          };
          prefixNote = isAr
            ? `لقيت الصنف مسجل بالفعل عندك باسم **${updatedItem.productName}** — هستخدمه مباشرة بدون تكرار.`
            : `Found existing product **${updatedItem.productName}** in your catalog — using it without creating a duplicate.`;
        } else {
          updatedItem = {
            ...item,
            productName: rawName,
            existsInCatalog: false,
            pendingCreation: true,
          };
        }

        const updated: ActiveTask = {
          ...currentTask,
          items: [updatedItem, ...currentTask.items.slice(1)],
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated, prefixNote);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'quantity' && item) {
        const parsed = extractQuantityAndUnit(message);
        if (!parsed.quantity || parsed.quantity <= 0) {
          const retry = nextPromptForTask(currentTask);
          return {
            handled: true,
            text: retry.text,
            reads,
            proposals,
            activeTask: retry.task,
            suggestedReplies: retry.suggestedReplies,
          };
        }
        const unitMode = parsed.unitMode ?? item.unitMode ?? 'pieces';
        const totalPieces =
          unitMode === 'cartons'
            ? item.piecesPerCarton
              ? parsed.quantity * item.piecesPerCarton
              : null
            : parsed.quantity;
        const updatedItem: TaskLineItem = {
          ...item,
          quantity: parsed.quantity,
          unitMode,
          totalPieces,
        };
        const updated: ActiveTask = {
          ...currentTask,
          items: [updatedItem, ...currentTask.items.slice(1)],
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'pieces_per_carton' && item) {
        const ppc = extractFirstNumber(message) ?? extractArabicWordNumber(message);
        if (!ppc || !Number.isInteger(ppc) || ppc <= 0 || ppc > 1000) {
          const retry = nextPromptForTask(
            currentTask,
            isAr
              ? 'اكتب رقم صحيح لعدد الوحدات داخل الكرتونة (مثلاً 6 أو 12 أو 24).'
              : 'Please enter a whole number of units per carton (e.g. 6, 12, or 24).',
          );
          return {
            handled: true,
            text: retry.text,
            reads,
            proposals,
            activeTask: retry.task,
            suggestedReplies: retry.suggestedReplies,
          };
        }
        const totalPieces = item.quantity ? item.quantity * ppc : null;
        const updatedItem: TaskLineItem = {
          ...item,
          piecesPerCarton: ppc,
          totalPieces,
        };
        const updated: ActiveTask = {
          ...currentTask,
          items: [updatedItem, ...currentTask.items.slice(1)],
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'unit_price' && item) {
        const price = extractFirstNumber(message);
        if (price === null || price <= 0) {
          const retry = nextPromptForTask(
            currentTask,
            isAr
              ? 'محتاج رقم واضح للسعر (أكبر من صفر) — مش هقدر أحسب إجمالي الفاتورة بسعر غير مؤكد.'
              : 'Please enter a valid price greater than zero — I cannot compute an invoice total without a confirmed price.',
          );
          return {
            handled: true,
            text: retry.text,
            reads,
            proposals,
            activeTask: retry.task,
            suggestedReplies: retry.suggestedReplies,
          };
        }
        const updatedItem: TaskLineItem = { ...item, unitPrice: String(price) };
        const updated: ActiveTask = {
          ...currentTask,
          items: [updatedItem, ...currentTask.items.slice(1)],
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'sale_price_optional' && item) {
        const skip = isSkipMessage(message);
        const salePrice = skip ? null : extractFirstNumber(message);
        const updatedItem: TaskLineItem = {
          ...item,
          salePrice: salePrice !== null && salePrice > 0 ? String(salePrice) : null,
          salePriceAsked: true,
        };
        const updated: ActiveTask = {
          ...currentTask,
          items: [updatedItem, ...currentTask.items.slice(1)],
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.awaitingField === 'goods_received') {
        const folded = foldArabic(message);
        const receivedNo = /(لا|لم استلم|لسه|ما استلمت|في الطريق|لم تصل|not received|no|on the way)/.test(folded);
        const receivedYes = /(نعم|ايوه|اه|استلمت|وصلت|في المخزن|yes|received|in stock)/.test(folded);
        if (!receivedNo && !receivedYes) {
          const retry = nextPromptForTask(currentTask);
          return {
            handled: true,
            text: retry.text,
            reads,
            proposals,
            activeTask: retry.task,
            suggestedReplies: retry.suggestedReplies,
          };
        }
        const updated: ActiveTask = {
          ...currentTask,
          goodsReceived: receivedYes && !receivedNo,
          updatedAt: new Date().toISOString(),
        };
        const next = nextPromptForTask(updated);
        return {
          handled: true,
          text: next.text,
          reads,
          proposals,
          activeTask: next.task,
          suggestedReplies: next.suggestedReplies,
        };
      }

      if (currentTask.status === 'confirming' && item) {
        if (!isConfirmMessage(message)) {
          // User wants to edit something in free text
          return {
            handled: true,
            text: isAr
              ? 'قولي تحب تعدّل إيه بالضبط (مثلاً: «خليهم 7 كراتين بدل 5» أو «غيّر السعر لـ 80»)، أو اضغط **اعتماد وتنفيذ** لو البيانات صحيحة.'
              : 'Tell me what to change (e.g. "make it 7 cartons instead of 5" or "change price to 80"), or click **Confirm & proceed**.',
            reads,
            proposals,
            activeTask: currentTask,
            suggestedReplies: isAr
              ? [
                  { label: 'اعتماد وتنفيذ', value: 'اعتماد وتنفيذ' },
                  { label: 'إلغاء العملية', value: 'إلغاء' },
                ]
              : [
                  { label: 'Confirm & proceed', value: 'Confirm and proceed' },
                  { label: 'Cancel', value: 'Cancel' },
                ],
          };
        }

        // EXECUTE PHASE:
        // Step A: If product needs creation (and not already created in completedSteps), propose inventory.create_product first.
        const productAlreadyCreated = currentTask.completedSteps.find(
          (s) => s.tool === 'inventory.create_product' && s.recordId,
        );
        const resolvedProductId = item.productId ?? productAlreadyCreated?.recordId ?? null;

        if (item.pendingCreation && !resolvedProductId) {
          const costPerPiece =
            item.unitMode === 'cartons' && item.piecesPerCarton && item.unitPrice
              ? (Number(item.unitPrice) / item.piecesPerCarton).toFixed(2)
              : item.unitPrice;
          const createProdParams: Record<string, unknown> = {
            name: item.productName ?? item.queryName,
            unit: item.unitMode === 'cartons' ? 'كرتونة' : 'قطعة',
            ...(item.piecesPerCarton ? { pieces_per_carton: item.piecesPerCarton } : {}),
            quantity: 0, // NEVER inflate stock during catalog creation!
            ...(costPerPiece ? { cost_price: costPerPiece } : {}),
            ...(item.salePrice ? { sale_price: item.salePrice } : {}),
          };
          await runProposal(
            core,
            ctx,
            runId,
            { name: 'inventory.create_product', params: createProdParams },
            proposals,
          );

          // If goods were NOT received yet, we stop safely after adding the product (Rule #8: never inflate stock before receipt!).
          if (currentTask.kind === 'purchase_invoice' && currentTask.goodsReceived === false) {
            return {
              handled: true,
              text: isAr
                ? `جارٍ إضافة الصنف **${item.productName ?? item.queryName}** برصيد افتتاحي 0 حتى تصل البضاعة فعلياً…`
                : `Adding product **${item.productName ?? item.queryName}** with 0 opening stock until the shipment is received…`,
              reads,
              proposals,
              activeTask: {
                ...currentTask,
                status: 'completed',
                awaitingField: null,
                updatedAt: new Date().toISOString(),
              },
              suggestedReplies: [],
              pendingChainedInvoice: false,
            };
          }

          // Signal runs.ts to verify product creation execution first, then chain the purchase_invoices.create proposal with the real new product_id!
          return {
            handled: true,
            text: isAr
              ? `جارٍ إضافة الصنف الجديد **${item.productName ?? item.queryName}** ثم تجهيز فاتورة الشراء للموافقة…`
              : `Creating new product **${item.productName ?? item.queryName}** first, then preparing the purchase invoice for approval…`,
            reads,
            proposals,
            activeTask: currentTask,
            suggestedReplies: [],
            pendingChainedInvoice: true,
          };
        }

        // Step B: Product already exists -> propose the invoice directly (tier 3 -> ApprovalCard)
        if (currentTask.kind === 'purchase_invoice' && currentTask.goodsReceived === false) {
          return {
            handled: true,
            text: isAr
              ? `بما إن البضاعة **لم تُستلم بعد**، لم أُسجّل فاتورة استلام شراء عشان مايزيدش المخزون قبل وصول البضاعة. أول ما توصل البضاعة قولي وهجهّزلك فاتورة الشراء فوراً.`
              : `Since the goods have **not been received yet**, I did not post a goods-receipt purchase invoice so inventory is not overstated. Let me know once the shipment arrives.`,
            reads,
            proposals,
            activeTask: {
              ...currentTask,
              status: 'completed',
              awaitingField: null,
              updatedAt: new Date().toISOString(),
            },
            suggestedReplies: [],
          };
        }

        await proposeInvoiceFromTask(core, ctx, runId, currentTask, resolvedProductId, proposals);
        return {
          handled: true,
          text: isAr
            ? `جهّزت مقترح **${currentTask.kind === 'purchase_invoice' ? 'فاتورة الشراء' : 'فاتورة البيع'}** في بطاقة الموافقة أدناه — لن يتم التنفيذ أو تعديل المخزون قبل مراجعتك واعتمادك.`
            : `Prepared the **${currentTask.kind === 'purchase_invoice' ? 'purchase invoice' : 'sales invoice'}** proposal below — nothing changes in stock or accounts until you approve it.`,
          reads,
          proposals,
          activeTask: {
            ...currentTask,
            status: 'completed',
            awaitingField: null,
            updatedAt: new Date().toISOString(),
          },
          suggestedReplies: [],
        };
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. Start a NEW Guided Task if the user triggers an ambiguous/multi-step intent
  // -------------------------------------------------------------------------

  // 3A. Adding a party ("ضيف شركة أحمد بن لادن")
  const partyIntent = detectAddPartyIntent(message);
  if (partyIntent) {
    // Check duplicates across suppliers, customers, and companies BEFORE creating!
    const [suppliers, customers, companies] = await Promise.all([
      runSafeRead(core, ctx, runId, 'suppliers.search', { query: partyIntent.name, limit: 10 }, reads),
      runSafeRead(core, ctx, runId, 'customers.search', { query: partyIntent.name, limit: 10 }, reads),
      runSafeRead(core, ctx, runId, 'companies.search', { query: partyIntent.name, limit: 10 }, reads),
    ]);

    const dupSupplier = findExactOrCloseMatch(suppliers, partyIntent.name);
    const dupCustomer = findExactOrCloseMatch(customers, partyIntent.name);
    const dupCompany = findExactOrCloseMatch(companies, partyIntent.name);
    const existing = dupSupplier ?? dupCustomer ?? dupCompany;

    if (existing) {
      const existingRole: PartyRoleChoice = dupSupplier
        ? dupCustomer
          ? 'both'
          : 'supplier'
        : dupCustomer
          ? 'customer'
          : 'company';
      const existingName = String(existing.name ?? partyIntent.name);
      const existingId = String(existing.id ?? existing.record_id ?? '') || null;
      const roleLabelAr =
        existingRole === 'supplier'
          ? 'مورد'
          : existingRole === 'customer'
            ? 'عميل'
            : existingRole === 'both'
              ? 'عميل ومورد'
              : 'شركة';

      return {
        handled: true,
        text: isAr
          ? `**${existingName}** موجود بالفعل في النظام بصفة **${roleLabelAr}**${existingId ? ` (المعرف: \`${existingId}\`)` : ''} — لم أُنشئ سجلاً مكرراً. تحب نعمل ليه فاتورة دلوقتي أو نعدّل بياناته؟`
          : `**${existingName}** is already registered as a **${existingRole}**${existingId ? ` (ID: \`${existingId}\`)` : ''} — I did not create a duplicate. Would you like to create an invoice or update their details?`,
        reads,
        proposals,
        activeTask: {
          id: `task-${runId.slice(0, 8)}`,
          kind: 'add_party',
          status: 'completed',
          locale,
          party: { name: existingName, role: existingRole, recordId: existingId, alreadyExists: true, duplicateChecked: true },
          items: [],
          paymentStatus: null,
          goodsReceived: null,
          awaitingField: null,
          missingFields: [],
          completedSteps: [],
          lastParty: { name: existingName, role: existingRole, recordId: existingId },
          updatedAt: new Date().toISOString(),
        },
        suggestedReplies: isAr
          ? [
              { label: `عمل فاتورة لـ ${existingName}`, value: `اعمل فاتورة شراء من ${existingName}` },
            ]
          : [
              { label: `Create invoice for ${existingName}`, value: `Create a purchase invoice from ${existingName}` },
            ],
      };
    }

    const newTask: ActiveTask = {
      id: `task-${runId.slice(0, 8)}`,
      kind: 'add_party',
      status: 'collecting',
      locale,
      party: {
        name: partyIntent.name,
        role: partyIntent.explicitRole,
        recordId: null,
        duplicateChecked: true,
        optionalAsked: false,
      },
      items: [],
      paymentStatus: null,
      goodsReceived: null,
      awaitingField: null,
      missingFields: [],
      completedSteps: [],
      lastParty,
      updatedAt: new Date().toISOString(),
    };
    const next = nextPromptForTask(newTask);
    return {
      handled: true,
      text: next.text,
      reads,
      proposals,
      activeTask: next.task,
      suggestedReplies: next.suggestedReplies,
    };
  }

  // 3B. Multi-step Invoice creation ("اعملي ليها فاتورة بـ 5 كراتين مياه", "أنا اشتريت 5 كراتين مياه")
  const invoiceIntent = detectInvoiceIntent(message, lastParty);
  if (invoiceIntent) {
    // Resolve party in backend if name known
    let partyName = invoiceIntent.partyName;
    let partyId: string | null =
      lastParty && partyName && foldArabic(lastParty.name) === foldArabic(partyName)
        ? lastParty.recordId
        : null;
    let partyRole: PartyRoleChoice | null =
      lastParty && partyName && foldArabic(lastParty.name) === foldArabic(partyName)
        ? lastParty.role
        : invoiceIntent.kind === 'purchase_invoice'
          ? 'supplier'
          : invoiceIntent.kind === 'sales_invoice'
            ? 'customer'
            : null;

    if (partyName && !partyId) {
      const searchTool = invoiceIntent.kind === 'sales_invoice' ? 'customers.search' : 'suppliers.search';
      const rows = await runSafeRead(core, ctx, runId, searchTool, { query: partyName, limit: 10 }, reads);
      const hit = findExactOrCloseMatch(rows, partyName);
      if (hit) {
        partyName = String(hit.name ?? partyName);
        partyId = String(hit.id ?? hit.record_id ?? '') || null;
      }
    }

    // Search catalog for item if user mentioned one
    const items: TaskLineItem[] = [];
    if (invoiceIntent.itemQuery) {
      const prodRows = await runSafeRead(
        core,
        ctx,
        runId,
        'inventory.search_products',
        { query: invoiceIntent.itemQuery, limit: 10 },
        reads,
      );
      const hit = findExactOrCloseMatch(prodRows, invoiceIntent.itemQuery);
      if (hit) {
        const ppc = Number(hit.pieces_per_carton ?? hit.piecesPerCarton ?? 0) || null;
        const qty = invoiceIntent.quantity;
        const unitMode = invoiceIntent.unitMode;
        const totalPieces =
          unitMode === 'cartons' && ppc && qty
            ? qty * ppc
            : unitMode === 'pieces'
              ? qty
              : null;
        items.push({
          queryName: invoiceIntent.itemQuery,
          productId: String(hit.record_id ?? hit.id ?? '') || null,
          productName: String(hit.name ?? invoiceIntent.itemQuery),
          existsInCatalog: true,
          quantity: qty,
          unitMode,
          piecesPerCarton: ppc,
          totalPieces,
          unitPrice: null, // Always confirm invoice price explicitly!
          pendingCreation: false,
        });
      } else {
        items.push({
          queryName: invoiceIntent.itemQuery,
          productId: null,
          productName: null,
          existsInCatalog: false,
          quantity: invoiceIntent.quantity,
          unitMode: invoiceIntent.unitMode,
          piecesPerCarton: null,
          totalPieces: null,
          unitPrice: null,
          pendingCreation: true,
        });
      }
    }

    if (invoiceIntent.kind === 'ambiguous') {
      const ambTask: ActiveTask = {
        id: `task-${runId.slice(0, 8)}`,
        kind: 'purchase_invoice',
        status: 'collecting',
        locale,
        party: { name: partyName, role: partyRole, recordId: partyId },
        items,
        paymentStatus: null,
        goodsReceived: null,
        awaitingField: 'invoice_direction',
        missingFields: ['invoice_direction'],
        completedSteps: [],
        lastParty,
        updatedAt: new Date().toISOString(),
      };
      return {
        handled: true,
        text: isAr
          ? `أكيد! نقدر نجهّز الفاتورة${partyName ? ` مع **${partyName}**` : ''}. بس وضّحلي الأول: هل دي **فاتورة شراء** (بضاعة داخلة) ولا **فاتورة بيع** (بضاعة خارجة)؟`
          : `Sure! I can prepare that invoice${partyName ? ` for **${partyName}**` : ''}. First, is this a **purchase invoice** (stock in) or a **sales invoice** (stock out)?`,
        reads,
        proposals,
        activeTask: ambTask,
        suggestedReplies: isAr
          ? [
              { label: 'فاتورة شراء من المورد', value: 'فاتورة شراء' },
              { label: 'فاتورة بيع للعميل', value: 'فاتورة بيع' },
            ]
          : [
              { label: 'Purchase invoice', value: 'Purchase invoice' },
              { label: 'Sales invoice', value: 'Sales invoice' },
            ],
      };
    }

    const newTask: ActiveTask = {
      id: `task-${runId.slice(0, 8)}`,
      kind: invoiceIntent.kind,
      status: 'collecting',
      locale,
      party: { name: partyName, role: partyRole, recordId: partyId },
      items,
      paymentStatus: null,
      goodsReceived: invoiceIntent.kind === 'purchase_invoice' ? null : true,
      awaitingField: null,
      missingFields: [],
      completedSteps: [],
      lastParty,
      updatedAt: new Date().toISOString(),
    };
    const next = nextPromptForTask(newTask);
    return {
      handled: true,
      text: next.text,
      reads,
      proposals,
      activeTask: next.task,
      suggestedReplies: next.suggestedReplies,
    };
  }

  return {
    handled: false,
    text: '',
    reads,
    proposals,
    activeTask: input.activeTask ?? null,
    suggestedReplies: [],
  };
}

/** Builds and dispatches the real purchase_invoices.create or sales_invoices.create proposal. */
export async function proposeInvoiceFromTask(
  core: AgentCore,
  ctx: AgentContext,
  runId: string,
  task: ActiveTask,
  resolvedProductId: string | null,
  proposals: ProposalEnvelope[],
): Promise<ProposalEnvelope> {
  const item = task.items[0];
  const qty = item.quantity ?? 1;
  const ppc = item.piecesPerCarton ?? 1;
  const isCartons = item.unitMode === 'cartons';
  const totalPieces = isCartons ? qty * ppc : qty;
  const unitPrice = item.unitPrice ?? '0';

  if (task.kind === 'purchase_invoice') {
    const pieceCost = isCartons ? (Number(unitPrice) / ppc).toFixed(2) : unitPrice;
    const params: Record<string, unknown> = {
      supplier_name: task.party.name ?? '',
      ...(task.party.recordId ? { supplier_id: task.party.recordId } : {}),
      items: [
        {
          ...(resolvedProductId ? { product_id: resolvedProductId } : {}),
          product_name: item.productName ?? item.queryName,
          quantity_mode: isCartons ? 'cartons' : 'pieces',
          ...(isCartons ? { cartons: qty, pieces_per_carton: ppc } : {}),
          pieces: totalPieces,
          unit_price: pieceCost,
        },
      ],
      payment_status: task.paymentStatus ?? 'credit',
    };
    return runProposal(core, ctx, runId, { name: 'purchase_invoices.create', params }, proposals);
  }

  const piecePrice = isCartons ? (Number(unitPrice) / ppc).toFixed(2) : unitPrice;
  const params: Record<string, unknown> = {
    customer_name: task.party.name ?? '',
    ...(task.party.recordId ? { customer_id: task.party.recordId } : {}),
    items: [
      {
        product_id: resolvedProductId ?? item.productId ?? '',
        quantity_mode: isCartons ? 'cartons' : 'pieces',
        ...(isCartons ? { cartons: qty, pieces_per_carton: ppc } : {}),
        pieces: totalPieces,
        unit_price: piecePrice,
      },
    ],
    payment_status: task.paymentStatus ?? 'paid',
  };
  return runProposal(core, ctx, runId, { name: 'sales_invoices.create', params }, proposals);
}

/** Compact serialization of ActiveTask for LLM system context on non-guided turns. */
export function formatActiveTaskForPrompt(task: ActiveTask | null | undefined): string {
  if (!task) return '';
  if (task.status === 'completed' || task.status === 'cancelled') {
    if (!task.lastParty) return '';
    return `[آخر طرف تم التعامل معه في هذه المحادثة: ${task.lastParty.name} (${task.lastParty.role})${
      task.lastParty.recordId ? ` · المعرف: ${task.lastParty.recordId}` : ''
    }]`;
  }
  return [
    '[حالة المهمة الجارية — استكملها ولا تبدأ من الصفر]',
    JSON.stringify({
      kind: task.kind,
      status: task.status,
      party: task.party,
      items: task.items,
      awaitingField: task.awaitingField,
      missingFields: task.missingFields,
      completedSteps: task.completedSteps,
    }),
  ].join('\n');
}
