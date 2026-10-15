"use client";

import { useEffect, useMemo, useState } from "react";
import { DataTable } from "@/components/DataTable";

type PartyTableRow = {
  "Party ID": string;
  "Party Name": string;
  Category: string;
};

export function PartiesTable({ rows }: { rows: PartyTableRow[] }) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  const filteredRows = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase();
    if (!query) return rows;

    return rows.filter((row) =>
      [row["Party ID"], row["Party Name"], row.Category].some((value) => value.toLowerCase().includes(query))
    );
  }, [rows, debouncedSearch]);

  return (
    <div className="parties-table-shell">
      <div className="party-search-bar">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search party"
          aria-label="Search party"
        />
      </div>
      <DataTable
        columns={["Party ID", "Party Name", "Category"]}
        rows={filteredRows}
        emptyText="No matching parties."
        getRowKey={(row) => row["Party ID"]}
        getRowHref={(row) => `/parties/${row["Party ID"]}`}
      />
    </div>
  );
}
