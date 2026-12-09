import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';

export function useTableState(items = [], defaultKey = '', defaultDir = 'desc', defaultPageSize = 10) {
  const [sortKey, setSortKey] = useState(defaultKey);
  const [sortDir, setSortDir] = useState(defaultDir);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const sorted = useMemo(() => {
    const arr = [...items];
    if (!sortKey) return arr;
    arr.sort((a, b) => {
      const av = sortKey.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), a);
      const bv = sortKey.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), b);
      if (av === bv) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [items, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [sorted, safePage, pageSize]);

  function toggleSort(key) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  }

  return {
    paged,
    totalItems: sorted.length,
    page: safePage,
    totalPages,
    pageSize,
    setPage,
    setPageSize: (sz) => {
      setPageSize(sz);
      setPage(1);
    },
    sortKey,
    sortDir,
    toggleSort,
  };
}

export function SortHeader({ label, sortKey, currentKey, sortDir, onSort, align = 'left' }) {
  const active = currentKey === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={`inline-flex items-center gap-1 font-bold uppercase tracking-wider hover:text-royal-800 transition-colors ${
        align === 'right' ? 'ml-auto' : ''
      }`}
    >
      <span>{label}</span>
      {active ? (
        sortDir === 'asc' ? (
          <ArrowUp className="w-3 h-3 text-royal-700" />
        ) : (
          <ArrowDown className="w-3 h-3 text-royal-700" />
        )
      ) : (
        <ArrowUpDown className="w-3 h-3 opacity-40" />
      )}
    </button>
  );
}

export function PaginationBar({ page, totalPages, totalItems, pageSize, onPageChange, onPageSizeChange }) {
  if (totalItems === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600">
      <div>
        Showing <b>{start}</b>–<b>{end}</b> of <b>{totalItems}</b> record{totalItems === 1 ? '' : 's'}
      </div>
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span>Rows:</span>
          <select
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
          >
            {[10, 25, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 font-semibold">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
