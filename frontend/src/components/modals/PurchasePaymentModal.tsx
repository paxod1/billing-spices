'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Sparkles, WalletCards } from 'lucide-react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { apiGet, apiPost } from '@/lib/api';
import { formatDate, formatINR, round2, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

interface Supplier {
  id: number;
  name: string;
  createdAt?: string;
  openingBalance?: number;
  openingPaidAmount?: number;
  openingBalanceDue?: number;
  advanceBalance?: number;
  balanceDue?: number;
}

interface PurchaseInvoice {
  id: number;
  invoiceNumber: string;
  supplierId: number;
  invoiceDate: string;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: string;
}

interface PurchasePaymentResponse {
  supplierId: number;
  supplierName: string;
  invoicesPaidTotal: number;
  advanceAdded: number;
  totalPaid: number;
  newSupplierAdvanceBalance: number;
}

export function PurchasePaymentModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast, cashInHand, bankBalance } =
    useApp();
  const open = activeModal === 'PURCHASE_PAYMENT';

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [pendingInvoices, setPendingInvoices] = useState<PurchaseInvoice[]>([]);
  const [allocations, setAllocations] = useState<Record<number, string>>({});
  const [openingPayAmount, setOpeningPayAmount] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(toDateInputValue());
  const [accountCode, setAccountCode] = useState<'1000' | '1010'>('1000');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [fetchingInvoices, setFetchingInvoices] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPaymentDate(toDateInputValue());
    setAccountCode('1000');
    setNotes('');
    setAllocations({});
    setOpeningPayAmount('');
    setAdvanceAmount('');
    setPendingInvoices([]);
    apiGet<Supplier[]>('/api/suppliers')
      .then((sups) => {
        setSuppliers(sups);
        if (modalPayload.supplierId) {
          setSupplierId(String(modalPayload.supplierId));
        } else {
          setSupplierId('');
        }
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : 'Failed to load suppliers';
        setError(msg);
        showToast(msg, 'error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, modalPayload.supplierId]);

  useEffect(() => {
    if (!open || !supplierId) {
      setPendingInvoices([]);
      setAllocations({});
      setOpeningPayAmount('');
      setAdvanceAmount('');
      return;
    }
    setFetchingInvoices(true);
    apiGet<PurchaseInvoice[]>(`/api/purchases?supplierId=${supplierId}`)
      .then((list) => {
        const pending = list.filter((inv) => inv.balanceDue > 0.005);
        setPendingInvoices(pending);
        const initAlloc: Record<number, string> = {};
        if (modalPayload.purchaseInvoiceId) {
          const target = pending.find((p) => p.id === modalPayload.purchaseInvoiceId);
          if (target) initAlloc[target.id] = String(target.balanceDue);
        }
        setAllocations(initAlloc);
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : 'Failed to load supplier invoices';
        setError(msg);
        showToast(msg, 'error');
      })
      .finally(() => setFetchingInvoices(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, supplierId, modalPayload.purchaseInvoiceId]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => String(s.id) === supplierId) || null,
    [suppliers, supplierId]
  );

  const openingDue = useMemo(
    () => round2(Math.max(0, selectedSupplier?.openingBalanceDue || 0)),
    [selectedSupplier]
  );

  const openingPaying = useMemo(() => {
    const n = Number(openingPayAmount);
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  }, [openingPayAmount]);

  const invoicesPaying = useMemo(() => {
    return round2(
      Object.values(allocations).reduce((sum, val) => sum + (Number(val) > 0 ? Number(val) : 0), 0)
    );
  }, [allocations]);

  const advancePaying = useMemo(() => {
    const n = Number(advanceAmount);
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  }, [advanceAmount]);

  const totalPaying = useMemo(() => {
    return round2(openingPaying + invoicesPaying + advancePaying);
  }, [openingPaying, invoicesPaying, advancePaying]);

  const availableBalance = accountCode === '1000' ? cashInHand : bankBalance;

  const handlePayAllFull = () => {
    const next: Record<number, string> = {};
    for (const inv of pendingInvoices) {
      next[inv.id] = String(inv.balanceDue);
    }
    setAllocations(next);
    if (openingDue > 0.005) {
      setOpeningPayAmount(String(openingDue));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId || !selectedSupplier) {
      const msg = 'Please select a supplier.';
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
    const entries = pendingInvoices
      .map((inv) => ({
        purchaseInvoiceId: inv.id,
        amount: round2(Number(allocations[inv.id] || 0)),
        maxDue: inv.balanceDue,
        invoiceNumber: inv.invoiceNumber,
      }))
      .filter((a) => a.amount > 0);

    const overPaidInvoice = entries.find((a) => a.amount > a.maxDue + 0.01);
    if (overPaidInvoice) {
      const msg = `Payment for ${overPaidInvoice.invoiceNumber} cannot exceed balance due (${formatINR(overPaidInvoice.maxDue)}). Use Advance field for extra payment.`;
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (openingPaying > openingDue + 0.01) {
      const msg = `Opening balance payment cannot exceed opening due (${formatINR(openingDue)}).`;
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (entries.length === 0 && openingPaying <= 0 && advancePaying <= 0) {
      const msg = 'Enter a paying amount for an invoice, opening balance, or a Supplier Advance.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await apiPost<PurchasePaymentResponse>('/api/purchases/payments', {
        supplierId: Number(supplierId),
        paymentDate,
        accountCode,
        notes: notes.trim() || undefined,
        allocations: entries.map(({ purchaseInvoiceId, amount }) => ({
          purchaseInvoiceId,
          amount,
        })),
        openingAmount: openingPaying > 0 ? openingPaying : 0,
        advanceAmount: advancePaying > 0 ? advancePaying : 0,
      });
      triggerRefresh();
      if (res.advanceAdded > 0 && res.invoicesPaidTotal > 0) {
        showToast(
          `Paid ${formatINR(res.totalPaid)} to ${selectedSupplier.name} (${formatINR(res.invoicesPaidTotal)} invoices + ${formatINR(res.advanceAdded)} advance)`
        );
      } else if (res.advanceAdded > 0) {
        showToast(
          `Paid ${formatINR(res.advanceAdded)} Supplier Advance to ${selectedSupplier.name} & deducted from Cash`
        );
      } else {
        showToast(
          `Vendor payment of ${formatINR(res.totalPaid)} recorded & deducted from Cash`
        );
      }
      closeModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to record purchase payment';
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
      title="Purchase Payment (Pay Supplier)"
      subtitle="Settle pending invoices and/or pay Supplier Advance (auto-deducted from next purchase)"
      variant="modal"
      size="xl"
      error={error}
      loading={loading}
      submitLabel={`Pay ${formatINR(totalPaying)}`}
      onSubmit={handleSubmit}
      footerExtra={`Available in ${accountCode === '1000' ? 'Cash in Hand' : 'Bank / UPI'}: ${formatINR(availableBalance)}`}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Supplier *</label>
          <Dropdown
            value={supplierId}
            onChange={(val) => {
              setSupplierId(val);
              setOpeningPayAmount('');
              setAdvanceAmount('');
              setError(null);
            }}
            placeholder="-- Select Supplier --"
            options={suppliers.map((s) => {
              const parts: string[] = [];
              if ((s.balanceDue || 0) > 0) parts.push(`Due: ${formatINR(s.balanceDue || 0)}`);
              if ((s.advanceBalance || 0) > 0) {
                parts.push(`Advance: ${formatINR(s.advanceBalance || 0)}`);
              }
              return {
                value: String(s.id),
                label: s.name,
                sublabel: parts.length > 0 ? parts.join(' • ') : 'Settled',
              };
            })}
            emptyText="No suppliers found"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Payment Date *</label>
          <input
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            required
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Pay From Account *</label>
          <Dropdown
            value={accountCode}
            onChange={(val) => setAccountCode(val as '1000' | '1010')}
            options={[
              { value: '1000', label: `Cash in Hand (${formatINR(cashInHand)})` },
              { value: '1010', label: `Bank / UPI (${formatINR(bankBalance)})` },
            ]}
          />
        </div>
      </div>

      {/* Current Advance Credit Badge */}
      {selectedSupplier && (selectedSupplier.advanceBalance || 0) > 0 && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs text-emerald-900">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <WalletCards className="w-4 h-4 text-emerald-700" />
            Existing Supplier Advance Balance with {selectedSupplier.name}:{' '}
            <strong>{formatINR(selectedSupplier.advanceBalance || 0)}</strong>
          </span>
          <span className="text-emerald-700">Auto-deducts on next Purchase Invoice</span>
        </div>
      )}

      {/* Pending Invoices Table */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">
            Pending / Partially Paid Purchase Invoices
          </span>
          {(pendingInvoices.length > 0 || openingDue > 0.005) && (
            <button
              type="button"
              onClick={handlePayAllFull}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#689D4B] hover:text-[#43682F]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Pay Full Balance on All
            </button>
          )}
        </div>

        <div className="border border-slate-200 rounded-lg overflow-hidden">
          {!supplierId ? (
            <div className="p-5 text-center text-xs text-slate-500">
              Choose a supplier above to settle invoices, opening balance, or pay a Supplier Advance.
            </div>
          ) : fetchingInvoices ? (
            <div className="p-5 text-center text-xs text-slate-500">Loading pending invoices...</div>
          ) : pendingInvoices.length === 0 && openingDue <= 0.005 ? (
            <div className="p-4 text-center text-xs text-emerald-700 bg-emerald-50/50">
              No pending invoices for {selectedSupplier?.name}. You can record an{' '}
              <strong>Advance Payment</strong> below for future purchases!
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">Invoice #</th>
                  <th className="text-left px-3 py-2 font-semibold">Date</th>
                  <th className="text-left px-2 py-2 font-semibold">Status</th>
                  <th className="text-right px-3 py-2 font-semibold">Total Amount</th>
                  <th className="text-right px-3 py-2 font-semibold">Already Paid</th>
                  <th className="text-right px-3 py-2 font-semibold">Balance Due</th>
                  <th className="text-right px-3 py-2 font-semibold w-44">This Time Paying (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {openingDue > 0.005 && selectedSupplier && (
                  <tr className="bg-white hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      OPENING (Opening Balance)
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {selectedSupplier.createdAt ? formatDate(selectedSupplier.createdAt) : '—'}
                    </td>
                    <td className="px-2 py-2.5">
                      <StatusBadge
                        status={(selectedSupplier.openingPaidAmount || 0) > 0 ? 'PARTIAL' : 'UNPAID'}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {formatINR(selectedSupplier.openingBalance || openingDue)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">
                      {formatINR(selectedSupplier.openingPaidAmount || 0)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-rose-700">
                      {formatINR(openingDue)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={openingDue}
                          placeholder="0.00"
                          value={openingPayAmount}
                          onChange={(e) => setOpeningPayAmount(e.target.value)}
                          className="w-full px-2 py-1 text-right border border-slate-300 rounded-md text-xs font-semibold tabular-nums focus:outline-none focus:border-[#689D4B]"
                        />
                        <button
                          type="button"
                          onClick={() => setOpeningPayAmount(String(openingDue))}
                          className="px-2 py-1 text-[10px] font-semibold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA] rounded hover:bg-[#E5F1DE] shrink-0"
                        >
                          Full
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
                {pendingInvoices.map((inv) => (
                  <tr key={inv.id} className="bg-white hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{inv.invoiceNumber}</td>
                    <td className="px-3 py-2.5 text-slate-600">{formatDate(inv.invoiceDate)}</td>
                    <td className="px-2 py-2.5">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {formatINR(inv.totalAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">
                      {formatINR(inv.paidAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-rose-700">
                      {formatINR(inv.balanceDue)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={inv.balanceDue}
                          placeholder="0.00"
                          value={allocations[inv.id] ?? ''}
                          onChange={(e) =>
                            setAllocations((prev) => ({ ...prev, [inv.id]: e.target.value }))
                          }
                          className="w-full px-2 py-1 text-right border border-slate-300 rounded-md text-xs font-semibold tabular-nums focus:outline-none focus:border-[#689D4B]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setAllocations((prev) => ({ ...prev, [inv.id]: String(inv.balanceDue) }))
                          }
                          className="px-2 py-1 text-[10px] font-semibold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA] rounded hover:bg-[#E5F1DE] shrink-0"
                        >
                          Full
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Supplier Advance Payment Section */}
      {selectedSupplier && (
        <div className="p-4 rounded-xl bg-[#F4F9F1]/70 border border-[#C9E2BA] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#689D4B]" />
              <div>
                <div className="text-xs font-bold text-slate-800">
                  Supplier Advance Payment (Optional)
                </div>
                <div className="text-[11px] text-slate-500">
                  Advance paid to {selectedSupplier.name} reduces their next Purchase Invoice automatically
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Advance Payment Amount (₹)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={advanceAmount}
                onChange={(e) => setAdvanceAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold bg-white border border-[#689D4B] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 tabular-nums"
              />
            </div>

            <div className="min-w-0 px-3 py-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Dues + Advance:</span>
              <span className="font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                {formatINR(openingPaying + invoicesPaying)} + {formatINR(advancePaying)}
              </span>
            </div>

            <div className="min-w-0 px-3 py-2 rounded-lg bg-white border border-[#C9E2BA] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 font-medium">Total Paying Now:</span>
              <span className="text-sm font-bold text-[#43682F] tabular-nums whitespace-nowrap">
                {formatINR(totalPaying)}
              </span>
            </div>
          </div>
        </div>
      )}

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Payment Notes</label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Receipt reference, NEFT/UPI ID, or advance payment memo..."
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
        />
      </div>
    </ModalShell>
  );
}
