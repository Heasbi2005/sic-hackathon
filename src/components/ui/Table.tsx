import React from 'react';

export const TableContainer: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <div
    className={`w-full overflow-x-auto rounded-lg border border-border-default bg-surface-card ${className}`}
    {...props}
  >
    {children}
  </div>
);

export const Table: React.FC<React.TableHTMLAttributes<HTMLTableElement>> = ({
  className = '',
  ...props
}) => (
  <table
    className={`w-full border-collapse text-[15px] text-text-body text-start ${className}`}
    {...props}
  />
);

export const TableHeader: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className = '',
  ...props
}) => (
  <thead
    className={`bg-surface-muted border-b border-border-default text-sm font-semibold text-text-muted ${className}`}
    {...props}
  />
);

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className = '',
  ...props
}) => <tbody className={`divide-y divide-border-default ${className}`} {...props} />;

export const TableFooter: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className = '',
  ...props
}) => (
  <tfoot
    className={`bg-surface-muted/70 border-t border-border-default font-semibold text-text-heading ${className}`}
    {...props}
  />
);

export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  className = '',
  ...props
}) => (
  <tr
    className={`h-14 transition-colors duration-150 hover:bg-surface-muted/60 ${className}`}
    {...props}
  />
);

export const TableHead: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({
  className = '',
  ...props
}) => (
  <th
    className={`px-4 py-3.5 text-start font-semibold whitespace-nowrap ${className}`}
    {...props}
  />
);

export const TableCell: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({
  className = '',
  ...props
}) => (
  <td className={`px-4 py-3.5 text-start align-middle ${className}`} {...props} />
);
