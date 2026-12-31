'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Boxes, Eye, Calculator, SlidersHorizontal, Eraser, GitBranch } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { convertToKg, formatDate, formatINR, formatKg, round2 } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard, StatusBadge } from '@/components/ui/StatusBadge';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { SortStockModal } from '@/components/modals/SortStockModal';
import { TablePagination, usePagination } from '@/components/ui/TablePagination';
import {
  DatePeriodFilter,
  DatePeriodState,
  DEFAULT_DATE_PERIOD,
  matchesDatePeriod,
  useMonthOptions,
} from '@/components/ui/DatePeriodFilter';

interface Product {
  id: number;
  name: string;
  sku?: string | null;
  category: string;
  unit: string;
  bagWeightKg: number;
  stockQty: number;
  avgCost: number;
  weightedAvgCost?: number;
  fifoAvgRatePerKg?: number;
  fifoStockValue?: number;
  fifoTaxValue?: number;
  fifoWithTaxValue?: number;
  activeLotsCount?: number;
  totalPurchasesCount?: number;
  defaultTaxRate: number;
  minStockAlert: number;
  isActive: boolean;
}

interface StockLotBreakdown {
  purchaseItemId: number;
  purchaseInvoiceId: number;
  invoiceNumber: string;
  supplierBillNo?: string | null;
  invoiceDate: string;
  supplierId: number;
  supplierName: string;
  withTax?: boolean;
  taxPercent?: number;
  unit: string;
  enteredQty: number;
  purchasedQtyKg: number;
  qtyInStockKg: number;
  ratePerKg: number;
  lotValueInStock: number;
  lotTaxValue?: number;
  lotTotalValue?: number;
  inCurrentStock: boolean;
  isPartialLot: boolean;
}

interface ProductStockDetail {
  product: {
    id: number;
    name: string;
    sku?: string | null;
    category: string;
    unit: string;
    bagWeightKg: number;
    stockQty: number;
    weightedAvgCost: number;
    defaultTaxRate: number;
    minStockAlert: number;
  };
  valuation: {
    currentStockKg: number;
    coveredStockKg: number;
    fifoStockValue: number;
    fifoTaxValue?: number;
    fifoWithTaxValue?: number;
    fifoAvgRatePerKg: number;
    totalPurchasedKg: number;
  };
  activeStockLots: StockLotBreakdown[];
  purchaseHistory: StockLotBreakdown[];
}

interface InventoryTradingTotals {
  purchaseWithoutGst: number;
  purchaseGst: number;
  purchaseWithGst: number;
  purchaseCount: number;
  salesWithoutGst: number;
  salesGst: number;
  salesWithGst: number;
  salesCount: number;
  balanceWithoutGst: number;
  balanceGst: number;
  balanceWithGst: number;
}

