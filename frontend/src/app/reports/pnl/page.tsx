'use client';

import React, { useEffect, useState } from 'react';
import { Printer, TrendingUp } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard } from '@/components/ui/StatusBadge';

interface PnlData {
  period: { startDate: string | null; endDate: string | null };
  grossSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  operatingExpenses: number;
  expenseBreakdown: Array<{ category: string; amount: number }>;
  netProfit: number;
  netMarginPercent: number;
  ownerDrawingsMemo: number;
  retainedSurplusAfterDrawings: number;
}

export default function ProfitAndLossPage() {
  const { refreshTick, company, brand, showToast } = useApp();
  const brandName = company?.companyName || brand.companyName;
  const [data, setData] = useState<PnlData | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    apiGet<PnlData>(`/api/reports/pnl?${params.toString()}`)
      .then(setData)
      .catch((err) => {
        showToast(
          err instanceof Error ? err.message : 'Failed to load Profit & Loss report',
          'error'
        );
      })
      .finally(() => setLoading(false));
  }, [refreshTick, startDate, endDate, showToast]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Trading &amp; Profit &amp; Loss Statement</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Gross Sales minus COGS = Gross Profit; minus Operating Expenses = Net Business Profit
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg no-print"
        >
          <Printer className="w-3.5 h-3.5" /> Print P&amp;L Statement
        </button>
      </div>

      {/* Date Range Filter */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-700">Period Filter:</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
          />
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 underline"
            >
              Reset All-Time
            </button>
          )}
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Gross Sales (Excl. GST)" value={formatINR(data?.grossSales ?? 0)} />
        <KpiCard
          label="Gross Profit"
          value={formatINR(data?.grossProfit ?? 0)}
          subtext={`Margin: ${data?.grossMarginPercent ?? 0}%`}
        />
        <KpiCard
          label="Operating Expenses"
          value={formatINR(data?.operatingExpenses ?? 0)}
          tone="amber"
        />
        <KpiCard
          label="Net Business Profit"
          value={formatINR(data?.netProfit ?? 0)}
          subtext={`Net Margin: ${data?.netMarginPercent ?? 0}%`}
          tone={(data?.netProfit ?? 0) >= 0 ? 'brand' : 'rose'}
          icon={<TrendingUp className="w-4 h-4 text-[#689D4B]" />}
        />
      </div>

      {/* Statement Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs max-w-4xl">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
            {brandName} — Income Statement
          </span>
          <span className="text-xs text-slate-500">
            {startDate || endDate ? `${startDate || 'Start'} to ${endDate || 'Present'}` : 'All-Time Cumulative'}
          </span>
        </div>

        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading P&amp;L statement...</div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {/* Trading Section */}
            <div className="p-5 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                1. Trading Account
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="font-medium text-slate-800">Sales Revenue (Net of GST)</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {formatINR(data?.grossSales ?? 0)}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-600">Less: Cost of Goods Sold (COGS)</span>
                <span className="tabular-nums text-rose-700">
                  ({formatINR(data?.cogs ?? 0)})
                </span>
              </div>
              <div className="flex justify-between items-center pt-2.5 border-t border-slate-200 font-bold text-sm">
                <span className="text-slate-900">Gross Profit</span>
                <span className="tabular-nums text-[#43682F]">
                  {formatINR(data?.grossProfit ?? 0)}
                </span>
              </div>
            </div>

            {/* Operating Expenses Section */}
            <div className="p-5 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                2. Operating Expenses Breakdown
              </div>
              {data?.expenseBreakdown.length ? (
                data.expenseBreakdown.map((exp) => (
                  <div key={exp.category} className="flex justify-between items-center py-1 pl-3">
                    <span className="text-slate-700">{exp.category}</span>
                    <span className="tabular-nums text-slate-800">{formatINR(exp.amount)}</span>
                  </div>
                ))
              ) : (
                <div className="text-slate-400 pl-3 py-1">No operating expenses in selected period.</div>
              )}
              <div className="flex justify-between items-center pt-2 border-t border-slate-200 font-semibold">
                <span className="text-slate-800">Total Operating Expenses</span>
                <span className="tabular-nums text-amber-700">
                  ({formatINR(data?.operatingExpenses ?? 0)})
                </span>
              </div>
            </div>

            {/* Net Profit Result */}
            <div className="p-5 bg-[#F4F9F1]/70">
              <div className="flex justify-between items-center text-base font-bold">
                <span className="text-slate-900">Net Profit (Before Owner Drawings)</span>
                <span
                  className={`tabular-nums ${
                    (data?.netProfit ?? 0) >= 0 ? 'text-[#43682F]' : 'text-rose-700'
                  }`}
                >
                  {formatINR(data?.netProfit ?? 0)}
                </span>
              </div>
            </div>

            {/* Equity Memo (Owner Drawings) */}
            <div className="p-5 bg-slate-50/70 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Equity Allocation Memo (Not a Business Expense)
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-600">Less: Owner Drawings Withdrawn</span>
                <span className="tabular-nums font-medium text-sky-700">
                  ({formatINR(data?.ownerDrawingsMemo ?? 0)})
                </span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-slate-200 font-bold">
                <span className="text-slate-900">Retained Earnings Surplus</span>
                <span className="tabular-nums text-slate-900">
                  {formatINR(data?.retainedSurplusAfterDrawings ?? 0)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
