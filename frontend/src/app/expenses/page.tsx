'use client';

import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { Plus, ReceiptText, UserCheck, TrendingUp, Wallet, RotateCcw } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatDate, formatINR, round2 } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard } from '@/components/ui/StatusBadge';
import { Dropdown } from '@/components/ui/Dropdown';
import { TablePagination, usePagination } from '@/components/ui/TablePagination';
import {
  DatePeriodFilter,
  DatePeriodState,
  DEFAULT_DATE_PERIOD,
  getEffectiveDateBounds,
  matchesDatePeriod,
  useMonthOptions,
} from '@/components/ui/DatePeriodFilter';

const AnalyticsChart = dynamic(() => import('@/components/charts/AnalyticsChart'), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center text-xs text-slate-400">
      Loading chart...
    </div>
  ),
});

interface ExpenseRow {
  id: number;
  expenseNumber: string;
  date: string;
  category: string;
  amount: number;
  paymentMode: string;
  notes?: string | null;
  account: { name: string };
}

interface PartnerSummary {
  id: number;
  name: string;
  role: string;
  phone?: string | null;
  drawingsCount: number;
  totalWithdrawn: number;
}

interface DrawingRow {
  id: number;
  drawingNumber: string;
  date: string;
  amount: number;
  reason: string;
  partnerId?: number | null;
  partner?: { id: number; name: string; role: string } | null;
  takenFor?: string | null;
  paymentMode: string;
  notes?: string | null;
  account: { name: string };
}

interface MonthlyAnalytics {
  monthly: Array<{
    monthKey: string;
    monthLabel: string;
    totalSales: number;
    cogs: number;
    operatingExpenses: number;
    netProfit: number;
    ownerWithdrawals: number;
    retainedSurplus: number;
  }>;
  totals: {
    totalSales: number;
    cogs: number;
    operatingExpenses: number;
    netProfit: number;
    ownerWithdrawals: number;
    retainedSurplus: number;
  };
  byReason: Array<{ reason: string; count: number; totalAmount: number }>;
  byPerson: Array<{ person: string; count: number; totalAmount: number }>;
}