export default function InventoryPage() {
  const { user, refreshTick, triggerRefresh, openModal, showToast } = useApp();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [products, setProducts] = useState<Product[]>([]);
  const [tradingTotals, setTradingTotals] = useState<InventoryTradingTotals | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [stockDetail, setStockDetail] = useState<ProductStockDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [historyDateFilter, setHistoryDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);

  // Sort / Grade Stock Modal state
  const [sortModalOpen, setSortModalOpen] = useState(false);
  const [sortInitialProductId, setSortInitialProductId] = useState<number | null>(null);

  // Edit / Clear Stock Modal state
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustUnit, setAdjustUnit] = useState<'KG' | 'Gram'>('KG');
  const [newQtyInput, setNewQtyInput] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustLoading, setAdjustLoading] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const openAdjustModal = (prod: Product) => {
    setAdjustTarget(prod);
    setAdjustUnit('KG');
    setNewQtyInput('');
    setAdjustReason('Weight / moisture difference (Stock clearance loss)');
    setAdjustError(null);
  };

  const adjustPreview = useMemo(() => {
    if (!adjustTarget) return null;
    const raw = Number(newQtyInput);
    const valid = Number.isFinite(raw) && raw >= 0 && newQtyInput.trim() !== '';
    const newQtyKg = valid ? convertToKg(adjustUnit, raw) : adjustTarget.stockQty;
    const diffKg = Math.round((newQtyKg - adjustTarget.stockQty) * 10000) / 10000;
    const bookAvgCost = adjustTarget.weightedAvgCost ?? adjustTarget.avgCost;
    const valueImpact = round2(Math.abs(diffKg) * bookAvgCost);
    return {
      valid,
      newQtyKg,
      diffKg,
      isLoss: diffKg < -0.0001,
      isGain: diffKg > 0.0001,
      bookAvgCost,
      valueImpact,
    };
  }, [adjustTarget, adjustUnit, newQtyInput]);

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget || !adjustPreview?.valid) {
      const msg = 'Please enter a valid non-negative stock quantity.';
      setAdjustError(msg);
      showToast(msg, 'error');
      return;
    }
    if (Math.abs(adjustPreview.diffKg) < 0.0001) {
      const msg = 'Enter a different quantity (or click Clear Stock to 0) to adjust.';
      setAdjustError(msg);
      showToast(msg, 'error');
      return;
    }
    setAdjustLoading(true);
    setAdjustError(null);
    try {
      const res = await apiPost<{
        oldQtyKg: number;
        newQtyKg: number;
        adjustmentValue: number;
        isLoss: boolean;
      }>(`/api/products/${adjustTarget.id}/adjust-stock`, {
        newStockQtyKg: adjustPreview.newQtyKg,
        reason: adjustReason.trim() || undefined,
      });
      triggerRefresh();
      showToast(
        res.isLoss
          ? `Stock updated to ${res.newQtyKg.toFixed(2)} KG (Loss booked: ${formatINR(res.adjustmentValue)})`
          : `Stock updated to ${res.newQtyKg.toFixed(2)} KG`
      );
      setAdjustTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update stock';
      setAdjustError(msg);
      showToast(msg, 'error');
    } finally {
      setAdjustLoading(false);
    }
  };

  useEffect(() => {
    apiGet<Product[]>('/api/products')
      .then(setProducts)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load spice inventory', 'error');
      })
      .finally(() => setLoading(false));

    if (isSuperAdmin) {
      apiGet<InventoryTradingTotals>('/api/products/trading-totals').then(setTradingTotals).catch(() => {
        // Fallback if backend process hasn't restarted yet
        Promise.all([
          apiGet<Array<{ subtotal: number; taxAmount: number; totalAmount: number }>>('/api/purchases'),
          apiGet<Array<{ subtotal: number; taxAmount: number; totalAmount: number }>>('/api/sales'),
        ])
          .then(([purs, sales]) => {
            const purchaseWithoutGst = round2(purs.reduce((s, p) => s + p.subtotal, 0));
            const purchaseGst = round2(purs.reduce((s, p) => s + p.taxAmount, 0));
            const purchaseWithGst = round2(purs.reduce((s, p) => s + p.totalAmount, 0));
            const salesWithoutGst = round2(sales.reduce((s, inv) => s + inv.subtotal, 0));
            const salesGst = round2(sales.reduce((s, inv) => s + inv.taxAmount, 0));
            const salesWithGst = round2(sales.reduce((s, inv) => s + inv.totalAmount, 0));
            setTradingTotals({
              purchaseWithoutGst,
              purchaseGst,
              purchaseWithGst,
              purchaseCount: purs.length,
              salesWithoutGst,
              salesGst,
              salesWithGst,
              salesCount: sales.length,
              balanceWithoutGst: round2(purchaseWithoutGst - salesWithoutGst),
              balanceGst: round2(purchaseGst - salesGst),
              balanceWithGst: round2(purchaseWithGst - salesWithGst),
            });
          })
          .catch(() => {});
      });
    } else {
      setTradingTotals(null);
    }
  }, [refreshTick, showToast, isSuperAdmin]);

  // Refresh open drawer when refreshTick changes
  useEffect(() => {
    if (!stockDetail) return;
    apiGet<ProductStockDetail>(`/api/products/${stockDetail.product.id}/stock-detail`)
      .then(setStockDetail)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to refresh stock details', 'error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const openStockDetail = async (id: number) => {
    setHistoryDateFilter(DEFAULT_DATE_PERIOD);
    setDetailLoading(true);
    try {
      const data = await apiGet<ProductStockDetail>(`/api/products/${id}/stock-detail`);
      setStockDetail(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load stock details', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['ALL', ...Array.from(set).sort()];
  }, [products]);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (search.trim()) {
        const s = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(s) ||
          (p.sku || '').toLowerCase().includes(s) ||
          p.category.toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [products, categoryFilter, search]);

  const productsPagination = usePagination(filtered, 10, [categoryFilter, search]);

  const historyMonthOptions = useMonthOptions(
    (stockDetail?.purchaseHistory || []).map((l) => l.invoiceDate)
  );

  const filteredHistory = useMemo(() => {
    const lots = stockDetail?.purchaseHistory || [];
    return lots.filter((l) => matchesDatePeriod(l.invoiceDate, historyDateFilter));
  }, [stockDetail, historyDateFilter]);

  const historyPagination = usePagination(filteredHistory, 10, [
    stockDetail?.product.id,
    historyDateFilter,
  ]);

  const kpis = useMemo(() => {
    const totalKg = round2(products.reduce((s, p) => s + p.stockQty, 0));
    const totalWithoutTaxVal = round2(
      products.reduce((s, p) => s + (p.fifoStockValue ?? round2(p.stockQty * p.avgCost)), 0)
    );
    const totalTaxVal = round2(
      products.reduce((s, p) => s + (p.fifoTaxValue ?? 0), 0)
    );
    const totalWithTaxVal = round2(totalWithoutTaxVal + totalTaxVal);
    const lowStock = products.filter((p) => p.stockQty <= p.minStockAlert).length;
    return {
      totalKg,
      totalWithoutTaxVal,
      totalTaxVal,
      totalWithTaxVal,
      count: products.length,
      lowStock,
    };
  }, [products]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Common Spice Catalog &amp; Live Stock</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any spice row to inspect latest purchases covering current stock &amp; exact 1 KG average rate
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSortInitialProductId(null);
              setSortModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#F4F9F1] hover:bg-[#E5F1DE] text-[#43682F] border border-[#C9E2BA] rounded-lg"
          >
            <GitBranch className="w-3.5 h-3.5" /> Sort / Grade Stock
          </button>
          <button
            type="button"
            onClick={() => openModal('NEW_PURCHASE')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 hover:border-[#689D4B] rounded-lg text-slate-700"
          >
            + Purchase Stock-In
          </button>
          <button
            type="button"
            onClick={() => openModal('NEW_PRODUCT')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> Add New Spice
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4">
        <KpiCard
          label="Stock Value (Without Tax)"
          value={formatINR(kpis.totalWithoutTaxVal)}
          subtext="Original rate valuation • Excl. GST"
          tone="brand"
          icon={<Boxes className="w-4 h-4 text-[#689D4B]" />}
        />
        <KpiCard
          label="Stock Tax Value (GST)"
          value={formatINR(kpis.totalTaxVal)}
          subtext="GST on active taxed lots"
          tone="blue"
        />
        <KpiCard
          label="Total Stock Value (Incl. Tax)"
          value={formatINR(kpis.totalWithTaxVal)}
          subtext="Without Tax + Tax Value"
        />
        <KpiCard
          label="Total Net Weight"
          value={formatKg(kpis.totalKg)}
          subtext={`${kpis.count} catalog spice(s)`}
        />
        <KpiCard
          label="Low Stock Alerts"
          value={String(kpis.lowStock)}
          tone={kpis.lowStock > 0 ? 'amber' : 'default'}
        />
      </div>

      {/* Super Admin Second-Row Trading Summary Cards (Purchases vs Sales: Without GST & With GST) */}
      {isSuperAdmin && tradingTotals && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Total Purchases (All Bills)
              </span>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {tradingTotals.purchaseCount} bill(s)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-0.5">
              <div>
                <div className="text-[11px] text-slate-500">Without GST</div>
                <div className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatINR(tradingTotals.purchaseWithoutGst)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">With GST</div>
                <div className="text-base font-bold text-sky-700 tabular-nums whitespace-nowrap">
                  {formatINR(tradingTotals.purchaseWithGst)}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 tabular-nums">
              Input GST: <strong className="text-slate-700">{formatINR(tradingTotals.purchaseGst)}</strong>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#C9E2BA] bg-[#F4F9F1]/40 p-4 shadow-2xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#43682F]">
                Current Total Sales (All Bills)
              </span>
              <span className="text-[11px] font-semibold text-[#43682F] tabular-nums">
                {tradingTotals.salesCount} invoice(s)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-0.5">
              <div>
                <div className="text-[11px] text-slate-600">Without GST</div>
                <div className="text-base font-bold text-[#375328] tabular-nums whitespace-nowrap">
                  {formatINR(tradingTotals.salesWithoutGst)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-600">With GST</div>
                <div className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatINR(tradingTotals.salesWithGst)}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-600 pt-1 border-t border-[#C9E2BA]/60 tabular-nums">
              Output GST: <strong className="text-slate-800">{formatINR(tradingTotals.salesGst)}</strong>
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 shadow-2xs space-y-2 ${
              tradingTotals.balanceWithoutGst > 0
                ? 'bg-amber-50/50 border-amber-200'
                : 'bg-emerald-50/50 border-emerald-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                Purchase − Sales Balance
              </span>
              <span className="text-[11px] font-semibold text-slate-600">
                {tradingTotals.balanceWithoutGst >= 0 ? 'Purchase > Sales' : 'Sales > Purchase'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-0.5">
              <div>
                <div className="text-[11px] text-slate-600">Without GST Balance</div>
                <div
                  className={`text-base font-bold tabular-nums whitespace-nowrap ${
                    tradingTotals.balanceWithoutGst > 0 ? 'text-amber-800' : 'text-emerald-700'
                  }`}
                >
                  {formatINR(tradingTotals.balanceWithoutGst)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-600">With GST Balance</div>
                <div
                  className={`text-base font-bold tabular-nums whitespace-nowrap ${
                    tradingTotals.balanceWithGst > 0 ? 'text-amber-900' : 'text-emerald-800'
                  }`}
                >
                  {formatINR(tradingTotals.balanceWithGst)}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-600 pt-1 border-t border-slate-200/70 tabular-nums">
              GST Diff (Pur − Sale):{' '}
              <strong className="text-slate-800">{formatINR(tradingTotals.balanceGst)}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search spice name, SKU, or category..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
        <Dropdown
          className="w-48"
          buttonClassName="py-1.5"
          value={categoryFilter}
          onChange={setCategoryFilter}
          options={categories.map((c) => ({
            value: c,
            label: c === 'ALL' ? 'All Categories' : c,
          }))}
        />
      </div>

      {/* Data Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[1140px] text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">Spice Name</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">SKU</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Category</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Available Stock (KG)</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Avg Rate / 1 KG (Excl. Tax)</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Without Tax Value (₹)</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Tax Value (₹)</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Total Value (₹)</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Stock Status</th>
                <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-slate-400">
                    Loading inventory...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-slate-400">
                    No matching spices found.
                  </td>
                </tr>
              ) : (
                productsPagination.paginatedItems.map((p) => {
                  const avgRate = p.fifoAvgRatePerKg ?? p.avgCost;
                  const withoutTaxVal = p.fifoStockValue ?? round2(p.stockQty * avgRate);
                  const taxVal = p.fifoTaxValue ?? 0;
                  const withTaxVal = p.fifoWithTaxValue ?? round2(withoutTaxVal + taxVal);
                  const isLow = p.stockQty <= p.minStockAlert;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => openStockDetail(p.id)}
                      className="hover:bg-[#F4F9F1]/70 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{p.name}</td>
                      <td className="px-3 py-2.5 text-slate-500">{p.sku || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-600">{p.category}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatKg(p.stockQty)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium text-slate-700 whitespace-nowrap">
                        {formatINR(avgRate)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-[#43682F] whitespace-nowrap">
                        {formatINR(withoutTaxVal)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-sky-700 whitespace-nowrap">
                        {taxVal > 0 ? formatINR(taxVal) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatINR(withTaxVal)}
                      </td>
                      <td className="px-3 py-2.5">
                        {isLow ? (
                          <StatusBadge status="LOW" />
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            IN STOCK
                          </span>
                        )}
                      </td>
                      <td
                        className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {p.stockQty > 0.0001 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSortInitialProductId(p.id);
                              setSortModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-[#F4F9F1] hover:bg-[#E5F1DE] text-[#43682F] border border-[#C9E2BA]"
                            title="Sort / grade bulk stock into graded products"
                          >
                            <GitBranch className="w-3 h-3" /> Sort
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openAdjustModal(p)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200"
                          title="Edit or Clear Stock Quantity (Books loss to P&L)"
                        >
                          <SlidersHorizontal className="w-3 h-3" /> Edit / Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => openStockDetail(p.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-100 hover:bg-[#E5F1DE] text-slate-700"
                        >
                          <Eye className="w-3 h-3" /> History
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={productsPagination.page}
          totalPages={productsPagination.totalPages}
          totalItems={productsPagination.totalItems}
          startItem={productsPagination.startItem}
          endItem={productsPagination.endItem}
          onPageChange={productsPagination.setPage}
          itemLabel="spices"
        />
      </div>

      {/* Stock Detail & Latest Purchase FIFO Average Drawer */}
      <ModalShell
        open={Boolean(stockDetail) || detailLoading}
        onClose={() => setStockDetail(null)}
        title={
          stockDetail
            ? `${stockDetail.product.name} — Stock & Purchase History Detail`
            : 'Loading Stock Detail...'
        }
        subtitle={
          stockDetail
            ? `${stockDetail.product.category} • Average rate calculated from latest purchases covering current stock`
            : undefined
        }
        variant="modal"
        size="2xl"
        hideFooter
      >
        {stockDetail && (
          <div className="space-y-5">
            {/* Quick Action Bar */}
            <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-600">
                Have a small leftover weight difference (e.g. 0.15 KG / 200g)? Clear or adjust it as a business loss.
              </div>
              <button
                type="button"
                onClick={() => {
                  const found = products.find((pr) => pr.id === stockDetail.product.id);
                  if (found) openAdjustModal(found);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Edit / Clear Stock
              </button>
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <KpiCard
                label="Available Stock"
                value={formatKg(stockDetail.valuation.currentStockKg)}
                subtext={`${stockDetail.purchaseHistory.length} purchase lot(s)`}
                tone="brand"
              />
              <KpiCard
                label="Avg Rate / 1 KG (Excl. Tax)"
                value={formatINR(stockDetail.valuation.fifoAvgRatePerKg)}
                subtext="Without-tax lots avg"
                tone="blue"
              />
              <KpiCard
                label="Value (Without Tax)"
                value={formatINR(stockDetail.valuation.fifoStockValue)}
                subtext="Original product rate"
                tone="brand"
              />
              <KpiCard
                label="Tax Value (GST)"
                value={formatINR(stockDetail.valuation.fifoTaxValue ?? 0)}
                subtext="Tax on active stock"
              />
              <KpiCard
                label="Total Value (Incl. Tax)"
                value={formatINR(
                  stockDetail.valuation.fifoWithTaxValue ?? stockDetail.valuation.fifoStockValue
                )}
                subtext="Without Tax + Tax"
              />
            </div>

            {/* Calculation Breakdown Banner */}
            {stockDetail.activeStockLots.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#F4F9F1] border border-[#C9E2BA] text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-[#375328]">
                  <Calculator className="w-4 h-4 text-[#689D4B]" />
                  1 KG Without-Tax Average Rate Calculation (Latest Purchases Covering{' '}
                  {formatKg(stockDetail.valuation.coveredStockKg)})
                </div>
                <div className="text-[#43682F] font-mono text-[11px] leading-relaxed break-words">
                  (
                  {stockDetail.activeStockLots
                    .map((l) => `${l.qtyInStockKg.toFixed(2)} KG × ${formatINR(l.ratePerKg)}`)
                    .join(' + ')}
                  ) = {formatINR(stockDetail.valuation.fifoStockValue)} ÷{' '}
                  {stockDetail.valuation.coveredStockKg.toFixed(2)} KG ={' '}
                  <strong className="text-slate-900">
                    {formatINR(stockDetail.valuation.fifoAvgRatePerKg)} / KG (Without Tax)
                  </strong>
                </div>
              </div>
            )}

            {/* Table 1: Latest Purchases in Current Stock */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
                Latest Purchases Making Up Current Stock ({stockDetail.activeStockLots.length} lot(s))
              </h3>
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Purchase #</th>
                      <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Date</th>
                      <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Supplier</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">Bill Qty</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">Stock Used (KG)</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">Rate / KG (Excl. Tax)</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">Without Tax (₹)</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">Tax Value (₹)</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">Total Value (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stockDetail.activeStockLots.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-6 text-center text-slate-400">
                          No stock currently available from purchase lots.
                        </td>
                      </tr>
                    ) : (
                      stockDetail.activeStockLots.map((lot) => {
                        const lotTax = lot.lotTaxValue ?? 0;
                        const lotTotal = lot.lotTotalValue ?? round2(lot.lotValueInStock + lotTax);
                        return (
                          <tr key={lot.purchaseItemId} className="bg-white">
                            <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                              {lot.invoiceNumber}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                              {formatDate(lot.invoiceDate)}
                            </td>
                            <td className="px-3 py-2.5 text-slate-800 whitespace-nowrap">
                              {lot.supplierName}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-500 whitespace-nowrap">
                              {lot.purchasedQtyKg.toFixed(2)} KG
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-bold text-[#43682F] whitespace-nowrap">
                              {lot.qtyInStockKg.toFixed(2)} KG
                              {lot.isPartialLot && (
                                <span className="ml-1 text-[10px] font-normal text-amber-700">
                                  (partial)
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">
                              {formatINR(lot.ratePerKg)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-[#43682F] whitespace-nowrap">
                              {formatINR(lot.lotValueInStock)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-sky-700 whitespace-nowrap">
                              {lotTax > 0 ? formatINR(lotTax) : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                              {formatINR(lotTotal)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {stockDetail.activeStockLots.length > 0 && (
                    <tfoot className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                      <tr>
                        <td colSpan={4} className="px-3 py-2.5 text-right text-slate-600">
                          Current Stock Total / Excl. Tax Avg Rate:
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {stockDetail.valuation.coveredStockKg.toFixed(2)} KG
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#43682F] whitespace-nowrap">
                          {formatINR(stockDetail.valuation.fifoAvgRatePerKg)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#43682F] whitespace-nowrap">
                          {formatINR(stockDetail.valuation.fifoStockValue)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-sky-700 whitespace-nowrap">
                          {formatINR(stockDetail.valuation.fifoTaxValue ?? 0)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatINR(
                            stockDetail.valuation.fifoWithTaxValue ??
                              stockDetail.valuation.fifoStockValue
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Table 2: Complete Purchase History */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
                  Full Purchase History (Newest First)
                </h3>
                <DatePeriodFilter
                  value={historyDateFilter}
                  onChange={setHistoryDateFilter}
                  monthOptions={historyMonthOptions}
                />
              </div>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold">Purchase #</th>
                      <th className="text-left px-3 py-2 font-semibold">Date</th>
                      <th className="text-left px-3 py-2 font-semibold">Supplier</th>
                      <th className="text-right px-3 py-2 font-semibold">Purchased Qty</th>
                      <th className="text-right px-3 py-2 font-semibold">Rate / KG</th>
                      <th className="text-left px-3 py-2 font-semibold">Lot Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHistory.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-slate-400">
                          No purchase invoices recorded for this period.
                        </td>
                      </tr>
                    ) : (
                      historyPagination.paginatedItems.map((lot) => (
                        <tr key={lot.purchaseItemId} className="bg-white">
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            {lot.invoiceNumber}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{formatDate(lot.invoiceDate)}</td>
                          <td className="px-3 py-2 text-slate-800">{lot.supplierName}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {lot.purchasedQtyKg.toFixed(2)} KG ({lot.enteredQty} {lot.unit})
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-medium">
                            {formatINR(lot.ratePerKg)}
                          </td>
                          <td className="px-3 py-2">
                            {lot.inCurrentStock ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {lot.isPartialLot
                                  ? `PARTIAL (${lot.qtyInStockKg.toFixed(2)} KG LEFT)`
                                  : 'IN STOCK'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
                                SOLD / CONSUMED
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <TablePagination
                  page={historyPagination.page}
                  totalPages={historyPagination.totalPages}
                  totalItems={historyPagination.totalItems}
                  startItem={historyPagination.startItem}
                  endItem={historyPagination.endItem}
                  onPageChange={historyPagination.setPage}
                  itemLabel="purchase lots"
                />
              </div>
            </div>
          </div>
        )}
      </ModalShell>

      {/* Edit / Clear Stock Quantity Modal */}
      <ModalShell
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={adjustTarget ? `Edit / Clear Stock — ${adjustTarget.name}` : ''}
        subtitle="Adjust physical stock quantity; any stock shortage/clearance is booked as a Business Loss"
        size="md"
        error={adjustError}
        loading={adjustLoading}
        submitLabel={
          adjustPreview?.isLoss
            ? `Clear / Write Off (${formatINR(adjustPreview.valueImpact)} Loss)`
            : 'Update Stock Quantity'
        }
        onSubmit={handleAdjustSubmit}
        footerExtra={
          adjustTarget ? `Current Stock: ${formatKg(adjustTarget.stockQty)}` : undefined
        }
      >
        {adjustTarget && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs">
              <div>
                <div className="text-slate-500">Current System Stock</div>
                <div className="text-base font-bold text-slate-900 tabular-nums">
                  {formatKg(adjustTarget.stockQty)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Book Cost: {formatINR(adjustTarget.weightedAvgCost ?? adjustTarget.avgCost)} / KG
                </div>
              </div>
              {adjustTarget.stockQty > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdjustUnit('KG');
                    setNewQtyInput('0');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg"
                >
                  <Eraser className="w-3.5 h-3.5" /> Clear Stock to 0 (Loss)
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Physical Stock Quantity *
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={newQtyInput}
                  onChange={(e) => setNewQtyInput(e.target.value)}
                  placeholder="Enter new qty (e.g. 0 to clear)"
                  required
                  autoFocus
                  className="w-full px-3 py-2 text-sm font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
                <Dropdown
                  value={adjustUnit}
                  onChange={(val) => {
                    const nextUnit = val as 'KG' | 'Gram';
                    const currentVal = Number(newQtyInput);
                    if (Number.isFinite(currentVal) && newQtyInput.trim() !== '') {
                      if (adjustUnit === 'KG' && nextUnit === 'Gram') {
                        setNewQtyInput(String(Math.round(currentVal * 1000)));
                      } else if (adjustUnit === 'Gram' && nextUnit === 'KG') {
                        setNewQtyInput(String(currentVal / 1000));
                      }
                    }
                    setAdjustUnit(nextUnit);
                  }}
                  searchable={false}
                  options={[
                    { value: 'KG', label: 'KG' },
                    { value: 'Gram', label: 'Gram (g)' },
                  ]}
                />
              </div>
            </div>

            {adjustPreview && adjustPreview.valid && Math.abs(adjustPreview.diffKg) >= 0.0001 && (
              <div
                className={`p-3 rounded-lg border text-xs space-y-1 ${
                  adjustPreview.isLoss
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <div className="flex justify-between">
                  <span>Stock Change:</span>
                  <span className="font-bold tabular-nums">
                    {adjustPreview.diffKg > 0 ? '+' : ''}
                    {adjustPreview.diffKg.toFixed(3)} KG (Final: {adjustPreview.newQtyKg.toFixed(3)} KG)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>
                    {adjustPreview.isLoss
                      ? 'Booked as Business Loss (Operating Expense):'
                      : 'Inventory Gain Adjustment:'}
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatINR(adjustPreview.valueImpact)}
                  </span>
                </div>
                <div className="text-[11px] opacity-80 pt-1 border-t border-current/15">
                  {adjustPreview.isLoss
                    ? 'Double-entry: Debits Operating Expenses (Loss) & Credits Inventory Asset. Cash is unchanged.'
                    : 'Double-entry: Debits Inventory Asset & Credits Operating Expenses offset.'}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason / Note</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Weighing difference / moisture loss (0.20 KG)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
              />
            </div>
          </div>
        )}
      </ModalShell>

      <SortStockModal
        open={sortModalOpen}
        initialSourceProductId={sortInitialProductId}
        products={products}
        onClose={() => setSortModalOpen(false)}
      />
    </div>
  );
}
