'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Wallet, Plus, Search, ArrowDownLeft, ArrowUpRight, Landmark } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard, StatusBadge } from '@/components/ui/StatusBadge';
import { TablePagination, usePagination } from '@/components/ui/TablePagination';
import {
  DatePeriodFilter,
  DatePeriodState,
  DEFAULT_DATE_PERIOD,
  matchesDatePeriod,
  useMonthOptions,
} from '@/components/ui/DatePeriodFilter';

interface CashLedgerRow {
  id: number;
  date: string;
  voucherNumber: string;
  referenceType: string;
  referenceId?: string | null;
  accountCode: string;
  accountName: string;
  description: string;
  inflow: number;
  outflow: number;
  runningBalance: number;
}

interface CashResponse {
  cashInHand: number;
  bankBalance: number;
  totalLiquidCash: number;
  salesDue: number;
  purchaseDue: number;
  salesAdvance: number;
  purchaseAdvance: number;
  netCashAndDues: number;
  stockValue: number;
  totalCapitalAmount: number;
  ledger: CashLedgerRow[];
}

export default function CashPage() {
  const { refreshTick, openModal, showToast } = useApp();
  const [data, setData] = useState<CashResponse | null>(null);
  const [accountFilter, setAccountFilter] = useState<'ALL' | '1000' | '1010'>('ALL');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = accountFilter !== 'ALL' ? `?accountCode=${accountFilter}` : '';
    apiGet<CashResponse>(`/api/cash${q}`)
      .then(setData)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load cash ledger', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, accountFilter, showToast]);

  const monthOptions = useMonthOptions((data?.ledger || []).map((r) => r.date));

  const filtered = useMemo(() => {
    const rows = data?.ledger || [];
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (!matchesDatePeriod(r.date, dateFilter)) return false;
      if (!s) return true;
      return (
        r.description.toLowerCase().includes(s) ||
        r.voucherNumber.toLowerCase().includes(s) ||
        (r.referenceId || '').toLowerCase().includes(s)
      );
    });
  }, [data, search, dateFilter]);

  const pagination = usePagination(filtered, 10, [accountFilter, search, dateFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Cash & Capital Ledger</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live running balance of Cash in Hand and Bank/UPI across all sales, purchases, expenses & drawings
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openModal('CASH_ADJUST', { cashMode: 'OPENING_CASH' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> Add / Adjust Cash
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Cash in Hand (1000)"
          value={formatINR(data?.cashInHand ?? 0)}
          subtext="Physical cash drawer / counter"
          tone="brand"
          icon={<Wallet className="w-4 h-4 text-[#689D4B]" />}
        />
        <KpiCard
          label="Bank / UPI Account (1010)"
          value={formatINR(data?.bankBalance ?? 0)}
          subtext="NEFT, RTGS & UPI settlements"
          tone="blue"
          icon={<ArrowDownLeft className="w-4 h-4 text-sky-600" />}
        />
        <KpiCard
          label="Total Liquid Funds"
          value={formatINR(data?.totalLiquidCash ?? 0)}
          subtext={`${data?.ledger.length ?? 0} cash movements posted`}
          icon={<ArrowUpRight className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Capital Amount"
          value={formatINR(data?.totalCapitalAmount ?? 0)}
          subtext="Net Funds & Dues + Stock Value"
          tone={(data?.totalCapitalAmount ?? 0) >= 0 ? 'brand' : 'rose'}
          icon={<Landmark className="w-4 h-4 text-[#689D4B]" />}
        />
      </div>

      {/* Total Capital Breakdown Strip */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              Total Capital Calculation Breakdown
            </h2>
            <p className="text-[11px] text-slate-500">
              (Cash + Bank + Sales Due − Purchase Due − Sales Advance + Purchase Advance) + Stock Value
            </p>
          </div>
          <div className="text-sm font-bold text-[#43682F] tabular-nums whitespace-nowrap">
            Total Capital: {formatINR(data?.totalCapitalAmount ?? 0)}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-2.5 text-xs">
          <div className="min-w-0 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500 truncate">Cash in Hand</div>
            <div className="mt-0.5 font-semibold text-slate-900 tabular-nums whitespace-nowrap overflow-x-auto">
              {formatINR(data?.cashInHand ?? 0)}
            </div>
          </div>
          <div className="min-w-0 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500 truncate">+ Bank / UPI</div>
            <div className="mt-0.5 font-semibold text-sky-700 tabular-nums whitespace-nowrap overflow-x-auto">
              {formatINR(data?.bankBalance ?? 0)}
            </div>
          </div>
          <div className="min-w-0 p-2.5 rounded-lg bg-emerald-50/50 border border-emerald-200">
            <div className="text-[11px] text-emerald-700 truncate">+ Sales Due</div>
            <div className="mt-0.5 font-semibold text-emerald-800 tabular-nums whitespace-nowrap overflow-x-auto">
              {formatINR(data?.salesDue ?? 0)}
            </div>
          </div>
          <div className="min-w-0 p-2.5 rounded-lg bg-rose-50/50 border border-rose-200">
            <div className="text-[11px] text-rose-700 truncate">− Purchase Due</div>
            <div className="mt-0.5 font-semibold text-rose-800 tabular-nums whitespace-nowrap overflow-x-auto">
              {formatINR(data?.purchaseDue ?? 0)}
            </div>
          </div>
          <div className="min-w-0 p-2.5 rounded-lg bg-rose-50/50 border border-rose-200">
            <div className="text-[11px] text-rose-700 truncate">− Sales Advance</div>
            <div className="mt-0.5 font-semibold text-rose-800 tabular-nums whitespace-nowrap overflow-x-auto">
              {formatINR(data?.salesAdvance ?? 0)}
            </div>
          </div>
          <div className="min-w-0 p-2.5 rounded-lg bg-emerald-50/50 border border-emerald-200">
            <div className="text-[11px] text-emerald-700 truncate">+ Purchase Advance</div>
            <div className="mt-0.5 font-semibold text-emerald-800 tabular-nums whitespace-nowrap overflow-x-auto">
              {formatINR(data?.purchaseAdvance ?? 0)}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-xs pt-1">
          <div className="min-w-0 p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-slate-600">Money We Have Total (Cash &amp; Dues)</span>
            <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
              {formatINR(data?.netCashAndDues ?? 0)}
            </span>
          </div>
          <div className="min-w-0 p-3 rounded-lg bg-amber-50/50 border border-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-amber-800">+ Stock Value</span>
            <span className="font-bold text-amber-900 tabular-nums whitespace-nowrap">
              {formatINR(data?.stockValue ?? 0)}
            </span>
          </div>
          <div className="min-w-0 p-3 rounded-lg bg-[#F4F9F1] border border-[#C9E2BA] flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#43682F]">= Total Capital Amount</span>
            <span className="text-sm font-bold text-[#43682F] tabular-nums whitespace-nowrap">
              {formatINR(data?.totalCapitalAmount ?? 0)}
            </span>
          </div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search voucher #, reference, or narration..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DatePeriodFilter
            value={dateFilter}
            onChange={setDateFilter}
            monthOptions={monthOptions}
          />
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            {[
              { id: 'ALL', label: 'All Cash & Bank' },
              { id: '1000', label: 'Cash in Hand Only' },
              { id: '1010', label: 'Bank / UPI Only' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAccountFilter(tab.id as 'ALL' | '1000' | '1010')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${accountFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600'
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Real-Time Cash Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">Date</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Voucher #</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Type</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Account</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                  Particulars / Description
                </th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Cash In (+)</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Cash Out (-)</th>
                <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">
                  Running Balance
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    Loading cash ledger...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    No cash transactions found. Click &quot;Add / Adjust Cash&quot; to begin.
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                      {formatDate(row.date)}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {row.voucherNumber}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <StatusBadge status={row.referenceType} />
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{row.accountName}</td>
                    <td className="px-3 py-2.5 text-slate-800 min-w-[200px]">{row.description}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                      {row.inflow > 0 ? formatINR(row.inflow) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-rose-700 whitespace-nowrap">
                      {row.outflow > 0 ? formatINR(row.outflow) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {formatINR(row.runningBalance)}
                    </td>
                  </tr>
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
          itemLabel="cash entries"
        />
      </div>
    </div>
  );
}
