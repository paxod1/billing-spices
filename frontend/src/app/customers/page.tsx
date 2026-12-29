'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Users, Printer, ArrowDownLeft, Pencil } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatDate, formatINR, round2 } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { KpiCard, StatusBadge } from '@/components/ui/StatusBadge';
import { ModalShell } from '@/components/ui/ModalShell';
import { TablePagination, usePagination } from '@/components/ui/TablePagination';
import {
  DatePeriodFilter,
  DatePeriodState,
  DEFAULT_DATE_PERIOD,
  formatMonthKeyLabel,
  matchesDatePeriod,
  useMonthOptions,
} from '@/components/ui/DatePeriodFilter';

interface CustomerSummary {
  id: number;
  name: string;
  phone?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  gstin?: string | null;
  openingBalance: number;
  invoiceCount: number;
  totalBilled: number;
  totalReceived: number;
  balanceDue: number;
}

interface Customer360 {
  customer: CustomerSummary;
  summary: {
    totalBilled: number;
    totalReceived: number;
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
    received: number;
    runningBalance: number;
  }>;
}

export default function CustomersPage() {
  const { refreshTick, openModal, showToast, company, brand } = useApp();
  const brandName = company?.companyName || brand.companyName;
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [detail, setDetail] = useState<Customer360 | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailDateFilter, setDetailDateFilter] = useState<DatePeriodState>(DEFAULT_DATE_PERIOD);

  useEffect(() => {
    apiGet<CustomerSummary[]>('/api/customers')
      .then(setCustomers)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load customers', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshTick, showToast]);

  // Refresh open 360 drawer if refreshTick increments
  useEffect(() => {
    if (!detail) return;
    apiGet<Customer360>(`/api/customers/${detail.customer.id}/ledger`)
      .then(setDetail)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to refresh customer ledger', 'error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const openCustomer360 = async (id: number) => {
    setDetailDateFilter(DEFAULT_DATE_PERIOD);
    setDetailLoading(true);
    try {
      const data = await apiGet<Customer360>(`/api/customers/${id}/ledger`);
      setDetail(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load customer ledger', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const filtered = useMemo(() => {
    if (!search.trim()) return customers;
    const s = search.toLowerCase();
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(s) ||
        (c.phone || '').toLowerCase().includes(s) ||
        (c.billingAddress || '').toLowerCase().includes(s)
    );
  }, [customers, search]);

  const customersPagination = usePagination(filtered, 10, [search]);

  const detailMonthOptions = useMonthOptions((detail?.ledger || []).map((r) => r.date));

  const filteredDetailLedger = useMemo(() => {
    const rows = detail?.ledger || [];
    return rows.filter((r) => matchesDatePeriod(r.date, detailDateFilter));
  }, [detail, detailDateFilter]);

  const detailPagination = usePagination(filteredDetailLedger, 10, [
    detail?.customer.id,
    detailDateFilter,
  ]);

  const isDetailFiltered =
    detailDateFilter.month !== 'ALL' ||
    Boolean(detailDateFilter.startDate || detailDateFilter.endDate);

  const detailFilterDurationLabel = useMemo(() => {
    if (!isDetailFiltered) return '';
    if (detailDateFilter.startDate || detailDateFilter.endDate) {
      const formatIsoLocal = (iso: string) => {
        const [y, m, d] = iso.split('-').map(Number);
        if (!y || !m || !d) return iso;
        return formatDate(new Date(y, m - 1, d));
      };
      const start = detailDateFilter.startDate ? formatIsoLocal(detailDateFilter.startDate) : 'Beginning';
      const end = detailDateFilter.endDate ? formatIsoLocal(detailDateFilter.endDate) : 'Today';
      return `${start} to ${end}`;
    }
    if (detailDateFilter.month !== 'ALL') {
      return formatMonthKeyLabel(detailDateFilter.month);
    }
    return '';
  }, [detailDateFilter, isDetailFiltered]);

  const detailSummary = useMemo(() => {
    if (!detail) {
      return { totalBilled: 0, totalReceived: 0, netBalanceDue: 0 };
    }
    if (!isDetailFiltered) {
      return {
        totalBilled: detail.summary.totalBilled,
        totalReceived: detail.summary.totalReceived,
        netBalanceDue: detail.summary.netBalanceDue,
      };
    }
    const totalBilled = round2(filteredDetailLedger.reduce((s, r) => s + r.billed, 0));
    const totalReceived = round2(filteredDetailLedger.reduce((s, r) => s + r.received, 0));
    const netBalanceDue = round2(totalBilled - totalReceived);
    return { totalBilled, totalReceived, netBalanceDue };
  }, [detail, isDetailFiltered, filteredDetailLedger]);

  const isDetailModalOpen = Boolean(detail) || detailLoading;

  const kpis = useMemo(() => {
    const billed = customers.reduce((s, c) => s + c.totalBilled, 0);
    const received = customers.reduce((s, c) => s + c.totalReceived, 0);
    const due = customers.reduce((s, c) => s + c.balanceDue, 0);
    return { count: customers.length, billed, received, due };
  }, [customers]);

  return (
    <>
    <div className={isDetailModalOpen ? 'space-y-5 no-print' : 'space-y-5'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Customers Directory & 360° Ledgers</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any customer row to inspect their chronological invoices, receipts & printable statement
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal('NEW_CUSTOMER')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" /> Add Customer
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Customers"
          value={String(kpis.count)}
          icon={<Users className="w-4 h-4 text-[#689D4B]" />}
        />
        <KpiCard label="Total Billed" value={formatINR(kpis.billed)} tone="brand" />
        <KpiCard label="Total Received" value={formatINR(kpis.received)} />
        <KpiCard label="Net Receivable Due" value={formatINR(kpis.due)} tone="amber" />
      </div>

      {/* Search Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search customer name, phone, or city..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
      </div>

      {/* Customers Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[820px] text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Customer Name</th>
                <th className="text-left px-3 py-2.5 font-semibold">Phone</th>
                <th className="text-left px-3 py-2.5 font-semibold">Address / Location</th>
                <th className="text-right px-3 py-2.5 font-semibold">Invoices</th>
                <th className="text-right px-3 py-2.5 font-semibold">Total Billed</th>
                <th className="text-right px-3 py-2.5 font-semibold">Received</th>
                <th className="text-right px-3 py-2.5 font-semibold">Balance Due</th>
                <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    Loading customers...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    No customers found.
                  </td>
                </tr>
              ) : (
                customersPagination.paginatedItems.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => openCustomer360(c.id)}
                    className="hover:bg-[#F4F9F1]/60 cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-3 py-2.5 text-slate-600">{c.phone || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-xs truncate">
                      {c.billingAddress || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {c.invoiceCount}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">
                      {formatINR(c.totalBilled)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatINR(c.totalReceived)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-bold text-rose-700 whitespace-nowrap">
                      {formatINR(c.balanceDue)}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          openModal('EDIT_CUSTOMER', {
                            customerData: {
                              id: c.id,
                              name: c.name,
                              phone: c.phone,
                              gstin: c.gstin,
                              billingAddress: c.billingAddress,
                              shippingAddress: c.shippingAddress,
                            },
                          })
                        }
                        className="p-1.5 text-slate-500 hover:text-[#43682F] hover:bg-[#F4F9F1] rounded inline-flex items-center"
                        title="Edit Customer Details"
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
          page={customersPagination.page}
          totalPages={customersPagination.totalPages}
          totalItems={customersPagination.totalItems}
          startItem={customersPagination.startItem}
          endItem={customersPagination.endItem}
          onPageChange={customersPagination.setPage}
          itemLabel="customers"
        />
      </div>

      </div>

      {/* Customer 360° Detail Modal (Printable) */}
      <ModalShell
        open={isDetailModalOpen}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.customer.name} — Customer 360° Ledger` : 'Loading Customer Ledger...'}
        subtitle={
          detail
            ? `${detail.customer.phone || 'No phone'} • ${detail.customer.billingAddress || 'No address'}`
            : undefined
        }
        variant="modal"
        size="2xl"
        hideFooter
        printable
      >
        {detail && (
          <div className="space-y-5">
            {/* Print-Only Statement Header (Hidden on Screen) */}
            <div className="hidden print:block border-b border-slate-300 pb-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-base font-bold text-slate-900">{brandName}</div>
                  {company?.address && (
                    <div className="text-[11px] text-slate-600">{company.address}</div>
                  )}
                  <div className="text-sm font-bold text-slate-900 mt-2">
                    {detail.customer.name} — Customer 360° Ledger Statement
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {detail.customer.phone || 'No phone'} • {detail.customer.billingAddress || 'No address'}
                    {detail.customer.gstin ? ` • GSTIN: ${detail.customer.gstin}` : ''}
                  </div>
                </div>
                <div className="text-right text-[11px] text-slate-600 shrink-0">
                  <div>Printed: {formatDate(new Date())}</div>
                  {isDetailFiltered && detailFilterDurationLabel && (
                    <div className="mt-1 inline-block px-2 py-0.5 rounded border border-slate-300 bg-slate-50 font-semibold text-slate-800">
                      Duration: {detailFilterDurationLabel}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Top Summary Cards (Reflect active filter duration) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-3">
              <KpiCard
                label="Total Billed"
                value={formatINR(detailSummary.totalBilled)}
                subtext={isDetailFiltered && detailFilterDurationLabel ? detailFilterDurationLabel : undefined}
              />
              <KpiCard
                label="Total Received"
                value={formatINR(detailSummary.totalReceived)}
                tone="brand"
                subtext={isDetailFiltered && detailFilterDurationLabel ? detailFilterDurationLabel : undefined}
              />
              <KpiCard
                label="Net Balance Due"
                value={formatINR(detailSummary.netBalanceDue)}
                tone={detailSummary.netBalanceDue > 0 ? 'rose' : 'default'}
                subtext={
                  isDetailFiltered && detailFilterDurationLabel
                    ? `Period Net • All-time Due: ${formatINR(detail.summary.netBalanceDue)}`
                    : undefined
                }
              />
            </div>

            {/* Quick Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openModal('SALES_PAYMENT', { customerId: detail.customer.id })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" /> + Receive Payment
                </button>
                <button
                  type="button"
                  onClick={() => openModal('NEW_SALE', { customerId: detail.customer.id })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  + New Sale
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openModal('EDIT_CUSTOMER', {
                      customerData: {
                        id: detail.customer.id,
                        name: detail.customer.name,
                        phone: detail.customer.phone,
                        gstin: detail.customer.gstin,
                        billingAddress: detail.customer.billingAddress,
                        shippingAddress: detail.customer.shippingAddress,
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit Customer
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

            {/* Interactive Paginated Ledger Table (Screen Only) */}
            <div className="border border-slate-200 rounded-lg overflow-hidden no-print">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold">Date</th>
                    <th className="text-left px-3 py-2 font-semibold">Ref #</th>
                    <th className="text-left px-3 py-2 font-semibold">Transaction Particulars</th>
                    <th className="text-left px-2 py-2 font-semibold">Status</th>
                    <th className="text-right px-3 py-2 font-semibold">Billed (+)</th>
                    <th className="text-right px-3 py-2 font-semibold">Received (-)</th>
                    <th className="text-right px-3 py-2 font-semibold">Running Balance</th>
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
                          {row.received > 0 ? formatINR(row.received) : '—'}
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

            {/* Complete Multi-Page Ledger Table (Print Only — includes all filtered rows across pages) */}
            <div className="hidden print:block border border-slate-300 rounded-lg overflow-visible">
              <table className="w-full text-[11px] print-table">
                <thead className="bg-slate-100 border-b border-slate-300 text-slate-700">
                  <tr>
                    <th className="text-left px-2 py-2 font-semibold whitespace-nowrap">Date</th>
                    <th className="text-left px-2 py-2 font-semibold whitespace-nowrap">Ref #</th>
                    <th className="text-left px-2 py-2 font-semibold">Transaction Particulars</th>
                    <th className="text-left px-2 py-2 font-semibold whitespace-nowrap">Status</th>
                    <th className="text-right px-2 py-2 font-semibold whitespace-nowrap">Billed (+)</th>
                    <th className="text-right px-2 py-2 font-semibold whitespace-nowrap">Received (-)</th>
                    <th className="text-right px-2 py-2 font-semibold whitespace-nowrap">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredDetailLedger.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-5 text-center text-slate-500">
                        No transactions recorded for this period.
                      </td>
                    </tr>
                  ) : (
                    filteredDetailLedger.map((row) => (
                      <tr key={row.id} className="bg-white">
                        <td className="px-2 py-1.5 text-slate-700 whitespace-nowrap">
                          {formatDate(row.date)}
                        </td>
                        <td className="px-2 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                          {row.refNumber}
                        </td>
                        <td className="px-2 py-1.5 text-slate-800">{row.description}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-slate-900 whitespace-nowrap">
                          {row.billed > 0 ? formatINR(row.billed) : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-emerald-700 font-medium whitespace-nowrap">
                          {row.received > 0 ? formatINR(row.received) : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                          {formatINR(row.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ModalShell>
    </>
  );
}
