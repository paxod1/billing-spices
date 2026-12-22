'use client';

import React, { useEffect, useState } from 'react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { apiPost } from '@/lib/api';
import { formatINR, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

const EXPENSE_CATEGORIES = [
  'Transport / Freight',
  'Packaging Bags',
  'Grading Labor',
  'Electricity',
  'Shop Rent',
  'Commission',
  'Tea / Misc',
];

export function ExpenseModal() {
  const { activeModal, closeModal, triggerRefresh, showToast, cashInHand, bankBalance } = useApp();
  const open = activeModal === 'NEW_EXPENSE';

  const [date, setDate] = useState(toDateInputValue());
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [accountCode, setAccountCode] = useState<'1000' | '1010'>('1000');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDate(toDateInputValue());
      setCategory(EXPENSE_CATEGORIES[0]);
      setCustomCategory('');
      setAmount('');
      setAccountCode('1000');
      setNotes('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    const finalCat = category === 'Other' ? customCategory.trim() : category;
    if (!date) {
      const msg = 'Please select an expense date.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!finalCat) {
      const msg = 'Please enter an expense category.';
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
      await apiPost('/api/expenses', {
        date,
        category: finalCat,
        amount: num,
        accountCode,
        notes: notes.trim() || undefined,
      });
      triggerRefresh();
      showToast(`Expense recorded: ${finalCat} (${formatINR(num)})`);
      closeModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to record expense';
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
      title="Record Business Expense"
      subtitle="Debits Operating Expenses and automatically deducts from Cash/Bank"
      size="md"
      error={error}
      loading={loading}
      submitLabel="Save Expense"
      onSubmit={handleSubmit}
      footerExtra={`Available: ${accountCode === '1000' ? formatINR(cashInHand) : formatINR(bankBalance)}`}
    >
      <div className="grid grid-cols-2 gap-3">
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
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Paid From</label>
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

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Expense Category *</label>
        <Dropdown
          value={category}
          onChange={setCategory}
          options={[
            ...EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c })),
            { value: 'Other', label: 'Other (Custom)' },
          ]}
        />
      </div>

      {category === 'Other' && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Custom Category *</label>
          <input
            type="text"
            value={customCategory}
            onChange={(e) => setCustomCategory(e.target.value)}
            placeholder="e.g. Weighing Scale Calibration"
            required
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      )}

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
        <input
          type="number"
          step="0.01"
          min="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          required
          autoFocus
          className="w-full px-3 py-2.5 text-sm font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Details, vehicle number, or receipt ref..."
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
    </ModalShell>
  );
}
