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

const SingleLineGrowthChart = dynamic(
  () => import('@/components/charts/SingleLineGrowthChart'),
  {
    ssr: false,
    loading: () => (
      <div className="h-full flex items-center justify-center text-xs text-slate-400">
        Loading growth trend...
      </div>
    ),
  }
);
import { formatCompactINR, formatDate, formatINR, formatKg, round2 } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard } from '@/components/ui/StatusBadge';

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
  dailySeries?: Array<{
    dayKey: string;
    monthKey: string;
    label: string;
    sales: number;
    expenses: number;
    profit: number;
    drawings: number;
  }>;
  gstOverview?: {
    totalSalesGst: number;
    totalPurchaseGst: number;
    filedSalesGst: number;
    filedPurchaseGst: number;
    unfiledSalesGst: number;
    unfiledPurchaseGst: number;
    outputCgst: number;
    outputSgst: number;
    outputIgst: number;
    salesCount: number;
    purchaseCount: number;
    netRaw: number;
    netPayable: number;
    excessCredit: number;
    monthly: Array<{
      monthKey: string;
      salesGst: number;
      purchaseGst: number;
      salesCount: number;
      purchaseCount: number;
      netPayable: number;
      excessCredit: number;
    }>;
  };
  needsOpeningCashSetup: boolean;
}

