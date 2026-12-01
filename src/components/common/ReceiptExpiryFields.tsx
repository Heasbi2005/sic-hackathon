import React from 'react';

type ReceiptExpiryDetails = {
  expiryDate?: string;
  batchNumber?: string;
};

export function ReceiptExpiryFields({
  row,
  onChange,
}: {
  row: ReceiptExpiryDetails;
  onChange: (value: ReceiptExpiryDetails) => void;
}) {
  const fieldClass = 'mt-1 block w-full min-w-0 rounded-xl border border-[#DDE3F0] bg-white px-3 text-sm text-slate-900';

  return (
    <div className="flex flex-1 flex-col gap-2">
      <label className="text-xs font-bold text-[#69738D]">
        تاريخ الصلاحية
        <input
          type="date"
          value={row.expiryDate || ''}
          onChange={event => onChange({ expiryDate: event.target.value })}
          className={`${fieldClass} min-h-11`}
        />
      </label>
      <label className="flex flex-1 flex-col text-xs font-bold text-[#69738D]">
        ملاحظات على الصنف
        <textarea
          rows={2}
          value={row.batchNumber || ''}
          onChange={event => onChange({ batchNumber: event.target.value })}
          className={`${fieldClass} min-h-16 flex-1 resize-y py-2 font-normal`}
        />
      </label>
    </div>
  );
}
