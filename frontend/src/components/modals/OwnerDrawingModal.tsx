'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { UserPlus, AlertTriangle, RotateCcw, ArrowUpRight } from 'lucide-react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { apiGet, apiPost } from '@/lib/api';
import { formatDate, formatINR, round2, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

interface Partner {
  id: number;
  name: string;
  role: string;
  phone?: string | null;
  totalWithdrawn: number;
  drawingsCount: number;
}

interface DrawingOption {
  id: number;
  drawingNumber: string;
  date: string;
  amount: number;
  reason: string;
  partnerId?: number | null;
  partner?: { id: number; name: string; role: string } | null;
  takenFor?: string | null;
  account: { code: string; name: string };
}

const COMMON_REASONS = [
  'Partner Profit Share',
  'Personal Household Expenses',
  'Family / Medical',
  'Loan / EMI Repayment',
  'Travel / Misc',
];

export function OwnerDrawingModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast, cashInHand, bankBalance } =
    useApp();
  const open = activeModal === 'OWNER_DRAWING' || activeModal === 'DRAWING_REFUND';

  const [mode, setMode] = useState<'WITHDRAW' | 'REFUND'>('WITHDRAW');
  const [partners, setPartners] = useState<Partner[]>([]);
  const [drawings, setDrawings] = useState<DrawingOption[]>([]);

  const [partnerId, setPartnerId] = useState('');
  const [date, setDate] = useState(toDateInputValue());
  const [accountCode, setAccountCode] = useState<'1000' | '1010'>('1000');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');

  // Refund mode fields
  const [selectedDrawingId, setSelectedDrawingId] = useState('');
  const [refundFilterPerson, setRefundFilterPerson] = useState('ALL');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNotes, setRefundNotes] = useState('');

  // Inline Quick-Add Partner / Person
  const [showAddPartner, setShowAddPartner] = useState(false);
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerRole, setNewPartnerRole] = useState('Partner');
  const [newPartnerPhone, setNewPartnerPhone] = useState('');
  const [savingPartner, setSavingPartner] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(activeModal === 'DRAWING_REFUND' ? 'REFUND' : 'WITHDRAW');
    setDate(toDateInputValue());
    setAccountCode('1000');
    setAmount('');
    setReason('');
    setRefundAmount('');
    setRefundNotes('');
    setRefundFilterPerson('ALL');
    setShowAddPartner(false);
    setNewPartnerName('');
    setNewPartnerRole('Partner');
    setNewPartnerPhone('');
    setError(null);

    Promise.all([apiGet<Partner[]>('/api/partners'), apiGet<DrawingOption[]>('/api/drawings')])
      .then(([list, drwList]) => {
        setPartners(list);
        const refundable = drwList.filter((d) => d.amount > 0.005);
        setDrawings(refundable);

        if (modalPayload.partnerId) {
          setPartnerId(String(modalPayload.partnerId));
          const prt = list.find((p) => p.id === modalPayload.partnerId);
          if (prt) setRefundFilterPerson(prt.name);
        } else if (list.length === 1) {
          setPartnerId(String(list[0].id));
        } else {
          setPartnerId('');
        }

        if (modalPayload.drawingId) {
          const found = refundable.find((d) => d.id === modalPayload.drawingId);
          setSelectedDrawingId(found ? String(found.id) : '');
          if (found?.account?.code === '1010') {
            setAccountCode('1010');
          }
        } else {
          setSelectedDrawingId(refundable.length === 1 ? String(refundable[0].id) : '');
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Failed to load partners & withdrawals';
        setError(msg);
        showToast(msg, 'error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeModal, modalPayload.partnerId, modalPayload.drawingId]);

  const availableBalance = accountCode === '1000' ? cashInHand : bankBalance;
  const amountNum = round2(Number(amount) || 0);
  const remainingBalance = round2(availableBalance - amountNum);
  const insufficientBalance = amountNum > 0 && remainingBalance < -0.005;

  const selectedPartner = useMemo(
    () => partners.find((p) => String(p.id) === partnerId) || null,
    [partners, partnerId]
  );

  const refundPersons = useMemo(() => {
    const names = new Set(
      drawings.map((d) => d.partner?.name || d.takenFor?.trim() || 'Self / Unspecified')
    );
    return Array.from(names).sort();
  }, [drawings]);

  const filteredRefundDrawings = useMemo(() => {
    if (refundFilterPerson === 'ALL') return drawings;
    return drawings.filter(
      (d) => (d.partner?.name || d.takenFor?.trim() || 'Self / Unspecified') === refundFilterPerson
    );
  }, [drawings, refundFilterPerson]);

  const selectedDrawing = useMemo(
    () => drawings.find((d) => String(d.id) === selectedDrawingId) || null,
    [drawings, selectedDrawingId]
  );

  const refundNum = round2(Number(refundAmount) || 0);
  const refundExceeds = Boolean(selectedDrawing && refundNum > selectedDrawing.amount + 0.005);
  const remainingWithdrawnAfterRefund = selectedDrawing
    ? round2(Math.max(0, selectedDrawing.amount - refundNum))
    : 0;
  const cashAfterRefund = round2(availableBalance + refundNum);

  const reportError = (msg: string) => {
    setError(msg);
    showToast(msg, 'error');
  };

  const handleAddPartner = async () => {
    if (!newPartnerName.trim()) {
      reportError('Please enter partner / person name.');
      return;
    }
    setSavingPartner(true);
    setError(null);
    try {
      const created = await apiPost<Partner>('/api/partners', {
        name: newPartnerName.trim(),
        role: newPartnerRole.trim() || 'Partner',
        phone: newPartnerPhone.trim() || undefined,
      });
      setPartners((prev) => [...prev, created]);
      setPartnerId(String(created.id));
      setShowAddPartner(false);
      setNewPartnerName('');
      setNewPartnerPhone('');
      triggerRefresh();
      showToast(`Partner "${created.name}" added & selected`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to add partner/person');
    } finally {
      setSavingPartner(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (mode === 'REFUND') {
      if (!selectedDrawing) {
        reportError('Please select a withdrawal (with person & reason) to refund.');
        return;
      }
      if (!date) {
        reportError('Please select a refund date.');
        return;
      }
      if (!Number.isFinite(refundNum) || refundNum <= 0) {
        reportError('Please enter a valid refund amount greater than zero.');
        return;
      }
      if (refundExceeds) {
        reportError(
          `Refund amount cannot exceed remaining withdrawn amount (${formatINR(selectedDrawing.amount)}).`
        );
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await apiPost<{
          refundedAmount: number;
          remainingWithdrawnAmount: number;
        }>('/api/drawings/refund', {
          drawingId: selectedDrawing.id,
          date,
          amount: refundNum,
          accountCode,
          notes: refundNotes.trim() || undefined,
        });
        triggerRefresh();
        const personName = selectedDrawing.partner?.name || selectedDrawing.takenFor || 'Owner';
        showToast(
          `Refunded ${formatINR(res.refundedAmount)} from ${personName} into ${
            accountCode === '1000' ? 'Cash in Hand' : 'Bank / UPI'
          } (Remaining withdrawn: ${formatINR(res.remainingWithdrawnAmount)})`
        );
        closeModal();
      } catch (err) {
        reportError(err instanceof Error ? err.message : 'Failed to refund withdrawal');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!partnerId) {
      reportError('Please select a Partner / Person account to withdraw for (or click + Add Partner).');
      return;
    }
    if (!date) {
      reportError('Please select a withdrawal date.');
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      reportError('Please enter a valid withdrawal amount greater than zero.');
      return;
    }
    if (insufficientBalance) {
      reportError(
        `Insufficient balance in ${accountCode === '1000' ? 'Cash in Hand' : 'Bank / UPI'}. Available: ${formatINR(availableBalance)}.`
      );
      return;
    }
    if (!reason.trim()) {
      reportError('Please enter a Reason / Purpose for this withdrawal.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await apiPost('/api/drawings', {
        date,
        partnerId: Number(partnerId),
        amount: amountNum,
        reason: reason.trim(),
        accountCode,
      });
      triggerRefresh();
      showToast(
        `Withdrew ${formatINR(amountNum)} for ${selectedPartner?.name || 'Partner'} (${formatINR(remainingBalance)} remaining)`
      );
      closeModal();
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to record withdrawal');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={closeModal}
      title={mode === 'REFUND' ? 'Refund / Return Withdrawn Funds' : 'Owner / Partner Withdrawal'}
      subtitle={
        mode === 'REFUND'
          ? 'Select a withdrawal by person & reason to reduce withdrawn amount and add back to Cash/Bank'
          : 'Select Partner / Person account, Cash/Bank source, amount & reason'
      }
      size="md"
      error={error}
      loading={loading}
      submitLabel={mode === 'REFUND' ? 'Confirm Refund to Cash' : 'Confirm Withdrawal'}
      onSubmit={handleSubmit}
      footerExtra={
        mode === 'REFUND'
          ? selectedDrawing
            ? `Remaining Withdrawn: ${formatINR(remainingWithdrawnAfterRefund)}`
            : 'Select withdrawal'
          : `Available: ${formatINR(availableBalance)}`
      }
    >
      {/* Mode Switcher Tabs */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200">
        <button
          type="button"
          onClick={() => {
            setMode('WITHDRAW');
            setError(null);
          }}
          className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
            mode === 'WITHDRAW'
              ? 'bg-white text-slate-900 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ArrowUpRight className="w-3.5 h-3.5 text-rose-600" /> Withdraw Funds
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('REFUND');
            setError(null);
          }}
          className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
            mode === 'REFUND'
              ? 'bg-white text-[#43682F] shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#689D4B]" /> Refund Withdrawal ({drawings.length})
        </button>
      </div>

      {mode === 'REFUND' ? (
        <>
          {/* Filter Person & Select Withdrawal */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Filter Person
              </label>
              <Dropdown
                value={refundFilterPerson}
                onChange={(val) => {
                  setRefundFilterPerson(val);
                  const matching =
                    val === 'ALL'
                      ? drawings
                      : drawings.filter(
                          (d) =>
                            (d.partner?.name || d.takenFor?.trim() || 'Self / Unspecified') === val
                        );
                  setSelectedDrawingId(matching.length === 1 ? String(matching[0].id) : '');
                }}
                options={[
                  { value: 'ALL', label: 'All Persons' },
                  ...refundPersons.map((p) => ({ value: p, label: p })),
                ]}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Select Withdrawal (Person &amp; Reason) *
              </label>
              <Dropdown
                value={selectedDrawingId}
                onChange={(val) => {
                  setSelectedDrawingId(val);
                  setError(null);
                }}
                placeholder="-- Select Withdrawn Entry --"
                options={filteredRefundDrawings.map((d) => {
                  const person = d.partner?.name || d.takenFor || 'Owner';
                  return {
                    value: String(d.id),
                    label: `${person} — ${d.reason}`,
                    sublabel: `${d.drawingNumber} • ${formatDate(d.date)} • Withdrawn: ${formatINR(d.amount)}`,
                  };
                })}
                emptyText="No active withdrawals to refund"
              />
            </div>
          </div>

          {selectedDrawing && (
            <div className="p-3 rounded-lg bg-[#F4F9F1] border border-[#C9E2BA] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-[#43682F]">
                  {selectedDrawing.partner?.name || selectedDrawing.takenFor || 'Owner'} •{' '}
                  {selectedDrawing.reason}
                </div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  {selectedDrawing.drawingNumber} ({formatDate(selectedDrawing.date)}) • Current
                  Withdrawn: <strong className="text-slate-900">{formatINR(selectedDrawing.amount)}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRefundAmount(String(round2(selectedDrawing.amount)))}
                className="px-2.5 py-1 text-[11px] font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-md"
              >
                Refund Full ({formatINR(selectedDrawing.amount)})
              </button>
            </div>
          )}

          {/* Account & Date */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Add Refund To Account *
              </label>
              <Dropdown
                value={accountCode}
                onChange={(val) => setAccountCode(val as '1000' | '1010')}
                options={[
                  { value: '1000', label: `Cash in Hand (${formatINR(cashInHand)})` },
                  { value: '1010', label: `Bank / UPI (${formatINR(bankBalance)})` },
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Refund Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
              />
            </div>
          </div>

          {/* Refund Amount & Preview */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Refund Amount (₹) *
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              placeholder="0.00"
              required
              className={`w-full px-3 py-2.5 text-sm font-bold border rounded-lg focus:outline-none focus:ring-2 tabular-nums ${
                refundExceeds
                  ? 'border-rose-400 focus:ring-rose-200 text-rose-700'
                  : 'border-slate-300 focus:ring-[#689D4B]/30 focus:border-[#689D4B]'
              }`}
            />

            {selectedDrawing && (
              <div
                className={`mt-2 p-2.5 rounded-lg border text-xs space-y-1 ${
                  refundExceeds
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <div className="flex justify-between">
                  <span>Current Withdrawn ({selectedDrawing.drawingNumber}):</span>
                  <span className="font-semibold tabular-nums">
                    {formatINR(selectedDrawing.amount)}
                  </span>
                </div>
                {refundNum > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span>Refund Amount (Reduced):</span>
                      <span className="font-semibold tabular-nums text-[#43682F]">
                        − {formatINR(refundNum)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold border-t border-slate-200/80 pt-1">
                      <span>Remaining Withdrawn After Refund:</span>
                      <span className="tabular-nums text-slate-900">
                        {formatINR(remainingWithdrawnAfterRefund)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-[#43682F]">
                      <span>
                        New {accountCode === '1000' ? 'Cash in Hand' : 'Bank / UPI'} Balance:
                      </span>
                      <span className="tabular-nums">{formatINR(cashAfterRefund)}</span>
                    </div>
                  </>
                )}
                {refundExceeds && (
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-700 pt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Refund amount exceeds remaining withdrawn amount!
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes (Optional)</label>
            <input
              type="text"
              value={refundNotes}
              onChange={(e) => setRefundNotes(e.target.value)}
              placeholder="e.g. Unused personal cash returned"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
            />
          </div>
        </>
      ) : (
        <>
      {/* Partner / Person Account Selector */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs font-semibold text-slate-700">
            Withdraw For (Partner / Person Account) *
          </label>
          <button
            type="button"
            onClick={() => setShowAddPartner((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#689D4B] hover:text-[#43682F]"
          >
            <UserPlus className="w-3.5 h-3.5" /> + Add Partner / Person
          </button>
        </div>

        <Dropdown
          value={partnerId}
          onChange={setPartnerId}
          placeholder="-- Select Partner / Person --"
          options={partners.map((p) => ({
            value: String(p.id),
            label: `${p.name} (${p.role})`,
            sublabel: `Total Withdrawn: ${formatINR(p.totalWithdrawn)}`,
          }))}
          emptyText="No partners added yet"
        />

        {partners.length === 0 && !showAddPartner && (
          <p className="text-[11px] text-amber-700 mt-1">
            No partners added yet. Click <strong>+ Add Partner / Person</strong> above to create one.
          </p>
        )}
      </div>

      {/* Inline Quick-Add Partner Box */}
      {showAddPartner && (
        <div className="p-3 rounded-lg bg-[#F4F9F1] border border-[#C9E2BA] space-y-2">
          <div className="text-xs font-semibold text-[#43682F]">Add New Partner / Person Account</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Name *"
              value={newPartnerName}
              onChange={(e) => setNewPartnerName(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
            <Dropdown
              value={newPartnerRole}
              onChange={setNewPartnerRole}
              options={[
                { value: 'Partner', label: 'Partner' },
                { value: 'Owner', label: 'Owner' },
                { value: 'Managing Partner', label: 'Managing Partner' },
                { value: 'Family', label: 'Family' },
              ]}
            />
            <input
              type="text"
              placeholder="Phone (Optional)"
              value={newPartnerPhone}
              onChange={(e) => setNewPartnerPhone(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddPartner(false)}
              className="px-2.5 py-1 text-[11px] text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingPartner}
              onClick={handleAddPartner}
              className="px-3 py-1 text-[11px] font-semibold bg-[#689D4B] text-white rounded-md hover:bg-[#55843B] disabled:opacity-50"
            >
              {savingPartner ? 'Saving...' : 'Save & Select'}
            </button>
          </div>
        </div>
      )}

      {/* Withdraw From Account & Date */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Withdraw From *</label>
          <Dropdown
            value={accountCode}
            onChange={(val) => setAccountCode(val as '1000' | '1010')}
            options={[
              { value: '1000', label: `Cash in Hand (${formatINR(cashInHand)})` },
              { value: '1010', label: `Bank / UPI (${formatINR(bankBalance)})` },
            ]}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Withdrawal Date</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      </div>

      {/* Amount & Live Balance Calculation */}
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Withdrawal Amount (₹) *</label>
        <input
          type="number"
          step="0.01"
          min="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          required
          autoFocus
          className={`w-full px-3 py-2.5 text-sm font-bold border rounded-lg focus:outline-none focus:ring-2 tabular-nums ${
            insufficientBalance
              ? 'border-rose-400 focus:ring-rose-200 text-rose-700'
              : 'border-slate-300 focus:ring-[#689D4B]/30 focus:border-[#689D4B]'
          }`}
        />

        <div
          className={`mt-2 p-2.5 rounded-lg border text-xs space-y-1 ${
            insufficientBalance
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex justify-between">
            <span>Current {accountCode === '1000' ? 'Cash in Hand' : 'Bank / UPI'} Balance:</span>
            <span className="font-semibold tabular-nums">{formatINR(availableBalance)}</span>
          </div>
          {amountNum > 0 && (
            <>
              <div className="flex justify-between">
                <span>This Withdrawal:</span>
                <span className="font-semibold tabular-nums text-rose-700">- {formatINR(amountNum)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-200/80 font-bold">
                <span>Balance After Withdrawal:</span>
                <span
                  className={`tabular-nums ${
                    insufficientBalance ? 'text-rose-700' : 'text-[#43682F]'
                  }`}
                >
                  {formatINR(remainingBalance)}
                </span>
              </div>
            </>
          )}
          {insufficientBalance && (
            <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-700 pt-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Amount exceeds available balance!
            </div>
          )}
        </div>
      </div>

      {/* Reason / Purpose */}
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Reason *</label>
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Partner Profit Share or Personal Household"
          required
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
        <div className="flex flex-wrap gap-1.5 mt-2">
          {COMMON_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className="px-2 py-0.5 text-[11px] rounded-md bg-slate-100 hover:bg-[#F4F9F1] hover:text-[#43682F] text-slate-600 border border-slate-200 transition-colors"
            >
              {r}
            </button>
          ))}
        </div>
      </div>
        </>
      )}
    </ModalShell>
  );
}
