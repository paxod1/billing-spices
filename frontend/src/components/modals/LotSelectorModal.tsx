'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Layers, Sparkles, X, Loader2 } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatDate, formatINR, formatKg, round2 } from '@/lib/format';
import { useApp } from '@/context/AppContext';

export interface AvailableLot {
  purchaseItemId: number;
  purchaseInvoiceId: number;
  invoiceNumber: string;
  supplierBillNo?: string | null;
  invoiceDate: string;
  supplierName: string;
  purchasedQtyKg: number;
  remainingQtyKg: number;
  ratePerKg: number;
  remainingValue: number;
}

export interface LotSelectionTarget {
  rowIndex: number;
  productId: number;
  productName: string;
  targetQtyKg: number;
  currentStockKg: number;
  sellingRatePerKg: number;
  initialAllocations?: Array<{ purchaseItemId: number; qtyKg: number }>;
}

interface LotDataResponse {
  product: { id: number; name: string; stockQty: number };
  lots: AvailableLot[];
}

export function LotSelectorModal({
  open,
  targets,
  submitMode,
  excludeSalesInvoiceId,
  onClose,
  onApply,
  onSkipAuto,
}: {
  open: boolean;
  targets: LotSelectionTarget[];
  submitMode: 'APPLY_ONLY' | 'SUBMIT_SALE';
  excludeSalesInvoiceId?: number;
  onClose: () => void;
  onApply: (
    allocationsByRow: Record<
      number,
      {
        allocations: Array<{ purchaseItemId: number; qtyKg: number }>;
        selectedAvgRate: number;
        selectedCost: number;
        sellingRatePerKg?: number;
      }
    >
  ) => void;
  onSkipAuto?: (updatedRatesByRow?: Record<number, number>) => void;
}) {
  const { showToast } = useApp();
  const [lotsByProduct, setLotsByProduct] = useState<Record<number, AvailableLot[]>>({});
  // allocations[rowIndex][purchaseItemId] = string qtyKg
  const [allocMap, setAllocMap] = useState<Record<number, Record<number, string>>>({});
  // editable selling rate per KG keyed by rowIndex
  const [rateMap, setRateMap] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || targets.length === 0) return;
    setLoading(true);
    setError(null);

    const uniqueProductIds = Array.from(new Set(targets.map((t) => t.productId)));
    const excludeQuery = excludeSalesInvoiceId
      ? `?excludeSalesInvoiceId=${excludeSalesInvoiceId}`
      : '';
    Promise.all(
      uniqueProductIds.map((pid) =>
        apiGet<LotDataResponse>(`/api/products/${pid}/available-lots${excludeQuery}`).then((res) => ({
          pid,
          lots: res.lots,
        }))
      )
    )
      .then((results) => {
        const map: Record<number, AvailableLot[]> = {};
        for (const r of results) {
          map[r.pid] = r.lots;
        }
        setLotsByProduct(map);

        // Initialize allocations & editable selling rates from targets
        const initAlloc: Record<number, Record<number, string>> = {};
        const initRates: Record<number, string> = {};
        for (const t of targets) {
          const rowMap: Record<number, string> = {};
          if (t.initialAllocations && t.initialAllocations.length > 0) {
            for (const a of t.initialAllocations) {
              rowMap[a.purchaseItemId] = String(a.qtyKg);
            }
          }
          initAlloc[t.rowIndex] = rowMap;
          initRates[t.rowIndex] = t.sellingRatePerKg > 0 ? String(t.sellingRatePerKg) : '';
        }
        setAllocMap(initAlloc);
        setRateMap(initRates);
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Failed to load purchase lots';
        setError(msg);
        showToast(msg, 'error');
      })
      .finally(() => setLoading(false));
  }, [open, targets]);

  if (!open) return null;

  const setLotQty = (rowIndex: number, purchaseItemId: number, val: string) => {
    setAllocMap((prev) => ({
      ...prev,
      [rowIndex]: {
        ...(prev[rowIndex] || {}),
        [purchaseItemId]: val,
      },
    }));
  };

  const handleAutoFillRow = (t: LotSelectionTarget) => {
    const lots = lotsByProduct[t.productId] || [];
    let need = Math.round(t.targetQtyKg * 10000) / 10000;
    const nextRow: Record<number, string> = {};
    for (const lot of lots) {
      if (need <= 0.0001) break;
      const take = Math.min(need, lot.remainingQtyKg);
      const roundedTake = Math.round(take * 10000) / 10000;
      if (roundedTake > 0) {
        nextRow[lot.purchaseItemId] = String(roundedTake);
        need = Math.max(0, Math.round((need - roundedTake) * 10000) / 10000);
      }
    }
    setAllocMap((prev) => ({ ...prev, [t.rowIndex]: nextRow }));
  };

  const handleClearRow = (rowIndex: number) => {
    setAllocMap((prev) => ({ ...prev, [rowIndex]: {} }));
  };

  const computeRowStats = (t: LotSelectionTarget) => {
    const lots = lotsByProduct[t.productId] || [];
    const rowInputs = allocMap[t.rowIndex] || {};

    let allocatedKg = 0;
    let selectedCost = 0;
    let remainingStockKg = 0;
    let remainingStockValue = 0;
    let hasInvalidLot = false;

    const cleanAllocations: Array<{ purchaseItemId: number; qtyKg: number }> = [];

    for (const lot of lots) {
      const entered = Math.max(0, Math.round((Number(rowInputs[lot.purchaseItemId]) || 0) * 10000) / 10000);
      if (entered > lot.remainingQtyKg + 0.0001) {
        hasInvalidLot = true;
      }
      const validTake = Math.min(entered, lot.remainingQtyKg);
      if (validTake > 0.0001) {
        allocatedKg = Math.round((allocatedKg + validTake) * 10000) / 10000;
        selectedCost = round2(selectedCost + validTake * lot.ratePerKg);
        cleanAllocations.push({ purchaseItemId: lot.purchaseItemId, qtyKg: validTake });
      }
      const leftInLot = Math.max(0, Math.round((lot.remainingQtyKg - validTake) * 10000) / 10000);
      remainingStockKg = Math.round((remainingStockKg + leftInLot) * 10000) / 10000;
      remainingStockValue = round2(remainingStockValue + leftInLot * lot.ratePerKg);
    }

    const selectedAvgRate = allocatedKg > 0.0001 ? round2(selectedCost / allocatedKg) : 0;
    const balanceStockAvgRate =
      remainingStockKg > 0.0001 ? round2(remainingStockValue / remainingStockKg) : 0;
    const isExact = Math.abs(allocatedKg - t.targetQtyKg) <= 0.005 && !hasInvalidLot;

    return {
      lots,
      rowInputs,
      allocatedKg,
      selectedCost,
      selectedAvgRate,
      remainingStockKg,
      remainingStockValue,
      balanceStockAvgRate,
      hasInvalidLot,
      isExact,
      cleanAllocations,
    };
  };

  const getRowRate = (t: LotSelectionTarget): number => {
    const raw = rateMap[t.rowIndex];
    if (raw === undefined) return t.sellingRatePerKg;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  const allExact =
    targets.length > 0 &&
    targets.every(
      (t) =>
        computeRowStats(t).isExact &&
        (submitMode === 'APPLY_ONLY' || getRowRate(t) > 0)
    );

  const handleConfirm = () => {
    const out: Record<
      number,
      {
        allocations: Array<{ purchaseItemId: number; qtyKg: number }>;
        selectedAvgRate: number;
        selectedCost: number;
        sellingRatePerKg?: number;
      }
    > = {};
    for (const t of targets) {
      const sellingRate = getRowRate(t);
      if (submitMode === 'SUBMIT_SALE' && sellingRate <= 0) {
        const msg = `Please enter a valid Selling Rate / KG for ${t.productName}.`;
        setError(msg);
        showToast(msg, 'error');
        return;
      }
      const st = computeRowStats(t);
      if (!st.isExact) {
        const msg = `Please allocate exact ${t.targetQtyKg.toFixed(2)} KG for ${t.productName} (currently ${st.allocatedKg.toFixed(2)} KG).`;
        setError(msg);
        showToast(msg, 'error');
        return;
      }
      out[t.rowIndex] = {
        allocations: st.cleanAllocations,
        selectedAvgRate: st.selectedAvgRate,
        selectedCost: st.selectedCost,
        sellingRatePerKg: sellingRate > 0 ? sellingRate : undefined,
      };
    }
    onApply(out);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4 no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl bg-white rounded-xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#F4F9F1] border border-[#C9E2BA] flex items-center justify-center text-[#689D4B]">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Select Purchase Stock Invoices (Optional)
              </h2>
              <p className="text-sm text-slate-500">
                Choose which purchase invoice(s) to sell from, or skip to auto-select latest stock
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#689D4B]" />
              Loading available purchase lots...
            </div>
          ) : (
            targets.map((t) => {
              const st = computeRowStats(t);
              const currentRate = getRowRate(t);
              const rateInputStr = rateMap[t.rowIndex] ?? (t.sellingRatePerKg > 0 ? String(t.sellingRatePerKg) : '');
              const newSalesTotal = round2(t.targetQtyKg * currentRate);
              const rateChanged =
                t.sellingRatePerKg > 0 && Math.abs(currentRate - t.sellingRatePerKg) > 0.001;
              const remainingToAssign = Math.max(
                0,
                Math.round((t.targetQtyKg - st.allocatedKg) * 10000) / 10000
              );

              return (
                <div
                  key={t.rowIndex}
                  className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs"
                >
                  {/* Item Header */}
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-base font-bold text-slate-900">{t.productName}</div>
                      <div className="text-xs text-slate-500">
                        Selling Qty:{' '}
                        <strong className="text-slate-900">{formatKg(t.targetQtyKg)}</strong> •
                        Available Stock: <strong>{formatKg(t.currentStockKg)}</strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                          st.isExact
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {st.isExact && <CheckCircle2 className="w-3.5 h-3.5" />}
                        Allocated: {st.allocatedKg.toFixed(2)} / {t.targetQtyKg.toFixed(2)} KG
                      </span>

                      <button
                        type="button"
                        onClick={() => handleAutoFillRow(t)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA] hover:bg-[#E5F1DE]"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Auto-Fill Latest
                      </button>
                      <button
                        type="button"
                        onClick={() => handleClearRow(t.rowIndex)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200/70"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  {/* Editable Selling Rate & Live Sales Total Bar */}
                  <div className="px-4 py-3 bg-[#F8FBF6] border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Selling Rate / KG (₹)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            placeholder="Enter rate"
                            value={rateInputStr}
                            onChange={(e) => {
                              setError(null);
                              setRateMap((prev) => ({
                                ...prev,
                                [t.rowIndex]: e.target.value,
                              }));
                            }}
                            className={`w-40 px-3 py-1.5 bg-white border rounded-lg text-sm font-bold tabular-nums ${
                              submitMode === 'SUBMIT_SALE' && currentRate <= 0
                                ? 'border-rose-400 text-rose-700'
                                : 'border-slate-300 text-slate-900'
                            }`}
                          />
                          {rateChanged && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium whitespace-nowrap">
                              Was {formatINR(t.sellingRatePerKg)} / KG
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-5 text-right">
                      <div>
                        <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          Total Sales Amount ({t.targetQtyKg.toFixed(2)} KG)
                        </div>
                        <div className="text-lg font-bold text-[#43682F] tabular-nums">
                          {formatINR(newSalesTotal)}
                        </div>
                      </div>
                      {st.allocatedKg > 0 && currentRate > 0 && (
                        <div>
                          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                            Est. Gross Profit
                          </div>
                          <div
                            className={`text-base font-bold tabular-nums ${
                              newSalesTotal - st.selectedCost >= 0
                                ? 'text-emerald-700'
                                : 'text-rose-600'
                            }`}
                          >
                            {formatINR(round2(newSalesTotal - st.selectedCost))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Available Purchase Lots Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="text-left px-4 py-2 font-semibold">Purchase #</th>
                          <th className="text-left px-3 py-2 font-semibold">Date</th>
                          <th className="text-left px-3 py-2 font-semibold">Supplier</th>
                          <th className="text-right px-3 py-2 font-semibold">Purchased</th>
                          <th className="text-right px-3 py-2 font-semibold">Balance Qty (KG)</th>
                          <th className="text-right px-3 py-2 font-semibold">Purchase Rate / KG</th>
                          <th className="text-right px-4 py-2 font-semibold w-52">
                            Sell From Lot (KG)
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {st.lots.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-slate-400">
                              No purchase lots with remaining balance found.
                            </td>
                          </tr>
                        ) : (
                          st.lots.map((lot) => {
                            const valStr = st.rowInputs[lot.purchaseItemId] ?? '';
                            const valNum = Number(valStr) || 0;
                            const overLot = valNum > lot.remainingQtyKg + 0.0001;
                            return (
                              <tr
                                key={lot.purchaseItemId}
                                className={
                                  overLot
                                    ? 'bg-rose-50/60'
                                    : valNum > 0
                                      ? 'bg-[#F4F9F1]/60'
                                      : 'bg-white'
                                }
                              >
                                <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                                  {lot.invoiceNumber}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                                  {formatDate(lot.invoiceDate)}
                                </td>
                                <td className="px-3 py-2.5 text-slate-800">{lot.supplierName}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-slate-500 whitespace-nowrap">
                                  {lot.purchasedQtyKg.toFixed(2)} KG
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums font-bold text-[#43682F] whitespace-nowrap">
                                  {lot.remainingQtyKg.toFixed(2)} KG
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                  {formatINR(lot.ratePerKg)}
                                </td>
                                <td className="px-4 py-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      max={lot.remainingQtyKg}
                                      placeholder="0.00"
                                      value={valStr}
                                      onChange={(e) =>
                                        setLotQty(t.rowIndex, lot.purchaseItemId, e.target.value)
                                      }
                                      className={`w-full px-2.5 py-1.5 text-right border rounded-lg font-semibold tabular-nums ${
                                        overLot
                                          ? 'border-rose-400 text-rose-700 bg-white'
                                          : 'border-slate-300'
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const currentInThisLot = Number(valStr) || 0;
                                        const maxFill = Math.min(
                                          lot.remainingQtyKg,
                                          Math.round(
                                            (remainingToAssign + currentInThisLot) * 10000
                                          ) / 10000
                                        );
                                        setLotQty(
                                          t.rowIndex,
                                          lot.purchaseItemId,
                                          maxFill > 0 ? String(maxFill) : ''
                                        );
                                      }}
                                      className="px-2.5 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-[#E5F1DE] text-slate-700 hover:text-[#43682F] border border-slate-200 rounded-lg shrink-0"
                                    >
                                      Fill
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Two Summary Cards: Selected Purchase Avg vs Remaining Balance Stock Avg */}
                  <div className="p-4 bg-slate-50/70 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Card 1: Selected Lots for this Sale */}
                    <div className="p-3.5 rounded-xl bg-white border border-[#C9E2BA] space-y-1.5">
                      <div className="text-xs font-bold uppercase tracking-wide text-[#43682F]">
                        Selected Purchase Avg (For {st.allocatedKg.toFixed(2)} KG Sale)
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-600">Selected Purchase Avg Rate / KG:</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatINR(st.selectedAvgRate)} / KG
                        </span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-600">Selected Purchase Cost (COGS):</span>
                        <span className="font-semibold text-slate-800 tabular-nums">
                          {formatINR(st.selectedCost)}
                        </span>
                      </div>
                      {currentRate > 0 && st.allocatedKg > 0 && (
                        <div className="flex justify-between text-sm pt-1 border-t border-slate-100">
                          <span className="text-slate-600">
                            Est. Margin (@ {formatINR(currentRate)}/KG):
                          </span>
                          <span
                            className={`font-bold tabular-nums ${
                              currentRate >= st.selectedAvgRate
                                ? 'text-emerald-700'
                                : 'text-rose-600'
                            }`}
                          >
                            {formatINR(
                              round2(st.allocatedKg * currentRate - st.selectedCost)
                            )}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Card 2: Remaining Balance Stock After Sale */}
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Balance Stock After Sale ({st.remainingStockKg.toFixed(2)} KG Left)
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-600">Balance Stock Avg Rate / KG:</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatINR(st.balanceStockAvgRate)} / KG
                        </span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-600">Remaining Stock Value:</span>
                        <span className="font-semibold text-slate-800 tabular-nums">
                          {formatINR(st.remainingStockValue)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Back
          </button>

          <div className="flex items-center gap-2.5">
            {submitMode === 'SUBMIT_SALE' && onSkipAuto && (
              <button
                type="button"
                onClick={() => {
                  const updatedRates: Record<number, number> = {};
                  for (const t of targets) {
                    const r = getRowRate(t);
                    if (r > 0) updatedRates[t.rowIndex] = r;
                  }
                  onSkipAuto(updatedRates);
                }}
                className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                Skip &amp; Auto-Select Latest
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={handleConfirm}
              className={`px-5 py-2 text-sm font-semibold text-white rounded-lg shadow-sm disabled:opacity-50 ${
                allExact ? 'bg-[#689D4B] hover:bg-[#55843B]' : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {submitMode === 'SUBMIT_SALE'
                ? 'Confirm Lots & Create Sale'
                : 'Apply Selected Lots'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
