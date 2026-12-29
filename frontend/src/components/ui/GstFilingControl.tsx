'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileCheck2 } from 'lucide-react';
import { Dropdown } from '@/components/ui/Dropdown';
import { ModalShell } from '@/components/ui/ModalShell';
import { toMonthKey } from '@/components/ui/DatePeriodFilter';
import { formatDate, formatINR } from '@/lib/format';

export interface GstFilingTarget {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  partyName: string;
  withTax: boolean;
  taxType: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  gstFiled: boolean;
  gstFiledMonth?: string | null;
}

export function formatGstMonthShort(monthKey?: string | null): string {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
}

function buildGstMonthOptions(extraMonths: Array<string | null | undefined>) {
  const keys = new Set<string>();
  const now = new Date();
  for (let offset = 3; offset >= -24; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    keys.add(key);
  }
  for (const m of extraMonths) {
    if (m && /^\d{4}-\d{2}$/.test(m)) keys.add(m);
  }
  return Array.from(keys)
    .sort((a, b) => b.localeCompare(a))
    .map((key) => {
      const [y, m] = key.split('-').map(Number);
      const label = new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
      });
      return { value: key, label };
    });
}

export function TaxAmountCell({
  withTax,
  taxType,
  taxAmount,
}: {
  withTax: boolean;
  taxType: string;
  taxAmount: number;
}) {
  if (!withTax) {
    return <span className="text-slate-400">No Tax</span>;
  }
  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-semibold">
        {taxType === 'IGST' ? 'IGST' : 'CGST+SGST'}
      </span>
      <span className="tabular-nums font-medium text-slate-800">{formatINR(taxAmount)}</span>
    </div>
  );
}

export function GstFilingCell({
  withTax,
  gstFiled,
  gstFiledMonth,
  onClick,
}: {
  withTax: boolean;
  gstFiled: boolean;
  gstFiledMonth?: string | null;
  onClick: () => void;
}) {
  if (!withTax) {
    return <span className="text-slate-400 text-[11px]">—</span>;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={gstFiled ? 'Click to edit GST filing month or untick' : 'Click to mark GST Filed & pick month'}
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
        gstFiled
          ? 'bg-[#F4F9F1] border-[#C9E2BA] text-[#43682F] hover:bg-[#E5F1DE]'
          : 'bg-amber-50/80 border-amber-200 text-amber-800 hover:bg-amber-100/70'
      }`}
    >
      <span
        className={`w-3.5 h-3.5 rounded flex items-center justify-center border transition-colors ${
          gstFiled
            ? 'bg-[#689D4B] border-[#55843B] text-white'
            : 'bg-white border-amber-400'
        }`}
      >
        {gstFiled && <Check className="w-2.5 h-2.5 stroke-[3]" />}
      </span>
      {gstFiled ? (
        <span>
          Filed{gstFiledMonth ? ` • ${formatGstMonthShort(gstFiledMonth)}` : ''}
        </span>
      ) : (
        <span>GST Pending</span>
      )}
    </button>
  );
}

export function GstFilingModal({
  target,
  onClose,
  onSave,
}: {
  target: GstFilingTarget | null;
  onClose: () => void;
  onSave: (payload: { id: number; gstFiled: boolean; gstFiledMonth: string | null }) => Promise<void>;
}) {
  const [filed, setFiled] = useState(true);
  const [month, setMonth] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invoiceMonth = target ? toMonthKey(target.invoiceDate) : null;
  const currentMonth = toMonthKey(new Date()) || '';

  useEffect(() => {
    if (!target) return;
    // Pre-tick when opening from an unfiled bill so saving takes a single click
    setFiled(target.gstFiled ? true : true);
    setMonth(target.gstFiledMonth || invoiceMonth || currentMonth);
    setError(null);
  }, [target, invoiceMonth, currentMonth]);

  const monthOptions = useMemo(
    () => buildGstMonthOptions([target?.gstFiledMonth, invoiceMonth]),
    [target?.gstFiledMonth, invoiceMonth]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (filed && !month) {
      setError('Please select the GST filing month.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        id: target.id,
        gstFiled: filed,
        gstFiledMonth: filed ? month : null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update GST filing status');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      open={Boolean(target)}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={target ? `GST Filing Checklist — ${target.invoiceNumber}` : 'GST Filing Checklist'}
      subtitle={
        target
          ? `${target.partyName} • ${formatDate(target.invoiceDate)}`
          : undefined
      }
      size="md"
      loading={saving}
      error={error}
      submitLabel={filed ? 'Save GST Filed' : 'Mark as Pending'}
      onSubmit={handleSubmit}
    >
      {target && (
        <div className="space-y-4">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
            <div className="flex justify-between text-slate-600">
              <span>Tax Type:</span>
              <span className="font-semibold text-slate-900">
                {target.taxType === 'IGST' ? 'IGST (Inter-State)' : 'CGST + SGST (Intra-State)'}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Taxable Subtotal:</span>
              <span className="tabular-nums font-medium">{formatINR(target.subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-700 font-semibold pt-1 border-t border-slate-200">
              <span>GST Tax Amount:</span>
              <span className="tabular-nums text-sky-700">{formatINR(target.taxAmount)}</span>
            </div>
          </div>

          <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-[#689D4B] bg-white cursor-pointer select-none transition-colors">
            <input
              type="checkbox"
              checked={filed}
              onChange={(e) => setFiled(e.target.checked)}
              className="w-4 h-4 accent-[#689D4B] rounded cursor-pointer"
            />
            <div className="flex-1">
              <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-[#689D4B]" />
                GST Filed?
              </div>
              <div className="text-[11px] text-slate-500">
                Tick if this tax invoice has been included in your GST return filing
              </div>
            </div>
          </label>

          {filed && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Select GST Filing Month *
              </label>
              <Dropdown
                value={month}
                onChange={setMonth}
                options={monthOptions}
                placeholder="Select filing month"
                searchable
              />
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
}
