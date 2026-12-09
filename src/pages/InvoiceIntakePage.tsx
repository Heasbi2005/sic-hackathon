/**
 * Invoice intake review workspace.
 *
 * Layout (RTL-first, because the users are Arabic-speaking and the paper is
 * Arabic):
 *
 *   ┌───────────────────────────────┬──────────────────────────────┐
 *   │  الأصل (the uploaded page)    │  ما قرأه النظام + التصحيح     │
 *   │  image / PDF in an iframe     │  header fields, per-line rows │
 *   │  zoom + open in new tab       │  product choice, quantity     │
 *   ├───────────────────────────────┴──────────────────────────────┤
 *   │  الموانع (blockers) + التحذيرات (warnings) + الإجماليات        │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * Rules the UI obeys (they mirror the server, which is the authority):
 *  - It never says "تم الاستلام" unless the server answered 201.
 *  - It shows the printed total and the computed total separately, with the
 *    difference, and states that the computed one is what will be posted.
 *  - Saving a draft is a distinct button from receiving, with a different
 *    permission, and the draft button explains that it moves no stock.
 *  - When no OCR provider is configured, it says so plainly and offers the two
 *    things that DO work: Excel upload and pasting the invoice text.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from '../router/Router';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  PageContainer,
  PageHeader,
  Spinner,
} from '../components/ui';

// ---------------------------------------------------------------------------
// Types (mirror server responses; no business logic here)
// ---------------------------------------------------------------------------

type Issue = {
  code: string;
  severity: 'blocker' | 'warning';
  message: string;
  field?: string;
  lineIndex?: number;
  details?: Record<string, unknown>;
};

type CandidateLine = {
  index: number;
  description: string;
  barcode: string | null;
  quantityMode: 'cartons' | 'pieces';
  cartons: number | null;
  piecesPerCarton: number | null;
  quantityPieces: number | null;
  unitPriceCents: number | null;
  cartonPriceCents: number | null;
  printedLineTotalCents: number | null;
  productId: string | null;
  productName: string | null;
  match: { id: string | null; score: number; alternatives: Array<{ id: string; name: string; score: number }> };
};

type ProvenanceEntry = {
  field: string;
  method: 'user' | 'layout' | 'derived' | 'text_line' | 'absent';
  page: number | null;
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  confidence: number | null;
  text: string | null;
  source: { engine: string | null; variant: string | null; provider: string | null };
  line?: number;
};

type ProvenanceRecord = {
  source: { engine: string | null; variant: string | null; provider: string | null };
  fields: ProvenanceEntry[];
  lines: ProvenanceEntry[];
  attempts: Array<{ engine: string; variant: string; ok: boolean; code: string; chars: number; durationMs: number }>;
  userCorrected: boolean;
};

type IntakeDoc = {
  id: string;
  status: string;
  source: {
    kind: string;
    fileName: string;
    mimeType: string;
    size: number;
    pages?: Array<{ fileName: string; mimeType: string; size: number }>;
  };
  candidate: {
    supplierName: string | null;
    invoiceNumber: string | null;
    date: string | null;
    lines: CandidateLine[];
    printed: { subtotalCents: number | null; netTotalCents: number | null };
    provider: string;
  } | null;
  review: { blockers: Issue[]; warnings: Issue[]; corrections: Array<Record<string, unknown>> };
  /**
   * Where each value came from: engine, image variant, page, box and the engine's own
   * confidence. Stored by the server at extraction time and never recomputed on read.
   */
  provenance?: ProvenanceRecord | null;
  /**
   * What the camera and the enhancer said about the upload. Numbers only, recorded
   * by the server so a reviewer asking "why did it read ٠ as ٥" can see that the
   * photo was soft and the print faint.
   */
  imageQuality?: {
    width: number;
    height: number;
    sharpness: number | null;
    contrast: number | null;
    unevenLight: boolean;
    illuminationDelta: number | null;
    skewDeg: number | null;
    noise: number | null;
    faintInk: boolean;
    variants: string[];
    degraded: boolean;
    degradedReason: string | null;
  } | null;
  draft: {
    items: Array<{ productId: string; pieces: number; unitCost: number }>;
    totals: { netTotal: number; totalPieces: number };
    comparison: {
      printedNetTotalCents: number | null;
      netTotalDeltaCents: number | null;
    };
    draftHash?: string;
  } | null;
  receipt: { invoiceNumber: string; invoiceId: string; postedAt: string } | null;
  originalUrl?: string;
  /** Extra pages appended to the same invoice, in page order (page 2 onwards). */
  pageUrls?: Array<{ fileName: string; page: number; url: string | null }>;
  createdAt: string;
};

type Summary = {
  id: string;
  status: string;
  createdAt: string;
  source: { kind: string; fileName: string };
  supplierName: string | null;
  invoiceNumber: string | null;
  netTotal: number | null;
  blockerCount: number;
  warningCount: number;
  receipt: { invoiceNumber: string } | null;
};

