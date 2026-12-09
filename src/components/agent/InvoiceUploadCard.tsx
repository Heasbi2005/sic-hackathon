import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, Check, FileSpreadsheet, FileText, Loader2, Upload } from 'lucide-react';
import { useRouter } from '../../router/Router';
import { apiFetch } from '../../services/api';

/**
 * Upload an invoice straight from the assistant screen.
 *
 * ## Why this is a card here and not a button that posts
 *
 * Invoice reading already exists at /purchases/intake, and it is careful: it
 * shows the uploaded page beside what was read, requires a human to confirm each
 * line, separates the printed total from the computed one, and posts nothing
 * without an explicit receive step.
 *
 * Dropping a file on the assistant, reading it silently and "adding it" would
 * throw all of that away and put unreviewed stock movements behind an upload.
 * So this card does the one thing that was actually missing — getting the file in
 * from the screen the user is on — and hands off to the review workspace that
 * already knows how to be trustworthy.
 *
 * ## What it refuses to pretend
 *
 * Vision OCR is not configured in this deployment. An image or a PDF would be
 * stored, fail with NOT_CONFIGURED, and show the user nothing. The card therefore
 * disables those inputs and says why, in the same breath as offering the two
 * paths that work today: an Excel/CSV export, or pasting the invoice text.
 *
 * `POST /api/intake/documents` requires an `Idempotency-Key`; a retry after a
 * dropped response must not create a second document, so the key is generated per
 * pick and reused if that same pick is retried.
 */

const MAX_BYTES = 5 * 1024 * 1024;

/** Types the server can actually read today (see server/intake/http.ts). */
const READABLE_EXTENSIONS = ['.xlsx', '.xls', '.csv', '.txt'];
const VISION_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'];

interface UploadResult {
  documentId: string;
  status: string;
  tone: 'ok' | 'warn' | 'error';
  message: string;
}

export interface InvoiceUploadCardProps {
  userId?: string;
}

