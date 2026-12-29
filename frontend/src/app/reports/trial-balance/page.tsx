'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Printer } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard } from '@/components/ui/StatusBadge';

interface TrialBalanceRow {
  id: number;
  code: string;
  name: string;
  type: string;
  normalBalance: string;
  debitBalance: number;
  creditBalance: number;
}

interface TrialBalanceData {
  rows: TrialBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  difference: number;
  isBalanced: boolean;
}

export default function TrialBalancePage() {
  const { refreshTick, showToast } = useApp();
  const [data, setData] = useState<TrialBalanceData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiGet<TrialBalanceData>('/api/reports/trial-balance')
      .then(setData)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load Trial Balance', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, showToast]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Trial Balance</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live summary of all General Ledger accounts proving zero mathematical discrepancy
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg no-print"
        >
          <Printer className="w-3.5 h-3.5" /> Print Trial Balance
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Total Debit Balances"
          value={formatINR(data?.totalDebit ?? 0)}
          tone="brand"
        />
        <KpiCard
          label="Total Credit Balances"
          value={formatINR(data?.totalCredit ?? 0)}
          tone="brand"
        />
        <KpiCard
          label="Reconciliation Status"
          value={data?.isBalanced ? 'ZERO DISCREPANCY' : `DIFF: ${formatINR(data?.difference ?? 0)}`}
          subtext={data?.isBalanced ? 'Debits === Credits' : 'Mismatch detected'}
          tone={data?.isBalanced ? 'brand' : 'rose'}
          icon={
            data?.isBalanced ? (
              <CheckCircle2 className="w-4 h-4 text-[#689D4B]" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600" />
            )
          }
        />
      </div>

      {/* Trial Balance Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[700px] text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold w-24 whitespace-nowrap">Code</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Ledger Account</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Account Type</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Debit Balance (₹)</th>
                <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">Credit Balance (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-400">
                    Calculating Trial Balance...
                  </td>
                </tr>
              ) : (
                data?.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">{r.code}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">{r.name}</td>
                    <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap">{r.type}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {r.debitBalance > 0 ? formatINR(r.debitBalance) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {r.creditBalance > 0 ? formatINR(r.creditBalance) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {data && (
              <tfoot className="bg-[#F4F9F1] border-t-2 border-[#689D4B] font-bold text-slate-900">
                <tr>
                  <td colSpan={3} className="px-4 py-3 text-right uppercase tracking-wide text-xs whitespace-nowrap">
                    Grand Total
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-sm whitespace-nowrap">
                    {formatINR(data.totalDebit)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-sm whitespace-nowrap">
                    {formatINR(data.totalCredit)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
