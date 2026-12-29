'use client';

import React from 'react';

export function StatusBadge({ status }: { status?: string | null }) {
  const s = (status || '').toUpperCase();
  if (s === 'PAID') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        PAID
      </span>
    );
  }
  if (s === 'PARTIAL') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
        PARTIAL
      </span>
    );
  }
  if (s === 'UNPAID') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
        UNPAID
      </span>
    );
  }
  if (s === 'LOW') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
        LOW STOCK
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
      {s || '—'}
    </span>
  );
}

function getKpiValueSizeClass(value: string): string {
  const len = value.length;
  if (len <= 10) return 'text-xl xl:text-2xl';
  if (len <= 13) return 'text-lg xl:text-xl';
  if (len <= 16) return 'text-base xl:text-[17px]';
  if (len <= 20) return 'text-sm xl:text-[15px]';
  return 'text-xs xl:text-sm';
}

export function KpiCard({
  label,
  value,
  subtext,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  subtext?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'brand' | 'amber' | 'rose' | 'blue';
}) {
  const accentMap = {
    default: 'border-slate-200 bg-white',
    brand: 'border-[#C9E2BA] bg-[#F4F9F1]/60',
    amber: 'border-amber-200 bg-amber-50/40',
    rose: 'border-rose-200 bg-rose-50/40',
    blue: 'border-sky-200 bg-sky-50/40',
  };

  return (
    <div className={`min-w-0 overflow-hidden rounded-xl border p-4 shadow-2xs ${accentMap[tone]}`}>
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide truncate" title={label}>
          {label}
        </span>
        {icon && <div className="text-slate-400 shrink-0">{icon}</div>}
      </div>
      <div
        title={value}
        className={`mt-2 ${getKpiValueSizeClass(value)} font-bold text-slate-900 tabular-nums whitespace-nowrap overflow-x-auto leading-tight`}
      >
        {value}
      </div>
      {subtext && (
        <div className="mt-1 text-xs text-slate-500 truncate" title={subtext}>
          {subtext}
        </div>
      )}
    </div>
  );
}
