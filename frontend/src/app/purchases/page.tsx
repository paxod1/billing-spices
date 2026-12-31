'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Printer, ArrowUpRight, Eye, Pencil, Trash2, Lock, FileCheck2 } from 'lucide-react';
import { apiDelete, apiGet, apiPatch } from '@/lib/api';
import { formatDate, formatINR, isWithin24Hours, round2 } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard, StatusBadge } from '@/components/ui/StatusBadge';
import { Dropdown } from '@/components/ui/Dropdown';
import { ActionMenu } from '@/components/ui/ActionMenu';
import {
  formatGstMonthShort,
  GstFiledSummaryPanel,
  GstFilingCell,
  GstFilingModal,
  GstFilingTarget,
  TaxAmountCell,
  useGstFiledMonthOptions,
} from '@/components/ui/GstFilingControl';
import { ModalShell } from '@/components/ui/ModalShell';
import { TablePagination, usePagination } from '@/components/ui/TablePagination';
import {
  DatePeriodFilter,
  DatePeriodState,
  DEFAULT_DATE_PERIOD,
  matchesDatePeriod,
  useMonthOptions,
} from '@/components/ui/DatePeriodFilter';
import { InvoicePrintModal, PrintableInvoice } from '@/components/modals/InvoicePrintModal';

interface PurchaseInvoice {
  id: number;
  invoiceNumber: string;
  supplierBillNo?: string | null;
  invoiceDate: string;
  supplierId: number;
  companyAddress: string;
  supplierAddress?: string | null;
  withTax: boolean;
  taxType: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  advanceApplied?: number;
  paidAmount: number;
  balanceDue: number;
  status: string;
  gstFiled: boolean;
  gstFiledMonth?: string | null;
  createdAt: string;
  notes?: string | null;
  supplier: {
    id: number;
    name: string;
    phone?: string | null;
    gstin?: string | null;
    address?: string | null;
  };
  items: Array<{
    id: number;
    unit: string;
    enteredQty: number;
    qtyKg: number;
    ratePerKg: number;
    taxPercent: number;
    taxAmount: number;
    lineTotal: number;
    product: { id: number; name: string; sku?: string | null; category?: string | null };
  }>;
  payments: Array<{
    id: number;
    paymentNumber: string;
    paymentDate: string;
    amount: number;
    account: { name: string };
  }>;
}

