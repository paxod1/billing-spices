'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  Wallet,
  Boxes,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingUp,
  Plus,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { apiGet } from '@/lib/api';

const DashboardChart = dynamic(() => import('@/components/charts/DashboardChart'), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center text-xs text-slate-400">
      Loading chart...
    </div>
  ),
});

const CompanyTrendLineChart = dynamic(
  () => import('@/components/charts/CompanyTrendLineChart'),
  {
    ssr: false,
    loading: () => (
      <div className="h-full flex items-center justify-center text-xs text-slate-400">
        Loading trend line...
      </div>
    ),
  }
);
import { formatDate, formatINR, formatKg } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard, StatusBadge } from '@/components/ui/StatusBadge';

interface DashboardData {
  kpis: {
    cashInHand: number;
    bankBalance: number;
    totalCash: number;
    inventoryValue: number;
    totalStockKg: number;
    accountsReceivable: number;
    accountsPayable: number;
    monthlySales: number;
    monthlyNetProfit: number;
    monthlyDrawings: number;
    totalProducts: number;
  };
  lowStockProducts: Array<{
    id: number;
    name: string;
    category: string;
    stockQty: number;
    minStockAlert: number;
    avgCost: number;
  }>;
  stockWatchlist?: Array<{
    id: number;
    name: string;
    category: string;
    stockQty: number;
    minStockAlert: number;
    avgCost: number;
  }>;
  pendingReceivables: Array<{
    id: number;
    invoiceNumber: string;
    invoiceDate: string;
    balanceDue: number;
    status: string;
    customer: { id: number; name: string };
  }>;
  pendingPayables: Array<{
    id: number;
    invoiceNumber: string;
    invoiceDate: string;
    balanceDue: number;
    status: string;
    supplier: { id: number; name: string };
  }>;
  recentJournals: Array<{
    id: number;
    voucherNumber: string;
    date: string;
    referenceType: string;
    description: string;
    totalDebit: number;
  }>;
  chartSeries: Array<{
    monthKey: string;
    label: string;
    sales: number;
    expenses: number;
    profit: number;
    drawings: number;
  }>;
  needsOpeningCashSetup: boolean;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthKeyShort(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, 1);
  return dt.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

function formatMonthKeyFull(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, 1);
  return dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export default function DashboardPage() {
  const { refreshTick, openModal, company, brand, showToast } = useApp();
  const brandName = company?.companyName || brand.companyName;
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedChartMonth, setSelectedChartMonth] = useState<string>(() => getCurrentMonthKey());

