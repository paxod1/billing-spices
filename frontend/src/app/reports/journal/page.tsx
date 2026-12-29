'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Search, CheckCircle2, AlertCircle, Printer } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard, StatusBadge } from '@/components/ui/StatusBadge';
import { Dropdown } from '@/components/ui/Dropdown';
import { TablePagination, usePagination } from '@/components/ui/TablePagination';
import {
  DatePeriodFilter,
  DatePeriodState,
  DEFAULT_DATE_PERIOD,
  getEffectiveDateBounds,
  useMonthOptions,
} from '@/components/ui/DatePeriodFilter';

interface JournalEntry {
  id: number;
  voucherNumber: string;
  date: string;
  referenceType: string;
  referenceId?: string | null;
  description: string;
  totalDebit: number;
  totalCredit: number;
  lines: Array<{
    id: number;
    debit: number;
    credit: number;
    narration?: string | null;
    account: { code: string; name: string };
  }>;
}

interface JournalResponse {
  entries: JournalEntry[];
  summary: {
    count: number;
    totalDebit: number;
    totalCredit: number;
    isBalanced: boolean;
  };
}

export default function JournalEntriesPage() {
  const { refreshTick, showToast } = useApp();
  const [data, setData] = useState<JournalResponse | null>(null);
  const [search, setSearch] = useState('');
  const [refType, setRefType] = useState('ALL');
  const [dateFilter, setDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);
  const [knownDates, setKnownDates] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const effectiveBounds = useMemo(() => getEffectiveDateBounds(dateFilter), [dateFilter]);
  const monthOptions = useMonthOptions(knownDates);

  useEffect(() => {
    const params = new URLSearchParams();
    if (refType !== 'ALL') params.set('referenceType', refType);
    if (effectiveBounds.startDate) params.set('startDate', effectiveBounds.startDate);
    if (effectiveBounds.endDate) params.set('endDate', effectiveBounds.endDate);
    if (search.trim()) params.set('search', search.trim());

    apiGet<JournalResponse>(`/api/reports/journal?${params.toString()}`)
      .then((res) => {
        setData(res);
        setKnownDates((prev) => {
          const next = new Set(prev);
          res.entries.forEach((entry) => next.add(entry.date));
          return Array.from(next);
        });
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load journal entries', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, refType, effectiveBounds.startDate, effectiveBounds.endDate, search, showToast]);

  const entries = data?.entries || [];
  const pagination = usePagination(entries, 10, [refType, dateFilter, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Double-Entry Journal Ledger</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Chronological audit log of every auto-posted voucher verifying Total Debits === Total Credits
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg no-print"
        >
          <Printer className="w-3.5 h-3.5" /> Print Journal
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <KpiCard label="Journal Vouchers" value={String(data?.summary.count ?? 0)} />
        <KpiCard label="Total Debits (₹)" value={formatINR(data?.summary.totalDebit ?? 0)} tone="brand" />
        <KpiCard label="Total Credits (₹)" value={formatINR(data?.summary.totalCredit ?? 0)} tone="brand" />
        <KpiCard
          label="Ledger Integrity"
          value={data?.summary.isBalanced ? '100% BALANCED' : 'UNBALANCED'}
          subtext="Debits === Credits"
          tone={data?.summary.isBalanced ? 'brand' : 'rose'}
          icon={
            data?.summary.isBalanced ? (
              <CheckCircle2 className="w-4 h-4 text-[#689D4B]" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600" />
            )
          }
        />
      </div>

      {/* Filters */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center gap-3 no-print">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search voucher #, reference, or narration..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
        <Dropdown
          className="w-52"
          buttonClassName="py-1.5"
          value={refType}
          onChange={setRefType}
          options={[
            { value: 'ALL', label: 'All Voucher Types' },
            { value: 'OPENING_CASH', label: 'Opening Cash' },
            { value: 'CASH_ADJUSTMENT', label: 'Cash Adjustment' },
            { value: 'PURCHASE', label: 'Purchase Invoice' },
            { value: 'PURCHASE_PAYMENT', label: 'Purchase Payment' },
            { value: 'SALE', label: 'Sales Invoice' },
            { value: 'SALES_PAYMENT', label: 'Sales Receipt' },
            { value: 'EXPENSE', label: 'Expense' },
            { value: 'OWNER_DRAWING', label: 'Owner Drawing' },
            { value: 'DRAWING_REFUND', label: 'Drawing Refund' },
            { value: 'STOCK_LOSS', label: 'Stock Loss / Adjustment' },
          ]}
        />
        <DatePeriodFilter
          value={dateFilter}
          onChange={setDateFilter}
          monthOptions={monthOptions}
        />
      </div>

      {/* Journal Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[780px] text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                <th className="text-left px-3 py-2.5 font-semibold">Voucher #</th>
                <th className="text-left px-3 py-2.5 font-semibold">Reference</th>
                <th className="text-left px-3 py-2.5 font-semibold">Particulars / Account</th>
                <th className="text-right px-3 py-2.5 font-semibold">Debit (₹)</th>
                <th className="text-right px-4 py-2.5 font-semibold">Credit (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    Loading journal entries...
                  </td>
                </tr>
              ) : !data?.entries.length ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    No journal entries found.
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map((entry) => (
                  <React.Fragment key={entry.id}>
                    <tr className="bg-slate-50/60">
                      <td className="px-4 py-2 font-medium text-slate-700 whitespace-nowrap">
                        {formatDate(entry.date)}
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900 whitespace-nowrap">
                        {entry.voucherNumber}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <StatusBadge status={entry.referenceType} />
                        {entry.referenceId && (
                          <span className="ml-1.5 text-[11px] text-slate-500">
                            {entry.referenceId}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-800" colSpan={3}>
                        {entry.description}
                      </td>
                    </tr>
                    {entry.lines.map((line) => (
                      <tr key={line.id} className="bg-white">
                        <td colSpan={3} />
                        <td className={`px-3 py-1.5 ${line.credit > 0 ? 'pl-8 text-slate-600' : 'text-slate-900 font-medium'}`}>
                          <span className="text-slate-400 mr-1.5">[{line.account.code}]</span>
                          {line.account.name}
                          {line.narration && (
                            <span className="text-[11px] text-slate-400 ml-2">— {line.narration}</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {line.debit > 0 ? formatINR(line.debit) : ''}
                        </td>
                        <td className="px-4 py-1.5 text-right tabular-nums font-medium text-slate-700 whitespace-nowrap">
                          {line.credit > 0 ? formatINR(line.credit) : ''}
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          startItem={pagination.startItem}
          endItem={pagination.endItem}
          onPageChange={pagination.setPage}
          itemLabel="vouchers"
        />
      </div>
    </div>
  );
}
