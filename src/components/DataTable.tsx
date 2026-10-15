"use client";

import { Fragment } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";

type DataTableProps = {
  columns: string[];
  rows: Array<Record<string, string>>;
  emptyText?: string;
  getRowKey?: (row: Record<string, string>, index: number) => string;
  getRowHref?: (row: Record<string, string>, index: number) => string;
};

export function DataTable({ columns, rows, emptyText, getRowKey, getRowHref }: DataTableProps) {
  const router = useRouter();

  if (!rows.length) {
    return <div className="table-empty">{emptyText ?? "No records yet."}</div>;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const rowKey = getRowKey?.(row, index) ?? `${row[columns[0]]}-${index}`;

            return (
              <Fragment key={rowKey}>
                <tr
                  className={getRowHref ? "clickable-row" : undefined}
                  tabIndex={getRowHref ? 0 : undefined}
                  onClick={
                    getRowHref
                      ? () => router.push(getRowHref(row, index) as Route)
                      : undefined
                  }
                  onKeyDown={(event) => {
                    if (!getRowHref || (event.key !== "Enter" && event.key !== " ")) return;
                    event.preventDefault();
                    router.push(getRowHref(row, index) as Route);
                  }}
                >
                  {columns.map((column) => (
                    <td key={column} data-label={column}>
                      {row[column]}
                    </td>
                  ))}
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
