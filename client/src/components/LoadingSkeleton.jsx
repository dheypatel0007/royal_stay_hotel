import React from 'react';
import { Hotel } from 'lucide-react';

export function PageLoader({ message = 'Loading workspace...' }) {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-8 text-center animate-fade-in">
      <div className="relative flex items-center justify-center w-16 h-16">
        <span className="absolute inset-0 rounded-full border-2 border-amber-200 border-t-amber-500 animate-spin" />
        <div className="w-11 h-11 rounded-xl bg-royal-900 text-amber-400 flex items-center justify-center shadow-md">
          <Hotel className="w-5 h-5" />
        </div>
      </div>
      <p className="mt-4 text-sm font-semibold text-royal-900 tracking-wide">{message}</p>
      <p className="text-xs text-slate-400 mt-0.5">ROYAL STAY HOTEL</p>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-56 rounded-lg bg-slate-200" />
          <div className="h-4 w-72 rounded-md bg-slate-200/80" />
        </div>
        <div className="h-9 w-36 rounded-xl bg-slate-200" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded bg-slate-200" />
              <div className="h-8 w-8 rounded-lg bg-slate-200" />
            </div>
            <div className="h-7 w-28 rounded bg-slate-200" />
            <div className="h-3 w-36 rounded bg-slate-200/70" />
          </div>
        ))}
      </div>

      <div className="card p-5 space-y-4">
        <div className="h-5 w-48 rounded bg-slate-200" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-xl bg-slate-200/80" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 5 }) {
  return (
    <div className="card overflow-hidden animate-pulse">
      <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="h-5 w-44 rounded bg-slate-200" />
        <div className="h-9 w-56 rounded-xl bg-slate-200" />
      </div>
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="px-4 py-3.5 grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols }).map((__, cIdx) => (
              <div key={cIdx} className="h-4 rounded bg-slate-200/80" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