  useEffect(() => {
    apiGet<DashboardData>('/api/dashboard')
      .then(setData)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load dashboard data', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, showToast]);

  const currentMonthKey = getCurrentMonthKey();

  const maxChartMonthKey = useMemo(() => {
    const keys = (data?.chartSeries || []).map((p) => p.monthKey);
    return keys.reduce((max, k) => (k > max ? k : max), currentMonthKey);
  }, [data?.chartSeries, currentMonthKey]);

  const activeChartPoint = useMemo(() => {
    const match = (data?.chartSeries || []).find((p) => p.monthKey === selectedChartMonth);
    if (match) return match;
    return {
      monthKey: selectedChartMonth,
      label: formatMonthKeyShort(selectedChartMonth),
      sales: 0,
      expenses: 0,
      profit: 0,
      drawings: 0,
    };
  }, [data?.chartSeries, selectedChartMonth]);

  const canGoNextMonth = selectedChartMonth < maxChartMonthKey;

  const trendSeries = useMemo(() => {
    const raw = data?.chartSeries || [];
    const byKey = new Map(raw.map((p) => [p.monthKey, p]));
    const windowStart = shiftMonthKey(maxChartMonthKey, -5);
    const earliestData = raw.reduce(
      (min, p) => (p.monthKey < min ? p.monthKey : min),
      windowStart
    );
    const startKey = earliestData < windowStart ? earliestData : windowStart;

    const points: DashboardData['chartSeries'] = [];
    let cursor = startKey;
    let safety = 0;
    while (cursor <= maxChartMonthKey && safety < 60) {
      const existing = byKey.get(cursor);
      points.push(
        existing || {
          monthKey: cursor,
          label: formatMonthKeyShort(cursor),
          sales: 0,
          expenses: 0,
          profit: 0,
          drawings: 0,
        }
      );
      cursor = shiftMonthKey(cursor, 1);
      safety += 1;
    }
    return points;
  }, [data?.chartSeries, maxChartMonthKey]);

  if (loading && !data) {
    return (
      <div className="p-8 text-center text-xs text-slate-500">Loading {brandName} workspace...</div>
    );
  }

  const kpis = data?.kpis;

  return (
    <div className="space-y-5">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{brandName} — Operations &amp; Financial Overview</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time Double-Entry ERP • {company?.address || brand.address}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openModal('CASH_ADJUST', { cashMode: 'OPENING_CASH' })}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 hover:border-[#689D4B] rounded-lg text-slate-700"
          >
            <Wallet className="w-3.5 h-3.5 text-[#689D4B]" />
            Add / Opening Cash
          </button>
          <button
            type="button"
            onClick={() => openModal('NEW_SALE')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            New Sales Invoice
          </button>
        </div>
      </div>

      {/* First-Time Cash Setup Banner */}
      {data?.needsOpeningCashSetup && (
        <div className="p-4 rounded-xl bg-[#F4F9F1] border border-[#C9E2BA] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#375328]">Set Up Opening Cash Balance</h2>
            <p className="text-xs text-[#43682F] mt-0.5">
              Initialize your Cash in Hand and Bank/UPI balance before recording purchases or expenses.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openModal('CASH_ADJUST', { cashMode: 'OPENING_CASH' })}
            className="px-4 py-2 text-xs font-semibold bg-[#689D4B] text-white rounded-lg hover:bg-[#55843B]"
          >
            Set Opening Cash
          </button>
        </div>
      )}

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3.5">
        <KpiCard
          label="Liquid Cash & Bank"
          value={formatINR(kpis?.totalCash ?? 0)}
          subtext={`Cash: ${formatINR(kpis?.cashInHand ?? 0)}`}
          tone="brand"
          icon={<Wallet className="w-4 h-4 text-[#689D4B]" />}
        />
        <KpiCard
          label="Inventory Valuation"
          value={formatINR(kpis?.inventoryValue ?? 0)}
          subtext={`${formatKg(kpis?.totalStockKg ?? 0)} across ${kpis?.totalProducts ?? 0} spices`}
          icon={<Boxes className="w-4 h-4" />}
        />
        <KpiCard
          label="Customer Receivables"
          value={formatINR(kpis?.accountsReceivable ?? 0)}
          subtext={`${data?.pendingReceivables.length ?? 0} pending invoice(s)`}
          tone="blue"
          icon={<ArrowDownLeft className="w-4 h-4 text-sky-600" />}
        />
        <KpiCard
          label="Supplier Payables"
          value={formatINR(kpis?.accountsPayable ?? 0)}
          subtext={`${data?.pendingPayables.length ?? 0} pending bill(s)`}
          tone="amber"
          icon={<ArrowUpRight className="w-4 h-4 text-amber-600" />}
        />
        <KpiCard
          label="This Month Net Profit"
          value={formatINR(kpis?.monthlyNetProfit ?? 0)}
          subtext={`Sales: ${formatINR(kpis?.monthlySales ?? 0)}`}
          tone={(kpis?.monthlyNetProfit ?? 0) >= 0 ? 'default' : 'rose'}
          icon={<TrendingUp className="w-4 h-4 text-[#689D4B]" />}
        />
      </div>

      {/* Chart + Low Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedChartMonth((m) => shiftMonthKey(m, -1))}
                  title="Previous Month"
                  aria-label="Previous Month"
                  className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-semibold text-slate-800 whitespace-nowrap tabular-nums min-w-[92px] text-center">
                  {formatMonthKeyFull(selectedChartMonth)}
                </span>
                <button
                  type="button"
                  disabled={!canGoNextMonth}
                  onClick={() => setSelectedChartMonth((m) => shiftMonthKey(m, 1))}
                  title="Next Month"
                  aria-label="Next Month"
                  className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white transition-colors disabled:opacity-35 disabled:pointer-events-none"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Monthly Sales, Expenses &amp; Net Profit
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  {formatMonthKeyFull(selectedChartMonth)}: Sales {formatINR(activeChartPoint.sales)} • Profit{' '}
                  {formatINR(activeChartPoint.profit)} • Expenses {formatINR(activeChartPoint.expenses)}
                </p>
              </div>
            </div>
            <Link
              href="/expenses"
              className="text-xs font-semibold text-[#689D4B] hover:text-[#43682F]"
            >
              Profit, Expenses &amp; Withdrawals →
            </Link>
          </div>
          <div className="h-64 w-full">
            <DashboardChart data={[activeChartPoint]} />
          </div>
        </div>

        {/* Stock Watchlist */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <Boxes className="w-4 h-4 text-[#689D4B]" />
              <h2 className="text-sm font-semibold text-slate-900">Stock Watchlist</h2>
            </div>
            <Link href="/inventory" className="text-xs font-semibold text-[#689D4B]">
              View All
            </Link>
          </div>
          <div className="flex-1 divide-y divide-slate-100">
            {(data?.stockWatchlist && data.stockWatchlist.length > 0
              ? data.stockWatchlist
              : data?.lowStockProducts || []
            ).length > 0 ? (
              (data?.stockWatchlist && data.stockWatchlist.length > 0
                ? data.stockWatchlist
                : data?.lowStockProducts || []
              ).map((p) => {
                const isLow = p.stockQty <= p.minStockAlert;
                return (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{p.name}</div>
                      <div className="text-xs text-slate-500">{p.category}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-bold tabular-nums ${
                          p.stockQty <= 0
                            ? 'text-rose-600'
                            : isLow
                              ? 'text-amber-700'
                              : 'text-[#43682F]'
                        }`}
                      >
                        {formatKg(p.stockQty)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {p.stockQty <= 0 ? 'Out of stock' : isLow ? `Low (Min: ${p.minStockAlert} KG)` : 'In stock'}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                No spice items in inventory yet.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Company Going Trend Line Chart (Sales, Profit, Expenses & Drawings) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Company Growth &amp; Drawings Trend Line
            </h2>
            <p className="text-xs text-slate-500">
              Month-by-month performance line across Sales, Net Profit, Expenses &amp; Owner Drawings (₹)
            </p>
          </div>
          <Link
            href="/expenses"
            className="text-xs font-semibold text-[#689D4B] hover:text-[#43682F]"
          >
            View Expenses &amp; Drawings →
          </Link>
        </div>
        <div className="h-64 w-full">
          <CompanyTrendLineChart data={trendSeries} />
        </div>
      </div>

      {/* Pending Receivables, Pending Payables & Recent Journal Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Pending Receivables */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
              Pending Collections
            </h3>
            <button
              type="button"
              onClick={() => openModal('SALES_PAYMENT')}
              className="text-xs font-semibold text-[#689D4B] hover:underline"
            >
              + Receive
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {data?.pendingReceivables.length ? (
              data.pendingReceivables.map((inv) => (
                <div
                  key={inv.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{inv.customer.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {inv.invoiceNumber} • {formatDate(inv.invoiceDate)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatINR(inv.balanceDue)}
                    </div>
                    <button
                      type="button"
                      onClick={() => openModal('SALES_PAYMENT', { salesInvoiceId: inv.id })}
                      className="text-[11px] font-semibold text-[#689D4B] hover:underline"
                    >
                      Collect →
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">No pending receivables.</div>
            )}
          </div>
        </div>

        {/* Pending Payables */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
              Pending Vendor Bills
            </h3>
            <button
              type="button"
              onClick={() => openModal('PURCHASE_PAYMENT')}
              className="text-xs font-semibold text-[#689D4B] hover:underline"
            >
              + Pay Bill
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {data?.pendingPayables.length ? (
              data.pendingPayables.map((inv) => (
                <div
                  key={inv.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{inv.supplier.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {inv.invoiceNumber} • {formatDate(inv.invoiceDate)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-rose-700 tabular-nums whitespace-nowrap">
                      {formatINR(inv.balanceDue)}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openModal('PURCHASE_PAYMENT', {
                          supplierId: inv.supplier.id,
                          purchaseInvoiceId: inv.id,
                        })
                      }
                      className="text-[11px] font-semibold text-[#689D4B] hover:underline"
                    >
                      Settle →
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">No pending supplier bills.</div>
            )}
          </div>
        </div>

        {/* Recent Journal Vouchers */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
              Recent Double-Entry Logs
            </h3>
            <Link href="/reports/journal" className="text-xs font-semibold text-[#689D4B] hover:underline">
              Full Journal
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {data?.recentJournals.map((j) => (
              <div key={j.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">{j.description}</div>
                  <div className="text-[11px] text-slate-500">
                    {j.voucherNumber} • {formatDate(j.date)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-semibold text-slate-900 tabular-nums">
                    {formatINR(j.totalDebit)}
                  </div>
                  <StatusBadge status={j.referenceType} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
