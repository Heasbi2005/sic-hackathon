import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { useLocale } from '../../context/LocaleContext';
import { sharedComponentsCopy } from '../../i18n/assistantPagesCopy';
import { apiFetch } from '../../services/api';
import type { ProductFixGroup } from '../../intelligence/warningFix';
import {
  buildBulkRows,
  validateBulkFix,
  copyValueToEmptyRows,
  bulkKey,
  bulkProgress,
  type BulkRow,
} from '../../intelligence/bulkFix';
import type { FixableField } from '../../intelligence/warningFix';

/**
 * Fill in many blocked products on one screen.
 *
 * ## What this deliberately does not do
 *
 * It does not offer "one price for all of them". A price is a per-product fact,
 * and applying one number to six products would silently change what the shop
 * charges — a far worse outcome than the missing field it was fixing. Each row
 * starts empty and saves its own value.
 *
 * What it does offer is speed without dishonesty: every missing field for every
 * product on one screen, a per-row save, and an explicit "copy into empty rows"
 * action the user takes on purpose (never a default).
 *
 * Rows that are not filled are simply not saved — the user may be interrupted
 * half way, and losing the rows they did fill would be its own bug.
 */

export interface BulkFixDialogProps {
  isOpen: boolean;
  groups: ReadonlyArray<ProductFixGroup>;
  onClose: () => void;
  onSaved: (savedProductIds: string[]) => void | Promise<void>;
  userId?: string;
}

interface RowOutcome {
  productId: string;
  ok: boolean;
  error?: string;
}