/**
 * "Where did this number come from?" — the provenance panel.
 *
 * Every value the reviewer is about to approve is listed with the engine, the image
 * variant and the engine's own confidence. Three rules make this trustworthy rather
 * than decorative:
 *
 *  - a value with no confidence is shown as «المحرك ما أبلغش بنسبة ثقة», never as a
 *    percentage that was not reported;
 *  - a value with no matching line says so, instead of borrowing a neighbour's box;
 *  - a value the reviewer corrected is labelled as theirs, because the engine is no
 *    longer the author of what is on the screen.
 *
 * The raw engine name is deliberately visible here: this panel is for the person
 * accountable for the figure, and "which reader said this" is the whole point.
 */
function ProvenancePanel({ provenance }: { provenance: ProvenanceRecord }) {
  const FIELD_LABEL: Record<string, string> = {
    supplierName: 'المورد',
    invoiceNumber: 'رقم الفاتورة',
    date: 'التاريخ',
    subtotal: 'الإجمالي قبل الخصم',
    discountTotal: 'الخصم',
    netTotal: 'الإجمالي',
    totalPieces: 'عدد القطع',
    letterhead: 'اسم المتجر المطبوع',
  };

  const variantLabel = (variant: string | null): string => {
    if (variant === 'original') return 'النسخة الأصلية من الصورة';
    if (variant === 'enhanced') return 'النسخة المعدّلة (مستقيمة/متساوية الإضاءة)';
    if (variant === 'binarized') return 'النسخة عالية التباين';
    return 'الصورة';
  };

  const describe = (entry: ProvenanceEntry): string => {
    if (entry.method === 'user') return 'أدخلتها أنت أو صحّحتها.';
    if (entry.method === 'derived') return 'محسوبة من أرقام مطبوعة أخرى، مش مطبوعة بنفسها.';
    if (entry.method === 'absent') return 'مفيش سطر في الصورة يطابق القيمة دي.';
    const who = entry.source.engine ?? entry.source.provider ?? 'محرك غير معروف';
    const where = entry.page !== null ? `صفحة ${entry.page}` : 'الصفحة';
    const confidence =
      entry.confidence !== null ? `ثقة ${Math.round(entry.confidence)}٪` : 'المحرك ما أبلغش بنسبة ثقة';
    return `مقروءة من ${variantLabel(entry.source.variant)} (${where}) بمحرك ${who} — ${confidence}.`;
  };

  const fields = provenance.fields.filter(entry => FIELD_LABEL[entry.field]);
  const weak = fields.filter(entry => entry.confidence === null || entry.confidence < 60 || entry.method === 'absent');

  return (
    <div className="border-t border-border-default p-4">
      <CardTitle className="mb-2">مصدر كل رقم</CardTitle>
      <p className="mb-2 text-xs text-text-muted">
        {weak.length === 0
          ? 'كل القيم اللي فوق مقروءة من مكان واضح في الصورة، وبنسبة ثقة معقولة.'
          : `${weak.length} من القيم محتاجة نظرة أعمق — إما إن المحرك ما أبلغش بنسبة ثقة، أو الثقة منخفضة، أو مفيش سطر واضح يطابقها.`}
      </p>
      <ul className="flex flex-col gap-2 text-xs">
        {fields.map(entry => {
          const shaky = entry.confidence === null || entry.confidence < 60 || entry.method === 'absent';
          return (
            <li key={entry.field} className="rounded-md bg-surface-muted p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text-heading">{FIELD_LABEL[entry.field]}</span>
                <span className={shaky ? 'text-warning-text' : 'text-text-body'}>
                  {entry.text ?? '—'}
                </span>
              </div>
              <p className="mt-1 text-text-muted">{describe(entry)}</p>
            </li>
          );
        })}
      </ul>
      {provenance.userCorrected && (
        <p className="mt-2 text-xs text-text-muted">
          فيه قيم صحّحتها بنفسك، فبقت قيمتك مش قراءة المحرك — وده مسجّل في المستند.
        </p>
      )}
    </div>
  );
}

/**
 * What the camera did — the measurements behind the review advice.
 *
 * Why this is on the screen at all: the old failure was a single sentence about an
 * unreadable document, which told the shop owner nothing they could act on. These
 * are the same facts a photographer would check (is it sharp? is it lit evenly? is
 * it straight?) in the shop owner's own words, next to the numbers they are
 * reviewing.
 *
 * Rules for this panel:
 *  - only measurements that were actually taken are shown, never a default value;
 *  - a healthy photo says so in one line, without a wall of numbers;
 *  - technical names ("Laplacian", "CLAHE") never appear — the reader is a shop
 *    owner, not an engineer.
 */
