'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { apiGet, apiPost } from '@/lib/api';
import { formatDate, formatINR, round2, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

interface Supplier {
  id: number;
  name: string;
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

export function PurchasePaymentModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast, cashInHand, bankBalance } =
    useApp();
  const open = activeModal === 'PURCHASE_PAYMENT';

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [pendingInvoices, setPendingInvoices] = useState<PurchaseInvoice[]>([]);
  const [allocations, setAllocations] = useState<Record<number, string>>({});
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
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load suppliers'));
  }, [open, modalPayload.supplierId]);

  useEffect(() => {
    if (!open || !supplierId) {
      setPendingInvoices([]);
      setAllocations({});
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
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load supplier invoices'))
      .finally(() => setFetchingInvoices(false));
  }, [open, supplierId, modalPayload.purchaseInvoiceId]);

  const totalPaying = useMemo(() => {
    return round2(
      Object.values(allocations).reduce((sum, val) => sum + (Number(val) > 0 ? Number(val) : 0), 0)
    );
  }, [allocations]);

  const availableBalance = accountCode === '1000' ? cashInHand : bankBalance;

  const handlePayAllFull = () => {
    const next: Record<number, string> = {};
    for (const inv of pendingInvoices) {
      next[inv.id] = String(inv.balanceDue);
    }
    setAllocations(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) {
      setError('Please select a supplier.');
      return;
    }
    const entries = pendingInvoices
      .map((inv) => ({
        purchaseInvoiceId: inv.id,
        amount: round2(Number(allocations[inv.id] || 0)),
      }))
      .filter((a) => a.amount > 0);

    if (entries.length === 0) {
      setError('Enter "This Time Paying Amount" for at least one pending invoice.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await apiPost('/api/purchases/payments', {
        supplierId: Number(supplierId),
        paymentDate,
        accountCode,
        notes: notes.trim() || undefined,
        allocations: entries,
      });
      triggerRefresh();
      showToast(`Vendor payment of ${formatINR(totalPaying)} recorded & deducted from Cash`);
      closeModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record purchase payment');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={closeModal}
      title="Purchase Payment (Pay Supplier)"
      subtitle="Select pending purchase invoices; payment deducts automatically from Cash & posts to Journal"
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
            onChange={setSupplierId}
            placeholder="-- Select Supplier --"
            options={suppliers.map((s) => ({ value: String(s.id), label: s.name }))}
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

      {/* Pending Invoices Table */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">
            Pending / Partially Paid Purchase Invoices
          </span>
          {pendingInvoices.length > 0 && (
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
            <div className="p-6 text-center text-xs text-slate-500">
              Choose a supplier above to fetch their pending purchase invoices.
            </div>
          ) : fetchingInvoices ? (
            <div className="p-6 text-center text-xs text-slate-500">Loading pending invoices...</div>
          ) : pendingInvoices.length === 0 ? (
            <div className="p-6 text-center text-xs text-emerald-700 bg-emerald-50/50">
              All purchase invoices for this supplier are fully settled!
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

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Payment Notes</label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Receipt reference, NEFT/UPI ID, or cash voucher memo..."
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
        />
      </div>
    </ModalShell>
  );
}