export default function ExpensesDrawingsProfitPage() {
  const { refreshTick, openModal, showToast } = useApp();
  const [tab, setTab] = useState<'PROFIT' | 'EXPENSES' | 'DRAWINGS'>('PROFIT');

  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [drawings, setDrawings] = useState<DrawingRow[]>([]);
  const [partners, setPartners] = useState<PartnerSummary[]>([]);
  const [analytics, setAnalytics] = useState<MonthlyAnalytics | null>(null);

  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('ALL');
  const [reasonFilter, setReasonFilter] = useState('ALL');
  const [personFilter, setPersonFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiGet<ExpenseRow[]>('/api/expenses'),
      apiGet<DrawingRow[]>('/api/drawings'),
      apiGet<PartnerSummary[]>('/api/partners'),
      apiGet<MonthlyAnalytics>('/api/drawings/analytics'),
    ])
      .then(([exps, drws, prts, an]) => {
        setExpenses(exps);
        setDrawings(drws);
        setPartners(prts);
        setAnalytics(an);
      })
      .catch((err) => {
        showToast(
          err instanceof Error ? err.message : 'Failed to load expenses & drawings data',
          'error'
        );
      })
      .finally(() => setLoading(false));
  }, [refreshTick, showToast]);

  const totalExpenses = useMemo(
    () => analytics?.totals.operatingExpenses ?? round2(expenses.reduce((s, e) => s + e.amount, 0)),
    [analytics, expenses]
  );
  const totalDrawings = useMemo(
    () => analytics?.totals.ownerWithdrawals ?? round2(drawings.reduce((s, d) => s + d.amount, 0)),
    [analytics, drawings]
  );
  const netProfit = analytics?.totals.netProfit ?? 0;
  const retainedSurplus = analytics?.totals.retainedSurplus ?? round2(netProfit - totalDrawings);

  const expenseCategories = useMemo(() => {
    const set = new Set(expenses.map((e) => e.category.trim()));
    return Array.from(set).sort();
  }, [expenses]);

  const allActivityDates = useMemo(
    () => [
      ...expenses.map((e) => e.date),
      ...drawings.map((d) => d.date),
      ...(analytics?.monthly || []).map((m) => `${m.monthKey}-01`),
    ],
    [expenses, drawings, analytics]
  );
  const monthOptions = useMonthOptions(allActivityDates);

  const filteredMonthly = useMemo(() => {
    const rows = analytics?.monthly || [];
    const bounds = getEffectiveDateBounds(dateFilter);
    return rows.filter((m) => {
      if (bounds.startDate && m.monthKey < bounds.startDate.slice(0, 7)) return false;
      if (bounds.endDate && m.monthKey > bounds.endDate.slice(0, 7)) return false;
      return true;
    });
  }, [analytics, dateFilter]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (!matchesDatePeriod(e.date, dateFilter)) return false;
      if (expenseCategoryFilter !== 'ALL' && e.category.trim() !== expenseCategoryFilter) return false;
      return true;
    });
  }, [expenses, expenseCategoryFilter, dateFilter]);

  const filteredDrawings = useMemo(() => {
    return drawings.filter((d) => {
      if (!matchesDatePeriod(d.date, dateFilter)) return false;
      if (reasonFilter !== 'ALL' && d.reason.trim() !== reasonFilter) return false;
      const personName = d.partner?.name || d.takenFor?.trim() || 'Self / Unspecified';
      if (personFilter !== 'ALL' && personName !== personFilter) return false;
      return true;
    });
  }, [drawings, reasonFilter, personFilter, dateFilter]);

  const monthlyPagination = usePagination(filteredMonthly, 10, [dateFilter]);
  const expensesPagination = usePagination(filteredExpenses, 10, [expenseCategoryFilter, dateFilter]);
  const drawingsPagination = usePagination(filteredDrawings, 10, [
    reasonFilter,
    personFilter,
    dateFilter,
  ]);

  return (
    <div className="space-y-5">
      {/* Page Title & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Expenses, Drawings &amp; Profit Summary
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track Net Business Profit, Operating Expenses, Partner/Owner Withdrawals &amp; Monthly Surplus in one view
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openModal('DRAWING_REFUND')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#F4F9F1] border border-[#C9E2BA] hover:bg-[#E5F1DE] rounded-lg text-[#43682F]"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#689D4B]" /> Refund Withdrawal
          </button>
          <button
            type="button"
            onClick={() => openModal('OWNER_DRAWING')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 hover:border-[#689D4B] rounded-lg text-slate-700"
          >
            <UserCheck className="w-3.5 h-3.5 text-[#689D4B]" /> + Owner / Partner Drawing
          </button>
          <button
            type="button"
            onClick={() => openModal('NEW_EXPENSE')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> Record Expense
          </button>
        </div>
      </div>

      {/* Top 4 Summary Cards: Profit, Expense, Withdrawal, Retained Surplus */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Net Profit"
          value={formatINR(netProfit)}
          subtext={`Sales ${formatINR(analytics?.totals.totalSales ?? 0)} − COGS ${formatINR(analytics?.totals.cogs ?? 0)}`}
          tone={netProfit >= 0 ? 'brand' : 'rose'}
          icon={<TrendingUp className="w-4 h-4 text-[#689D4B]" />}
        />
        <KpiCard
          label="Total Operating Expenses"
          value={formatINR(totalExpenses)}
          subtext={`${expenses.length} expense voucher(s)`}
          tone="amber"
          icon={<ReceiptText className="w-4 h-4 text-amber-600" />}
        />
        <KpiCard
          label="Total Owner Withdrawals"
          value={formatINR(totalDrawings)}
          subtext={`${drawings.length} partner/owner drawing(s)`}
          tone="blue"
          icon={<UserCheck className="w-4 h-4 text-sky-600" />}
        />
        <KpiCard
          label="Retained Surplus (Profit − Drawings)"
          value={formatINR(retainedSurplus)}
          subtext={retainedSurplus >= 0 ? 'Profit remaining in business' : 'Withdrawals exceed Net Profit'}
          tone={retainedSurplus >= 0 ? 'default' : 'rose'}
          icon={<Wallet className="w-4 h-4" />}
        />
      </div>

      {/* Partner / Person Accounts Summary Strip */}
      {partners.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Partner / Person Withdrawal Accounts
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {partners.map((p) => (
              <div
                key={p.id}
                className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{p.name}</div>
                  <div className="text-xs text-slate-500">
                    {p.role} • {p.drawingsCount} withdrawal(s)
                  </div>
                  <div className="text-sm font-bold text-[#43682F] tabular-nums mt-1">
                    {formatINR(p.totalWithdrawn)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openModal('OWNER_DRAWING', { partnerId: p.id })}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA] rounded-lg hover:bg-[#E5F1DE] shrink-0"
                >
                  + Withdraw
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unified Tab Bar + Search / Filters */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
          <button
            type="button"
            onClick={() => setTab('PROFIT')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              tab === 'PROFIT'
                ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Monthly Profit vs. Withdrawals
          </button>
          <button
            type="button"
            onClick={() => setTab('EXPENSES')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              tab === 'EXPENSES'
                ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Operating Expenses ({expenses.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('DRAWINGS')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              tab === 'DRAWINGS'
                ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Owner Drawings ({drawings.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DatePeriodFilter
            value={dateFilter}
            onChange={setDateFilter}
            monthOptions={monthOptions}
          />
          {tab === 'EXPENSES' && (
            <Dropdown
              className="w-56"
              value={expenseCategoryFilter}
              onChange={setExpenseCategoryFilter}
              options={[
                { value: 'ALL', label: 'All Expense Categories' },
                ...expenseCategories.map((c) => ({ value: c, label: c })),
              ]}
            />
          )}

          {tab === 'DRAWINGS' && (
            <div className="flex items-center gap-2 flex-nowrap">
              <Dropdown
                className="w-52"
                value={personFilter}
                onChange={setPersonFilter}
                options={[
                  { value: 'ALL', label: 'All Partners / Persons' },
                  ...(analytics?.byPerson.map((p) => ({ value: p.person, label: p.person })) || []),
                ]}
              />
              <Dropdown
                className="w-48"
                value={reasonFilter}
                onChange={setReasonFilter}
                options={[
                  { value: 'ALL', label: 'All Reasons' },
                  ...(analytics?.byReason.map((r) => ({ value: r.reason, label: r.reason })) || []),
                ]}
              />
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: Monthly Profit vs Withdrawals Overview */}
      {tab === 'PROFIT' && (
        <div className="space-y-4">
          {/* Chart */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
            <h2 className="text-sm font-semibold text-slate-900 mb-0.5">
              Monthly Net Profit vs. Owner Withdrawals &amp; Retained Surplus
            </h2>
            <p className="text-xs text-slate-500 mb-3">
              Compare how much profit the business earned each month against what was withdrawn
            </p>
            <div className="h-72 w-full">
              {filteredMonthly.length > 0 ? (
                <AnalyticsChart data={filteredMonthly} />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Record sales, expenses, or owner drawings to view the monthly comparison chart.
                </div>
              )}
            </div>
          </div>

          {/* Monthly Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
              <h2 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
                Monthly Profit, Expenses &amp; Withdrawal Breakdown
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">Month</th>
                    <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Total Sales</th>
                    <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">COGS</th>
                    <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                      Operating Exp.
                    </th>
                    <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                      Net Monthly Profit
                    </th>
                    <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                      Owner Withdrawals
                    </th>
                    <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">
                      Retained Surplus
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!filteredMonthly.length ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400">
                        No monthly transactions recorded for this period.
                      </td>
                    </tr>
                  ) : (
                    monthlyPagination.paginatedItems.map((m) => (
                      <tr key={m.monthKey} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                          {m.monthLabel}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatINR(m.totalSales)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600 whitespace-nowrap">
                          {formatINR(m.cogs)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-amber-700 whitespace-nowrap">
                          {formatINR(m.operatingExpenses)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-[#43682F] whitespace-nowrap">
                          {formatINR(m.netProfit)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-sky-700 whitespace-nowrap">
                          {formatINR(m.ownerWithdrawals)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right tabular-nums font-bold whitespace-nowrap ${
                            m.retainedSurplus >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatINR(m.retainedSurplus)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={monthlyPagination.page}
              totalPages={monthlyPagination.totalPages}
              totalItems={monthlyPagination.totalItems}
              startItem={monthlyPagination.startItem}
              endItem={monthlyPagination.endItem}
              onPageChange={monthlyPagination.setPage}
              itemLabel="months"
            />
          </div>

          {/* Withdrawals Breakdown By Reason */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
            <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide mb-3">
              Withdrawals by Reason
            </h3>
            {!analytics?.byReason.length ? (
              <div className="text-xs text-slate-400 py-2">No withdrawals recorded yet.</div>
            ) : (
              <div className="space-y-2 text-xs">
                {analytics.byReason.map((r) => (
                  <div key={r.reason} className="flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
                    <span className="text-slate-700 font-medium">
                      {r.reason} <span className="text-slate-400">({r.count})</span>
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatINR(r.totalAmount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Operating Expenses Table */}
      {tab === 'EXPENSES' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">Voucher #</th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Date</th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Category</th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Paid From</th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Notes</th>
                  <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400">
                      Loading expenses...
                    </td>
                  </tr>
                ) : filteredExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400">
                      No operating expenses recorded.
                    </td>
                  </tr>
                ) : (
                  expensesPagination.paginatedItems.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {e.expenseNumber}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        {formatDate(e.date)}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-800 whitespace-nowrap">
                        {e.category}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        {e.account.name}
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 min-w-[180px]">{e.notes || '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-rose-700 whitespace-nowrap">
                        {formatINR(e.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={expensesPagination.page}
            totalPages={expensesPagination.totalPages}
            totalItems={expensesPagination.totalItems}
            startItem={expensesPagination.startItem}
            endItem={expensesPagination.endItem}
            onPageChange={expensesPagination.setPage}
            itemLabel="expenses"
          />
        </div>
      )}

      {/* TAB 3: Owner / Partner Drawings Table */}
      {tab === 'DRAWINGS' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">Voucher #</th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Date</th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Partner / Person
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Reason / Purpose
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Paid From</th>
                  <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                    Withdrawn (₹)
                  </th>
                  <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      Loading drawings...
                    </td>
                  </tr>
                ) : filteredDrawings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      No owner drawings recorded.
                    </td>
                  </tr>
                ) : (
                  drawingsPagination.paginatedItems.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {d.drawingNumber}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        {formatDate(d.date)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">
                        {d.partner?.name || d.takenFor ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 text-xs font-semibold">
                            {d.partner?.name || d.takenFor}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-800 min-w-[180px]">
                        <div>{d.reason}</div>
                        {d.notes && (
                          <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                            {d.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        {d.account.name}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatINR(d.amount)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {d.amount > 0.005 ? (
                          <button
                            type="button"
                            onClick={() =>
                              openModal('DRAWING_REFUND', {
                                drawingId: d.id,
                                partnerId: d.partnerId || undefined,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA] rounded-md hover:bg-[#E5F1DE]"
                          >
                            <RotateCcw className="w-3 h-3" /> Refund
                          </button>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            REFUNDED
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={drawingsPagination.page}
            totalPages={drawingsPagination.totalPages}
            totalItems={drawingsPagination.totalItems}
            startItem={drawingsPagination.startItem}
            endItem={drawingsPagination.endItem}
            onPageChange={drawingsPagination.setPage}
            itemLabel="drawings"
          />
        </div>
      )}
    </div>
  );
}
