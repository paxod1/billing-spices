'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { GitBranch, Plus, Trash2, PackagePlus, Boxes } from 'lucide-react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { apiPost } from '@/lib/api';
import { convertToKg, formatINR, formatKg, round2, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

export interface SortableProduct {
  id: number;
  name: string;
  category: string;
  unit: string;
  bagWeightKg: number;
  stockQty: number;
  avgCost: number;
  fifoAvgRatePerKg?: number;
}

interface SortOutputRow {
  mode: 'EXISTING' | 'NEW';
  productId: string;
  newName: string;
  newCategory: string;
  unit: string;
  qty: string;
}

const CATEGORIES = [
  'Cardamom',
  'Pepper',
  'Whole Spices',
  'Nutmeg & Mace',
  'Roots & Rhizomes',
];

export function SortStockModal({
  open,
  initialSourceProductId,
  products,
  onClose,
}: {
  open: boolean;
  initialSourceProductId?: number | null;
  products: SortableProduct[];
  onClose: () => void;
}) {
  const { cashInHand, bankBalance, triggerRefresh, showToast } = useApp();

  const [sourceProductId, setSourceProductId] = useState('');
  const [inputUnit, setInputUnit] = useState('KG');
  const [inputQty, setInputQty] = useState('');
  const [sortDate, setSortDate] = useState(toDateInputValue());
  const [sortingRatePerKg, setSortingRatePerKg] = useState('');
  const [accountCode, setAccountCode] = useState<'1000' | '1010'>('1000');
  const [notes, setNotes] = useState('');

  const [outputs, setOutputs] = useState<SortOutputRow[]>([
    { mode: 'NEW', productId: '', newName: '', newCategory: 'Cardamom', unit: 'KG', qty: '' },
    { mode: 'NEW', productId: '', newName: '', newCategory: 'Cardamom', unit: 'KG', qty: '' },
  ]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reportError = (msg: string) => {
    setError(msg);
    showToast(msg, 'error');
  };

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSortDate(toDateInputValue());
    setInputUnit('KG');
    setInputQty('');
    setSortingRatePerKg('');
    setAccountCode('1000');
    setNotes('');

    const initProd = initialSourceProductId
      ? products.find((p) => p.id === initialSourceProductId && p.stockQty > 0)
      : products.find((p) => p.stockQty > 0);

    setSourceProductId(initProd ? String(initProd.id) : '');
    const defaultCat = initProd?.category || 'Cardamom';
    setOutputs([
      { mode: 'EXISTING', productId: '', newName: '', newCategory: defaultCat, unit: 'KG', qty: '' },
      { mode: 'NEW', productId: '', newName: '', newCategory: defaultCat, unit: 'KG', qty: '' },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSourceProductId]);

  const sourceProduct = useMemo(
    () => products.find((p) => String(p.id) === sourceProductId) || null,
    [products, sourceProductId]
  );

  const sourceProductsWithStock = useMemo(
    () => products.filter((p) => p.stockQty > 0.0001),
    [products]
  );

  const existingOutputOptions = useMemo(
    () =>
      products
        .filter((p) => String(p.id) !== sourceProductId)
        .map((p) => ({
          value: String(p.id),
          label: p.name,
          sublabel: `Current Stock: ${p.stockQty.toFixed(2)} KG`,
        })),
    [products, sourceProductId]
  );

  const preview = useMemo(() => {
    const bagWt = sourceProduct?.bagWeightKg || 50;
    const rawIn = Number(inputQty) || 0;
    const inputQtyKg = rawIn > 0 ? convertToKg(inputUnit, rawIn, bagWt) : 0;
    const sourceAvgRate = sourceProduct
      ? sourceProduct.fifoAvgRatePerKg ?? sourceProduct.avgCost
      : 0;
    const sourceStockCost = round2(inputQtyKg * sourceAvgRate);
    const exceedsSource = sourceProduct ? inputQtyKg > sourceProduct.stockQty + 0.0001 : false;

    const rateNum = Math.max(0, Number(sortingRatePerKg) || 0);
    const sortingExpense = round2(inputQtyKg * rateNum);

    const outputRows = outputs.map((row) => {
      const target = row.mode === 'EXISTING' ? products.find((p) => String(p.id) === row.productId) : null;
      const qtyKg = Number(row.qty) > 0 ? convertToKg(row.unit, Number(row.qty) || 0, target?.bagWeightKg || 50) : 0;
      return { ...row, qtyKg };
    });

    const totalOutputKg =
      Math.round(outputRows.reduce((s, r) => s + r.qtyKg, 0) * 10000) / 10000;
    const wastageKg =
      inputQtyKg > 0 ? Math.max(0, Math.round((inputQtyKg - totalOutputKg) * 10000) / 10000) : 0;

    const computedRows = outputRows.map((r) => {
      const share = totalOutputKg > 0 ? r.qtyKg / totalOutputKg : 0;
      const allocValue = round2(sourceStockCost * share);
      const allocRate = r.qtyKg > 0 ? round2(allocValue / r.qtyKg) : 0;
      return { ...r, allocValue, allocRate };
    });

    return {
      inputQtyKg,
      sourceAvgRate,
      sourceStockCost,
      exceedsSource,
      rateNum,
      sortingExpense,
      totalOutputKg,
      wastageKg,
      computedRows,
    };
  }, [sourceProduct, inputUnit, inputQty, sortingRatePerKg, outputs, products]);

  const updateRow = (idx: number, patch: Partial<SortOutputRow>) => {
    setOutputs((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceProduct) {
      reportError('Please select a source product with available stock.');
      return;
    }
    if (preview.inputQtyKg <= 0) {
      reportError('Please enter the bulk quantity taken for sorting.');
      return;
    }
    if (preview.exceedsSource) {
      reportError(
        `Sorting quantity (${preview.inputQtyKg.toFixed(2)} KG) exceeds available ${sourceProduct.name} stock (${sourceProduct.stockQty.toFixed(2)} KG).`
      );
      return;
    }

    for (let i = 0; i < outputs.length; i++) {
      const r = outputs[i];
      const hasNameOrId = r.mode === 'EXISTING' ? Boolean(r.productId) : Boolean(r.newName.trim());
      const hasQty = Number(r.qty) > 0;
      if (hasNameOrId && !hasQty) {
        reportError(`Grade Row #${i + 1}: Please enter an output quantity greater than zero.`);
        return;
      }
      if (!hasNameOrId && hasQty) {
        reportError(
          `Grade Row #${i + 1}: Please ${r.mode === 'EXISTING' ? 'select an existing spice' : 'enter a new graded spice name'}.`
        );
        return;
      }
    }

    const validRows = outputs.filter((r) => {
      const hasTarget =
        (r.mode === 'EXISTING' && r.productId) || (r.mode === 'NEW' && r.newName.trim());
      return hasTarget && Number(r.qty) > 0;
    });
    if (validRows.length === 0) {
      reportError('Add at least one graded output product with a quantity greater than zero.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await apiPost<{
        batchNumber: string;
        totalOutputKg: number;
        sortingExpense: number;
        expenseNumber?: string | null;
      }>('/api/products/sort-stock', {
        sourceProductId: sourceProduct.id,
        inputUnit,
        inputQty: Number(inputQty),
        sortingRatePerKg: preview.rateNum,
        accountCode: preview.sortingExpense > 0 ? accountCode : undefined,
        date: sortDate,
        notes: notes.trim() || undefined,
        outputs: validRows.map((r) =>
          r.mode === 'EXISTING'
            ? { productId: Number(r.productId), unit: r.unit, qty: Number(r.qty) }
            : {
                newProduct: {
                  name: r.newName.trim(),
                  category: r.newCategory || sourceProduct.category,
                  unit: 'KG',
                },
                unit: r.unit,
                qty: Number(r.qty),
              }
        ),
      });

      triggerRefresh();
      showToast(
        res.sortingExpense > 0
          ? `Sorted batch ${res.batchNumber}: ${res.totalOutputKg.toFixed(2)} KG added • Sorting Expense ${formatINR(res.sortingExpense)} deducted`
          : `Sorted batch ${res.batchNumber}: ${res.totalOutputKg.toFixed(2)} KG graded stock added`
      );
      onClose();
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to process stock sorting');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Sort / Grade Spice Stock (Bulk to Grades)"
      subtitle="Deducts bulk stock, creates or adds graded output spices, and books sorting rate/KG as expense"
      variant="modal"
      size="2xl"
      error={error}
      loading={loading}
      submitLabel="Complete Sorting & Update Stock"
      onSubmit={handleSubmit}
      footerExtra={
        preview.sortingExpense > 0
          ? `Sorting Expense: ${formatINR(preview.sortingExpense)}`
          : `Graded Output: ${formatKg(preview.totalOutputKg)}`
      }
    >
      {/* 1. Source Bulk Product & Input Quantity */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
          <Boxes className="w-4 h-4 text-[#689D4B]" />
          Step 1 — Select Source Bulk Stock to Sort
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Source Bulk Product *
            </label>
            <Dropdown
              value={sourceProductId}
              onChange={(val) => {
                setSourceProductId(val);
                setInputQty('');
              }}
              placeholder="-- Select Source Spice --"
              options={sourceProductsWithStock.map((p) => ({
                value: String(p.id),
                label: p.name,
                sublabel: `Stock: ${p.stockQty.toFixed(2)} KG • Avg ${formatINR(p.fifoAvgRatePerKg ?? p.avgCost)}/KG`,
              }))}
              emptyText="No products in stock"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-slate-700">Qty Taken to Sort *</label>
              {sourceProduct && (
                <button
                  type="button"
                  onClick={() => {
                    setInputUnit('KG');
                    setInputQty(String(sourceProduct.stockQty));
                  }}
                  className="text-[11px] font-semibold text-[#689D4B] hover:text-[#43682F]"
                >
                  Full ({sourceProduct.stockQty.toFixed(2)} KG)
                </button>
              )}
            </div>
            <div className="flex gap-1.5">
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={inputQty}
                onChange={(e) => setInputQty(e.target.value)}
                required
                className={`flex-1 px-3 py-2 text-xs font-bold bg-white border rounded-lg tabular-nums ${
                  preview.exceedsSource ? 'border-rose-400 text-rose-700' : 'border-slate-300'
                }`}
              />
              <Dropdown
                className="w-28"
                buttonClassName="px-2.5"
                searchable={false}
                value={inputUnit}
                onChange={setInputUnit}
                options={[
                  { value: 'KG', label: 'KG' },
                  { value: 'Quintal', label: 'Quintal' },
                  { value: 'Gram', label: 'Gram' },
                  { value: 'Bag', label: 'Bag' },
                ]}
              />
            </div>
            {preview.exceedsSource && sourceProduct && (
              <div className="text-[11px] text-rose-600 font-semibold mt-1">
                Max available: {sourceProduct.stockQty.toFixed(2)} KG
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Sort Date *</label>
            <input
              type="date"
              value={sortDate}
              onChange={(e) => setSortDate(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      {/* 2. Output Graded Products (Create New or Select Existing) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#689D4B]" />
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              Step 2 — Graded / Sorted Output Products
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              setOutputs((prev) => [
                ...prev,
                {
                  mode: 'NEW',
                  productId: '',
                  newName: '',
                  newCategory: sourceProduct?.category || 'Cardamom',
                  unit: 'KG',
                  qty: '',
                },
              ])
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#F4F9F1] hover:bg-[#E5F1DE] text-[#43682F] border border-[#C9E2BA] rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> Add Grade Row
          </button>
        </div>

        <div className="border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2 font-semibold w-40">Add Mode</th>
                <th className="text-left px-3 py-2 font-semibold">Output Graded Product</th>
                <th className="text-left px-2 py-2 font-semibold w-28">Unit</th>
                <th className="text-right px-2 py-2 font-semibold w-28">Output Qty</th>
                <th className="text-right px-3 py-2 font-semibold w-40 whitespace-nowrap">
                  Allocated Value / KG
                </th>
                <th className="w-9" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {outputs.map((row, idx) => {
                const calc = preview.computedRows[idx];
                return (
                  <tr key={idx} className="bg-white">
                    <td className="px-3 py-2 align-top">
                      <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-slate-100">
                        <button
                          type="button"
                          onClick={() => updateRow(idx, { mode: 'EXISTING' })}
                          className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                            row.mode === 'EXISTING'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-600'
                          }`}
                        >
                          Existing
                        </button>
                        <button
                          type="button"
                          onClick={() => updateRow(idx, { mode: 'NEW' })}
                          className={`inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                            row.mode === 'NEW'
                              ? 'bg-[#689D4B] text-white shadow-2xs'
                              : 'text-slate-600'
                          }`}
                        >
                          <PackagePlus className="w-3 h-3" /> New
                        </button>
                      </div>
                    </td>

                    <td className="px-3 py-2 align-top">
                      {row.mode === 'EXISTING' ? (
                        <Dropdown
                          value={row.productId}
                          onChange={(val) => updateRow(idx, { productId: val })}
                          placeholder="-- Select Existing Spice --"
                          options={existingOutputOptions}
                          emptyText="No other spices in catalog"
                        />
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          <input
                            type="text"
                            placeholder="New Spice Name (e.g. Cardamom 8mm) *"
                            value={row.newName}
                            onChange={(e) => updateRow(idx, { newName: e.target.value })}
                            className="sm:col-span-2 px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
                          />
                          <Dropdown
                            value={row.newCategory}
                            onChange={(val) => updateRow(idx, { newCategory: val })}
                            searchable={false}
                            options={CATEGORIES.map((c) => ({ value: c, label: c }))}
                          />
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-2 align-top">
                      <Dropdown
                        value={row.unit}
                        onChange={(val) => updateRow(idx, { unit: val })}
                        buttonClassName="px-2.5"
                        searchable={false}
                        options={[
                          { value: 'KG', label: 'KG' },
                          { value: 'Quintal', label: 'Quintal' },
                          { value: 'Gram', label: 'Gram' },
                          { value: 'Bag', label: 'Bag' },
                        ]}
                      />
                    </td>

                    <td className="px-2 py-2 align-top">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={row.qty}
                        onChange={(e) => updateRow(idx, { qty: e.target.value })}
                        className="w-full px-2.5 py-2 text-right border border-slate-300 rounded-lg text-xs font-semibold tabular-nums"
                      />
                    </td>

                    <td className="px-3 py-2 text-right align-middle tabular-nums">
                      {calc.qtyKg > 0 && preview.sourceStockCost > 0 ? (
                        <div>
                          <div className="font-bold text-[#43682F]">{formatINR(calc.allocRate)}/KG</div>
                          <div className="text-[11px] text-slate-500">{formatINR(calc.allocValue)}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="px-2 py-2 text-center align-middle">
                      {outputs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setOutputs((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Sorting / Grading Expense Rate per KG (Deducts from Account) */}
      <div className="p-4 rounded-xl bg-[#F8FBF6] border border-[#D8EAD0] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              Step 3 — Sorting / Grading Expense (Per KG Rate)
            </div>
            <div className="text-[11px] text-slate-500">
              Sorting cost (`Input KG × Rate/KG`) is recorded as a Grading Expense &amp; deducted from your selected account
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Sorting Rate per KG (₹)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00 (e.g. 15)"
              value={sortingRatePerKg}
              onChange={(e) => setSortingRatePerKg(e.target.value)}
              className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:border-[#689D4B]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Deduct Expense From Account
            </label>
            <Dropdown
              value={accountCode}
              onChange={(val) => setAccountCode(val as '1000' | '1010')}
              searchable={false}
              options={[
                { value: '1000', label: `Cash in Hand (${formatINR(cashInHand)})` },
                { value: '1010', label: `Bank / UPI (${formatINR(bankBalance)})` },
              ]}
            />
          </div>

          <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
            <span className="text-xs text-slate-600">Sorting Expense:</span>
            <span className="text-sm font-bold text-rose-700 tabular-nums">
              {formatINR(preview.sortingExpense)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes (worker/grader name, moisture loss details...)"
            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          />

          <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600">
              In: <strong>{formatKg(preview.inputQtyKg)}</strong> → Out:{' '}
              <strong className="text-[#43682F]">{formatKg(preview.totalOutputKg)}</strong>
            </span>
            {preview.wastageKg > 0.0001 && (
              <span className="text-amber-700 font-semibold">
                Dust / Loss: {formatKg(preview.wastageKg)}
              </span>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
