import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { useLocale } from '../../context/LocaleContext';
import { sharedComponentsCopy } from '../../i18n/assistantPagesCopy';
import { apiFetch } from '../../services/api';
import type { ProductFixGroup } from '../../intelligence/warningFix';
import { centsToMoneyInput, parseMoneyInputToCents } from '../../intelligence/warningFix';

/**
 * Fix a blocked product field without leaving the plan.
 *
 * ## Why a dialog here rather than a link to the products screen
 *
 * The plan says "this product has no selling price, so price decisions are
 * blocked". Sending the owner to the inventory screen and back means finding one
 * product among hundreds, guessing which of the many price fields the engine
 * means, saving, returning, and re-running the plan. That is enough friction that
 * the field stays empty and the plan stays blocked — which is exactly what
 * happened on the live tenant.
 *
 * So the plan asks for the number itself. Two fields, one dialog, the fix lands
 * on the product the warning named.
 *
 * ## The contract this respects
 *
 * `PUT /api/inventory/products/:id` takes EGP as decimals in `salePrice` and
 * `costPrice` — not piastres. The money parser works in piastres (matching the
 * intelligence engine) and converts at exactly one boundary, here, so a stray
 * factor of 100 can never reach the repository.
 *
 * The dialog never assumes the save worked: it reads `success` from the response
 * and keeps the dialog open with the server's own error text if it did not.
 */

export interface DataFixDialogProps {
  group: ProductFixGroup | null;
  onClose: () => void;
  /** Called only after the server confirmed the update. */
  onSaved: (group: ProductFixGroup) => void | Promise<void>;
  userId?: string;
}

export const DataFixDialog: React.FC<DataFixDialogProps> = ({ group, onClose, onSaved, userId }) => {
  const { locale } = useLocale();
  const copy = sharedComponentsCopy(locale).dataFixDialog;
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fieldKey = useMemo(() => (group ? group.fields.map(field => field.field).join(',') : ''), [group]);

  // Reset whenever a different product is opened, so no value leaks across.
  useEffect(() => {
    setValues({});
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [group?.productId, fieldKey]);

  if (!group) return null;

  const setValue = (field: string, value: string) => {
    setValues(previous => ({ ...previous, [field]: value }));
    setErrors(previous => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
    setFormError(null);
  };

  const save = async () => {
    const payload: Record<string, number> = {};
    const nextErrors: Record<string, string> = {};

    for (const field of group.fields) {
      const result = parseMoneyInputToCents(values[field.field] ?? '');
      if ('error' in result) {
        nextErrors[field.field] = result.error;
        continue;
      }
      // EGP with two decimals — the repository's contract, not the engine's cents.
      payload[field.field === 'priceCents' ? 'salePrice' : 'costPrice'] = Number((result.cents / 100).toFixed(2));
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError(null);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const res = await apiFetch(
        `/api/inventory/products/${encodeURIComponent(group.productId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        userId,
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.success === false) {
        // Show the server's wording: it knows which validation failed.
        setFormError(typeof body?.error === 'string' ? body.error : copy.saveFailed);
        return;
      }
      await onSaved(group);
      onClose();
    } catch {
      setFormError(copy.connectionFailed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      isOpen={Boolean(group)}
      onClose={onClose}
      title={copy.title}
      description={group.productName}
      size="sm"
      closeDisabled={saving}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
            {copy.cancel}
          </Button>
          <Button variant="primary" size="md" onClick={() => void save()} disabled={saving}>
            {saving ? copy.saving : copy.save}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {/*
          State the cause in the owner's terms. This is the same product the plan
          is blocked on, so naming it removes any doubt about what is being edited.
        */}
        <div className="flex gap-2 rounded-md border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning-text">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            {group.unblocks.map(line => (
              <p key={line} className="leading-5">
                {line}
              </p>
            ))}
          </div>
        </div>

        {group.fields.map(field => (
          <Input
            key={field.field}
            label={field.label}
            hint={field.helper}
            error={errors[field.field]}
            inputMode="decimal"
            dir="ltr"
            autoComplete="off"
            placeholder={field.placeholder}
            value={values[field.field] ?? ''}
            onChange={event => setValue(field.field, event.target.value)}
            endAdornment={<span className="text-xs text-text-muted">{copy.currencySuffix}</span>}
          />
        ))}

        {formError && (
          <div className="rounded-md border border-danger/40 bg-danger-bg px-3 py-2 text-sm text-danger-text">
            {formError}
          </div>
        )}

        <p className="text-xs leading-5 text-text-muted">
          {copy.footnote}
        </p>
      </div>
    </Dialog>
  );
};

export default DataFixDialog;