export default function PurchasesPage() {
  const { refreshTick, openModal, triggerRefresh, showToast } = useApp();
  const [invoices, setInvoices] = useState<PurchaseInvoice[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [taxFilter, setTaxFilter] = useState('ALL');
  const [gstMonthFilter, setGstMonthFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PurchaseInvoice | null>(null);
  const [printInvoice, setPrintInvoice] = useState<PrintableInvoice | null>(null);
  const [gstTarget, setGstTarget] = useState<GstFilingTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseInvoice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<PurchaseInvoice[]>('/api/purchases')
      .then((rows) => {
        setInvoices(rows);
        setSelected((prev) => (prev ? rows.find((r) => r.id === prev.id) || null : null));
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load purchase invoices', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, showToast]);

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await apiDelete<{
        invoiceNumber: string;
        reversedPaidAmount: number;
      }>(`/api/purchases/${deleteTarget.id}`);
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
      triggerRefresh();
      showToast(
        res.reversedPaidAmount > 0
          ? `Deleted ${res.invoiceNumber} • Reversed ${formatINR(res.reversedPaidAmount)}, stock & ledger`
          : `Deleted ${res.invoiceNumber} & reversed stock & ledger`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete purchase invoice';
      setDeleteError(msg);
      showToast(msg, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveGstFiling = async (payload: {
    id: number;
    gstFiled: boolean;
    gstFiledMonth: string | null;
  }) => {
    const updated = await apiPatch<{
      id: number;
      invoiceNumber: string;
      gstFiled: boolean;
      gstFiledMonth?: string | null;
    }>(`/api/purchases/${payload.id}/gst-filing`, {
      gstFiled: payload.gstFiled,
      gstFiledMonth: payload.gstFiledMonth,
    });
    setInvoices((prev) =>
      prev.map((row) =>
        row.id === updated.id
          ? { ...row, gstFiled: updated.gstFiled, gstFiledMonth: updated.gstFiledMonth }
          : row
      )
    );
    setSelected((prev) =>
      prev && prev.id === updated.id
        ? { ...prev, gstFiled: updated.gstFiled, gstFiledMonth: updated.gstFiledMonth }
        : prev
    );
    showToast(
      updated.gstFiled
        ? `${updated.invoiceNumber} marked GST Filed (${formatGstMonthShort(updated.gstFiledMonth)})`
        : `${updated.invoiceNumber} marked GST Pending`
    );
  };

  const handleBulkGstFiling = async (payload: {
    invoiceIds: number[];
    gstFiled: boolean;
    gstFiledMonth: string;
  }) => {
    const res = await apiPatch<{
      updatedCount: number;
      gstFiled: boolean;
      gstFiledMonth: string | null;
    }>('/api/purchases/gst-filing/bulk', payload);
    const idSet = new Set(payload.invoiceIds);
    setInvoices((prev) =>
      prev.map((row) =>
        idSet.has(row.id)
          ? { ...row, gstFiled: res.gstFiled, gstFiledMonth: res.gstFiledMonth }
          : row
      )
    );
    showToast(
      `Marked ${res.updatedCount} purchase bill(s) GST Filed (${formatGstMonthShort(res.gstFiledMonth)})`
    );
  };

  const toGstTarget = (inv: PurchaseInvoice): GstFilingTarget => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: inv.invoiceDate,
    partyName: inv.supplier.name,
    withTax: inv.withTax,
    taxType: inv.taxType,
    subtotal: inv.subtotal,
    taxAmount: inv.taxAmount,
    totalAmount: inv.totalAmount,
    gstFiled: inv.gstFiled,
    gstFiledMonth: inv.gstFiledMonth,
  });

  const monthOptions = useMonthOptions(useMemo(() => invoices.map((i) => i.invoiceDate), [invoices]));
  const gstFiledMonthOptions = useGstFiledMonthOptions(invoices);

  const periodFiltered = useMemo(() => {
    return invoices.filter((inv) => matchesDatePeriod(inv.invoiceDate, dateFilter));
  }, [invoices, dateFilter]);

  const filtered = useMemo(() => {
    return periodFiltered.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (taxFilter === 'WITH_TAX' && !inv.withTax) return false;
      if (taxFilter === 'NO_TAX' && inv.withTax) return false;
      if (taxFilter === 'GST_FILED' && (!inv.withTax || !inv.gstFiled)) return false;
      if (taxFilter === 'GST_PENDING' && (!inv.withTax || inv.gstFiled)) return false;
      if (
        gstMonthFilter !== 'ALL' &&
        (!inv.withTax || !inv.gstFiled || inv.gstFiledMonth !== gstMonthFilter)
      ) {
        return false;
      }
      if (search.trim()) {
        const s = search.toLowerCase();
        return (
          inv.invoiceNumber.toLowerCase().includes(s) ||
          (inv.supplierBillNo || '').toLowerCase().includes(s) ||
          inv.supplier.name.toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [periodFiltered, statusFilter, taxFilter, gstMonthFilter, search]);

  const pagination = usePagination(filtered, 10, [statusFilter, taxFilter, gstMonthFilter, search, dateFilter]);

  const kpis = useMemo(() => {
    const totalWithoutTax = round2(periodFiltered.reduce((s, i) => s + i.subtotal, 0));
    const totalTax = round2(periodFiltered.reduce((s, i) => s + (i.withTax ? i.taxAmount : 0), 0));
    const totalPurchased = round2(periodFiltered.reduce((s, i) => s + i.totalAmount, 0));
    const totalPaid = round2(periodFiltered.reduce((s, i) => s + i.paidAmount, 0));
    const totalDue = round2(periodFiltered.reduce((s, i) => s + i.balanceDue, 0));
    const taxBillCount = periodFiltered.filter((i) => i.withTax).length;
    return {
      totalWithoutTax,
      totalTax,
      totalPurchased,
      totalPaid,
      totalDue,
      taxBillCount,
      count: periodFiltered.length,
    };
  }, [periodFiltered]);

  const toPrintable = (inv: PurchaseInvoice): PrintableInvoice => ({
    kind: 'PURCHASE',
    invoiceNumber: inv.invoiceNumber,
    supplierBillNo: inv.supplierBillNo,
    invoiceDate: inv.invoiceDate,
    partyName: inv.supplier.name,
    partyPhone: inv.supplier.phone,
    partyGstin: inv.supplier.gstin,
    partyAddress: inv.supplierAddress || inv.supplier.address,
    companyAddress: inv.companyAddress,
    withTax: inv.withTax,
    taxType: inv.taxType,
    subtotal: inv.subtotal,
    taxAmount: inv.taxAmount,
    totalAmount: inv.totalAmount,
    paidAmount: inv.paidAmount,
    balanceDue: inv.balanceDue,
    status: inv.status,
    notes: inv.notes,
    items: inv.items.map((it) => ({
      id: it.id,
      productName: it.product.name,
      hsnCode: it.product.sku,
      productCategory: it.product.category,
      unit: it.unit,
      enteredQty: it.enteredQty,
      qtyKg: it.qtyKg,
      ratePerKg: it.ratePerKg,
      taxPercent: it.taxPercent,
      taxAmount: it.taxAmount,
      lineTotal: it.lineTotal,
    })),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Purchases & Vendor Payments</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Record spice procurement from estates & auctions, update weighted stock cost, and settle vendor dues
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openModal('PURCHASE_PAYMENT')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 hover:border-slate-400 rounded-lg text-slate-700"
          >
            <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />
            Pay Supplier
          </button>
          <button
            type="button"
            onClick={() => openModal('NEW_PURCHASE')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> New Purchase Invoice
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4">
        <KpiCard
          label="Purchases (Without Tax)"
          value={formatINR(kpis.totalWithoutTax)}
          subtext={`Stock cost • ${kpis.count} bill(s)`}
          tone="brand"
        />
        <KpiCard
          label="Input Tax (GST Credit)"
          value={formatINR(kpis.totalTax)}
          subtext={`${kpis.taxBillCount} GST bill(s)`}
          tone="blue"
        />
        <KpiCard
          label="Total Purchases (With Tax)"
          value={formatINR(kpis.totalPurchased)}
          subtext="Without Tax + Tax"
        />
        <KpiCard
          label="Paid to Suppliers"
          value={formatINR(kpis.totalPaid)}
          subtext="Payments settled"
        />
        <KpiCard
          label="Payable Balance Due"
          value={formatINR(kpis.totalDue)}
          subtext="Pending to suppliers"
          tone="rose"
        />
      </div>

      {/* GST Filed Monthly Turnover Summary */}
      <GstFiledSummaryPanel
        kind="PURCHASE"
        invoices={invoices}
        selectedFiledMonth={gstMonthFilter}
        onSelectFiledMonth={setGstMonthFilter}
        onBulkFileMonth={handleBulkGstFiling}
      />

      {/* Search & Filter Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search purchase #, vendor bill #, or supplier..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
        <DatePeriodFilter value={dateFilter} onChange={setDateFilter} monthOptions={monthOptions} />
        <div className="w-40">
          <Dropdown
            value={taxFilter}
            onChange={setTaxFilter}
            options={[
              { value: 'ALL', label: 'All Tax Types' },
              { value: 'WITH_TAX', label: 'With GST Only' },
              { value: 'NO_TAX', label: 'No Tax Only' },
              { value: 'GST_FILED', label: 'GST Filed' },
              { value: 'GST_PENDING', label: 'GST Pending' },
            ]}
          />
        </div>
        {gstFiledMonthOptions.length > 1 && (
          <div className="w-44">
            <Dropdown
              value={gstMonthFilter}
              onChange={setGstMonthFilter}
              options={gstFiledMonthOptions}
              placeholder="All Filed Months"
            />
          </div>
        )}
        <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
          {['ALL', 'UNPAID', 'PARTIAL', 'PAID'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[1220px] text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">Purchase #</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Date</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Supplier</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Vendor Bill #</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Without Tax</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Tax / GST</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">GST Filed?</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">Status</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Total Amount</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Paid</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">Balance Due</th>
                <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={12} className="p-8 text-center text-slate-400">
                    Loading purchase invoices...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-8 text-center text-slate-400">
                    No matching purchase invoices found.
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => setSelected(inv)}
                    className="hover:bg-slate-50/80 cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                      {formatDate(inv.invoiceDate)}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-800 whitespace-nowrap max-w-[200px] truncate">
                      {inv.supplier.name}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap">
                      {inv.supplierBillNo || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 font-medium whitespace-nowrap">
                      {inv.withTax ? formatINR(inv.subtotal) : '—'}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <TaxAmountCell
                        withTax={inv.withTax}
                        taxType={inv.taxType}
                        taxAmount={inv.taxAmount}
                      />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <GstFilingCell
                        withTax={inv.withTax}
                        gstFiled={inv.gstFiled}
                        gstFiledMonth={inv.gstFiledMonth}
                        onClick={() => setGstTarget(toGstTarget(inv))}
                      />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatINR(inv.totalAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatINR(inv.paidAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-rose-700 whitespace-nowrap">
                      {formatINR(inv.balanceDue)}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ActionMenu
                        items={[
                          {
                            label: 'View Details',
                            icon: <Eye className="w-3.5 h-3.5" />,
                            onClick: () => setSelected(inv),
                          },
                          {
                            label: 'Print Voucher',
                            icon: <Printer className="w-3.5 h-3.5" />,
                            onClick: () => setPrintInvoice(toPrintable(inv)),
                          },
                          {
                            label: 'Pay Supplier',
                            icon: <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />,
                            tone: 'amber',
                            hidden: inv.balanceDue <= 0.005,
                            onClick: () =>
                              openModal('PURCHASE_PAYMENT', {
                                supplierId: inv.supplierId,
                                purchaseInvoiceId: inv.id,
                              }),
                          },
                          {
                            label: inv.gstFiled ? 'Edit GST Filing' : 'Mark GST Filed',
                            icon: <FileCheck2 className="w-3.5 h-3.5 text-[#689D4B]" />,
                            tone: 'brand',
                            hidden: !inv.withTax,
                            onClick: () => setGstTarget(toGstTarget(inv)),
                          },
                          {
                            label: 'Edit Invoice (24h)',
                            icon: <Pencil className="w-3.5 h-3.5" />,
                            dividerBefore: true,
                            hidden: !isWithin24Hours(inv.createdAt),
                            onClick: () => openModal('EDIT_PURCHASE', { purchaseInvoiceId: inv.id }),
                          },
                          {
                            label: 'Delete & Reverse',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            tone: 'danger',
                            dividerBefore: !isWithin24Hours(inv.createdAt),
                            onClick: () => {
                              setDeleteError(null);
                              setDeleteTarget(inv);
                            },
                          },
                        ]}
                      />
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
          itemLabel="purchase invoices"
        />
      </div>

      {/* Slide-over Detail Drawer */}
      <ModalShell
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Purchase Invoice ${selected.invoiceNumber}` : ''}
        subtitle={
          selected ? `${selected.supplier.name} • ${formatDate(selected.invoiceDate)}` : undefined
        }
        variant="modal"
        size="xl"
        hideFooter
      >
        {selected && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-2.5">
                <StatusBadge status={selected.status} />
                <span className="text-xs text-slate-600 tabular-nums">
                  {selected.withTax && (
                    <>
                      Without Tax: <strong className="text-slate-900">{formatINR(selected.subtotal)}</strong> •{' '}
                      GST: <strong className="text-sky-700">{formatINR(selected.taxAmount)}</strong> •{' '}
                    </>
                  )}
                  Total: <strong className="text-slate-900">{formatINR(selected.totalAmount)}</strong> •{' '}
                  Due: <strong className="text-rose-700">{formatINR(selected.balanceDue)}</strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selected.withTax && (
                  <GstFilingCell
                    withTax={selected.withTax}
                    gstFiled={selected.gstFiled}
                    gstFiledMonth={selected.gstFiledMonth}
                    onClick={() => setGstTarget(toGstTarget(selected))}
                  />
                )}
                {selected.balanceDue > 0.005 && (
                  <button
                    type="button"
                    onClick={() => {
                      const supId = selected.supplierId;
                      const invId = selected.id;
                      setSelected(null);
                      openModal('PURCHASE_PAYMENT', {
                        supplierId: supId,
                        purchaseInvoiceId: invId,
                      });
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#689D4B] text-white rounded-lg hover:bg-[#55843B]"
                  >
                    + Pay Supplier
                  </button>
                )}
                {isWithin24Hours(selected.createdAt) ? (
                  <button
                    type="button"
                    onClick={() => {
                      const invId = selected.id;
                      setSelected(null);
                      openModal('EDIT_PURCHASE', { purchaseInvoiceId: invId });
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-slate-100 text-slate-500 rounded-lg">
                    <Lock className="w-3 h-3" /> Edit Locked (&gt;24h)
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(selected);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete & Reverse
                </button>
                <button
                  type="button"
                  onClick={() => setPrintInvoice(toPrintable(selected))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Voucher
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs p-3.5 rounded-lg border border-slate-200">
              <div>
                <div className="text-[11px] font-semibold uppercase text-slate-400">Company &quot;To&quot; Address</div>
                <div className="text-slate-800 mt-0.5">{selected.companyAddress}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-slate-400">Supplier Address</div>
                <div className="text-slate-800 mt-0.5">
                  {selected.supplierAddress || selected.supplier.address || '—'}
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide mb-2">
                Purchased Spice Lots
              </h3>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left px-3 py-2">Spice</th>
                      <th className="text-right px-3 py-2">Qty</th>
                      <th className="text-right px-3 py-2">Stock Added (KG)</th>
                      <th className="text-right px-3 py-2">Rate/KG</th>
                      {selected.withTax && <th className="text-right px-3 py-2">Without Tax</th>}
                      <th className="text-right px-3 py-2">Tax</th>
                      <th className="text-right px-3 py-2">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selected.items.map((it) => (
                      <tr key={it.id}>
                        <td className="px-3 py-2 font-medium text-slate-900">{it.product.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {it.enteredQty} {it.unit}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.qtyKg.toFixed(2)} KG</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatINR(it.ratePerKg)}</td>
                        {selected.withTax && (
                          <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                            {formatINR(round2(it.lineTotal - it.taxAmount))}
                          </td>
                        )}
                        <td className="px-3 py-2 text-right tabular-nums">
                          {selected.withTax
                            ? `${it.taxPercent}% (${formatINR(it.taxAmount)})`
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {formatINR(it.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800">Purchase Bill Breakdown</div>
                <div className="flex justify-between text-slate-700 font-medium">
                  <span>Without Tax Amount (Subtotal):</span>
                  <span className="tabular-nums font-semibold text-slate-900">
                    {formatINR(selected.subtotal)}
                  </span>
                </div>
                {selected.withTax && (
                  <div className="flex justify-between text-sky-700">
                    <span>GST ({selected.taxType === 'IGST' ? 'IGST' : 'CGST + SGST'}):</span>
                    <span className="tabular-nums font-medium">{formatINR(selected.taxAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 border-t border-slate-100 font-bold text-slate-900">
                  <span>{selected.withTax ? 'With Tax Total:' : 'Grand Total:'}</span>
                  <span className="tabular-nums">{formatINR(selected.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Paid:</span>
                  <span className="tabular-nums font-medium">{formatINR(selected.paidAmount)}</span>
                </div>
                <div className="flex justify-between font-semibold text-rose-700">
                  <span>Balance Due:</span>
                  <span className="tabular-nums">{formatINR(selected.balanceDue)}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800">Supplier Payments Recorded</div>
                {selected.payments.length === 0 ? (
                  <div className="text-slate-400 py-2">No payments recorded yet.</div>
                ) : (
                  selected.payments.map((p) => (
                    <div key={p.id} className="flex justify-between py-1 border-b border-slate-100 last:border-0">
                      <span>
                        {p.paymentNumber} ({formatDate(p.paymentDate)} • {p.account.name})
                      </span>
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        {formatINR(p.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </ModalShell>

      <InvoicePrintModal invoice={printInvoice} onClose={() => setPrintInvoice(null)} />

      <GstFilingModal
        target={gstTarget}
        onClose={() => setGstTarget(null)}
        onSave={handleSaveGstFiling}
      />

      {/* 24-Hour Delete & Reverse Confirmation Modal */}
      <ModalShell
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete & Reverse ${deleteTarget.invoiceNumber}?` : ''}
        subtitle="Reverses stock, payments, advance credit & deletes dependent journal entries"
        size="md"
        error={deleteError}
        loading={deleting}
        submitLabel="Delete & Reverse Invoice"
        submitVariant="danger"
        onSubmit={handleConfirmDelete}
      >
        {deleteTarget && (
          <div className="space-y-3 text-xs text-slate-700">
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
              <p className="font-semibold">This action will automatically reverse:</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  <strong>Supplier:</strong> {deleteTarget.supplier.name} • Invoice Total:{' '}
                  <strong>{formatINR(deleteTarget.totalAmount)}</strong>
                </li>
                <li>
                  <strong>Stock Added:</strong>{' '}
                  {deleteTarget.items.map((it) => `${it.product.name} (${it.qtyKg} KG)`).join(', ')}
                </li>
                {deleteTarget.paidAmount > 0 && (
                  <li>
                    <strong>Payments & Advance:</strong> {formatINR(deleteTarget.paidAmount)} reversed
                    back to Cash/Bank & Supplier Advance
                  </li>
                )}
                <li>
                  <strong>Accounting Ledger:</strong> Dependent journal entries &amp; linked payment
                  vouchers deleted, and ledger account balances reversed
                </li>
              </ul>
            </div>
            <p className="text-[11px] text-slate-500">
              Note: If any stock from this invoice has already been sold or sorted, delete/edit the
              dependent sale first.
            </p>
          </div>
        )}
      </ModalShell>
    </div>
  );
}