export const BulkFixDialog: React.FC<BulkFixDialogProps> = ({ isOpen, groups, onClose, onSaved, userId }) => {
  const { locale } = useLocale();
  const strings = sharedComponentsCopy(locale).bulkFixDialog;
  const rows = useMemo(() => buildBulkRows(groups), [groups]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [outcomes, setOutcomes] = useState<RowOutcome[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setValues({});
    setOutcomes(null);
    setFormError(null);
    setSaving(false);
  }, [isOpen]);

  const validation = useMemo(() => validateBulkFix(rows, values), [rows, values]);
  const progress = bulkProgress(validation);

  const setValue = (productId: string, field: FixableField, value: string) => {
    setValues((previous) => ({
      ...previous,
      [bulkKey(productId, field)]: value,
    }));
    setOutcomes(null);
    setFormError(null);
  };

  const copyIntoEmpty = (row: BulkRow, field: FixableField) => {
    setValues((previous) => copyValueToEmptyRows(rows, previous, field, row.productId));
    setOutcomes(null);
  };

  const save = async () => {
    if (!validation.canSave) return;
    setSaving(true);
    setFormError(null);
    const results: RowOutcome[] = [];

    // Sequential on purpose: the repository writes a whole document per call, and
    // interleaving writes would make a partial failure harder to reason about.
    for (const rowResult of validation.saveable) {
      try {
        const res = await apiFetch(
          `/api/inventory/products/${encodeURIComponent(rowResult.productId)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(rowResult.payload),
          },
          userId,
        );
        const body = await res.json().catch(() => ({}));
        if (!res.ok || body?.success === false) {
          results.push({
            productId: rowResult.productId,
            ok: false,
            error: typeof body?.error === 'string' ? body.error : strings.saveFailed,
          });
        } else {
          results.push({ productId: rowResult.productId, ok: true });
        }
      } catch {
        results.push({
          productId: rowResult.productId,
          ok: false,
          error: strings.connectionFailed,
        });
      }
    }

    setSaving(false);
    setOutcomes(results);

    const saved = results.filter((result) => result.ok).map((result) => result.productId);
    if (saved.length === results.length) {
      // Everything landed: close and let the plan recalculate.
      await onSaved(saved);
      onClose();
      return;
    }
    // Partial failure: keep the dialog open with the server's own wording, so the
    // successful rows are not re-sent and the failed row can be corrected.
    if (saved.length > 0) {
      setValues((previous) => {
        const next = { ...previous };
        for (const result of results) {
          if (!result.ok) continue;
          const row = rows.find((candidate) => candidate.productId === result.productId);
          for (const field of row?.fields ?? []) delete next[bulkKey(result.productId, field)];
        }
        return next;
      });
      await onSaved(saved);
    }
  };

  const outcomeFor = (productId: string) => outcomes?.find((outcome) => outcome.productId === productId);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={strings.title}
      description={rows.length === 1 ? strings.descriptionOne : strings.descriptionMany(rows.length)}
      size="lg"
      closeDisabled={saving}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-text-muted">
            {strings.progress(progress.done, progress.total, validation.invalidCount)}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
              {strings.cancel}
            </Button>
            <Button variant="primary" size="md" onClick={() => void save()} disabled={saving || !validation.canSave}>
              {saving ? strings.saving : progress.done > 0 ? strings.saveN(progress.done) : strings.save}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex gap-2 rounded-md border border-info/30 bg-info-bg px-3 py-2 text-xs leading-5 text-info-text">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{strings.hint}</span>
        </div>

        <div className="max-h-[45vh] overflow-y-auto rounded-md border border-border-default">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted/95 backdrop-blur">
              <tr className="text-start text-xs text-text-muted">
                <th className="px-3 py-2 text-start font-medium">{strings.colProduct}</th>
                <th className="px-3 py-2 text-start font-medium">{strings.colMissing}</th>
                <th className="px-3 py-2 text-start font-medium">{strings.colValue}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map((row) => {
                const result = validation.rows.find((candidate) => candidate.productId === row.productId)!;
                const outcome = outcomeFor(row.productId);
                return (
                  <tr key={row.productId} className={outcome?.ok ? 'bg-success-bg/40' : undefined}>
                    <td className="px-3 py-2 align-top">
                      <div className="font-medium text-text-heading">{row.productName}</div>
                      {outcome && !outcome.ok && <div className="mt-0.5 text-xs text-danger-text">{outcome.error}</div>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="flex flex-wrap gap-1">
                        {row.fields.map((field) => (
                          <span
                            key={field}
                            className="rounded-full bg-warning-bg px-2 py-0.5 text-[11px] text-warning-text"
                          >
                            {field === 'priceCents' ? strings.salePrice : strings.cost}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="flex flex-col gap-1.5">
                        {row.fields.map((field) => (
                          <div key={field} className="flex items-center gap-1.5">
                            <div className="min-w-0 flex-1">
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                autoComplete="off"
                                value={values[bulkKey(row.productId, field)] ?? ''}
                                onChange={(event) => setValue(row.productId, field, event.target.value)}
                                placeholder={field === 'priceCents' ? strings.salePlaceholder : strings.costPlaceholder}
                                aria-label={strings.fieldAria(
                                  row.productName,
                                  field === 'priceCents' ? strings.salePlaceholder : strings.costPlaceholder
                                )}
                                className={`w-full rounded border bg-surface-card px-2 py-1.5 font-mono text-sm text-text-heading ltr-isolate ${
                                  result.errors[field]
                                    ? 'border-danger'
                                    : 'border-border-input focus:border-brand-600 focus:outline-none'
                                }`}
                              />
                              {result.errors[field] && (
                                <div className="mt-0.5 text-[11px] text-danger-text">{result.errors[field]}</div>
                              )}
                            </div>
                            {/*
                              Copying is an explicit, per-row action. It only fills
                              empty cells for products that need the same field, so
                              it can never overwrite a price the user typed.
                            */}
                            <button
                              type="button"
                              onClick={() => copyIntoEmpty(row, field)}
                              title={strings.copyTitle}
                              className="cursor-pointer rounded border border-border-default p-1.5 text-text-muted transition-colors hover:border-border-strong hover:text-text-heading"
                            >
                              <Copy className="size-3.5" aria-hidden="true" />
                            </button>
                            {result.payload[field === 'priceCents' ? 'salePrice' : 'costPrice'] !== undefined && (
                              <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                            )}
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {formError && (
          <div className="rounded-md border border-danger/40 bg-danger-bg px-3 py-2 text-sm text-danger-text">
            {formError}
          </div>
        )}

        <p className="text-xs leading-5 text-text-muted">
          {strings.footnote}
        </p>
      </div>
    </Dialog>
  );
};

export default BulkFixDialog;
