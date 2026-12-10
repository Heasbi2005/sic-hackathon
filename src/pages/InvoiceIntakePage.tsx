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
  Receipt as ReceiptIcon,
  ShieldAlert,
  Table as TableIcon,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { intakeCopy, intakeIssueText } from '../i18n/invoiceIntakeCopy';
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
  /**
   * Which reader ran on each page and what it could not place. Absent on documents
   * read before this was recorded — absent means UNKNOWN, not "read as a receipt".
   */
  extraction?: {
    readReport?:
      | Array<{
          page: number;
          tableReport: {
            roles: string[];
            unknownHeaders: string[];
            unplacedRows: string[];
            merges: number;
          } | null;
          skippedRows: string[];
          labelsWithNoValue: string[];
        }>
      | null;
  } | null;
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

/**
 * How the page was read, and what the reader could not use.
 *
 * This is the honest half of the review screen. The line table above says what the
 * software believes; this panel says how it arrived there — whether a column header
 * was found, which columns it recognised, which printed rows produced no item, and
 * which numbers fitted no column at all.
 *
 * The alternative, showing only the extracted lines, makes an inference look like a
 * transcription. A reviewer who can see «14 سطر لم تُستخدم» knows to look at the image;
 * one who cannot has no reason to.
 */
const ReadMethodPanel: React.FC<{ pages: NonNullable<IntakeDoc['extraction']>['readReport'] | null }> = ({ pages }) => {
  const { locale } = useLocale();
  const c = intakeCopy(locale);

  if (!pages) {
    return (
      <div className="border-t border-border-default p-4">
        <CardTitle className="mb-2">{c.readMethod}</CardTitle>
        <p className="text-sm text-text-muted">{c.readMethodUnknown}</p>
      </div>
    );
  }

  return (
    <div className="border-t border-border-default p-4">
      <CardTitle className="mb-2">{c.readMethod}</CardTitle>
      <ul className="flex flex-col gap-3 text-sm">
        {pages.map(report => (
          <li key={report.page} className="flex flex-col gap-1">
            <span className="flex items-center gap-2 font-medium">
              {report.tableReport ? (
                <>
                  <TableIcon size={14} className="text-info-text" />
                  {c.readAsTable}
                </>
              ) : (
                <>
                  <ReceiptIcon size={14} className="text-text-muted" />
                  {c.readAsReceipt}
                </>
              )}
              {pages.length > 1 && <span className="text-xs text-text-muted">{report.page}</span>}
            </span>

            {report.tableReport && (
              <>
                <span className="text-xs text-text-muted">{c.readColumns(report.tableReport.roles.join(' · '))}</span>
                {report.tableReport.unknownHeaders.length > 0 && (
                  <span className="text-xs text-warning-text">
                    {c.readUnknownColumns(report.tableReport.unknownHeaders.join(' · '))}
                  </span>
                )}
                {report.tableReport.merges > 0 && (
                  <span className="text-xs text-text-muted">{c.readWrapped(report.tableReport.merges)}</span>
                )}
                {/*
                  A number that fitted no column is the single most important thing this
                  panel can say: it means a printed value exists that is in none of the
                  totals, so the lines below are incomplete even though they look fine.
                */}
                {report.tableReport.unplacedRows.length > 0 && (
                  <span className="text-xs text-danger-text">
                    {c.readUnplaced(report.tableReport.unplacedRows.join(' · '))}
                  </span>
                )}
              </>
            )}

            {report.skippedRows.length > 0 ? (
              <span className="text-xs text-warning-text">{c.readSkipped(report.skippedRows.join(' · '))}</span>
            ) : (
              <span className="text-xs text-text-muted">{c.readNothingSkipped}</span>
            )}

            {report.labelsWithNoValue.length > 0 && (
              <span className="text-xs text-warning-text">
                {c.readLabelsWithoutValue(report.labelsWithNoValue.join(' · '))}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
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
  const { locale } = useLocale();
  const c = intakeCopy(locale);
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
          {c.photograph}
        </Button>
        <Button
          variant="secondary"
          icon={<Upload size={16} />}
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          {c.uploadFile}
        </Button>
        <Button variant="ghost" icon={<FileText size={16} />} disabled={busy} onClick={() => setShowPaste(v => !v)}>
          {c.pasteText}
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
            <p className="text-sm text-text-muted">{c.pasteHelp}</p>
            <textarea
              className="min-h-32 w-full rounded-md border border-border-input bg-surface-card p-3 text-sm"
              value={pasted}
              onChange={event => setPasted(event.target.value)}
              placeholder={c.pastePlaceholder}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowPaste(false)}>
                {c.cancel}
              </Button>
              <Button
                variant="primary"
                disabled={busy || !pasted.trim()}
                onClick={() => {
                  const blob = new File([pasted], 'invoice-pasted.txt', { type: 'text/plain' });
                  onPick(blob, pasted);
                }}
              >
                {c.analyzeText}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const IssueList: React.FC<{ issues: Issue[]; tone: 'blocker' | 'warning' }> = ({ issues, tone }) => {
  const { locale } = useLocale();
  const c = intakeCopy(locale);
  if (!issues.length) return null;
  const Icon = tone === 'blocker' ? ShieldAlert : AlertTriangle;
  return (
    <ul className="flex flex-col gap-2" aria-label={tone === 'blocker' ? c.blockersLabel : c.warningsLabel}>
      {issues.map((issue, i) => (
        <li
          key={`${issue.code}-${issue.field || ''}-${issue.lineIndex ?? ''}-${i}`}
          className={`flex items-start gap-2 rounded-md p-3 text-sm ${
            tone === 'blocker' ? 'bg-danger-bg text-danger-text' : 'bg-warning-bg text-warning-text'
          }`}
        >
          <Icon size={16} className="mt-0.5 shrink-0" />
          <div className="flex flex-col gap-1">
            <span>{intakeIssueText(issue.code, issue.message, locale)}</span>
            <span className="font-mono text-xs opacity-70">
              {issue.code}
              {issue.lineIndex !== undefined ? ` · ${c.lineRef(issue.lineIndex)}` : ''}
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
  const { locale } = useLocale();
  const c = intakeCopy(locale);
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
  const [showUncertainOnly, setShowUncertainOnly] = useState(false);
  const [lineQuantity, setLineQuantity] = useState<Record<number, string>>({});
  /**
   * Header corrections, kept separate from the line drafts.
   *
   * An empty string means "not edited", not "clear it". The server treats an explicit
   * null as a real clear, and blanking a field by accident would erase a supplier the
   * engine read correctly with no undo — so this form only ever ADDS a value the
   * reviewer typed.
   */
  const [headerDraft, setHeaderDraft] = useState<{ supplierName: string; invoiceNumber: string; date: string }>({
    supplierName: '',
    invoiceNumber: '',
    date: '',
  });

  const isAdmin = currentUser?.role === 'admin';

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const response = await authFetch('/api/intake/documents', { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      setDocuments(Array.isArray(body.documents) ? body.documents : []);
    } catch {
      setNotice({ tone: 'error', text: c.loadListFailed });
    } finally {
      setLoading(false);
    }
  }, [authFetch, c.loadListFailed]);

  const loadDocument = useCallback(
    async (id: string) => {
      const response = await authFetch(`/api/intake/documents/${id}`, { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice({ tone: 'error', text: body.error || c.loadDocFailed });
        return;
      }
      setSelected(body.document as IntakeDoc);
      setLineProduct({});
      setLineQuantity({});
      setHeaderDraft({ supplierName: '', invoiceNumber: '', date: '' });
    },
    [authFetch, c.loadDocFailed],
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
        setNotice({ tone: 'error', text: c.fileTooLarge });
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
        setNotice({ tone: 'error', text: body.error || c.addPageFailed });
        return;
      }
      setSelected(body.document as IntakeDoc);
      setNotice({
        tone: body.linesAdded > 0 ? 'info' : 'error',
        text: body.linesAdded > 0 ? c.pageAdded(body.pageIndex, body.linesAdded) : c.pageArchived(body.pageIndex),
      });
      await loadList();
    } catch {
      setNotice({ tone: 'error', text: c.addPageNetwork });
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File, text?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      if (file.size > 5 * 1024 * 1024) {
        setNotice({ tone: 'error', text: c.fileTooLarge });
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
        setNotice({ tone: 'error', text: body.error || c.uploadFailed });
        return;
      }
      const document = body.document as IntakeDoc;
      setSelected(document);
      if (document.status === 'failed') {
        setNotice({ tone: 'error', text: c.savedUnread });
      } else {
        setNotice({ tone: 'info', text: c.analyzed });
      }
      await loadList();
    } catch {
      setNotice({ tone: 'error', text: c.uploadNetwork });
    } finally {
      setBusy(false);
    }
  };

  const applyCorrections = async () => {
    if (!selected) return;
    const corrections: Array<Record<string, unknown>> = [];
    /**
     * Header first: the server re-matches the supplier and re-validates the date
     * through the same path as upload, and a corrected supplier can change which
     * catalog the lines are matched against.
     *
     * A value identical to what is already stored is skipped rather than logged, so
     * the audit trail records real human changes and not tab-throughs.
     */
    for (const field of ['supplierName', 'invoiceNumber', 'date'] as const) {
      const value = headerDraft[field].trim();
      if (!value) continue;
      if (value === (selected.candidate?.[field] ?? '')) continue;
      corrections.push({ field, value });
    }
    for (const [index, productId] of Object.entries(lineProduct)) {
      if (productId) corrections.push({ field: 'line.productId', lineIndex: Number(index), value: productId });
    }
    for (const [index, quantity] of Object.entries(lineQuantity)) {
      if (quantity.trim()) corrections.push({ field: 'line.quantity', lineIndex: Number(index), value: Number(quantity) });
    }
    if (!corrections.length) {
      setNotice({ tone: 'info', text: c.noCorrections });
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
        setNotice({ tone: 'error', text: body.error || c.saveCorrectionsFailed });
        return;
      }
      setSelected(body.document as IntakeDoc);
      setLineProduct({});
      setLineQuantity({});
      setHeaderDraft({ supplierName: '', invoiceNumber: '', date: '' });
      // A correction invalidates the previous draft, and the server says so.
      // Claiming only "saved" would leave the reviewer believing a stale draft is
      // still current.
      setNotice({
        tone: body.draftInvalidated ? 'info' : body.blockers ? 'info' : 'success',
        text: body.draftInvalidated
          ? c.correctionsSavedInvalidated(body.applied)
          : c.correctionsSaved(body.applied, body.blockers),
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
        setNotice({ tone: 'error', text: body.error || c.draftFailed });
        if (body.document) setSelected(body.document as IntakeDoc);
        return;
      }
      setSelected(body.document as IntakeDoc);
      setNotice({ tone: 'success', text: c.draftSaved });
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
        setNotice({ tone: 'error', text: body.error || c.receiveFailed });
        return;
      }
      // Success is only claimed because the server answered 201 with an invoice.
      setNotice({
        tone: 'success',
        text: c.received(body.invoice.invoiceNumber),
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
        title={c.title}
        subtitle={c.subtitle}
        secondaryActions={[
          {
            id: 'refresh',
            label: c.refresh,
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
          <button type="button" aria-label={c.close} onClick={() => setNotice(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{c.addDocument}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <FilePicker onPick={(file, text) => void upload(file, text)} busy={busy} />
          <p className="flex items-center gap-2 text-xs text-text-muted">
            <FileSpreadsheet size={14} />
            {c.capability}
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* ---- list ---- */}
        <Card noPadding>
          <CardHeader className="p-4">
            <CardTitle>{c.documents}</CardTitle>
          </CardHeader>
          <div className="max-h-[70vh] overflow-auto">
            {loading ? (
              <div className="flex justify-center p-6">
                <Spinner />
              </div>
            ) : documents.length === 0 ? (
              <EmptyState title={c.emptyTitle} description={c.emptyDescription} icon={<FileText size={24} />} />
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
                          {c.status(document.status)}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                        <span className="truncate">{document.invoiceNumber || c.noNumber}</span>
                        <span>{document.netTotal === null ? '—' : document.netTotal.toLocaleString('en-US')}</span>
                      </div>
                      {document.blockerCount > 0 && (
                        <span className="text-xs text-danger-text">{c.blockerCount(document.blockerCount)}</span>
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
                title={c.pickTitle}
                description={c.pickDescription}
                icon={<ImageIcon size={24} />}
                action={<span className="text-xs text-text-muted">{c.pickHint}</span>}
              />
            </div>
          ) : (
            <div className="flex flex-col">
              {/* original + fields, side by side */}
              <div className="grid gap-0 md:grid-cols-2 md:divide-x md:divide-border-default rtl:md:divide-x-reverse">
                <div className="flex flex-col gap-2 border-b border-border-default p-4 md:border-b-0">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>{c.original}</CardTitle>
                    {selected.originalUrl && (
                      <a
                        href={selected.originalUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-xs text-brand-600 underline"
                      >
                        {c.openNew}
                      </a>
                    )}
                  </div>
                  {selected.source.mimeType.startsWith('image/') && selected.originalUrl ? (
                    <img
                      src={selected.originalUrl}
                      alt={c.imageAlt}
                      className="max-h-[60vh] w-full rounded-md border border-border-default object-contain"
                    />
                  ) : selected.originalUrl ? (
                    <iframe
                      title={c.fileTitle}
                      src={selected.originalUrl}
                      className="h-[60vh] w-full rounded-md border border-border-default"
                    />
                  ) : (
                    <p className="text-sm text-text-muted">{c.noPreview}</p>
                  )}
                  <p className="text-xs text-text-muted">
                    {selected.source.fileName} · {Math.round(selected.source.size / 1024)} {c.kilobytes}
                    {selected.source.pages?.length ? ` · ${c.extraPages(selected.source.pages.length)}` : ''}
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
                        {c.addPage}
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
                                {c.pageLabel(page.page, page.fileName)}
                              </span>
                              {page.url && (
                                <a
                                  href={page.url}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="text-brand-600 underline"
                                >
                                  {c.open}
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
                  <CardTitle>{c.extracted}</CardTitle>
                  {candidate ? (
                    <>
                    <div className="grid gap-3 text-sm sm:grid-cols-2">
                      {/*
                        Editable, not a read-only list. A header value that failed to
                        read used to dead-end the reviewer: the server accepted
                        `supplierName`/`invoiceNumber`/`date` corrections all along, but
                        the screen offered no field, so an unreadable invoice number
                        meant re-uploading the photo.
                      */}
                      <label className="flex flex-col gap-1">
                        <span className="text-text-muted">{c.editHeader.supplier}</span>
                        <Input
                          aria-label={c.editHeader.supplier}
                          defaultValue={candidate.supplierName ?? ''}
                          placeholder={candidate.supplierName ? undefined : c.unread}
                          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                            setHeaderDraft(prev => ({ ...prev, supplierName: event.target.value }))
                          }
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-text-muted">{c.editHeader.invoiceNumber}</span>
                        <Input
                          aria-label={c.editHeader.invoiceNumber}
                          className="font-mono"
                          defaultValue={candidate.invoiceNumber ?? ''}
                          placeholder={candidate.invoiceNumber ? undefined : c.unread}
                          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                            setHeaderDraft(prev => ({ ...prev, invoiceNumber: event.target.value }))
                          }
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-text-muted">{c.editHeader.date}</span>
                        <Input
                          aria-label={c.editHeader.date}
                          className="font-mono"
                          defaultValue={candidate.date ?? ''}
                          placeholder="2026-12-01"
                          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                            setHeaderDraft(prev => ({ ...prev, date: event.target.value }))
                          }
                        />
                      </label>
                      <div className="flex flex-col gap-1">
                        <span className="text-text-muted">{c.provider}</span>
                        <span className="font-mono text-xs">{candidate.provider}</span>
                      </div>
                    </div>
                    {Object.values(headerDraft).some(value => value.trim()) && (
                      <p className="mt-2 text-xs text-text-muted">
                        {c.saveCorrections}
                      </p>
                    )}
                    </>
                  ) : (
                    <p className="text-sm text-danger-text">{c.nothingExtracted}</p>
                  )}
                </div>
              </div>

              {/* lines */}
              {candidate && candidate.lines.length > 0 && (() => {
                const flaggedLineIndexes = new Set<number>(
                  [...blockers, ...warnings]
                    .filter(issue => typeof issue.lineIndex === 'number')
                    .map(issue => issue.lineIndex as number)
                );
                const isLineUncertain = (line: CandidateLine) =>
                  !line.productId ||
                  line.quantityPieces == null ||
                  line.unitPriceCents == null ||
                  flaggedLineIndexes.has(line.index);
                const needProductCount = candidate.lines.filter(l => !l.productId).length;
                const needFieldCount = candidate.lines.filter(
                  l => l.productId && (l.quantityPieces == null || l.unitPriceCents == null || flaggedLineIndexes.has(l.index))
                ).length;
                const matchedAutoCount = Math.max(0, candidate.lines.length - needProductCount - needFieldCount);
                const uncertainCount = needProductCount + needFieldCount;
                const displayedLines = showUncertainOnly
                  ? candidate.lines.filter(isLineUncertain)
                  : candidate.lines;

                return (
                <div className="border-t border-border-default p-4">
                  {/* Plain-language extraction summary banner */}
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-surface-page px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-text-body">
                      <span className="font-semibold text-text-heading">
                        {locale === 'ar'
                          ? `تمت قراءة ${candidate.lines.length} سطر`
                          : `Read ${candidate.lines.length} lines`}
                      </span>
                      <span className="rounded-full border border-success/30 bg-success-bg px-2 py-0.5 text-success-text">
                        {locale === 'ar'
                          ? `${matchedAutoCount} مطابقة تلقائياً`
                          : `${matchedAutoCount} matched automatically`}
                      </span>
                      {needProductCount > 0 && (
                        <span className="rounded-full border border-warning/30 bg-warning-bg px-2 py-0.5 text-warning-text">
                          {locale === 'ar'
                            ? `${needProductCount} تحتاج تأكيد الصنف`
                            : `${needProductCount} need product confirmation`}
                        </span>
                      )}
                      {needFieldCount > 0 && (
                        <span className="rounded-full border border-warning/30 bg-warning-bg px-2 py-0.5 text-warning-text">
                          {locale === 'ar'
                            ? `${needFieldCount} تحتاج مراجعة الكمية أو السعر`
                            : `${needFieldCount} need quantity/price review`}
                        </span>
                      )}
                    </div>
                    {uncertainCount > 0 && (
                      <button
                        type="button"
                        aria-pressed={showUncertainOnly}
                        onClick={() => setShowUncertainOnly(prev => !prev)}
                        className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          showUncertainOnly
                            ? 'border-brand-600 bg-brand-600 text-text-on-dark'
                            : 'border-border-default bg-surface-card text-text-body hover:bg-surface-muted'
                        }`}
                      >
                        {showUncertainOnly
                          ? (locale === 'ar'
                              ? `عرض كل السطور (${candidate.lines.length})`
                              : `Show all rows (${candidate.lines.length})`)
                          : (locale === 'ar'
                              ? `السطور التي تحتاج مراجعة فقط (${uncertainCount})`
                              : `Show uncertain rows only (${uncertainCount})`)}
                      </button>
                    )}
                  </div>

                  <div className="mb-2 flex items-center justify-between">
                    <CardTitle>{c.lines(displayedLines.length)}</CardTitle>
                    <span className="text-xs text-text-muted">{c.piecesPosted}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-sm">
                      <thead>
                        <tr className="border-b border-border-default text-start text-xs text-text-muted">
                          <th className="p-2 text-start">#</th>
                          <th className="p-2 text-start">{c.asPrinted}</th>
                          <th className="p-2 text-start">{c.item}</th>
                          <th className="p-2 text-start">{c.quantityPieces}</th>
                          <th className="p-2 text-start">{c.unitPrice}</th>
                          <th className="p-2 text-start">{c.printedTotal}</th>
                          <th className="p-2 text-start">{c.lineBasis}</th>
                          <th className="p-2 text-start">{c.correction}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayedLines.map(line => {
                          const ambiguous = !line.productId;
                          return (
                            <tr
                              key={line.index}
                              className={`border-b border-border-default align-top ${ambiguous ? 'bg-warning-bg/40' : ''}`}
                            >
                              <td className="p-2 font-mono text-xs">{line.index}</td>
                              <td className="p-2">{line.description || <span className="text-danger-text">{c.noDescription}</span>}</td>
                              <td className="p-2">
                                {line.productName ? (
                                  <span className="flex items-center gap-1">
                                    <CheckCircle2 size={14} className="text-success-text" />
                                    {line.productName}
                                  </span>
                                ) : (
                                  <select
                                    aria-label={c.chooseItemAria(line.index)}
                                    className="w-full rounded-md border border-border-input bg-surface-card p-1 text-sm"
                                    value={lineProduct[line.index] || ''}
                                    onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
                                      setLineProduct(prev => ({ ...prev, [line.index]: event.target.value }))
                                    }
                                  >
                                    <option value="">{c.chooseItem}</option>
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
                                  <span className="text-danger-text">{c.quantityUnread}</span>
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
                              {/*
                                WHY the printed total differs from quantity × price, when
                                the reader could tell. Without this a VAT-inclusive line
                                looks like a mis-addition to anyone doing the maths by eye,
                                which is exactly the doubt that stops a reviewer approving.
                              */}
                              <td className="p-2 text-xs">
                                {(() => {
                                  const basis = line as unknown as {
                                    totalBasis?: string | null;
                                    taxRatePercent?: number | null;
                                    discountRatePercent?: number | null;
                                  };
                                  const label = (() => {
                                    switch (basis.totalBasis) {
                                      case 'net':
                                        return c.basisNet;
                                      case 'plus_tax':
                                        return c.basisPlusTax;
                                      case 'less_discount':
                                        return c.basisLessDiscount;
                                      case 'less_discount_plus_tax':
                                        return c.basisLessDiscountPlusTax;
                                      default:
                                        return c.basisUnresolved;
                                    }
                                  })();
                                  return (
                                    <span className="flex flex-col gap-0.5 text-text-muted">
                                      <span>{label}</span>
                                      {typeof basis.taxRatePercent === 'number' && (
                                        <span className="font-mono">
                                          {c.taxRate} {basis.taxRatePercent}
                                        </span>
                                      )}
                                      {typeof basis.discountRatePercent === 'number' && (
                                        <span className="font-mono">
                                          {c.discountRate} {basis.discountRatePercent}
                                        </span>
                                      )}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="p-2">
                                <Input
                                  type="number"
                                  min={1}
                                  step={1}
                                  inputMode="numeric"
                                  aria-label={c.quantityAria(line.index)}
                                  placeholder={c.piece}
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
                      {c.saveCorrections}
                    </Button>
                  </div>
                </div>
                );
              })()}

              {/* issues */}
              {(blockers.length > 0 || warnings.length > 0) && (
                <div className="flex flex-col gap-3 border-t border-border-default p-4">
                  <div>
                    <CardTitle className="mb-2">{c.blockersTitle(blockers.length)}</CardTitle>
                    {blockers.length === 0 ? (
                      <p className="text-sm text-success-text">{c.noBlockers}</p>
                    ) : (
                      <IssueList issues={blockers} tone="blocker" />
                    )}
                  </div>
                  {warnings.length > 0 && (
                    <div>
                      <CardTitle className="mb-2">{c.warningsTitle(warnings.length)}</CardTitle>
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
                          {holds ? c.arithmeticOk : c.arithmeticBad}
                        </p>
                        {!holds && (
                          <p className="mt-0.5 text-xs leading-5">
                            {badLines.length > 0
                              ? c.arithmeticLines(badLines.join(locale === 'en' ? ', ' : '، '))
                              : c.arithmeticSum}{' '}
                            {c.arithmeticNoAuto}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* how the page was read — which columns, and what was NOT used */}
              {selected.candidate && (
                <ReadMethodPanel pages={selected.extraction?.readReport ?? null} />
              )}

              {/* where each value came from — before the numbers are acted on */}
              {selected.provenance && selected.provenance.fields.length > 0 && (
                <ProvenancePanel provenance={selected.provenance} />
              )}

              {/* what the camera did — measurements, not decoration */}
              {selected.imageQuality && <ImageQualityPanel quality={selected.imageQuality} />}

              {/* totals + actions */}
              <div className="flex flex-col gap-4 border-t border-border-default p-4">
                {selected.draft ? (
                  <div className="grid gap-3 sm:grid-cols-3" aria-label={c.totalsAria}>
                    <div className="rounded-md bg-surface-muted p-3">
                      <p className="text-xs text-text-muted">{c.printedOnPaper}</p>
                      <p className="font-mono text-lg">
                        {money(selected.draft.comparison.printedNetTotalCents)}
                      </p>
                    </div>
                    <div className="rounded-md bg-surface-muted p-3">
                      <p className="text-xs text-text-muted">{c.computed}</p>
                      <p className="font-mono text-lg text-text-heading">
                        {selected.draft.totals.netTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                    <div className="rounded-md bg-surface-muted p-3">
                      <p className="text-xs text-text-muted">{c.difference}</p>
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
                      ? c.noCurrentDraft
                      : c.noDraftYet}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    variant="secondary"
                    disabled={busy || blockers.length > 0}
                    isLoading={busy}
                    onClick={() => void saveDraft()}
                  >
                    {c.saveDraft}
                  </Button>
                  <Button
                    variant="primary"
                    disabled={busy || !isAdmin || !selected.draft || selected.status === 'posted'}
                    isLoading={busy}
                    onClick={() => void receive()}
                  >
                    {selected.status === 'posted' ? c.posted : c.receive}
                  </Button>
                </div>
                {!isAdmin && (
                  <p className="text-end text-xs text-text-muted">
                    {c.adminOnly}
                  </p>
                )}
                {busy && (
                  <p className="flex items-center justify-end gap-2 text-xs text-text-muted">
                    <Loader2 size={14} className="animate-spin" /> {c.working}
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
