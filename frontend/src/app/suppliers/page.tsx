'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Truck, Printer, ArrowUpRight, Pencil } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard, StatusBadge } from '@/components/ui/StatusBadge';
import { ModalShell } from '@/components/ui/ModalShell';
import { TablePagination, usePagination } from '@/components/ui/TablePagination';
import {
  DatePeriodFilter,
  DatePeriodState,
  DEFAULT_DATE_PERIOD,
  matchesDatePeriod,
  useMonthOptions,
} from '@/components/ui/DatePeriodFilter';

interface SupplierSummary {
  id: number;
  name: string;
  phone?: string | null;
  address?: string | null;
  gstin?: string | null;
  openingBalance: number;
  invoiceCount: number;
  totalPurchased: number;
  totalPaid: number;
  balanceDue: number;
}

interface Supplier360 {
  supplier: SupplierSummary;
  summary: {
    totalPurchased: number;
    totalPaid: number;
    netBalanceDue: number;
    pendingInvoicesCount: number;
  };
  ledger: Array<{
    id: string;
    date: string;
    type: 'OPENING' | 'INVOICE' | 'PAYMENT';
    refNumber: string;
    description: string;
    status?: string;
    billed: number;
    paid: number;
    runningBalance: number;
  }>;
}

export default function SuppliersPage() {
  const { refreshTick, openModal, showToast } = useApp();
  const [suppliers, setSuppliers] = useState<SupplierSummary[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [detail, setDetail] = useState<Supplier360 | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailDateFilter, setDetailDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);

  useEffect(() => {
    apiGet<SupplierSummary[]>('/api/suppliers')
      .then(setSuppliers)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load suppliers', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, showToast]);

  useEffect(() => {
    if (!detail) return;
    apiGet<Supplier360>(`/api/suppliers/${detail.supplier.id}/ledger`)
      .then(setDetail)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to refresh supplier ledger', 'error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const openSupplier360 = async (id: number) => {
    setDetailDateFilter(DEFAULT_DATE_PERIOD);
    setDetailLoading(true);
    try {
      const data = await apiGet<Supplier360>(`/api/suppliers/${id}/ledger`);
      setDetail(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load supplier ledger', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const filtered = useMemo(() => {
    if (!search.trim()) return suppliers;
    const s = search.toLowerCase();
    return suppliers.filter(
      (sup) =>
        sup.name.toLowerCase().includes(s) ||
        (sup.phone || '').toLowerCase().includes(s) ||
        (sup.address || '').toLowerCase().includes(s)
    );
  }, [suppliers, search]);

  const suppliersPagination = usePagination(filtered, 10, [search]);

  const detailMonthOptions = useMonthOptions((detail?.ledger || []).map((r) => r.date));

  const filteredDetailLedger = useMemo(() => {
    const rows = detail?.ledger || [];
    return rows.filter((r) => matchesDatePeriod(r.date, detailDateFilter));
  }, [detail, detailDateFilter]);

  const detailPagination = usePagination(filteredDetailLedger, 10, [
    detail?.supplier.id,
    detailDateFilter,
  ]);

  const kpis = useMemo(() => {
    const purchased = suppliers.reduce((s, c) => s + c.totalPurchased, 0);
    const paid = suppliers.reduce((s, c) => s + c.totalPaid, 0);
    const due = suppliers.reduce((s, c) => s + c.balanceDue, 0);
    return { count: suppliers.length, purchased, paid, due };
  }, [suppliers]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Suppliers Directory & 360° Ledgers</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any supplier row to view all procurement bills, vendor payments & running payable balance
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal('NEW_SUPPLIER')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" /> Add Supplier
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Suppliers"
          value={String(kpis.count)}
          icon={<Truck className="w-4 h-4 text-[#689D4B]" />}
        />
        <KpiCard label="Total Purchased" value={formatINR(kpis.purchased)} tone="brand" />
        <KpiCard label="Total Paid" value={formatINR(kpis.paid)} />
        <KpiCard label="Net Payable Due" value={formatINR(kpis.due)} tone="rose" />
      </div>

      {/* Search Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search supplier name, phone, or estate location..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
      </div>

      {/* Suppliers Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[820px] text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Supplier Name</th>
                <th className="text-left px-3 py-2.5 font-semibold">Phone</th>
                <th className="text-left px-3 py-2.5 font-semibold">Address</th>
                <th className="text-right px-3 py-2.5 font-semibold">Bills</th>
                <th className="text-right px-3 py-2.5 font-semibold">Total Purchased</th>
                <th className="text-right px-3 py-2.5 font-semibold">Paid</th>
                <th className="text-right px-3 py-2.5 font-semibold">Balance Due</th>
                <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    Loading suppliers...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    No suppliers found.
                  </td>
                </tr>
              ) : (
                suppliersPagination.paginatedItems.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => openSupplier360(s.id)}
                    className="hover:bg-[#F4F9F1]/60 cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{s.name}</td>
                    <td className="px-3 py-2.5 text-slate-600">{s.phone || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-xs truncate">
                      {s.address || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {s.invoiceCount}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">
                      {formatINR(s.totalPurchased)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatINR(s.totalPaid)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-bold text-rose-700 whitespace-nowrap">
                      {formatINR(s.balanceDue)}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          openModal('EDIT_SUPPLIER', {
                            supplierData: {
                              id: s.id,
                              name: s.name,
                              phone: s.phone,
                              gstin: s.gstin,
                              address: s.address,
                            },
                          })
                        }
                        className="p-1.5 text-slate-500 hover:text-[#43682F] hover:bg-[#F4F9F1] rounded inline-flex items-center"
                        title="Edit Supplier Details"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={suppliersPagination.page}
          totalPages={suppliersPagination.totalPages}
          totalItems={suppliersPagination.totalItems}
          startItem={suppliersPagination.startItem}
          endItem={suppliersPagination.endItem}
          onPageChange={suppliersPagination.setPage}
          itemLabel="suppliers"
        />
      </div>

      {/* Supplier 360° Detail Drawer */}
      <ModalShell
        open={Boolean(detail) || detailLoading}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.supplier.name} — Supplier 360° Ledger` : 'Loading Supplier Ledger...'}
        subtitle={
          detail
            ? `${detail.supplier.phone || 'No phone'} • ${detail.supplier.address || 'No address'}`
            : undefined
        }
        variant="modal"
        size="2xl"
        hideFooter
      >
        {detail && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <KpiCard label="Total Purchased" value={formatINR(detail.summary.totalPurchased)} />
              <KpiCard
                label="Total Paid"
                value={formatINR(detail.summary.totalPaid)}
                tone="brand"
              />
              <KpiCard
                label="Net Balance Payable"
                value={formatINR(detail.summary.netBalanceDue)}
                tone={detail.summary.netBalanceDue > 0 ? 'rose' : 'default'}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openModal('PURCHASE_PAYMENT', { supplierId: detail.supplier.id })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" /> + Make Payment
                </button>
                <button
                  type="button"
                  onClick={() => openModal('NEW_PURCHASE', { supplierId: detail.supplier.id })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  + New Purchase
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openModal('EDIT_SUPPLIER', {
                      supplierData: {
                        id: detail.supplier.id,
                        name: detail.supplier.name,
                        phone: detail.supplier.phone,
                        gstin: detail.supplier.gstin,
                        address: detail.supplier.address,
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit Supplier
                </button>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" /> Print Statement
              </button>
            </div>

            <div className="no-print">
              <DatePeriodFilter
                value={detailDateFilter}
                onChange={setDetailDateFilter}
                monthOptions={detailMonthOptions}
              />
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold">Date</th>
                    <th className="text-left px-3 py-2 font-semibold">Ref #</th>
                    <th className="text-left px-3 py-2 font-semibold">Transaction Particulars</th>
                    <th className="text-left px-2 py-2 font-semibold">Status</th>
                    <th className="text-right px-3 py-2 font-semibold">Purchased (+)</th>
                    <th className="text-right px-3 py-2 font-semibold">Paid (-)</th>
                    <th className="text-right px-3 py-2 font-semibold">Running Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDetailLedger.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-400">
                        No transactions recorded for this period.
                      </td>
                    </tr>
                  ) : (
                    detailPagination.paginatedItems.map((row) => (
                      <tr key={row.id} className="bg-white">
                        <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                          {formatDate(row.date)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                          {row.refNumber}
                        </td>
                        <td className="px-3 py-2.5 text-slate-800">{row.description}</td>
                        <td className="px-2 py-2.5">
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">
                          {row.billed > 0 ? formatINR(row.billed) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 font-medium">
                          {row.paid > 0 ? formatINR(row.paid) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-slate-900">
                          {formatINR(row.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <TablePagination
                page={detailPagination.page}
                totalPages={detailPagination.totalPages}
                totalItems={detailPagination.totalItems}
                startItem={detailPagination.startItem}
                endItem={detailPagination.endItem}
                onPageChange={detailPagination.setPage}
                itemLabel="entries"
              />
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
}
