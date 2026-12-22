'use client';

import React, { useMemo } from 'react';
import { Calendar, X } from 'lucide-react';
import { Dropdown } from '@/components/ui/Dropdown';

export interface DatePeriodState {
  month: string; // 'ALL' or 'YYYY-MM'
  startDate: string; // '' or 'YYYY-MM-DD'
  endDate: string; // '' or 'YYYY-MM-DD'
}

export const DEFAULT_DATE_PERIOD: DatePeriodState = {
  month: 'ALL',
  startDate: '',
  endDate: '',
};

export function toMonthKey(dateValue: string | Date): string | null {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function getEffectiveDateBounds(filter: DatePeriodState): {
  startDate?: string;
  endDate?: string;
} {
  if (filter.startDate || filter.endDate) {
    return {
      startDate: filter.startDate || undefined,
      endDate: filter.endDate || undefined,
    };
  }
  if (filter.month && filter.month !== 'ALL') {
    const [y, m] = filter.month.split('-').map(Number);
    if (y && m) {
      const lastDay = new Date(y, m, 0).getDate();
      const mm = String(m).padStart(2, '0');
      return {
        startDate: `${y}-${mm}-01`,
        endDate: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
      };
    }
  }
  return {};
}

export function matchesDatePeriod(
  dateValue: string | Date | null | undefined,
  filter: DatePeriodState
): boolean {
  const hasMonth = Boolean(filter.month && filter.month !== 'ALL');
  const hasCustom = Boolean(filter.startDate || filter.endDate);
  if (!hasMonth && !hasCustom) return true;
  if (!dateValue) return false;

  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return false;

  if (hasCustom) {
    if (filter.startDate) {
      const [sy, sm, sd] = filter.startDate.split('-').map(Number);
      const start = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
      if (d < start) return false;
    }
    if (filter.endDate) {
      const [ey, em, ed] = filter.endDate.split('-').map(Number);
      const end = new Date(ey, em - 1, ed, 23, 59, 59, 999);
      if (d > end) return false;
    }
    return true;
  }

  if (hasMonth) {
    return toMonthKey(d) === filter.month;
  }

  return true;
}

export function useMonthOptions(dates: Array<string | Date | null | undefined>) {
  return useMemo(() => {
    const set = new Set<string>();
    const curMonth = toMonthKey(new Date());
    if (curMonth) set.add(curMonth);

    for (const dt of dates) {
      if (!dt) continue;
      const key = toMonthKey(dt);
      if (key) set.add(key);
    }

    const sorted = Array.from(set).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'ALL', label: 'All Months' },
      ...sorted.map((k) => ({ value: k, label: formatMonthKeyLabel(k) })),
    ];
  }, [dates]);
}

export function DatePeriodFilter({
  value,
  onChange,
  monthOptions,
}: {
  value: DatePeriodState;
  onChange: (next: DatePeriodState) => void;
  monthOptions: Array<{ value: string; label: string }>;
}) {
  const isActive = value.month !== 'ALL' || Boolean(value.startDate || value.endDate);

  return (
    <div className="flex flex-wrap items-center gap-2 no-print">
      <div className="flex items-center gap-1.5">
        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
        <Dropdown
          className="w-44"
          buttonClassName="py-1.5"
          value={value.month}
          onChange={(month) =>
            onChange({
              month,
              startDate: '',
              endDate: '',
            })
          }
          searchable={false}
          options={monthOptions}
        />
      </div>

      <div className="flex items-center gap-1.5 text-xs">
        <span className="text-slate-500 font-medium">From:</span>
        <input
          type="date"
          value={value.startDate}
          onChange={(e) =>
            onChange({
              month: 'ALL',
              startDate: e.target.value,
              endDate: value.endDate,
            })
          }
          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
        />
        <span className="text-slate-500 font-medium">To:</span>
        <input
          type="date"
          value={value.endDate}
          onChange={(e) =>
            onChange({
              month: 'ALL',
              startDate: value.startDate,
              endDate: e.target.value,
            })
          }
          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
        />
      </div>

      {isActive && (
        <button
          type="button"
          onClick={() => onChange(DEFAULT_DATE_PERIOD)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          title="Reset month & date filter"
        >
          <X className="w-3 h-3" /> Clear
        </button>
      )}
    </div>
  );
}