function ImageQualityPanel({ quality }: { quality: NonNullable<IntakeDoc['imageQuality']> }) {
  const rows: Array<{ label: string; verdict: string; ok: boolean }> = [];

  if (quality.sharpness !== null) {
    const soft = quality.sharpness < 90;
    rows.push({
      label: 'وضوح التركيز',
      verdict: soft ? 'الصورة مهزوزة — التفاصيل الصغيرة ضاعت في التصوير' : 'واضحة',
      ok: !soft,
    });
  }
  if (quality.contrast !== null) {
    const low = quality.contrast < 60;
    rows.push({
      label: 'تباين الطباعة',
      verdict: low ? 'ضعيف — الأرقام قريبة جداً من لون الورق' : 'كافٍ',
      ok: !low,
    });
  }
  if (quality.skewDeg !== null) {
    rows.push({
      label: 'الميل',
      verdict: `الفاتورة مايلة ${Math.abs(quality.skewDeg)}°${Math.abs(quality.skewDeg) > 0.6 ? ' — اتعدّل تلقائياً' : ''}`,
      ok: Math.abs(quality.skewDeg) <= 2,
    });
  }
  rows.push({
    label: 'الإضاءة',
    verdict: quality.unevenLight ? 'غير متساوية — فيه ظل على جزء من الورقة، واتسوّى' : 'متساوية',
    ok: !quality.unevenLight,
  });
  if (quality.faintInk) {
    rows.push({ label: 'قوة الحبر', verdict: 'باهت في أجزاء — راجع أسماء الأصناف', ok: false });
  }

  const bad = rows.filter(row => !row.ok).length;
  const readVariants = quality.variants.filter(name => name !== 'original');
  const variantNote = readVariants.length
    ? `قُرئت نسخة معدّلة من الصورة (${readVariants.map(name => (name === 'enhanced' ? 'مستقيمة ومتساوية الإضاءة' : 'أبيض وأسود عالي التباين')).join(' + ')}) بالإضافة للأصلية للمقارنة.`
    : null;

  return (
    <div className="border-t border-border-default p-4">
      <div className="mb-2 flex items-center gap-2">
        {bad === 0 ? (
          <CheckCircle2 className="size-4 text-success-text" aria-hidden="true" />
        ) : (
          <AlertTriangle className="size-4 text-warning-text" aria-hidden="true" />
        )}
        <CardTitle className="m-0">جودة الصورة ({quality.width}×{quality.height})</CardTitle>
      </div>
      {bad === 0 ? (
        <p className="text-sm text-success-text">
          الصورة واضحة ومضاءة كويس ومش مايلة — الأرقام اللي تحت مقروءة بثقة.
        </p>
      ) : (
        <p className="mb-2 text-sm text-warning-text">
          فيه {bad === 1 ? 'ملاحظة واحدة' : `${bad} ملاحظات`} على الصورة. الأرقام اللي تحت محتاجة مراجعة أدق،
          ولو الصورة تكرر معاك كده صوّرها تاني في نور أقوى وثبّت إيدك.
        </p>
      )}
      <ul className="flex flex-col gap-1 text-xs">
        {rows.map(row => (
          <li key={row.label} className="flex items-start justify-between gap-3">
            <span className="text-text-muted">{row.label}</span>
            <span className={row.ok ? 'text-text-body' : 'text-warning-text'}>{row.verdict}</span>
          </li>
        ))}
      </ul>
      {variantNote && <p className="mt-2 text-xs text-text-muted">{variantNote}</p>}
      {quality.degraded && (
        <p className="mt-2 text-xs text-text-muted">
          ما قدرناش نعدّل الصورة على الخادم، فاتقرأت زي ما هي. ده مش معناه إن الفاتورة غلط.
        </p>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = {
  uploaded: 'تم الرفع',
  queued: 'في الانتظار',
  processing: 'جارٍ التحليل',
  needs_review: 'تحتاج مراجعة',
  reviewed: 'تمت المراجعة',
  drafted: 'مسودة جاهزة',
  posted: 'تم الاستلام',
  rejected: 'ملغاة',
  failed: 'تعذر القراءة',
};

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'neutral' | 'info'> = {
  needs_review: 'warning',
  reviewed: 'info',
  drafted: 'info',
  posted: 'success',
  rejected: 'neutral',
  failed: 'error',
};

const money = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? '—' : (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

const FilePicker: React.FC<{
  onPick: (file: File, text?: string) => void;
  busy: boolean;
}> = ({ onPick, busy }) => {
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [pasted, setPasted] = useState('');
  const [showPaste, setShowPaste] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          icon={<Camera size={16} />}
          disabled={busy}
          onClick={() => cameraRef.current?.click()}
        >
          تصوير فاتورة
        </Button>
        <Button
          variant="secondary"
          icon={<Upload size={16} />}
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          رفع ملف (Excel / صورة / PDF)
        </Button>
        <Button variant="ghost" icon={<FileText size={16} />} disabled={busy} onClick={() => setShowPaste(v => !v)}>
          لصق نص الفاتورة
        </Button>
      </div>

      {/*
        capture="environment" asks a phone for the rear camera directly. On a
        desktop it degrades to a normal file picker, which is why there is also a
        plain "رفع ملف" button above.
      */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
          event.target.value = '';
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls,.csv,.pdf,image/*,text/plain"
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
          event.target.value = '';
        }}
      />

      {showPaste && (
        <Card variant="flat">
          <CardContent className="flex flex-col gap-2">
            <p className="text-sm text-text-muted">
              الصق نص الفاتورة كما هو (من قارئ PDF أو من رسالة). هذا هو المسار الذي يعمل فعلياً
              بدون خدمة قراءة صور.
            </p>
            <textarea
              className="min-h-32 w-full rounded-md border border-border-input bg-surface-card p-3 text-sm"
              value={pasted}
              onChange={event => setPasted(event.target.value)}
              placeholder={'المورد: شركة النور\nرقم الفاتورة: INV-7781\nالصنف  الكمية  السعر  الإجمالي\n...'}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowPaste(false)}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                disabled={busy || !pasted.trim()}
                onClick={() => {
                  const blob = new File([pasted], 'invoice-pasted.txt', { type: 'text/plain' });
                  onPick(blob, pasted);
                }}
              >
                تحليل النص
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const IssueList: React.FC<{ issues: Issue[]; tone: 'blocker' | 'warning' }> = ({ issues, tone }) => {
  if (!issues.length) return null;
  const Icon = tone === 'blocker' ? ShieldAlert : AlertTriangle;
  return (
    <ul className="flex flex-col gap-2" aria-label={tone === 'blocker' ? 'الموانع' : 'التحذيرات'}>
      {issues.map((issue, i) => (
        <li
          key={`${issue.code}-${issue.field || ''}-${issue.lineIndex ?? ''}-${i}`}
          className={`flex items-start gap-2 rounded-md p-3 text-sm ${
            tone === 'blocker' ? 'bg-danger-bg text-danger-text' : 'bg-warning-bg text-warning-text'
          }`}
        >
          <Icon size={16} className="mt-0.5 shrink-0" />
          <div className="flex flex-col gap-1">
            <span>{issue.message}</span>
            <span className="font-mono text-xs opacity-70">
              {issue.code}
              {issue.lineIndex !== undefined ? ` · بند ${issue.lineIndex}` : ''}
              {issue.field ? ` · ${issue.field}` : ''}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
};

// ---------------------------------------------------------------------------
// The workspace
// ---------------------------------------------------------------------------

export const InvoiceIntakePage: React.FC = () => {
  const { currentUser } = useAuth();
  const authFetch = useCallback(
    (input: RequestInfo | URL, init?: RequestInit) => apiFetch(input, init, currentUser?.id),
    [currentUser?.id],
  );

  const [documents, setDocuments] = useState<Summary[]>([]);
  const [selected, setSelected] = useState<IntakeDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [productChoices, setProductChoices] = useState<Array<{ id: string; name: string }>>([]);
  const [lineProduct, setLineProduct] = useState<Record<number, string>>({});
  const [lineQuantity, setLineQuantity] = useState<Record<number, string>>({});

  const isAdmin = currentUser?.role === 'admin';

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const response = await authFetch('/api/intake/documents', { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      setDocuments(Array.isArray(body.documents) ? body.documents : []);
    } catch {
      setNotice({ tone: 'error', text: 'تعذر تحميل قائمة المستندات.' });
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  const loadDocument = useCallback(
    async (id: string) => {
      const response = await authFetch(`/api/intake/documents/${id}`, { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice({ tone: 'error', text: body.error || 'تعذر تحميل المستند.' });
        return;
      }
      setSelected(body.document as IntakeDoc);
      setLineProduct({});
      setLineQuantity({});
    },
    [authFetch],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  /**
   * Deep link support: the assistant's upload card hands off with
   * /purchases/intake?document=<id>. Without this the owner would land on the
   * document list and have to find the invoice they just uploaded — which is the
   * same "now go hunt for it" friction the upload card exists to remove.
   */
  const { search } = useRouter();
  const deepLinkedId = (() => {
    const params = new URLSearchParams(search || '');
    return params.get('document') || params.get('id') || '';
  })();

  useEffect(() => {
    if (!deepLinkedId) return;
    if (selected?.id === deepLinkedId) return;
    void loadDocument(deepLinkedId);
    // Only react to the id changing, not to every reload of `selected`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkedId]);

  // Product picker options come from the existing products search endpoint.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await authFetch('/api/inventory/products?limit=200');
        const body = await response.json().catch(() => ({}));
        if (alive && Array.isArray(body.products)) {
          setProductChoices(body.products.map((product: { id: string; name: string }) => ({ id: product.id, name: product.name })));
        }
      } catch {
        /* the picker simply stays empty; the reviewer can still correct quantities */
      }
    })();
    return () => {
      alive = false;
    };
  }, [authFetch]);

  const readAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  /**
   * Append a continuation page to the document already open. The server re-reads
   * the whole document, so the notice must not promise anything about lines.
   */
  const addPage = async (file: File) => {
    if (!selected) return;
    setBusy(true);
    setNotice(null);
    try {
      if (file.size > 5 * 1024 * 1024) {
        setNotice({ tone: 'error', text: 'الحد الأقصى للملف ٥ ميجابايت.' });
        return;
      }
      const fileData = await readAsBase64(file);
      const response = await authFetch(`/api/intake/documents/${selected.id}/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileData,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice({ tone: 'error', text: body.error || 'تعذر إضافة الصفحة.' });
        return;
      }
      setSelected(body.document as IntakeDoc);
      setNotice({
        tone: body.linesAdded > 0 ? 'info' : 'error',
        text:
          body.linesAdded > 0
            ? `أُضيفت الصفحة ${body.pageIndex} وقرأت ${body.linesAdded} صنفاً. أُلغيت أي مسودة سابقة — راجع الموانع ثم احفظ مسودة جديدة.`
            : `حُفظت الصفحة ${body.pageIndex} للأرشيف، لكن لم يُقرأ منها أي صنف أو بيانات. لم تتغير البيانات ولا المسودة.`,
      });
      await loadList();
    } catch {
      setNotice({ tone: 'error', text: 'خطأ في الاتصال أثناء إضافة الصفحة.' });
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File, text?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      if (file.size > 5 * 1024 * 1024) {
        setNotice({ tone: 'error', text: 'الحد الأقصى للملف ٥ ميجابايت.' });
        return;
      }
      const fileData = await readAsBase64(file);
      const response = await authFetch('/api/intake/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileData,
          ...(text ? { text } : {}),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice({ tone: 'error', text: body.error || 'تعذر رفع الملف.' });
        return;
      }
      const document = body.document as IntakeDoc;
      setSelected(document);
      if (document.status === 'failed') {
        setNotice({
          tone: 'error',
          text: 'تم حفظ الملف لكن لم يتم قراءته. راجع الموانع بالأسفل — قراءة الصور غير مربوطة في هذا التشغيل.',
        });
      } else {
        setNotice({ tone: 'info', text: 'تم تحليل الملف. راجع البيانات والموانع قبل حفظ المسودة.' });
      }
      await loadList();
    } catch {
      setNotice({ tone: 'error', text: 'خطأ في الاتصال أثناء رفع الملف.' });
    } finally {
      setBusy(false);
    }
  };

  const applyCorrections = async () => {
    if (!selected) return;
    const corrections: Array<Record<string, unknown>> = [];
    for (const [index, productId] of Object.entries(lineProduct)) {
      if (productId) corrections.push({ field: 'line.productId', lineIndex: Number(index), value: productId });
    }
    for (const [index, quantity] of Object.entries(lineQuantity)) {
      if (quantity.trim()) corrections.push({ field: 'line.quantity', lineIndex: Number(index), value: Number(quantity) });
    }
    if (!corrections.length) {
      setNotice({ tone: 'info', text: 'لا توجد تصحيحات لحفظها.' });
      return;
    }
    setBusy(true);
    try {
      const response = await authFetch(`/api/intake/documents/${selected.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ corrections }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice({ tone: 'error', text: body.error || 'تعذر حفظ التصحيحات.' });
        return;
      }
      setSelected(body.document as IntakeDoc);
      setLineProduct({});
      setLineQuantity({});
      // A correction invalidates the previous draft, and the server says so.
      // Claiming only "saved" would leave the reviewer believing a stale draft is
      // still current.
      setNotice({
        tone: body.draftInvalidated ? 'info' : body.blockers ? 'info' : 'success',
        text: body.draftInvalidated
          ? `تم حفظ ${body.applied} تصحيح. أُبطلت المسودة السابقة لأن الأرقام تغيّرت — احفظ مسودة جديدة قبل الاستلام.`
          : `تم حفظ ${body.applied} تصحيح. الموانع المتبقية: ${body.blockers}.`,
      });
      await loadList();
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const response = await authFetch(`/api/intake/documents/${selected.id}/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice({ tone: 'error', text: body.error || 'لم يتم إنشاء المسودة.' });
        if (body.document) setSelected(body.document as IntakeDoc);
        return;
      }
      setSelected(body.document as IntakeDoc);
      setNotice({ tone: 'success', text: 'تم حفظ المسودة. لم تتغير الكميات في المخزن.' });
      await loadList();
    } finally {
      setBusy(false);
    }
  };

  const receive = async () => {
    if (!selected?.draft) return;
    setBusy(true);
    try {
      const response = await authFetch(`/api/intake/documents/${selected.id}/receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftHash: selected.draft.draftHash }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice({ tone: 'error', text: body.error || 'لم يتم استلام الفاتورة.' });
        return;
      }
      // Success is only claimed because the server answered 201 with an invoice.
      setNotice({
        tone: 'success',
        text: `تم ترحيل الفاتورة ${body.invoice.invoiceNumber} وتحديث المخزون مرة واحدة.`,
      });
      await loadDocument(selected.id);
      await loadList();
    } finally {
      setBusy(false);
    }
  };

  // ---- render ------------------------------------------------------------
  const candidate = selected?.candidate ?? null;
  const blockers = selected?.review?.blockers ?? [];
  const warnings = selected?.review?.warnings ?? [];
  const hasPendingChoices = Object.values(lineProduct).some(Boolean) || Object.values(lineQuantity).some(v => v.trim());

  return (
    <PageContainer>
      <PageHeader
        title="استيراد الفواتير والمستندات"
        subtitle="ارفع صورة أو ملف Excel، راجع ما قرأه النظام مقابل الأصل، ثم احفظ مسودة. لا يتغير المخزون إلا بعد الاستلام."
        secondaryActions={[
          {
            id: 'refresh',
            label: 'تحديث',
            icon: <RefreshCw size={16} />,
            onClick: () => void loadList(),
          },
        ]}
      />

      {notice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-md p-3 text-sm ${
            notice.tone === 'success'
              ? 'bg-success-bg text-success-text'
              : notice.tone === 'error'
                ? 'bg-danger-bg text-danger-text'
                : 'bg-surface-muted text-text-body'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" aria-label="إغلاق" onClick={() => setNotice(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>إضافة مستند</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <FilePicker onPick={(file, text) => void upload(file, text)} busy={busy} />
          <p className="flex items-center gap-2 text-xs text-text-muted">
            <FileSpreadsheet size={14} />
            يعمل الآن: ملفات Excel/CSV ونص الفاتورة. قراءة الصور و PDF تحتاج خدمة قراءة مستندات
            غير مربوطة في هذا التشغيل — سيتم حفظ الملف وإظهار ذلك بصراحة.
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* ---- list ---- */}
        <Card noPadding>
          <CardHeader className="p-4">
            <CardTitle>المستندات</CardTitle>
          </CardHeader>
          <div className="max-h-[70vh] overflow-auto">
            {loading ? (
              <div className="flex justify-center p-6">
                <Spinner />
              </div>
            ) : documents.length === 0 ? (
              <EmptyState title="لا توجد مستندات" description="ارفع أول فاتورة من الأعلى." icon={<FileText size={24} />} />
            ) : (
              <ul className="divide-y divide-border-default">
                {documents.map(document => (
                  <li key={document.id}>
                    <button
                      type="button"
                      className={`flex w-full flex-col gap-1 p-4 text-start hover:bg-surface-muted ${
                        selected?.id === document.id ? 'bg-surface-muted' : ''
                      }`}
                      onClick={() => void loadDocument(document.id)}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-text-heading">
                          {document.supplierName || document.source.fileName}
                        </span>
                        <Badge variant={STATUS_VARIANT[document.status] || 'neutral'}>
                          {STATUS_LABEL[document.status] || document.status}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                        <span className="truncate">{document.invoiceNumber || 'بدون رقم'}</span>
                        <span>{document.netTotal === null ? '—' : document.netTotal.toLocaleString('en-US')}</span>
                      </div>
                      {document.blockerCount > 0 && (
                        <span className="text-xs text-danger-text">{document.blockerCount} مانع</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        {/* ---- detail ---- */}
        <Card noPadding>
          {!selected ? (
            <div className="p-8">
              <EmptyState
                title="اختر مستنداً للمراجعة"
                description="اختر مستنداً من القائمة، أو ارفع فاتورة جديدة، وستظهر هنا صورة الأصل بجانب البيانات التي قرأها النظام."
                icon={<ImageIcon size={24} />}
                action={
                  <span className="text-xs text-text-muted">
                    المستندات المرفوعة تظهر في القائمة على اليمين.
                  </span>
                }
              />
            </div>
          ) : (
            <div className="flex flex-col">
              {/* original + fields, side by side */}
              <div className="grid gap-0 md:grid-cols-2 md:divide-x md:divide-border-default rtl:md:divide-x-reverse">
                <div className="flex flex-col gap-2 border-b border-border-default p-4 md:border-b-0">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>الأصل</CardTitle>
                    {selected.originalUrl && (
                      <a
                        href={selected.originalUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-xs text-brand-600 underline"
                      >
                        فتح في نافذة جديدة
                      </a>
                    )}
                  </div>
                  {selected.source.mimeType.startsWith('image/') && selected.originalUrl ? (
                    <img
                      src={selected.originalUrl}
                      alt="صورة الفاتورة الأصلية"
                      className="max-h-[60vh] w-full rounded-md border border-border-default object-contain"
                    />
                  ) : selected.originalUrl ? (
                    <iframe
                      title="ملف الفاتورة الأصلي"
                      src={selected.originalUrl}
                      className="h-[60vh] w-full rounded-md border border-border-default"
                    />
                  ) : (
                    <p className="text-sm text-text-muted">لا تتوفر معاينة لهذا الملف.</p>
                  )}
                  <p className="text-xs text-text-muted">
                    {selected.source.fileName} · {Math.round(selected.source.size / 1024)} كيلوبايت
                    {selected.source.pages?.length ? ` · +${selected.source.pages.length} صفحة` : ''}
                  </p>

                  {/*
                    A continuation page belongs to the SAME invoice: adding it here
                    rather than uploading again keeps one document, one receipt and
                    one stock movement.
                  */}
                  {selected.status !== 'posted' && selected.status !== 'rejected' && (
                    <div className="flex flex-col gap-2">
                      <label
                        className={`inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border border-border-input px-3 py-1.5 text-xs text-text-body hover:bg-surface-muted ${
                          busy ? 'pointer-events-none opacity-50' : ''
                        }`}
                      >
                        <Plus size={14} />
                        إضافة صفحة لنفس الفاتورة
                        <input
                          type="file"
                          className="hidden"
                          accept=".xlsx,.xls,.csv,.pdf,image/*,text/plain"
                          onChange={event => {
                            const file = event.target.files?.[0];
                            if (file) void addPage(file);
                            event.target.value = '';
                          }}
                        />
                      </label>
                      {(selected.pageUrls?.length || 0) > 0 && (
                        <ul className="flex flex-col gap-1 text-xs">
                          {selected.pageUrls!.map(page => (
                            <li key={page.page} className="flex items-center justify-between gap-2">
                              <span className="truncate text-text-muted">
                                صفحة {page.page} · {page.fileName}
                              </span>
                              {page.url && (
                                <a
                                  href={page.url}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="text-brand-600 underline"
                                >
                                  فتح
                                </a>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-3 p-4">
                  <CardTitle>ما قرأه النظام</CardTitle>
                  {candidate ? (
                    <dl className="grid grid-cols-[110px_1fr] gap-2 text-sm">
                      <dt className="text-text-muted">المورد</dt>
                      <dd>{candidate.supplierName || <span className="text-danger-text">غير مقروء</span>}</dd>
                      <dt className="text-text-muted">رقم الفاتورة</dt>
                      <dd className="font-mono">{candidate.invoiceNumber || <span className="text-warning-text">غير مقروء</span>}</dd>
                      <dt className="text-text-muted">التاريخ</dt>
                      <dd>{candidate.date || <span className="text-warning-text">غير مقروء</span>}</dd>
                      <dt className="text-text-muted">مصدر القراءة</dt>
                      <dd className="font-mono text-xs">{candidate.provider}</dd>
                    </dl>
                  ) : (
                    <p className="text-sm text-danger-text">
                      لم يتم استخراج بيانات من هذا الملف. ارفع ملف Excel أو الصق نص الفاتورة.
                    </p>
                  )}
                </div>
              </div>

              {/* lines */}
              {candidate && candidate.lines.length > 0 && (
                <div className="border-t border-border-default p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <CardTitle>البنود ({candidate.lines.length})</CardTitle>
                    <span className="text-xs text-text-muted">الكمية النهائية بالقطع هي ما سيُرحَّل</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-sm">
                      <thead>
                        <tr className="border-b border-border-default text-start text-xs text-text-muted">
                          <th className="p-2 text-start">#</th>
                          <th className="p-2 text-start">كما في الأصل</th>
                          <th className="p-2 text-start">الصنف</th>
                          <th className="p-2 text-start">الكمية (قطع)</th>
                          <th className="p-2 text-start">سعر القطعة</th>
                          <th className="p-2 text-start">إجمالي مطبوع</th>
                          <th className="p-2 text-start">تصحيح</th>
                        </tr>
                      </thead>
                      <tbody>
                        {candidate.lines.map(line => {
                          const ambiguous = !line.productId;
                          return (
                            <tr
                              key={line.index}
                              className={`border-b border-border-default align-top ${ambiguous ? 'bg-warning-bg/40' : ''}`}
                            >
                              <td className="p-2 font-mono text-xs">{line.index}</td>
                              <td className="p-2">{line.description || <span className="text-danger-text">بلا وصف</span>}</td>
                              <td className="p-2">
                                {line.productName ? (
                                  <span className="flex items-center gap-1">
                                    <CheckCircle2 size={14} className="text-success-text" />
                                    {line.productName}
                                  </span>
                                ) : (
                                  <select
                                    aria-label={`اختيار الصنف للبند ${line.index}`}
                                    className="w-full rounded-md border border-border-input bg-surface-card p-1 text-sm"
                                    value={lineProduct[line.index] || ''}
                                    onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
                                      setLineProduct(prev => ({ ...prev, [line.index]: event.target.value }))
                                    }
                                  >
                                    <option value="">— اختر الصنف —</option>
                                    {(line.match.alternatives.length ? line.match.alternatives : productChoices).map(option => (
                                      <option key={option.id} value={option.id}>
                                        {option.name}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </td>
                              <td className="p-2">
                                {line.quantityPieces === null ? (
                                  <span className="text-danger-text">غير مقروءة</span>
                                ) : (
                                  <span className="font-mono">
                                    {line.quantityPieces}
                                    {line.quantityMode === 'cartons' && line.piecesPerCarton
                                      ? ` (${line.cartons} × ${line.piecesPerCarton})`
                                      : ''}
                                  </span>
                                )}
                              </td>
                              <td className="p-2 font-mono">
                                {line.unitPriceCents === null ? '—' : money(line.unitPriceCents)}
                              </td>
                              <td className="p-2 font-mono">{money(line.printedLineTotalCents)}</td>
                              <td className="p-2">
                                <Input
                                  type="number"
                                  min={1}
                                  step={1}
                                  inputMode="numeric"
                                  aria-label={`تصحيح كمية البند ${line.index}`}
                                  placeholder="قطعة"
                                  className="w-24"
                                  value={lineQuantity[line.index] || ''}
                                  onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                                    setLineQuantity(prev => ({ ...prev, [line.index]: event.target.value }))
                                  }
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex justify-end">
                    <Button
                      variant="secondary"
                      disabled={busy || !hasPendingChoices}
                      isLoading={busy}
                      onClick={() => void applyCorrections()}
                    >
                      حفظ التصحيحات
                    </Button>
                  </div>
                </div>
              )}

              {/* issues */}
              {(blockers.length > 0 || warnings.length > 0) && (
                <div className="flex flex-col gap-3 border-t border-border-default p-4">
                  <div>
                    <CardTitle className="mb-2">الموانع ({blockers.length})</CardTitle>
                    {blockers.length === 0 ? (
                      <p className="text-sm text-success-text">لا توجد موانع.</p>
                    ) : (
                      <IssueList issues={blockers} tone="blocker" />
                    )}
                  </div>
                  {warnings.length > 0 && (
                    <div>
                      <CardTitle className="mb-2">التحذيرات ({warnings.length})</CardTitle>
                      <IssueList issues={warnings} tone="warning" />
                    </div>
                  )}
                </div>
              )}

              {/*
                The arithmetic verdict, above the totals. The model is told to check
                its own multiplication and frequently reports that it did; this is the
                deterministic re-check of what it actually returned. It is shown
                separately from the warning list because "the numbers on this paper do
                not multiply out" is a stronger statement than a generic warning, and
                it is the signal that a digit was misread.
              */}
              {(() => {
                const selfCheck = (selected as any)?.extraction?.selfCheck as
                  | { arithmeticHolds?: boolean; inconsistentLines?: number[]; totalDeltaCents?: number | null }
                  | undefined;
                if (!selfCheck) return null;
                const holds = selfCheck.arithmeticHolds !== false;
                const badLines = Array.isArray(selfCheck.inconsistentLines) ? selfCheck.inconsistentLines : [];
                return (
                  <div className="border-t border-border-default p-4">
                    <div
                      className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${
                        holds
                          ? 'border-success/40 bg-success-bg text-success-text'
                          : 'border-warning/40 bg-warning-bg text-warning-text'
                      }`}
                      role={holds ? 'status' : 'alert'}
                    >
                      {holds ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {holds ? 'حساب الفاتورة متسق' : 'حساب الفاتورة غير متسق — راجع الأرقام'}
                        </p>
                        {!holds && (
                          <p className="mt-0.5 text-xs leading-5">
                            {badLines.length > 0
                              ? `السطور ${badLines.join('، ')} لا يتحقق فيها الكمية × السعر = الإجمالي.`
                              : 'مجموع السطور لا يساوي الإجمالي المطبوع.'}
                            {' '}
                            لم يُعدَّل أي رقم تلقائياً — صحّح ما قرأته أنت من الصورة.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* where each value came from — before the numbers are acted on */}
              {selected.provenance && selected.provenance.fields.length > 0 && (
                <ProvenancePanel provenance={selected.provenance} />
              )}

              {/* what the camera did — measurements, not decoration */}
              {selected.imageQuality && <ImageQualityPanel quality={selected.imageQuality} />}

              {/* totals + actions */}
              <div className="flex flex-col gap-4 border-t border-border-default p-4">
                {selected.draft ? (
                  <div className="grid gap-3 sm:grid-cols-3" aria-label="مقارنة الإجماليات">
                    <div className="rounded-md bg-surface-muted p-3">
                      <p className="text-xs text-text-muted">إجمالي مطبوع على الورق</p>
                      <p className="font-mono text-lg">
                        {money(selected.draft.comparison.printedNetTotalCents)}
                      </p>
                    </div>
                    <div className="rounded-md bg-surface-muted p-3">
                      <p className="text-xs text-text-muted">المحسوب داخلياً (هو ما سيُرحَّل)</p>
                      <p className="font-mono text-lg text-text-heading">
                        {selected.draft.totals.netTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                    <div className="rounded-md bg-surface-muted p-3">
                      <p className="text-xs text-text-muted">الفرق</p>
                      <p
                        className={`font-mono text-lg ${
                          selected.draft.comparison.netTotalDeltaCents
                            ? 'text-warning-text'
                            : 'text-success-text'
                        }`}
                      >
                        {money(selected.draft.comparison.netTotalDeltaCents)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-text-muted">
                    {selected.status === 'reviewed' || selected.status === 'needs_review'
                      ? 'لا توجد مسودة حالية. حفظ المسودة لا يغيّر المخزون.'
                      : 'لا توجد مسودة بعد. حفظ المسودة لا يغيّر المخزون.'}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    variant="secondary"
                    disabled={busy || blockers.length > 0}
                    isLoading={busy}
                    onClick={() => void saveDraft()}
                  >
                    حفظ مسودة (بدون تغيير المخزون)
                  </Button>
                  <Button
                    variant="primary"
                    disabled={busy || !isAdmin || !selected.draft || selected.status === 'posted'}
                    isLoading={busy}
                    onClick={() => void receive()}
                  >
                    {selected.status === 'posted' ? 'تم الاستلام' : 'استلام وترحيل الفاتورة'}
                  </Button>
                </div>
                {!isAdmin && (
                  <p className="text-end text-xs text-text-muted">
                    الاستلام متاح للمالك والمدير فقط. يمكنك المراجعة وحفظ المسودة.
                  </p>
                )}
                {busy && (
                  <p className="flex items-center justify-end gap-2 text-xs text-text-muted">
                    <Loader2 size={14} className="animate-spin" /> جارٍ التنفيذ…
                  </p>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>
    </PageContainer>
  );
};
