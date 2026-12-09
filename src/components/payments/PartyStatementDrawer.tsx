import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { useLocale } from '../../context/LocaleContext';
import { buildPartyStatement } from '../../utils/accounting';
import { exportReportPdf, printCustomReportPdf, type ReportPdfConfig } from '../../utils/pdfExport';
import { Button } from '../ui';
import { EntityDrawer } from '../patterns';
import { paymentsCopy } from '../../i18n/paymentsCopy';

export interface StatementTarget {
  partyKind: 'customer' | 'supplier';
  partyId?: string;
  partyName: string;
}

const fmt = (value: number) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const PartyStatementDrawer: React.FC<{
  target: StatementTarget | null;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const {
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
    currency,
    storeName,
    showToast,
  } = useInventory();
  const { t, locale } = useLocale();
  const copy = useMemo(() => paymentsCopy(locale), [locale]);
  const [exporting, setExporting] = useState(false);
  const dateFmt = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US';

  const statement = useMemo(() => {
    if (!target) return null;
    return buildPartyStatement({
      partyKind: target.partyKind,
      partyId: target.partyId,
      partyName: target.partyName,
      purchaseInvoices,
      stockOutInvoices,
      returns,
      paymentVouchers,
    });
  }, [target, purchaseInvoices, stockOutInvoices, returns, paymentVouchers]);

  const buildPdfConfig = (): ReportPdfConfig | null => {
    if (!target || !statement) return null;
    return {
      title: copy.statementTitle(target.partyKind, target.partyName),
      badge: copy.statementBadge,
      storeName,
      partyName: target.partyName,
      partyLabel:
        target.partyKind === 'supplier' ? copy.partyLabelSupplier : copy.partyLabelCustomer,
      documentNumber: `STMT-${new Date().toISOString().slice(0, 10)}`,
      profile: 'A4',
      summaryCards: [
        { label: copy.totalDebit(currency), value: fmt(statement.totalDebit) },
        { label: copy.totalCredit(currency), value: fmt(statement.totalCredit) },
        { label: copy.closingBalance(currency), value: fmt(statement.closingBalance) },
      ],
      columns: [
        { header: copy.colDate, key: 'date', align: 'right', width: '16%' },
        { header: copy.colDoc, key: 'docNumber', align: 'right', width: '18%' },
        { header: copy.colDescription, key: 'description', align: 'right', width: '30%' },
        { header: copy.debit, key: 'debit', align: 'left', width: '12%' },
        { header: copy.credit, key: 'credit', align: 'left', width: '12%' },
        { header: copy.balance, key: 'balance', align: 'left', width: '12%' },
      ],
      rows: statement.lines.map(line => ({
        date: new Date(line.date).toLocaleDateString(dateFmt),
        docNumber: line.docNumber,
        description: line.description,
        debit: line.debit > 0 ? fmt(line.debit) : '—',
        credit: line.credit > 0 ? fmt(line.credit) : '—',
        balance: fmt(line.balance),
      })),
    };
  };

  const handlePrint = () => {
    const config = buildPdfConfig();
    if (config) printCustomReportPdf(config);
  };

  const handleExportPdf = async () => {
    const config = buildPdfConfig();
    if (!config || !target || exporting) return;
    setExporting(true);
    try {
      await exportReportPdf(config, copy.statementPdfName(target.partyName));
      showToast(copy.statementExported);
    } catch {
      printCustomReportPdf(config);
    } finally {
      setExporting(false);
    }
  };

  return (
    <EntityDrawer
      open={Boolean(target)}
      onClose={onClose}
      size="lg"
      title={target ? `${t('treasury.statement')}: ${target.partyName}` : t('treasury.statement')}
      subtitle={
        target?.partyKind === 'supplier' ? copy.accountSupplier : copy.accountCustomer
      }
      footer={
        <>
          <Button variant="secondary" size="sm" icon={<Printer className="size-4" />} onClick={handlePrint}>
            {copy.print}
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<Download className="size-4" />}
            isLoading={exporting}
            onClick={() => void handleExportPdf()}
          >
            PDF
          </Button>
        </>
      }
    >
      {statement && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 divide-x rtl:divide-x-reverse divide-border-default rounded-lg border border-border-default bg-surface-muted/40">
            <div className="px-3 py-2">
              <div className="text-[11px] text-text-muted">
                {copy.totalDebitShort} · {currency}
              </div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums ltr-isolate">
                {fmt(statement.totalDebit)}
              </div>
            </div>
            <div className="px-3 py-2">
              <div className="text-[11px] text-text-muted">
                {copy.totalCreditShort} · {currency}
              </div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums ltr-isolate">
                {fmt(statement.totalCredit)}
              </div>
            </div>
            <div className="px-3 py-2">
              <div className="text-[11px] text-text-muted">
                {copy.currentBalance} · {currency}
              </div>
              <div
                className={`mt-0.5 text-sm font-semibold tabular-nums ltr-isolate ${
                  statement.closingBalance > 0
                    ? 'text-warning-text'
                    : statement.closingBalance < 0
                      ? 'text-info-text'
                      : 'text-success-text'
                }`}
              >
                {fmt(statement.closingBalance)}
              </div>
            </div>
          </div>

          {statement.lines.length === 0 ? (
            <p className="py-10 text-center text-xs text-text-muted">
              {copy.noStatementLines}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border-default">
              <table className="w-full text-start text-xs">
                <thead className="border-b border-border-default bg-surface-muted/70 text-[11px] text-text-muted">
                  <tr>
                    <th className="px-2.5 py-2 text-start font-medium">{copy.colDate}</th>
                    <th className="px-2.5 py-2 text-start font-medium">{copy.colDoc}</th>
                    <th className="px-2.5 py-2 text-start font-medium">{copy.colDescription}</th>
                    <th className="px-2.5 py-2 text-end font-medium">{copy.debit}</th>
                    <th className="px-2.5 py-2 text-end font-medium">{copy.credit}</th>
                    <th className="px-2.5 py-2 text-end font-medium">{copy.balance}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {statement.lines.map(line => (
                    <tr key={line.id} className="h-9">
                      <td className="px-2.5 py-1.5 text-text-muted whitespace-nowrap">
                        {new Date(line.date).toLocaleDateString(dateFmt)}
                      </td>
                      <td className="px-2.5 py-1.5 font-medium text-text-heading whitespace-nowrap ltr-isolate">
                        {line.docNumber}
                      </td>
                      <td className="px-2.5 py-1.5 text-text-body">{line.description}</td>
                      <td className="px-2.5 py-1.5 text-end tabular-nums ltr-isolate">
                        {line.debit > 0 ? fmt(line.debit) : '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-end tabular-nums text-success-text ltr-isolate">
                        {line.credit > 0 ? fmt(line.credit) : '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-semibold tabular-nums ltr-isolate">
                        {fmt(line.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </EntityDrawer>
  );
};
