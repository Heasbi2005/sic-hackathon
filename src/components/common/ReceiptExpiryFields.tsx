import React from 'react';
import { Input, Textarea } from '../ui';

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
  return (
    <div className="flex flex-1 flex-col gap-2">
      <Input
        type="date"
        label="تاريخ الصلاحية"
        value={row.expiryDate || ''}
        onChange={event => onChange({ expiryDate: event.target.value })}
      />
      <Textarea
        label="ملاحظات على الصنف"
        rows={2}
        value={row.batchNumber || ''}
        onChange={event => onChange({ batchNumber: event.target.value })}
      />
    </div>
  );
}