export const InvoiceUploadCard: React.FC<InvoiceUploadCardProps> = ({ userId }) => {
  const { navigate } = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const pasteRef = useRef<HTMLTextAreaElement | null>(null);

  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [pasted, setPasted] = useState('');
  /** Idempotency key for the current file, so a retry cannot duplicate it. */
  const [operationKey, setOperationKey] = useState<string>('');
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<{ file: File; text?: string } | null>(null);
  /**
   * Whether the deployment can actually read a photo. Read from the server rather
   * than assumed: this used to be hardcoded off, which would now hide a working
   * capability, and hardcoding it on would offer a broken one.
   */
  const [visionReady, setVisionReady] = useState(false);
  /**
   * A photo can be read two ways now: a configured OCR engine (cheap, local, rules
   * based) or the vision provider (precise, paid, network). Offering the camera only
   * when the PAID path is configured would hide a working capability; checking both
   * is what the server's `/config` probe is for.
   */
  const [ocrReady, setOcrReady] = useState(false);
  /** Why neither path is available, phrased for an operator rather than a user. */
  const [readingHint, setReadingHint] = useState<string | null>(null);

  useEffect(() => {
    if (!showPaste) return;
    pasteRef.current?.focus();
  }, [showPaste]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch('/api/intake/config', undefined, userId);
        const body = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) {
          setVisionReady(Boolean(body?.visionConfigured));
          setOcrReady(Boolean(body?.ocrConfigured));
          const modes: string[] = Array.isArray(body?.readingModes) ? body.readingModes : [];
          setReadingHint(
            Boolean(body?.visionConfigured) || Boolean(body?.ocrConfigured)
              ? null
              : modes.includes('spreadsheet')
                ? 'محرك قراءة الصور غير مُثبّت على الخادم، ومفتاح القراءة بالنموذج غير مُعدّ.'
                : null,
          );
        }
      } catch {
        // Keep the honest default: no vision.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const readAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  const newOperationKey = () => `intake-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const upload = useCallback(
    async (file: File, text?: string, key?: string) => {
      setError(null);
      setResult(null);

      if (file.size > MAX_BYTES) {
        setError('الملف أكبر من ٥ ميجابايت. صغّر الملف أو ارفع نسخة أبسط.');
        return;
      }

      setBusy(true);
      const operationKey = key || newOperationKey();
      setOperationKey(operationKey);
      setLastFile({ file, text });

      try {
        const fileData = await readAsBase64(file);
        const res = await apiFetch(
          '/api/intake/documents',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': operationKey },
            body: JSON.stringify({
              fileName: file.name,
              mimeType: file.type || 'application/octet-stream',
              fileData,
              ...(text ? { text } : {}),
            }),
          },
          userId,
        );
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(typeof body?.error === 'string' ? body.error : 'تعذر رفع الملف.');
          return;
        }

        const document = body.document as { id?: string; status?: string } | undefined;
        if (!document?.id) {
          setError('تم الرفع لكن لم يصل رقم المستند. حاول مرة أخرى.');
          return;
        }

        if (document.status === 'failed') {
          // Stored but unreadable. Say which, do not imply the lines were added.
          setResult({
            documentId: document.id,
            status: 'failed',
            tone: 'warn',
            message:
              'تم حفظ الملف لكن لم تتم قراءته. افتح المراجعة لترى السبب، أو ارفع نسخة Excel وألصق النص.',
          });
          return;
        }

        setResult({
          documentId: document.id,
          status: String(document.status || ''),
          tone: 'ok',
          message: 'تمت قراءة الفاتورة. راجع البنود قبل الاستلام — لن يُضاف أي مخزون قبل تأكيدك.',
        });
      } catch {
        setError('تعذر الاتصال بالخادم — لم يُرفع الملف. حاول مرة أخرى.');
      } finally {
        setBusy(false);
      }
    },
    [userId],
  );

  const onPicked = (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    const isVisionOnly =
      VISION_EXTENSIONS.some(extension => lower.endsWith(extension)) ||
      file.type === 'application/pdf' ||
      file.type.startsWith('image/');
    if (isVisionOnly) {
      // Either reader is enough. Only when BOTH are missing is the file unreadable,
      // and then the message says which piece is missing instead of "unavailable".
      if (!visionReady && !ocrReady) {
        setResult(null);
        setError(
          [
            'قراءة الصور وملفات PDF محتاجة محرك قراءة على الخادم أو مفتاح خدمة قراءة مستندات، ومفيش أي منهم مُعدّ في هذا التشغيل.',
            readingHint,
            'تقدر تكمّل الشغل برفع ملف Excel أو CSV، أو لصق نص الفاتورة بالأسفل.',
          ]
            .filter(Boolean)
            .join(' '),
        );
        return;
      }
      void upload(file);
      return;
    }
    if (!READABLE_EXTENSIONS.some(extension => lower.endsWith(extension))) {
      setError('نوع الملف غير مدعوم. المسموح الآن: Excel أو CSV أو TXT — أو لصق النص.');
      return;
    }
    void upload(file);
  };

  const openReview = (documentId: string) => {
    navigate(`/purchases/intake?document=${encodeURIComponent(documentId)}`);
  };

  const canRetry = Boolean(lastFile) && !busy;

  return (
    <div className="rounded-lg border border-border-default bg-surface-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-text-heading">رفع فاتورة لقراءتها وإضافتها</h3>
          <p className="mt-0.5 text-xs leading-5 text-text-muted">
            ارفع فاتورة شراء — يقرأ النظام البنود، وأنت تراجعها قبل أن تدخل المخزون.
          </p>
        </div>
        <FileText className="size-5 shrink-0 text-text-muted" aria-hidden="true" />
      </div>

      <div
        onDragOver={event => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          if (busy) return;
          onPicked(event.dataTransfer.files?.[0]);
        }}
        className={`mt-3 flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-4 py-6 text-center transition-colors duration-150 ${
          dragging ? 'border-brand-600 bg-brand-50' : 'border-border-input bg-surface-muted/30'
        }`}
      >
        {busy ? (
          <>
            <Loader2 className="size-5 animate-spin text-text-muted" aria-hidden="true" />
            <p className="text-sm font-medium text-text-heading">جارٍ رفع الفاتورة وقراءتها…</p>
            <p className="text-xs text-text-muted">لا تغلق الصفحة.</p>
          </>
        ) : (
          <>
            <Upload className="size-5 text-text-muted" aria-hidden="true" />
            <p className="text-sm font-medium text-text-heading">اسحب الفاتورة هنا</p>
            <p className="text-xs text-text-muted">Excel أو CSV أو TXT — حتى ٥ ميجابايت</p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="cursor-pointer rounded-md border border-brand-600 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100"
              >
                اختيار ملف
              </button>
              <button
                type="button"
                onClick={() => setShowPaste(value => !value)}
                className="cursor-pointer rounded-md border border-border-default bg-surface-card px-3 py-1.5 text-xs font-medium text-text-body transition-colors hover:border-border-strong hover:text-text-heading"
              >
                لصق نص الفاتورة
              </button>
            </div>
          </>
        )}
      </div>

      {/*
        Vision inputs stay disabled and explained. An enabled button that always
        answers "not configured" is worse than no button: it reads as a broken
        product rather than an unborn feature.
      */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-surface-muted/40 px-2.5 py-1.5">
        <span className="text-[11px] leading-4 text-text-muted">
          {visionReady || ocrReady
            ? visionReady && ocrReady
              ? 'تصوير الفاتورة أو رفع PDF متاح بطريقتين — قراءة محلية بالقراءة الآلية، وقراءة بالنموذج لو الأولى ما كفتش. الصورة تُعدّل تلقائياً قبل القراءة.'
              : visionReady
                ? 'تصوير الفاتورة أو رفع PDF متاح عبر خدمة قراءة المستندات — تُحسَّن الصورة تلقائياً قبل القراءة، وتُعلَّم السطور غير المؤكدة للمراجعة.'
                : 'تصوير الفاتورة أو رفع PDF متاح عبر محرك قراءة محلي — الصورة تُعدّل تلقائياً (استقامة الميل وتسوية الإضاءة) قبل القراءة.'
            : 'تصوير الفاتورة أو رفع PDF: غير متاح في هذا التشغيل (مفيش محرك قراءة ولا خدمة قراءة مستندات مربّطة).'}
        </span>
        <button
          type="button"
          disabled={(!visionReady && !ocrReady) || busy}
          onClick={() => cameraRef.current?.click()}
          title={visionReady || ocrReady ? 'صوّر الفاتورة بالكاميرا' : 'مفيش محرك قراءة مُعدّ'}
          className={
            visionReady
              ? 'inline-flex cursor-pointer items-center gap-1 rounded border border-brand-600 bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-100'
              : 'inline-flex cursor-not-allowed items-center gap-1 rounded border border-border-default px-2 py-0.5 text-[11px] text-text-subtle opacity-60'
          }
        >
          <Camera className="size-3" aria-hidden="true" />
          صورة / PDF
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={visionReady || ocrReady ? '.xlsx,.xls,.csv,.txt,.pdf,image/*' : '.xlsx,.xls,.csv,.txt'}
        className="hidden"
        onChange={event => {
          onPicked(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {/* Kept reachable but inert while vision is unconfigured. */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={event => {
          onPicked(event.target.files?.[0]);
          event.target.value = '';
        }}
      />

      {showPaste && (
        <div className="mt-3 rounded-md border border-border-default bg-surface-muted/30 p-3">
          <p className="mb-2 text-xs leading-5 text-text-muted">
            الصق نص الفاتورة كما هو. يعمل مع نص منسوخ من قارئ PDF أو من رسالة واتساب.
          </p>
          <textarea
            ref={pasteRef}
            value={pasted}
            onChange={event => setPasted(event.target.value)}
            rows={5}
            dir="auto"
            placeholder={'المورد: شركة النور\nرقم الفاتورة: INV-7781\nالصنف  الكمية  السعر  الإجمالي\n...'}
            className="w-full rounded border border-border-input bg-surface-card px-2.5 py-2 text-sm text-text-heading outline-none focus:border-brand-600"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowPaste(false);
                setPasted('');
              }}
              className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium text-text-muted hover:text-text-heading"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy || pasted.trim().length === 0}
              onClick={() => {
                const blob = new File([pasted], 'invoice-pasted.txt', { type: 'text/plain' });
                void upload(blob, pasted);
              }}
              className="cursor-pointer rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-text-on-brand transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              تحليل النص
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 flex gap-2 rounded-md border border-warning/40 bg-warning-bg px-3 py-2 text-xs leading-5 text-warning-text"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p>{error}</p>
            {canRetry && (
              <button
                type="button"
                onClick={() => lastFile && void upload(lastFile.file, lastFile.text, operationKey)}
                className="mt-1 cursor-pointer font-semibold underline underline-offset-2"
              >
                إعادة المحاولة
              </button>
            )}
          </div>
        </div>
      )}

      {result && (
        <div
          role="status"
          className={`mt-3 rounded-md border px-3 py-2 text-xs leading-5 ${
            result.tone === 'ok'
              ? 'border-success/40 bg-success-bg text-success-text'
              : 'border-warning/40 bg-warning-bg text-warning-text'
          }`}
        >
          <div className="flex items-start gap-2">
            {result.tone === 'ok' ? (
              <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p>{result.message}</p>
              <button
                type="button"
                onClick={() => openReview(result.documentId)}
                className="mt-1 cursor-pointer font-semibold underline underline-offset-2"
              >
                افتح المراجعة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoiceUploadCard;
