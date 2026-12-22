'use client';

import React, { useEffect, useState } from 'react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { apiPost } from '@/lib/api';
import { formatINR, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

export function CashAdjustModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast, cashInHand, bankBalance } =
    useApp();
  const open = activeModal === 'CASH_ADJUST';

  const [type, setType] = useState<'OPENING_CASH' | 'ADD_CAPITAL' | 'ADJUST_OUT'>('ADD_CAPITAL');
  const [accountCode, setAccountCode] = useState<'1000' | '1010'>('1000');
  const [date, setDate] = useState(toDateInputValue());
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setType(modalPayload.cashMode || 'ADD_CAPITAL');
      setAccountCode('1000');
      setDate(toDateInputValue());
      setAmount('');
      setNotes('');
      setError(null);
    }
  }, [open, modalPayload.cashMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!date) {
      const msg = 'Please select a date.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      const msg = 'Please enter a valid positive amount.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiPost('/api/cash/adjust', {
        date,
        accountCode,
        amount: num,
        type,
        notes: notes.trim() || undefined,
      });
      triggerRefresh();
      showToast(`Cash ${type === 'ADJUST_OUT' ? 'adjustment' : 'capital'} saved (${formatINR(num)})`);
      closeModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update cash';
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
      title="Cash & Capital Management"
      subtitle="Initialize Opening Cash in Hand / Bank or add capital funds anytime"
      size="md"
      error={error}
      loading={loading}
      submitLabel={type === 'ADJUST_OUT' ? 'Record Adjustment' : 'Add Funds to Cash'}
      onSubmit={handleSubmit}
      footerExtra={`Current Cash: ${formatINR(cashInHand)} • Bank: ${formatINR(bankBalance)}`}
    >
      <div className="grid grid-cols-3 gap-2">
        {[
          { id: 'OPENING_CASH', label: 'Opening Cash' },
          { id: 'ADD_CAPITAL', label: 'Add Capital' },
          { id: 'ADJUST_OUT', label: 'Capital Out' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setType(opt.id as 'OPENING_CASH' | 'ADD_CAPITAL' | 'ADJUST_OUT')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-colors ${
              type === opt.id
                ? 'bg-[#F4F9F1] border-[#689D4B] text-[#43682F]'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Account</label>
          <Dropdown
            value={accountCode}
            onChange={(val) => setAccountCode(val as '1000' | '1010')}
            options={[
              { value: '1000', label: `Cash in Hand (${formatINR(cashInHand)})` },
              { value: '1010', label: `Bank / UPI Account (${formatINR(bankBalance)})` },
            ]}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
        <input
          type="number"
          step="0.01"
          min="0.01"
          placeholder="e.g. 100000"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
          autoFocus
          className="w-full px-3 py-2.5 text-sm font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Notes / Narration</label>
        <input
          type="text"
          placeholder="e.g. Initial working capital for cardamom season"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
    </ModalShell>
  );
}