type PerformanceTab = 'GROWTH_LINE' | 'BAR_COMPARISON' | 'GST_ITC';
type PeriodMode = 'LAST_6_MONTHS' | 'CURRENT_MONTH' | 'MONTH_RANGE' | 'YEAR_RANGE';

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
  const currentMonthKey = getCurrentMonthKey();
  const currentYear = new Date().getFullYear();

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [perfTab, setPerfTab] = useState<PerformanceTab>('GROWTH_LINE');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('LAST_6_MONTHS');
  const [selectedChartMonth, setSelectedChartMonth] = useState<string>(() => currentMonthKey);
  const [fromMonth, setFromMonth] = useState<string>(() => shiftMonthKey(currentMonthKey, -1));
  const [toMonth, setToMonth] = useState<string>(() => currentMonthKey);
  const [fromYear, setFromYear] = useState<number>(() => currentYear - 1);
  const [toYear, setToYear] = useState<number>(() => currentYear);

  useEffect(() => {
    apiGet<DashboardData>('/api/dashboard')
      .then(setData)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load dashboard data', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, showToast]);

  const maxChartMonthKey = useMemo(() => {
    const keys = (data?.chartSeries || []).map((p) => p.monthKey);
    return keys.reduce((max, k) => (k > max ? k : max), currentMonthKey);
  }, [data?.chartSeries, currentMonthKey]);

  const yearOptions = useMemo(() => {
    const yrs = new Set<number>([currentYear - 2, currentYear - 1, currentYear]);
    for (const p of data?.chartSeries || []) {
      const y = Number(p.monthKey.split('-')[0]);
      if (y) yrs.add(y);
    }
    return Array.from(yrs).sort((a, b) => a - b);
  }, [data?.chartSeries, currentYear]);

  const canGoNextMonth = selectedChartMonth < maxChartMonthKey;

  const { periodLabel, periodMonthKeys, periodChartPoints, growthLinePoints } = useMemo(() => {
    const byMonthKey = new Map((data?.chartSeries || []).map((p) => [p.monthKey, p]));

    const buildMonthPoint = (mk: string) => {
      const found = byMonthKey.get(mk);
      const [y, m] = mk.split('-').map(Number);
      const fullLabel = new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
      });
      return {
        ...(found || {
          monthKey: mk,
          label: formatMonthKeyShort(mk),
          sales: 0,
          expenses: 0,
          profit: 0,
          drawings: 0,
        }),
        fullLabel,
      };
    };

    if (periodMode === 'CURRENT_MONTH') {
      const pt = buildMonthPoint(selectedChartMonth);
      const dailyForMonth = (data?.dailySeries || [])
        .filter((d) => d.monthKey === selectedChartMonth)
        .map((d) => ({
          monthKey: d.dayKey,
          label: d.label,
          fullLabel: d.label,
          sales: d.sales,
          expenses: d.expenses,
          profit: d.profit,
          drawings: d.drawings,
        }));
      return {
        periodLabel: formatMonthKeyFull(selectedChartMonth),
        periodMonthKeys: [selectedChartMonth],
        periodChartPoints: [pt],
        growthLinePoints: dailyForMonth.length >= 2 ? dailyForMonth : [pt],
      };
    }

    if (periodMode === 'MONTH_RANGE') {
      const startMk = fromMonth <= toMonth ? fromMonth : toMonth;
      const endMk = fromMonth <= toMonth ? toMonth : fromMonth;
      const pts: Array<DashboardData['chartSeries'][number] & { fullLabel: string }> = [];
      const keys: string[] = [];
      let cursor = startMk;
      let guard = 0;
      while (cursor <= endMk && guard < 48) {
        keys.push(cursor);
        pts.push(buildMonthPoint(cursor));
        cursor = shiftMonthKey(cursor, 1);
        guard += 1;
      }
      const lbl =
        startMk === endMk
          ? formatMonthKeyFull(startMk)
          : `${formatMonthKeyShort(startMk)} – ${formatMonthKeyShort(endMk)}`;
      return {
        periodLabel: lbl,
        periodMonthKeys: keys,
        periodChartPoints: pts,
        growthLinePoints: pts,
      };
    }

    if (periodMode === 'YEAR_RANGE') {
      const yStart = Math.min(fromYear, toYear);
      const yEnd = Math.max(fromYear, toYear);
      const keys: string[] = [];
      for (let y = yStart; y <= yEnd; y++) {
        for (let m = 1; m <= 12; m++) {
          keys.push(`${y}-${String(m).padStart(2, '0')}`);
        }
      }
      if (yStart === yEnd) {
        const pts = keys.map(buildMonthPoint);
        return {
          periodLabel: `Year ${yStart}`,
          periodMonthKeys: keys,
          periodChartPoints: pts,
          growthLinePoints: pts,
        };
      }
      const yearPts: Array<DashboardData['chartSeries'][number] & { fullLabel: string }> = [];
      for (let y = yStart; y <= yEnd; y++) {
        let sales = 0;
        let expenses = 0;
        let profit = 0;
        let drawings = 0;
        for (let m = 1; m <= 12; m++) {
          const found = byMonthKey.get(`${y}-${String(m).padStart(2, '0')}`);
          if (found) {
            sales = round2(sales + found.sales);
            expenses = round2(expenses + found.expenses);
            profit = round2(profit + found.profit);
            drawings = round2(drawings + found.drawings);
          }
        }
        yearPts.push({
          monthKey: String(y),
          label: String(y),
          fullLabel: String(y),
          sales,
          expenses,
          profit,
          drawings,
        });
      }
      return {
        periodLabel: `${yStart} – ${yEnd}`,
        periodMonthKeys: keys,
        periodChartPoints: yearPts,
        growthLinePoints: yearPts,
      };
    }

    // Default: LAST_6_MONTHS ending at selectedChartMonth
    const pts: Array<DashboardData['chartSeries'][number] & { fullLabel: string }> = [];
    const keys: string[] = [];
    for (let offset = -5; offset <= 0; offset++) {
      const mk = shiftMonthKey(selectedChartMonth, offset);
      keys.push(mk);
      pts.push(buildMonthPoint(mk));
    }
    return {
      periodLabel: `Last 6 Months (${formatMonthKeyShort(keys[0])} – ${formatMonthKeyShort(keys[keys.length - 1])})`,
      periodMonthKeys: keys,
      periodChartPoints: pts,
      growthLinePoints: pts,
    };
  }, [
    data?.chartSeries,
    data?.dailySeries,
    periodMode,
    selectedChartMonth,
    fromMonth,
    toMonth,
    fromYear,
    toYear,
  ]);

  const periodTotals = useMemo(() => {
    return periodChartPoints.reduce(
      (acc, pt) => ({
        sales: round2(acc.sales + pt.sales),
        expenses: round2(acc.expenses + pt.expenses),
        profit: round2(acc.profit + pt.profit),
        drawings: round2(acc.drawings + pt.drawings),
      }),
      { sales: 0, expenses: 0, profit: 0, drawings: 0 }
    );
  }, [periodChartPoints]);

  const periodGst = useMemo(() => {
    const keySet = new Set(periodMonthKeys);
    const matching = (data?.gstOverview?.monthly || []).filter((m) => keySet.has(m.monthKey));
    const salesGst = round2(matching.reduce((s, m) => s + m.salesGst, 0));
    const purchaseGst = round2(matching.reduce((s, m) => s + m.purchaseGst, 0));
    const salesCount = matching.reduce((s, m) => s + m.salesCount, 0);
    const purchaseCount = matching.reduce((s, m) => s + m.purchaseCount, 0);
    const diff = round2(salesGst - purchaseGst);
    return {
      salesGst,
      purchaseGst,
      salesCount,
      purchaseCount,
      netPayable: round2(Math.max(0, diff)),
      excessCredit: round2(Math.max(0, -diff)),
    };
  }, [data?.gstOverview?.monthly, periodMonthKeys]);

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

      {/* Full-Width Company Growth & Financial Performance Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-4">
        {/* Card Header + Period Mode & Duration Controls */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Company Growth &amp; Financial Performance
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{periodLabel}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Period Preset Switcher */}
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 border border-slate-200/80">
              <button
                type="button"
                onClick={() => {
                  setPeriodMode('LAST_6_MONTHS');
                  setSelectedChartMonth(currentMonthKey);
                }}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  periodMode === 'LAST_6_MONTHS'
                    ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Last 6 Months
              </button>
              <button
                type="button"
                onClick={() => {
                  setPeriodMode('CURRENT_MONTH');
                  setSelectedChartMonth(currentMonthKey);
                }}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  periodMode === 'CURRENT_MONTH'
                    ? 'bg-white text-[#43682F] font-semibold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Current Month
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('MONTH_RANGE')}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  periodMode === 'MONTH_RANGE'
                    ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Month to Month
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('YEAR_RANGE')}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  periodMode === 'YEAR_RANGE'
                    ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Year to Year
              </button>
            </div>

            {/* Active Period / Duration Inputs */}
            {(periodMode === 'LAST_6_MONTHS' || periodMode === 'CURRENT_MONTH') && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1 py-0.5 shadow-2xs shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedChartMonth((m) => shiftMonthKey(m, -1))}
                  title="Previous Month"
                  aria-label="Previous Month"
                  className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums min-w-[105px] text-center">
                  {formatMonthKeyFull(selectedChartMonth)}
                </span>
                <button
                  type="button"
                  disabled={!canGoNextMonth}
                  onClick={() => setSelectedChartMonth((m) => shiftMonthKey(m, 1))}
                  title="Next Month"
                  aria-label="Next Month"
                  className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors disabled:opacity-35 disabled:pointer-events-none"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {periodMode === 'MONTH_RANGE' && (
              <div className="inline-flex flex-wrap items-center gap-1.5 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1 shadow-2xs">
                <span className="text-slate-500 font-medium">From</span>
                <input
                  type="month"
                  value={fromMonth}
                  max={maxChartMonthKey}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    setFromMonth(val);
                    if (val > toMonth) setToMonth(val);
                  }}
                  className="text-xs font-semibold text-slate-900 bg-transparent border border-slate-200 rounded px-1.5 py-0.5 focus:outline-none focus:border-[#689D4B]"
                />
                <span className="text-slate-500 font-medium">to</span>
                <input
                  type="month"
                  value={toMonth}
                  max={maxChartMonthKey}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    setToMonth(val);
                    if (val < fromMonth) setFromMonth(val);
                  }}
                  className="text-xs font-semibold text-slate-900 bg-transparent border border-slate-200 rounded px-1.5 py-0.5 focus:outline-none focus:border-[#689D4B]"
                />
              </div>
            )}

            {periodMode === 'YEAR_RANGE' && (
              <div className="inline-flex items-center gap-1.5 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1 shadow-2xs">
                <span className="text-slate-500 font-medium">From</span>
                <select
                  value={fromYear}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    setFromYear(y);
                    if (y > toYear) setToYear(y);
                  }}
                  className="text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded px-2 py-0.5 focus:outline-none focus:border-[#689D4B]"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <span className="text-slate-500 font-medium">to</span>
                <select
                  value={toYear}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    setToYear(y);
                    if (y < fromYear) setFromYear(y);
                  }}
                  className="text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded px-2 py-0.5 focus:outline-none focus:border-[#689D4B]"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Chart Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 w-fit border border-slate-200/70">
            <button
              type="button"
              onClick={() => setPerfTab('GROWTH_LINE')}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                perfTab === 'GROWTH_LINE'
                  ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              Single-Line Growth Trend
            </button>
            <button
              type="button"
              onClick={() => setPerfTab('BAR_COMPARISON')}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                perfTab === 'BAR_COMPARISON'
                  ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              Sales vs Expenses vs Profit
            </button>
            <button
              type="button"
              onClick={() => setPerfTab('GST_ITC')}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                perfTab === 'GST_ITC'
                  ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              GST Estimate &amp; ITC Summary
            </button>
          </div>

          <Link
            href="/expenses"
            className="text-xs font-semibold text-[#689D4B] hover:text-[#43682F]"
          >
            Profit, Expenses &amp; Withdrawals →
          </Link>
        </div>

        {/* Main Tab Content */}
        {perfTab === 'GROWTH_LINE' && (
          <div className="space-y-2">
            <div className="h-72 w-full">
              <SingleLineGrowthChart data={growthLinePoints} />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-xs pt-1">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#43682F] tabular-nums">
                <span className="w-3 h-0.5 bg-[#4F8137] inline-block" />
                Sales Revenue ({formatCompactINR(periodTotals.sales)})
              </span>
              <span
                className={`inline-flex items-center gap-1.5 font-medium tabular-nums ${
                  periodTotals.profit >= 0 ? 'text-slate-800' : 'text-rose-700'
                }`}
              >
                <span className="w-3 h-0.5 bg-slate-800 inline-block" />
                Net Profit ({formatCompactINR(periodTotals.profit)})
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 tabular-nums">
                <span className="w-3 h-0.5 bg-amber-500 inline-block" />
                Operating Exp. {formatINR(periodTotals.expenses)}
              </span>
            </div>
          </div>
        )}

        {perfTab === 'BAR_COMPARISON' && (
          <div className="space-y-2">
            <div className="h-72 w-full">
              <DashboardChart data={periodChartPoints} />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-xs text-slate-600 pt-1 tabular-nums">
              <span>
                Sales: <strong className="text-[#43682F]">{formatINR(periodTotals.sales)}</strong>
              </span>
              <span>•</span>
              <span>
                Net Profit:{' '}
                <strong className={periodTotals.profit >= 0 ? 'text-slate-900' : 'text-rose-700'}>
                  {formatINR(periodTotals.profit)}
                </strong>
              </span>
              <span>•</span>
              <span>
                Expenses: <strong className="text-amber-700">{formatINR(periodTotals.expenses)}</strong>
              </span>
            </div>
          </div>
        )}

        {perfTab === 'GST_ITC' && (
          <div className="space-y-3 py-1">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Sales Output GST (All-Time)
                </div>
                <div className="text-base font-bold text-slate-900 tabular-nums mt-1">
                  {formatINR(data?.gstOverview?.totalSalesGst ?? 0)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  CGST {formatINR(data?.gstOverview?.outputCgst ?? 0)} • SGST{' '}
                  {formatINR(data?.gstOverview?.outputSgst ?? 0)}
                  {(data?.gstOverview?.outputIgst ?? 0) > 0
                    ? ` • IGST ${formatINR(data?.gstOverview?.outputIgst ?? 0)}`
                    : ''}
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Purchase Input GST / ITC (All-Time)
                </div>
                <div className="text-base font-bold text-slate-900 tabular-nums mt-1">
                  {formatINR(data?.gstOverview?.totalPurchaseGst ?? 0)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Filed: {formatINR(data?.gstOverview?.filedPurchaseGst ?? 0)} • Unfiled:{' '}
                  {formatINR(data?.gstOverview?.unfiledPurchaseGst ?? 0)}
                </div>
              </div>

              <div
                className={`p-3.5 rounded-lg border ${
                  (data?.gstOverview?.excessCredit ?? 0) > 0
                    ? 'border-emerald-200 bg-emerald-50/70'
                    : (data?.gstOverview?.netPayable ?? 0) > 0
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  {(data?.gstOverview?.excessCredit ?? 0) > 0
                    ? 'Excess Input Tax Credit'
                    : 'Net GST Payable'}
                </div>
                <div
                  className={`text-base font-bold tabular-nums mt-1 ${
                    (data?.gstOverview?.excessCredit ?? 0) > 0
                      ? 'text-emerald-700'
                      : (data?.gstOverview?.netPayable ?? 0) > 0
                        ? 'text-amber-800'
                        : 'text-slate-900'
                  }`}
                >
                  {(data?.gstOverview?.excessCredit ?? 0) > 0
                    ? formatINR(data?.gstOverview?.excessCredit ?? 0)
                    : formatINR(data?.gstOverview?.netPayable ?? 0)}
                </div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  {(data?.gstOverview?.excessCredit ?? 0) > 0
                    ? 'No Cash Tax Payable (Carry Forward)'
                    : 'Output GST minus Input ITC'}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-700 tabular-nums">
                <span className="font-semibold text-slate-900">{periodLabel}:</span> Output GST{' '}
                {formatINR(periodGst.salesGst)} ({periodGst.salesCount} bill
                {periodGst.salesCount === 1 ? '' : 's'}) • Input ITC{' '}
                {formatINR(periodGst.purchaseGst)} ({periodGst.purchaseCount} bill
                {periodGst.purchaseCount === 1 ? '' : 's'}) •{' '}
                {periodGst.excessCredit > 0 ? (
                  <span className="font-semibold text-emerald-700">
                    Credit Left {formatINR(periodGst.excessCredit)}
                  </span>
                ) : (
                  <span className="font-semibold text-slate-900">
                    Net Payable {formatINR(periodGst.netPayable)}
                  </span>
                )}
              </div>
              <Link href="/sales" className="font-semibold text-[#689D4B] hover:underline">
                Manage GST Filing →
              </Link>
            </div>
          </div>
        )}

        {/* Bottom GST Overview Bar */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-xs space-y-1">
          <div className="font-bold text-slate-900">
            GST Overview (Filed + Unfiled • {periodLabel})
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 tabular-nums">
            <span>
              Total Sales GST:{' '}
              <strong className="text-slate-900">{formatINR(periodGst.salesGst)}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              Total Purchase GST:{' '}
              <strong className="text-slate-900">{formatINR(periodGst.purchaseGst)}</strong>
            </span>
            <span className="text-slate-300">|</span>
            {periodGst.excessCredit > 0 ? (
              <span>
                Excess Input Tax Credit:{' '}
                <strong className="text-emerald-700">{formatINR(periodGst.excessCredit)}</strong>{' '}
                <span className="text-slate-600">(No Cash Tax Payable)</span>
              </span>
            ) : (
              <span>
                Net GST Payable:{' '}
                <strong className={periodGst.netPayable > 0 ? 'text-amber-800' : 'text-slate-900'}>
                  {formatINR(periodGst.netPayable)}
                </strong>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Pending Receivables, Pending Payables & Stock Watchlist */}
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

        {/* Stock Watchlist (Replaced Recent Double-Entry Logs) */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
              <Boxes className="w-3.5 h-3.5 text-[#689D4B]" />
              Stock Watchlist
            </h3>
            <Link href="/inventory" className="text-xs font-semibold text-[#689D4B] hover:underline">
              View All
            </Link>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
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
                  <div
                    key={p.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500">{p.category}</div>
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
                        {p.stockQty <= 0
                          ? 'Out of stock'
                          : isLow
                            ? `Low (Min: ${p.minStockAlert} KG)`
                            : 'In stock'}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">
                No spice items in inventory yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
