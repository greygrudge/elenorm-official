/**
 * Minimal table shell used across admin lists. Consumers pass columns and
 * rows; the shell renders header, body, empty state, and loading skeleton.
 * Complex per-page tables that need drag/drop, inline edit, etc. keep their
 * bespoke markup — this shell is for the plain "list rows" case.
 */
import type { KeyboardEvent, ReactNode } from "react";
import { AdminEmptyState } from "./AdminEmptyState";

export type AdminDataTableColumn<Row> = {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  className?: string;
  headerClassName?: string;
  width?: string;
};

export type AdminDataTableProps<Row> = {
  columns: AdminDataTableColumn<Row>[];
  rows: Row[] | null | undefined;
  rowKey: (row: Row, index: number) => string;
  loadingRows?: number;
  emptyTitle?: ReactNode;
  emptyDescription?: ReactNode;
  emptyAction?: ReactNode;
  onRowClick?: (row: Row) => void;
  caption?: ReactNode;
  className?: string;
};

export function AdminDataTable<Row>({
  columns,
  rows,
  rowKey,
  loadingRows = 5,
  emptyTitle = "Nothing here yet",
  emptyDescription,
  emptyAction,
  onRowClick,
  caption,
  className,
}: AdminDataTableProps<Row>) {
  const headerCells = (
    <tr className="border-b border-border bg-neutral-50 text-left">
      {columns.map((c) => (
        <th
          key={c.key}
          scope="col"
          className={`px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground ${c.headerClassName ?? ""}`}
          style={c.width ? { width: c.width } : undefined}
        >
          {c.header}
        </th>
      ))}
    </tr>
  );

  if (rows === null || rows === undefined) {
    return (
      <div className={`overflow-x-auto border border-border ${className ?? ""}`}>
        <table className="w-full min-w-max text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="sticky top-0 z-[1] bg-neutral-50">{headerCells}</thead>
          <tbody aria-busy="true" aria-live="polite">
            {Array.from({ length: loadingRows }).map((_, i) => (
              <tr key={i} className="border-b border-border" aria-hidden="true">
                {columns.map((c) => (
                  <td key={c.key} className="px-3 py-3">
                    <div className="h-3 w-24 animate-pulse bg-neutral-200" />
                  </td>
                ))}
              </tr>
            ))}
            <tr className="sr-only">
              <td colSpan={columns.length}>Loading rows…</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <AdminEmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
    );
  }

  const handleKey = (e: KeyboardEvent<HTMLTableRowElement>, row: Row) => {
    if (!onRowClick) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onRowClick(row);
    }
  };

  return (
    <div className={`overflow-x-auto border border-border ${className ?? ""}`}>
      <table className="w-full min-w-max text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="sticky top-0 z-[1] bg-neutral-50">{headerCells}</thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={rowKey(row, i)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e) => handleKey(e, row) : undefined}
              role={onRowClick ? "button" : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              className={`border-b border-border transition-colors ${
                onRowClick
                  ? "cursor-pointer hover:bg-neutral-50 focus-visible:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  : ""
              }`}
            >
              {columns.map((c) => (
                <td key={c.key} className={`px-3 py-3 align-middle ${c.className ?? ""}`}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
