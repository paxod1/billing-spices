'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { WalletCards, Sparkles } from 'lucide-react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { apiGet, apiPost } from '@/lib/api';
import { formatDate, formatINR, round2, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

interface Customer {
  id: number;
  name: string;
  createdAt?: string;
  openingBalance?: number;
  openingPaidAmount?: number;
  openingBalanceDue?: number;
  advanceBalance?: number;
  balanceDue?: number;
}

interface SalesInvoice {
  id: number;
  invoiceNumber: string;
  customerId: number;
  customer: { id: number; name: string };
  invoiceDate: string;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: string;
}

interface SalesPaymentResponse {
  customerId: number;
  customerName: string;
  totalReceived: number;
  settledTotal: number;
  advanceAdded: number;
  remainingPendingTotal: number;
  newCustomerAdvanceBalance: number;
}

export function SalesPaymentModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast, cashInHand, bankBalance } =
    useApp();
  const open = activeModal === 'SALES_PAYMENT';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');

  const [paymentDate, setPaymentDate] = useState(toDateInputValue());
  const [amount, setAmount] = useState('');
  const [accountCode, setAccountCode] = useState<'1000' | '1010'>('1000');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPaymentDate(toDateInputValue());
    setAccountCode('1000');
    setNotes('');
    setAmount('');
    setSelectedCustomerId(modalPayload.customerId ? String(modalPayload.customerId) : '');

    Promise.all([apiGet<Customer[]>('/api/customers'), apiGet<SalesInvoice[]>('/api/sales')])
      .then(([custs, invs]) => {
        setCustomers(custs);
        const pending = invs
          .filter((i) => i.balanceDue > 0.005)
          .sort(
            (a, b) =>
              new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime() || a.id - b.id
          );
        setInvoices(pending);

        if (modalPayload.salesInvoiceId) {
          const found = pending.find((p) => p.id === modalPayload.salesInvoiceId);
          if (found) {
            setSelectedCustomerId(String(found.customerId));
          }
        }
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : 'Failed to load pending sales invoices';
        setError(msg);
        showToast(msg, 'error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, modalPayload.customerId, modalPayload.salesInvoiceId]);

  const selectedCustomer = useMemo(() => {
    return customers.find((c) => String(c.id) === selectedCustomerId) || null;
  }, [customers, selectedCustomerId]);

  // All pending invoices for the chosen customer sorted oldest -> newest (FIFO)
  const customerPendingInvoices = useMemo(() => {
    if (!selectedCustomerId) return [];
    return invoices
      .filter((i) => String(i.customerId) === selectedCustomerId)
      .sort(
        (a, b) =>
          new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime() || a.id - b.id
      );
  }, [invoices, selectedCustomerId]);

  const openingDue = useMemo(() => {
    return round2(Math.max(0, selectedCustomer?.openingBalanceDue || 0));
  }, [selectedCustomer]);

  const invoicesPendingTotal = useMemo(() => {
    return round2(customerPendingInvoices.reduce((s, inv) => s + inv.balanceDue, 0));
  }, [customerPendingInvoices]);

  const totalPending = useMemo(() => {
    return round2(openingDue + invoicesPendingTotal);
  }, [openingDue, invoicesPendingTotal]);

  const typedAmount = useMemo(() => {
    const n = Number(amount);
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  }, [amount]);

  // Live FIFO allocation preview (Opening Balance first, then oldest invoice -> newest invoice) + excess advance calculation
  const allocationPreview = useMemo(() => {
    let rem = typedAmount;

    const openingPaidNow =
      openingDue > 0.005 && rem > 0.005 ? round2(Math.min(rem, openingDue)) : 0;
    const openingNewBalance = round2(Math.max(0, openingDue - openingPaidNow));
    rem = round2(Math.max(0, rem - openingPaidNow));

    const rows = customerPendingInvoices.map((inv) => {
      const paidNow = rem > 0.005 ? round2(Math.min(rem, inv.balanceDue)) : 0;
      const newBalance = round2(Math.max(0, inv.balanceDue - paidNow));
      rem = round2(Math.max(0, rem - paidNow));
      return {
        ...inv,
        paidNow,
        newBalance,
      };
    });
    const settledTotal = round2(openingPaidNow + rows.reduce((s, r) => s + r.paidNow, 0));
    const balanceLeft = round2(Math.max(0, totalPending - settledTotal));
    const advanceCredit = round2(Math.max(0, typedAmount - totalPending));

    return {
      openingPaidNow,
      openingNewBalance,
      rows,
      settledTotal,
      balanceLeft,
      advanceCredit,
    };
  }, [openingDue, customerPendingInvoices, typedAmount, totalPending]);

  const pendingByCustomer = useMemo(() => {
    const map = new Map<number, { count: number; total: number }>();
    for (const inv of invoices) {
      const prev = map.get(inv.customerId) || { count: 0, total: 0 };
      map.set(inv.customerId, {
        count: prev.count + 1,
        total: round2(prev.total + inv.balanceDue),
      });
    }
    return map;
  }, [invoices]);

  const customersWithOpeningDue = useMemo(() => {
    return customers.filter((c) => round2(c.openingBalanceDue || 0) > 0.005);
  }, [customers]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerId || !selectedCustomer) {
      const msg = 'Please select a customer.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!paymentDate) {
      const msg = 'Please select a payment date.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (typedAmount <= 0) {
      const msg = 'Please enter a receiving amount greater than zero.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await apiPost<SalesPaymentResponse>('/api/sales/payments', {
        customerId: Number(selectedCustomerId),
        paymentDate,
        amount: typedAmount,
        accountCode,
        notes: notes.trim() || undefined,
      });
      triggerRefresh();
      if (res.advanceAdded > 0 && res.settledTotal > 0) {
        showToast(
          `Received ${formatINR(res.totalReceived)} from ${selectedCustomer.name} (${formatINR(res.settledTotal)} settled + ${formatINR(res.advanceAdded)} advance credit)`
        );
      } else if (res.advanceAdded > 0) {
        showToast(
          `Recorded ${formatINR(res.advanceAdded)} Customer Advance from ${selectedCustomer.name}`
        );
      } else {
        showToast(
          `Received ${formatINR(res.totalReceived)} from ${selectedCustomer.name} & updated Cash`
        );
      }
      closeModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to record sales receipt';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={closeModal}
      title="Sales Payment (Customer Receipt)"
      subtitle="Collect money by customer: settles oldest pending invoices first; extra amount becomes Customer Advance"
      variant="modal"
      size="xl"
      error={error}
      loading={loading}
      submitLabel={typedAmount > 0 ? `Receive ${formatINR(typedAmount)}` : 'Record Receipt'}
      onSubmit={handleSubmit}
      footerExtra={`Cash: ${formatINR(cashInHand)} • Bank: ${formatINR(bankBalance)}`}
    >
      {/* Customer Selection */}
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          Select Customer *
        </label>
        <Dropdown
          value={selectedCustomerId}
          onChange={(val) => {
            setSelectedCustomerId(val);
            setAmount('');
            setError(null);
          }}
          placeholder="-- Choose Customer --"
          options={customers.map((c) => {
            const p = pendingByCustomer.get(c.id);
            const opDue = round2(c.openingBalanceDue || 0);
            const totalDue = round2(opDue + (p?.total ?? 0));
            const adv = round2(c.advanceBalance || 0);
            const subParts: string[] = [];
            if (totalDue > 0.005) {
              const detailParts: string[] = [];
              if (opDue > 0.005) detailParts.push('Opening');
              if (p && p.count > 0) detailParts.push(`${p.count} inv`);
              subParts.push(`Pending: ${formatINR(totalDue)} (${detailParts.join(' + ')})`);
            } else {
              subParts.push('No pending due');
            }
            if (adv > 0) subParts.push(`Advance: ${formatINR(adv)}`);
            return {
              value: String(c.id),
              label: c.name,
              sublabel: subParts.join(' • '),
            };
          })}
          emptyText="No customers found"
        />
      </div>

      {/* Overview Table of Pending Receivables across all customers when none chosen yet */}
      {!selectedCustomer && (
        <div className="border border-slate-200 rounded-lg overflow-hidden max-h-60 overflow-y-auto">
          {invoices.length === 0 && customersWithOpeningDue.length === 0 ? (
            <div className="p-6 text-center text-xs text-emerald-700 bg-emerald-50/50">
              All customer balances and invoices are currently settled! Select any customer above to record an advance receipt.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">Ref #</th>
                  <th className="text-left px-3 py-2 font-semibold">Date (Oldest First)</th>
                  <th className="text-left px-3 py-2 font-semibold">Customer</th>
                  <th className="text-left px-2 py-2 font-semibold">Status</th>
                  <th className="text-right px-3 py-2 font-semibold">Total</th>
                  <th className="text-right px-3 py-2 font-semibold">Pending Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customersWithOpeningDue.map((c) => {
                  const opDue = round2(c.openingBalanceDue || 0);
                  const opPaid = round2(c.openingPaidAmount || 0);
                  return (
                    <tr
                      key={`op-${c.id}`}
                      onClick={() => {
                        setSelectedCustomerId(String(c.id));
                        setAmount('');
                      }}
                      className="cursor-pointer bg-white hover:bg-[#F4F9F1] transition-colors"
                    >
                      <td className="px-3 py-2 font-semibold text-slate-900">OPENING</td>
                      <td className="px-3 py-2 text-slate-600">
                        {c.createdAt ? formatDate(c.createdAt) : 'Opening Balance'}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">{c.name}</td>
                      <td className="px-2 py-2">
                        <StatusBadge status={opPaid > 0 ? 'PARTIAL' : 'UNPAID'} />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                        {formatINR(c.openingBalance || opDue)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-rose-700">
                        {formatINR(opDue)}
                      </td>
                    </tr>
                  );
                })}
                {invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => {
                      setSelectedCustomerId(String(inv.customerId));
                      setAmount('');
                    }}
                    className="cursor-pointer bg-white hover:bg-[#F4F9F1] transition-colors"
                  >
                    <td className="px-3 py-2 font-semibold text-slate-900">{inv.invoiceNumber}</td>
                    <td className="px-3 py-2 text-slate-600">{formatDate(inv.invoiceDate)}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{inv.customer.name}</td>
                    <td className="px-2 py-2">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                      {formatINR(inv.totalAmount)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-rose-700">
                      {formatINR(inv.balanceDue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Selected Customer Payment Panel */}
      {selectedCustomer && (
        <div className="p-4 rounded-xl bg-[#F4F9F1]/70 border border-[#C9E2BA] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9E2BA] pb-2.5">
            <div>
              <span className="text-[11px] font-semibold text-[#43682F] uppercase tracking-wide">
                Customer Settlement (Oldest to Latest Invoice)
              </span>
              <h3 className="text-sm font-bold text-slate-900">{selectedCustomer.name}</h3>
            </div>
            {(selectedCustomer.advanceBalance || 0) > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                <WalletCards className="w-3.5 h-3.5" />
                Current Advance Credit: {formatINR(selectedCustomer.advanceBalance || 0)}
              </span>
            )}
          </div>

          {/* Total Pending / Paid / Balance Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="min-w-0 bg-white p-3 rounded-lg border border-rose-200 overflow-hidden">
              <div className="text-slate-500 text-[11px] truncate">
                Total Pending (
                {[
                  openingDue > 0.005 ? 'Opening Due' : '',
                  customerPendingInvoices.length > 0
                    ? `${customerPendingInvoices.length} invoice${customerPendingInvoices.length === 1 ? '' : 's'}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' + ') || '0 invoices'}
                )
              </div>
              <div className="text-sm sm:text-base font-bold text-rose-700 mt-0.5 tabular-nums whitespace-nowrap overflow-x-auto">
                {formatINR(totalPending)}
              </div>
            </div>

            <div className="min-w-0 bg-white p-3 rounded-lg border border-[#C9E2BA] overflow-hidden">
              <div className="text-slate-500 text-[11px] truncate">Paid / Receiving Now</div>
              <div className="text-sm sm:text-base font-bold text-[#43682F] mt-0.5 tabular-nums whitespace-nowrap overflow-x-auto">
                {formatINR(typedAmount)}
              </div>
            </div>

            {allocationPreview.advanceCredit > 0 ? (
              <div className="min-w-0 bg-emerald-50 p-3 rounded-lg border border-emerald-300 overflow-hidden">
                <div className="text-emerald-700 text-[11px] font-semibold truncate">
                  New Customer Advance Added
                </div>
                <div className="text-sm sm:text-base font-bold text-emerald-800 mt-0.5 tabular-nums whitespace-nowrap overflow-x-auto">
                  + {formatINR(allocationPreview.advanceCredit)}
                </div>
              </div>
            ) : (
              <div className="min-w-0 bg-white p-3 rounded-lg border border-slate-200 overflow-hidden">
                <div className="text-slate-500 text-[11px] truncate">Remaining Balance Due</div>
                <div className="text-sm sm:text-base font-bold text-slate-900 mt-0.5 tabular-nums whitespace-nowrap overflow-x-auto">
                  {formatINR(allocationPreview.balanceLeft)}
                </div>
              </div>
            )}
          </div>

          {/* Pending Opening Balance & Invoices FIFO Breakdown Table */}
          {(openingDue > 0.005 || customerPendingInvoices.length > 0) && (
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white max-h-52 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold">Ref #</th>
                    <th className="text-left px-3 py-2 font-semibold">Date</th>
                    <th className="text-right px-3 py-2 font-semibold">Total</th>
                    <th className="text-right px-3 py-2 font-semibold">Pending Due</th>
                    <th className="text-right px-3 py-2 font-semibold text-[#43682F]">
                      Paid Now (FIFO)
                    </th>
                    <th className="text-right px-3 py-2 font-semibold">New Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {openingDue > 0.005 && (
                    <tr
                      className={
                        allocationPreview.openingPaidNow > 0 ? 'bg-[#F4F9F1]/60' : 'bg-white'
                      }
                    >
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        OPENING (Opening Balance)
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {selectedCustomer.createdAt ? formatDate(selectedCustomer.createdAt) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                        {formatINR(selectedCustomer.openingBalance || openingDue)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium text-rose-700">
                        {formatINR(openingDue)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-[#43682F]">
                        {allocationPreview.openingPaidNow > 0
                          ? formatINR(allocationPreview.openingPaidNow)
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800">
                        {formatINR(allocationPreview.openingNewBalance)}
                      </td>
                    </tr>
                  )}
                  {allocationPreview.rows.map((row) => (
                    <tr
                      key={row.id}
                      className={row.paidNow > 0 ? 'bg-[#F4F9F1]/60' : 'bg-white'}
                    >
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {row.invoiceNumber}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{formatDate(row.invoiceDate)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                        {formatINR(row.totalAmount)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium text-rose-700">
                        {formatINR(row.balanceDue)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-[#43682F]">
                        {row.paidNow > 0 ? formatINR(row.paidNow) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800">
                        {formatINR(row.newBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {allocationPreview.advanceCredit > 0 && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                <strong>{formatINR(allocationPreview.advanceCredit)}</strong> excess beyond pending
                invoices will be saved as <strong>Customer Advance Credit</strong> and automatically
                deducted from {selectedCustomer.name}&apos;s next Sales Invoice.
              </span>
            </div>
          )}

          {/* Amount, Date, Account Inputs */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-800">
                  Receiving Amount (₹) *
                </label>
                {totalPending > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(totalPending))}
                    className="text-[11px] font-semibold text-[#689D4B] hover:text-[#43682F]"
                  >
                    Total Pending ({formatINR(totalPending)})
                  </button>
                )}
              </div>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Enter amount (part, full, or advance)"
                required
                autoFocus
                className="w-full px-3 py-2 text-sm font-bold bg-white border border-[#689D4B] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Receipt Date *
              </label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Deposit To Account
              </label>
              <Dropdown
                value={accountCode}
                onChange={(val) => setAccountCode(val as '1000' | '1010')}
                options={[
                  { value: '1000', label: `Cash in Hand (${formatINR(cashInHand)})` },
                  { value: '1010', label: `Bank / UPI Account (${formatINR(bankBalance)})` },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Receipt Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="UPI ref, cash hand-over note, or cheque number..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      )}
    </ModalShell>
  );
}
