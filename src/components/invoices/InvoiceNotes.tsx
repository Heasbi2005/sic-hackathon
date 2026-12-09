import React, { useMemo } from 'react';
import { useLocale } from '../../context/LocaleContext';
import { salesCopy } from '../../i18n/salesPagesCopy';
import { Textarea } from '../ui';

export function InvoiceNotesField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { locale } = useLocale();
  const c = useMemo(() => salesCopy(locale), [locale]);
  return (
    <div className="flex flex-col gap-1.5 text-start">
      <label className="text-xs font-bold text-text-heading">
        {c.notesLabel} <span className="font-normal text-text-muted">{c.notesOptional}</span>
      </label>
      <Textarea
        aria-label={c.notesAria}
        value={value}
        onChange={event => onChange(event.target.value)}
        rows={3}
        className="min-h-24 resize-y leading-6 whitespace-pre-wrap break-words"
      />
    </div>
  );
}

export function InvoiceNotes({ notes }: { notes?: string }) {
  const { dir, locale } = useLocale();
  const c = useMemo(() => salesCopy(locale), [locale]);
  return notes?.trim() ? (
    <section
      className="invoice-notes whitespace-pre-wrap [overflow-wrap:anywhere] text-xs leading-6 text-text-body"
      dir={dir}
    >
      <strong className="block text-text-heading">{c.notesLabel}</strong>
      {notes}
    </section>
  ) : null;
}
