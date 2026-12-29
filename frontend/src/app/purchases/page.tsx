'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Printer, ArrowUpRight, Eye, Pencil, Trash2, Lock } from 'lucide-react';
import { apiDelete, apiGet } from '@/lib/api';
import { formatDate, formatINR, isWithin24Hours } from '@/lib/format';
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
  isAdminMirror?: boolean;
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
    product: { id: number; name: string };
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
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PurchaseInvoice | null>(null);
  const [printInvoice, setPrintInvoice] = useState<PrintableInvoice | null>(null);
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

  const monthOptions = useMonthOptions(useMemo(() => invoices.map((i) => i.invoiceDate), [invoices]));

  const periodFiltered = useMemo(() => {
    return invoices.filter((inv) => matchesDatePeriod(inv.invoiceDate, dateFilter));
  }, [invoices, dateFilter]);

  const filtered = useMemo(() => {
    return periodFiltered.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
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
  }, [periodFiltered, statusFilter, search]);

  const pagination = usePagination(filtered, 10, [statusFilter, search, dateFilter]);

  const kpis = useMemo(() => {
    const totalPurchased = periodFiltered.reduce((s, i) => s + i.totalAmount, 0);
    const totalPaid = periodFiltered.reduce((s, i) => s + i.paidAmount, 0);
    const totalDue = periodFiltered.reduce((s, i) => s + i.balanceDue, 0);
    return { totalPurchased, totalPaid, totalDue, count: periodFiltered.length };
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Total Purchases" value={formatINR(kpis.totalPurchased)} tone="brand" />
        <KpiCard label="Paid to Suppliers" value={formatINR(kpis.totalPaid)} />
        <KpiCard label="Payable Balance Due" value={formatINR(kpis.totalDue)} tone="rose" />
        <KpiCard label="Purchase Bills" value={String(kpis.count)} subtext="Stock-in vouchers" />
      </div>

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
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Purchase #</th>
                <th className="text-left px-3 py-2.5 font-semibold">Date</th>
                <th className="text-left px-3 py-2.5 font-semibold">Supplier</th>
                <th className="text-left px-3 py-2.5 font-semibold">Vendor Bill #</th>
                <th className="text-left px-3 py-2.5 font-semibold">Status</th>
                <th className="text-right px-3 py-2.5 font-semibold">Total Amount</th>
                <th className="text-right px-3 py-2.5 font-semibold">Paid</th>
                <th className="text-right px-3 py-2.5 font-semibold">Balance Due</th>
                <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    Loading purchase invoices...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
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
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      <div className="flex items-center gap-1.5">
                        <span>{inv.invoiceNumber}</span>
                        {inv.isAdminMirror && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                              inv.withTax
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {inv.withTax ? 'Tax' : 'No-Tax Top 5'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{formatDate(inv.invoiceDate)}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-800">{inv.supplier.name}</td>
                    <td className="px-3 py-2.5 text-slate-500">{inv.supplierBillNo || '—'}</td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                      {formatINR(inv.totalAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">
                      {formatINR(inv.paidAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-rose-700">
                      {formatINR(inv.balanceDue)}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {inv.balanceDue > 0.005 && !inv.isAdminMirror && (
                        <button
                          type="button"
                          onClick={() =>
                            openModal('PURCHASE_PAYMENT', {
                              supplierId: inv.supplierId,
                              purchaseInvoiceId: inv.id,
                            })
                          }
                          className="px-2 py-1 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded hover:bg-amber-100"
                        >
                          Pay
                        </button>
                      )}
                      {isWithin24Hours(inv.createdAt) && !inv.isAdminMirror && (
                        <button
                          type="button"
                          onClick={() => openModal('EDIT_PURCHASE', { purchaseInvoiceId: inv.id })}
                          className="p-1 text-slate-500 hover:text-[#43682F] inline-flex items-center"
                          title="Edit Invoice (within 24h)"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!inv.isAdminMirror && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(inv);
                          }}
                          className="p-1 text-slate-500 hover:text-rose-600 inline-flex items-center"
                          title="Delete & Reverse Invoice"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPrintInvoice(toPrintable(inv))}
                        className="p-1 text-slate-500 hover:text-slate-900 inline-flex items-center"
                        title="Print"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelected(inv)}
                        className="p-1 text-slate-500 hover:text-slate-900 inline-flex items-center"
                        title="View Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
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
                <span className="text-xs text-slate-600">
                  Total: <strong className="text-slate-900">{formatINR(selected.totalAmount)}</strong> •
                  Due: <strong className="text-rose-700">{formatINR(selected.balanceDue)}</strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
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
                        <td className="px-3 py-2 text-right tabular-nums">
                          {selected.withTax ? `${it.taxPercent}%` : '—'}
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
        )}
      </ModalShell>

      <InvoicePrintModal invoice={printInvoice} onClose={() => setPrintInvoice(null)} />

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
