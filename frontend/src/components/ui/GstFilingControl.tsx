'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, FileCheck2, Layers } from 'lucide-react';
import { Dropdown } from '@/components/ui/Dropdown';
import { ModalShell } from '@/components/ui/ModalShell';
import { formatMonthKeyLabel, toMonthKey } from '@/components/ui/DatePeriodFilter';
import { formatDate, formatINR, round2 } from '@/lib/format';
import { apiGet } from '@/lib/api';

export interface GstInvoiceLike {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  withTax: boolean;
  taxType: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  totalCogs?: number;
  gstFiled: boolean;
  gstFiledMonth?: string | null;
}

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

export function useGstFiledMonthOptions(invoices: GstInvoiceLike[]) {
  return useMemo(() => {
    const keys = new Set<string>();
    for (const inv of invoices) {
      if (inv.withTax && inv.gstFiled && inv.gstFiledMonth) {
        keys.add(inv.gstFiledMonth);
      }
    }
    const sorted = Array.from(keys).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'ALL', label: 'All Filed Months' },
      ...sorted.map((k) => ({ value: k, label: formatMonthKeyLabel(k) })),
    ];
  }, [invoices]);
}

function BulkGstFilingModal({
  open,
  kind,
  pendingInvoices,
  onClose,
  onSave,
}: {
  open: boolean;
  kind: 'SALE' | 'PURCHASE';
  pendingInvoices: GstInvoiceLike[];
  onClose: () => void;
  onSave: (payload: {
    invoiceIds: number[];
    gstFiled: boolean;
    gstFiledMonth: string;
  }) => Promise<void>;
}) {
  const currentMonth = toMonthKey(new Date()) || '';
  const [sourceFilter, setSourceFilter] = useState('ALL_PENDING');
  const [targetMonth, setTargetMonth] = useState(currentMonth);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invoiceMonths = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of pendingInvoices) {
      const m = toMonthKey(inv.invoiceDate);
      if (m) map.set(m, (map.get(m) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [pendingInvoices]);

  useEffect(() => {
    if (!open) return;
    setSourceFilter(invoiceMonths.length === 1 ? invoiceMonths[0][0] : 'ALL_PENDING');
    setTargetMonth(invoiceMonths[0]?.[0] || currentMonth);
    setError(null);
  }, [open, invoiceMonths, currentMonth]);

  const matchingInvoices = useMemo(() => {
    if (sourceFilter === 'ALL_PENDING') return pendingInvoices;
    return pendingInvoices.filter((inv) => toMonthKey(inv.invoiceDate) === sourceFilter);
  }, [pendingInvoices, sourceFilter]);

  const previewTotals = useMemo(() => {
    return matchingInvoices.reduce(
      (acc, inv) => ({
        taxable: round2(acc.taxable + inv.subtotal),
        gst: round2(acc.gst + inv.taxAmount),
        total: round2(acc.total + inv.totalAmount),
      }),
      { taxable: 0, gst: 0, total: 0 }
    );
  }, [matchingInvoices]);

  const monthOptions = useMemo(
    () => buildGstMonthOptions(invoiceMonths.map(([m]) => m)),
    [invoiceMonths]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (matchingInvoices.length === 0) {
      setError('No pending GST invoices match the selected filter.');
      return;
    }
    if (!targetMonth) {
      setError('Please select the GST filing month.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        invoiceIds: matchingInvoices.map((i) => i.id),
        gstFiled: true,
        gstFiledMonth: targetMonth,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark invoices as GST filed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={`Monthly GST Filing — ${kind === 'SALE' ? 'Sales' : 'Purchases'}`}
      subtitle="Mark all pending With-Tax bills for a month as GST Filed in one click"
      size="md"
      loading={saving}
      error={error}
      submitLabel={`Mark ${matchingInvoices.length} Bill(s) as Filed`}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            1. Pending Tax Invoices to File
          </label>
          <Dropdown
            value={sourceFilter}
            onChange={(val) => {
              setSourceFilter(val);
              if (val !== 'ALL_PENDING') setTargetMonth(val);
            }}
            options={[
              {
                value: 'ALL_PENDING',
                label: `All Pending Tax Bills (${pendingInvoices.length})`,
              },
              ...invoiceMonths.map(([m, count]) => ({
                value: m,
                label: `${formatMonthKeyLabel(m)} Bills (${count} pending)`,
              })),
            ]}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            2. GST Return / Filed Month *
          </label>
          <Dropdown
            value={targetMonth}
            onChange={setTargetMonth}
            options={monthOptions}
            searchable
          />
        </div>

        <div className="p-3.5 rounded-xl bg-[#F4F9F1] border border-[#C9E2BA] text-xs space-y-1.5">
          <div className="flex justify-between text-slate-700">
            <span>Pending Tax Bills Selected:</span>
            <span className="font-bold text-slate-900">{matchingInvoices.length} bill(s)</span>
          </div>
          <div className="flex justify-between text-slate-700">
            <span>Taxable Turnover (Excl. GST):</span>
            <span className="font-semibold tabular-nums whitespace-nowrap">
              {formatINR(previewTotals.taxable)}
            </span>
          </div>
          <div className="flex justify-between text-sky-800">
            <span>{kind === 'SALE' ? 'Output GST:' : 'Input GST:'}</span>
            <span className="font-semibold tabular-nums whitespace-nowrap">
              {formatINR(previewTotals.gst)}
            </span>
          </div>
          <div className="flex justify-between pt-1.5 border-t border-[#C9E2BA] font-bold text-[#43682F] text-sm">
            <span>Total Filed Turnover:</span>
            <span className="tabular-nums whitespace-nowrap">
              {formatINR(previewTotals.total)}
            </span>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

export function GstFiledSummaryPanel({
  kind,
  invoices,
  selectedFiledMonth,
  onSelectFiledMonth,
  onBulkFileMonth,
}: {
  kind: 'SALE' | 'PURCHASE';
  invoices: GstInvoiceLike[];
  selectedFiledMonth: string;
  onSelectFiledMonth: (month: string) => void;
  onBulkFileMonth?: (payload: {
    invoiceIds: number[];
    gstFiled: boolean;
    gstFiledMonth: string;
  }) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<'FILED_ONLY' | 'COMBINED'>('FILED_ONLY');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [counterpartInvoices, setCounterpartInvoices] = useState<GstInvoiceLike[]>([]);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    const endpoint = kind === 'SALE' ? '/api/purchases' : '/api/sales';
    apiGet<GstInvoiceLike[]>(endpoint)
      .then((rows) => {
        if (active && Array.isArray(rows)) setCounterpartInvoices(rows);
      })
      .catch(() => {
        // Non-blocking reference fetch; keep fallback empty array
      });
    return () => {
      active = false;
    };
  }, [expanded, kind, invoices]);

  const salesList = useMemo(
    () => (kind === 'SALE' ? invoices : counterpartInvoices),
    [kind, invoices, counterpartInvoices]
  );
  const purchasesList = useMemo(
    () => (kind === 'PURCHASE' ? invoices : counterpartInvoices),
    [kind, invoices, counterpartInvoices]
  );

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    years.add(String(new Date().getFullYear()));
    for (const inv of [...invoices, ...counterpartInvoices]) {
      const m = inv.withTax && inv.gstFiled && inv.gstFiledMonth
        ? inv.gstFiledMonth
        : toMonthKey(inv.invoiceDate);
      if (m && m.length >= 4) years.add(m.slice(0, 4));
    }
    const sorted = Array.from(years).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'ALL', label: 'All Years' },
      ...sorted.map((y) => ({ value: y, label: `Year ${y}` })),
    ];
  }, [invoices, counterpartInvoices]);

  const [selectedYear, setSelectedYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );

  useEffect(() => {
    const available = yearOptions.map((y) => y.value);
    if (!available.includes(selectedYear)) {
      setSelectedYear(available[1] || 'ALL');
    }
  }, [yearOptions, selectedYear]);

  const matchesYear = (inv: GstInvoiceLike, useFiledMonth = false) => {
    if (selectedYear === 'ALL') return true;
    const key =
      useFiledMonth && inv.gstFiled && inv.gstFiledMonth
        ? inv.gstFiledMonth
        : toMonthKey(inv.invoiceDate);
    return Boolean(key && key.startsWith(`${selectedYear}-`));
  };

  const taxInvoices = useMemo(() => invoices.filter((i) => i.withTax), [invoices]);
  const filedInvoices = useMemo(
    () => taxInvoices.filter((i) => i.gstFiled),
    [taxInvoices]
  );
  const pendingInvoices = useMemo(
    () => taxInvoices.filter((i) => !i.gstFiled),
    [taxInvoices]
  );

  // Combined mode always uses Sales (Output) turnover & Output GST; Filed Only uses current page's ledger
  const yearStats = useMemo(() => {
    const sumList = (list: GstInvoiceLike[]) =>
      list.reduce(
        (acc, inv) => ({
          count: acc.count + 1,
          taxable: round2(acc.taxable + inv.subtotal),
          gst: round2(acc.gst + inv.taxAmount),
          total: round2(acc.total + inv.totalAmount),
        }),
        { count: 0, taxable: 0, gst: 0, total: 0 }
      );

    const baseSource = viewMode === 'COMBINED' ? salesList : invoices;
    const yrAll = baseSource.filter((inv) => matchesYear(inv, inv.gstFiled));
    const yrTax = yrAll.filter((inv) => inv.withTax);
    const yrFiled = yrTax.filter((inv) => inv.gstFiled);
    const yrUnfiled = yrTax.filter((inv) => !inv.gstFiled);
    const yrNoTax = yrAll.filter((inv) => !inv.withTax);

    return {
      allBills: sumList(yrAll),
      combinedTax: sumList(yrTax),
      filed: sumList(yrFiled),
      unfiled: sumList(yrUnfiled),
      noTax: sumList(yrNoTax),
    };
  }, [viewMode, salesList, invoices, selectedYear]);

  const monthlyRows = useMemo(() => {
    const map = new Map<
      string,
      {
        monthKey: string;
        monthLabel: string;
        count: number;
        filedCount: number;
        unfiledCount: number;
        salesCount: number;
        salesFiledCount: number;
        salesUnfiledCount: number;
        purchaseCount: number;
        purchaseFiledCount: number;
        purchaseUnfiledCount: number;
        taxableValue: number;
        cgst: number;
        sgst: number;
        igst: number;
        totalGst: number;
        totalTurnover: number;
        filedTurnover: number;
        unfiledTurnover: number;
      }
    >();

    const ensureRow = (key: string) => {
      let existing = map.get(key);
      if (!existing) {
        existing = {
          monthKey: key,
          monthLabel: key === 'UNKNOWN' ? 'Unassigned Month' : formatMonthKeyLabel(key),
          count: 0,
          filedCount: 0,
          unfiledCount: 0,
          salesCount: 0,
          salesFiledCount: 0,
          salesUnfiledCount: 0,
          purchaseCount: 0,
          purchaseFiledCount: 0,
          purchaseUnfiledCount: 0,
          taxableValue: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalGst: 0,
          totalTurnover: 0,
          filedTurnover: 0,
          unfiledTurnover: 0,
        };
        map.set(key, existing);
      }
      return existing;
    };

    if (viewMode === 'COMBINED') {
      // Combined mode: Sales (Output) Turnover & Output GST, with aligned Sales vs Purchases bill counts
      for (const inv of salesList.filter((i) => i.withTax)) {
        const key =
          inv.gstFiled && inv.gstFiledMonth
            ? inv.gstFiledMonth
            : toMonthKey(inv.invoiceDate) || 'UNKNOWN';
        if (selectedYear !== 'ALL' && !key.startsWith(`${selectedYear}-`)) continue;
        const row = ensureRow(key);
        const halfTax = round2(inv.taxAmount / 2);
        const otherHalf = round2(inv.taxAmount - halfTax);

        row.count += 1;
        row.salesCount += 1;
        if (inv.gstFiled) {
          row.filedCount += 1;
          row.salesFiledCount += 1;
          row.filedTurnover = round2(row.filedTurnover + inv.totalAmount);
        } else {
          row.unfiledCount += 1;
          row.salesUnfiledCount += 1;
          row.unfiledTurnover = round2(row.unfiledTurnover + inv.totalAmount);
        }
        row.taxableValue = round2(row.taxableValue + inv.subtotal);
        if (inv.taxType === 'IGST') {
          row.igst = round2(row.igst + inv.taxAmount);
        } else {
          row.cgst = round2(row.cgst + halfTax);
          row.sgst = round2(row.sgst + otherHalf);
        }
        row.totalGst = round2(row.totalGst + inv.taxAmount);
        row.totalTurnover = round2(row.totalTurnover + inv.totalAmount);
      }

      for (const inv of purchasesList.filter((i) => i.withTax)) {
        const key =
          inv.gstFiled && inv.gstFiledMonth
            ? inv.gstFiledMonth
            : toMonthKey(inv.invoiceDate) || 'UNKNOWN';
        if (selectedYear !== 'ALL' && !key.startsWith(`${selectedYear}-`)) continue;
        const row = ensureRow(key);
        row.purchaseCount += 1;
        if (inv.gstFiled) {
          row.purchaseFiledCount += 1;
        } else {
          row.purchaseUnfiledCount += 1;
        }
      }
    } else {
      for (const inv of filedInvoices) {
        const key = inv.gstFiledMonth || toMonthKey(inv.invoiceDate) || 'UNKNOWN';
        if (selectedYear !== 'ALL' && !key.startsWith(`${selectedYear}-`)) continue;
        const row = ensureRow(key);
        const halfTax = round2(inv.taxAmount / 2);
        const otherHalf = round2(inv.taxAmount - halfTax);

        row.count += 1;
        row.filedCount += 1;
        row.filedTurnover = round2(row.filedTurnover + inv.totalAmount);
        if (kind === 'SALE') {
          row.salesCount += 1;
          row.salesFiledCount += 1;
        } else {
          row.purchaseCount += 1;
          row.purchaseFiledCount += 1;
        }
        row.taxableValue = round2(row.taxableValue + inv.subtotal);
        if (inv.taxType === 'IGST') {
          row.igst = round2(row.igst + inv.taxAmount);
        } else {
          row.cgst = round2(row.cgst + halfTax);
          row.sgst = round2(row.sgst + otherHalf);
        }
        row.totalGst = round2(row.totalGst + inv.taxAmount);
        row.totalTurnover = round2(row.totalTurnover + inv.totalAmount);
      }
    }

    return Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  }, [viewMode, kind, salesList, purchasesList, filedInvoices, selectedYear]);

  const activeSummary = useMemo(() => {
    const targetRows =
      selectedFiledMonth !== 'ALL'
        ? monthlyRows.filter((r) => r.monthKey === selectedFiledMonth)
        : monthlyRows;
    return targetRows.reduce(
      (acc, r) => ({
        count: acc.count + r.count,
        filedCount: acc.filedCount + r.filedCount,
        unfiledCount: acc.unfiledCount + r.unfiledCount,
        salesCount: acc.salesCount + r.salesCount,
        salesFiledCount: acc.salesFiledCount + r.salesFiledCount,
        salesUnfiledCount: acc.salesUnfiledCount + r.salesUnfiledCount,
        purchaseCount: acc.purchaseCount + r.purchaseCount,
        purchaseFiledCount: acc.purchaseFiledCount + r.purchaseFiledCount,
        purchaseUnfiledCount: acc.purchaseUnfiledCount + r.purchaseUnfiledCount,
        taxableValue: round2(acc.taxableValue + r.taxableValue),
        cgst: round2(acc.cgst + r.cgst),
        sgst: round2(acc.sgst + r.sgst),
        igst: round2(acc.igst + r.igst),
        totalGst: round2(acc.totalGst + r.totalGst),
        totalTurnover: round2(acc.totalTurnover + r.totalTurnover),
        filedTurnover: round2(acc.filedTurnover + r.filedTurnover),
        unfiledTurnover: round2(acc.unfiledTurnover + r.unfiledTurnover),
      }),
      {
        count: 0,
        filedCount: 0,
        unfiledCount: 0,
        salesCount: 0,
        salesFiledCount: 0,
        salesUnfiledCount: 0,
        purchaseCount: 0,
        purchaseFiledCount: 0,
        purchaseUnfiledCount: 0,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalGst: 0,
        totalTurnover: 0,
        filedTurnover: 0,
        unfiledTurnover: 0,
      }
    );
  }, [monthlyRows, selectedFiledMonth]);

  // Net Output vs Input GST Reference (Filed Only, Unfiled Only & Combined Filed + Unfiled)
  const gstNetReference = useMemo(() => {

    const calcPair = (filedFilter: boolean | 'ALL') => {
      const sRows = salesList.filter((i) => {
        if (!i.withTax) return false;
        if (filedFilter !== 'ALL' && i.gstFiled !== filedFilter) return false;
        return matchesYear(i, i.gstFiled);
      });
      const pRows = purchasesList.filter((i) => {
        if (!i.withTax) return false;
        if (filedFilter !== 'ALL' && i.gstFiled !== filedFilter) return false;
        return matchesYear(i, i.gstFiled);
      });
      const outputGst = round2(sRows.reduce((s, r) => s + r.taxAmount, 0));
      const inputGst = round2(pRows.reduce((s, r) => s + r.taxAmount, 0));
      const outputCgst = round2(
        sRows.reduce((s, r) => s + (r.taxType === 'IGST' ? 0 : round2(r.taxAmount / 2)), 0)
      );
      const outputSgst = round2(
        sRows.reduce(
          (s, r) => s + (r.taxType === 'IGST' ? 0 : round2(r.taxAmount - round2(r.taxAmount / 2))),
          0
        )
      );
      const outputIgst = round2(
        sRows.reduce((s, r) => s + (r.taxType === 'IGST' ? r.taxAmount : 0), 0)
      );
      const netRaw = round2(outputGst - inputGst);
      const salesTaxable = round2(sRows.reduce((s, r) => s + r.subtotal, 0));
      const salesProfit = round2(
        sRows.reduce((s, r) => s + (r.subtotal - (r.totalCogs ?? 0)), 0)
      );
      const hasSalesCostData = sRows.some((r) => typeof r.totalCogs === 'number');

      return {
        salesCount: sRows.length,
        purchaseCount: pRows.length,
        salesTaxable,
        salesProfit: hasSalesCostData ? salesProfit : null,
        outputGst,
        outputCgst,
        outputSgst,
        outputIgst,
        inputGst,
        netRaw,
        netPayable: round2(Math.max(0, netRaw)),
        itcSurplus: round2(Math.max(0, -netRaw)),
      };
    };

    const unfiled = calcPair(false);
    const filed = calcPair(true);
    const combinedOutputGst = round2(filed.outputGst + unfiled.outputGst);
    const combinedInputGst = round2(filed.inputGst + unfiled.inputGst);
    const combinedNetRaw = round2(combinedOutputGst - combinedInputGst);
    const creditAppliedAgainstUnfiled = round2(
      Math.min(filed.itcSurplus, unfiled.netPayable)
    );
    const cashTaxRemainingAfterCredit = round2(
      Math.max(0, unfiled.netPayable - creditAppliedAgainstUnfiled)
    );

    return {
      unfiled,
      filed,
      combined: {
        ...calcPair('ALL'),
        outputGst: combinedOutputGst,
        inputGst: combinedInputGst,
        netRaw: combinedNetRaw,
        netPayable: round2(Math.max(0, combinedNetRaw)),
        itcSurplus: round2(Math.max(0, -combinedNetRaw)),
        creditAppliedAgainstUnfiled,
        cashTaxRemainingAfterCredit,
      },
    };
  }, [kind, invoices, counterpartInvoices, selectedYear]);

  if (taxInvoices.length === 0) {
    return null;
  }

  const yearHeading = selectedYear === 'ALL' ? 'All Years' : `Year ${selectedYear}`;

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs w-full min-w-0">
      <div
        onClick={() => setExpanded((v) => !v)}
        className={`px-4 py-3 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 cursor-pointer select-none hover:bg-slate-100/60 transition-colors ${
          expanded ? 'border-b border-slate-200' : ''
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileCheck2 className="w-4 h-4 text-[#689D4B] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              GST Filed Monthly Turnover ({kind === 'SALE' ? 'Sales' : 'Purchases'})
            </h2>
            <p className="text-[11px] text-slate-500">
              {selectedFiledMonth === 'ALL'
                ? `${filedInvoices.length} filed bill(s) across ${monthlyRows.length} month(s) • ${pendingInvoices.length} tax bill(s) pending`
                : `Showing GST Filed total for ${formatMonthKeyLabel(selectedFiledMonth)}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {/* Segmented Toggle: Filed Only vs Filed + Unfiled */}
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100/80">
            <button
              type="button"
              onClick={() => {
                setViewMode('FILED_ONLY');
                if (!expanded) setExpanded(true);
              }}
              className={`px-2.5 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'FILED_ONLY'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              Filed Only
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('COMBINED');
                if (!expanded) setExpanded(true);
              }}
              className={`px-2.5 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'COMBINED'
                  ? 'bg-white text-[#43682F] shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              Filed + Unfiled
            </button>
          </div>

          {selectedFiledMonth !== 'ALL' && (
            <button
              type="button"
              onClick={() => onSelectFiledMonth('ALL')}
              className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
            >
              Show All Filed Months
            </button>
          )}
          {pendingInvoices.length > 0 && onBulkFileMonth && (
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg shadow-2xs"
            >
              <Layers className="w-3.5 h-3.5" />
              File Monthly GST ({pendingInvoices.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded-lg text-slate-600 hover:text-slate-900"
          >
            {expanded ? (
              <>
                Hide <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                View Turnover <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-4">
          {/* Yearly Total Turnover Strip (Filed + Unfiled + All Bills) */}
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {yearHeading}{' '}
                  {viewMode === 'COMBINED'
                    ? 'Sales (Output) Turnover Summary (Filed + Unfiled)'
                    : `Total Turnover Summary (${kind === 'SALE' ? 'Sales' : 'Purchases'} Filed Only)`}
                </div>
                <div className="text-[11px] text-slate-500">
                  {viewMode === 'COMBINED'
                    ? `Total sales (output) turnover and Output GST for ${yearHeading.toLowerCase()} across filed and pending GST bills`
                    : `Filed ${kind === 'SALE' ? 'sales' : 'purchase'} turnover for ${yearHeading.toLowerCase()}`}
                </div>
              </div>
              <div className="w-36">
                <Dropdown
                  value={selectedYear}
                  onChange={(yr) => {
                    setSelectedYear(yr);
                    if (
                      yr !== 'ALL' &&
                      selectedFiledMonth !== 'ALL' &&
                      !selectedFiledMonth.startsWith(`${yr}-`)
                    ) {
                      onSelectFiledMonth('ALL');
                    }
                  }}
                  options={yearOptions}
                  searchable={false}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="min-w-0 p-3 rounded-xl bg-white border border-slate-300 overflow-hidden">
                <div className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide truncate">
                  {viewMode === 'COMBINED'
                    ? `${yearHeading} Sales GST Total (Filed + Unfiled)`
                    : `${yearHeading} GST Total (Filed + Unfiled)`}
                </div>
                <div className="mt-1 text-base font-bold text-slate-900 tabular-nums whitespace-nowrap overflow-x-auto">
                  {formatINR(yearStats.combinedTax.total)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {yearStats.combinedTax.count} tax bills •{' '}
                  {viewMode === 'COMBINED' ? 'Output GST' : 'GST'}{' '}
                  {formatINR(yearStats.combinedTax.gst)}
                </div>
              </div>

              <div className="min-w-0 p-3 rounded-xl bg-[#F4F9F1] border border-[#C9E2BA] overflow-hidden">
                <div className="text-[11px] font-semibold text-[#43682F] uppercase tracking-wide truncate">
                  {viewMode === 'COMBINED'
                    ? `${yearHeading} Sales Filed Total`
                    : `${yearHeading} Filed Total`}
                </div>
                <div className="mt-1 text-base font-bold text-[#375328] tabular-nums whitespace-nowrap overflow-x-auto">
                  {formatINR(yearStats.filed.total)}
                </div>
                <div className="text-[11px] text-[#43682F]/80 mt-0.5 truncate">
                  {yearStats.filed.count} filed • Taxable {formatINR(yearStats.filed.taxable)}
                </div>
              </div>

              <div className="min-w-0 p-3 rounded-xl bg-amber-50/50 border border-amber-200 overflow-hidden">
                <div className="text-[11px] font-semibold text-amber-800 uppercase tracking-wide truncate">
                  {viewMode === 'COMBINED'
                    ? `${yearHeading} Sales Unfiled Total`
                    : `${yearHeading} Unfiled Total`}
                </div>
                <div className="mt-1 text-base font-bold text-amber-900 tabular-nums whitespace-nowrap overflow-x-auto">
                  {formatINR(yearStats.unfiled.total)}
                </div>
                <div className="text-[11px] text-amber-800/80 mt-0.5 truncate">
                  {yearStats.unfiled.count} pending •{' '}
                  {viewMode === 'COMBINED' ? 'Output GST' : 'GST'}{' '}
                  {formatINR(yearStats.unfiled.gst)}
                </div>
              </div>

              <div className="min-w-0 p-3 rounded-xl bg-sky-50/50 border border-sky-200 overflow-hidden">
                <div className="text-[11px] font-semibold text-sky-700 uppercase tracking-wide truncate">
                  {viewMode === 'COMBINED'
                    ? `${yearHeading} All Sales (Tax + Non-Tax)`
                    : `${yearHeading} Total (Tax + Non-Tax)`}
                </div>
                <div className="mt-1 text-base font-bold text-sky-900 tabular-nums whitespace-nowrap overflow-x-auto">
                  {formatINR(yearStats.allBills.total)}
                </div>
                <div className="text-[11px] text-sky-700/80 mt-0.5 truncate">
                  {yearStats.allBills.count} all bills • No-Tax {formatINR(yearStats.noTax.total)}
                </div>
              </div>
            </div>
          </div>

          {/* Selected Month / Active Breakdown (adapts to Filed Only vs Filed + Unfiled) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="min-w-0 p-3 rounded-xl bg-white border border-slate-200 overflow-hidden">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide truncate">
                {viewMode === 'COMBINED'
                  ? selectedFiledMonth === 'ALL'
                    ? `${yearHeading} Sales Taxable Value (Filed + Unfiled)`
                    : `${formatMonthKeyLabel(selectedFiledMonth)} Sales Taxable Value`
                  : selectedFiledMonth === 'ALL'
                    ? `${yearHeading} Filed Taxable Value`
                    : `${formatMonthKeyLabel(selectedFiledMonth)} Taxable Value`}
              </div>
              <div className="mt-1 text-base font-bold text-slate-900 tabular-nums whitespace-nowrap overflow-x-auto">
                {formatINR(activeSummary.taxableValue)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                {viewMode === 'COMBINED'
                  ? `${activeSummary.salesFiledCount} filed • ${activeSummary.salesUnfiledCount} unfiled sales (${activeSummary.purchaseCount} purchases)`
                  : `${activeSummary.count} filed bill(s) excl. GST`}
              </div>
            </div>

            <div className="min-w-0 p-3 rounded-xl bg-white border border-slate-200 overflow-hidden">
              <div className="text-[11px] font-semibold text-sky-700 uppercase tracking-wide truncate">
                {viewMode === 'COMBINED'
                  ? 'Total Sales Output GST (Filed + Unfiled)'
                  : kind === 'SALE'
                    ? 'Output GST Filed'
                    : 'Input GST Filed'}
              </div>
              <div className="mt-1 text-base font-bold text-sky-900 tabular-nums whitespace-nowrap overflow-x-auto">
                {formatINR(activeSummary.totalGst)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                CGST {formatINR(activeSummary.cgst)} • SGST {formatINR(activeSummary.sgst)} • IGST {formatINR(activeSummary.igst)}
              </div>
            </div>

            <div className="min-w-0 p-3 rounded-xl bg-[#F4F9F1]/70 border border-[#C9E2BA] overflow-hidden">
              <div className="text-[11px] font-semibold text-[#43682F] uppercase tracking-wide truncate">
                {viewMode === 'COMBINED'
                  ? selectedFiledMonth === 'ALL'
                    ? `${yearHeading} Sales Turnover (Incl. Output GST)`
                    : `${formatMonthKeyLabel(selectedFiledMonth)} Sales Turnover`
                  : selectedFiledMonth === 'ALL'
                    ? `${yearHeading} Filed Turnover (Incl. GST)`
                    : `${formatMonthKeyLabel(selectedFiledMonth)} Filed Turnover`}
              </div>
              <div className="mt-1 text-base font-bold text-[#375328] tabular-nums whitespace-nowrap overflow-x-auto">
                {formatINR(activeSummary.totalTurnover)}
              </div>
              <div className="text-[11px] text-[#43682F]/80 mt-0.5 truncate">
                {viewMode === 'COMBINED'
                  ? `Filed ${formatINR(activeSummary.filedTurnover)} • Unfiled ${formatINR(activeSummary.unfiledTurnover)}`
                  : 'Taxable + GST total'}
              </div>
            </div>
          </div>

          {/* Month-by-Month Breakdown Table */}
          {monthlyRows.length > 0 ? (
            <div className="border border-slate-200 rounded-xl overflow-hidden w-full min-w-0">
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[880px] text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-2 font-semibold whitespace-nowrap">
                        {viewMode === 'COMBINED' ? 'Month' : 'Filed Month'}
                      </th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">
                        {viewMode === 'COMBINED' ? 'Bills (Sales / Pur.)' : 'Bills Filed'}
                      </th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">
                        {viewMode === 'COMBINED' ? 'Sales Taxable Value' : 'Taxable Value'}
                      </th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">CGST</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">SGST</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">IGST</th>
                      <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">
                        {viewMode === 'COMBINED' ? 'Output GST' : 'Total GST'}
                      </th>
                      <th className="text-right px-4 py-2 font-semibold whitespace-nowrap">
                        {viewMode === 'COMBINED' ? 'Sales Turnover' : 'Filed Turnover'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyRows.map((row) => {
                      const active = selectedFiledMonth === row.monthKey;
                      const totalFiledInMonth =
                        row.salesFiledCount + row.purchaseFiledCount;
                      const totalUnfiledInMonth =
                        row.salesUnfiledCount + row.purchaseUnfiledCount;
                      return (
                        <tr
                          key={row.monthKey}
                          onClick={() => onSelectFiledMonth(active ? 'ALL' : row.monthKey)}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#F4F9F1]' : 'hover:bg-slate-50/80'
                          }`}
                          title="Click to filter invoices by this month"
                        >
                          <td className="px-4 py-2 font-semibold text-slate-900 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              {row.monthLabel}
                              {viewMode === 'COMBINED' && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-medium">
                                  {totalFiledInMonth} filed • {totalUnfiledInMonth} unfiled
                                </span>
                              )}
                              {active && (
                                <span className="px-1.5 py-0.5 rounded bg-[#689D4B] text-white text-[10px]">
                                  Filtered
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-700 whitespace-nowrap">
                            {viewMode === 'COMBINED' ? (
                              <span>
                                <span className="font-semibold text-slate-800">
                                  {row.salesCount} {row.salesCount === 1 ? 'sale' : 'sales'}
                                </span>
                                <span className="text-slate-400 mx-1">/</span>
                                <span className="text-slate-600">
                                  {row.purchaseCount}{' '}
                                  {row.purchaseCount === 1 ? 'purchase' : 'purchases'}
                                </span>
                              </span>
                            ) : (
                              row.count
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-medium text-slate-800 whitespace-nowrap">
                            {formatINR(row.taxableValue)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                            {formatINR(row.cgst)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                            {formatINR(row.sgst)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                            {formatINR(row.igst)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold text-sky-700 whitespace-nowrap">
                            {formatINR(row.totalGst)}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums font-bold text-[#43682F] whitespace-nowrap">
                            {formatINR(row.totalTurnover)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                    <tr>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {viewMode === 'COMBINED' ? 'Total (Filed + Unfiled)' : 'Total Filed'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {viewMode === 'COMBINED' ? (
                          <span>
                            {activeSummary.salesCount} sales / {activeSummary.purchaseCount} purchases
                          </span>
                        ) : (
                          activeSummary.count
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {formatINR(activeSummary.taxableValue)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {formatINR(activeSummary.cgst)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {formatINR(activeSummary.sgst)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {formatINR(activeSummary.igst)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-sky-800 whitespace-nowrap">
                        {formatINR(activeSummary.totalGst)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-[#43682F] whitespace-nowrap">
                        {formatINR(activeSummary.totalTurnover)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
              {viewMode === 'COMBINED'
                ? 'No With-Tax bills found for the selected year.'
                : 'No With-Tax bills have been marked GST Filed yet. Tick the checkbox in the GST Filed? column or click File Monthly GST above.'}
            </div>
          )}

          {/* Muted Reference-Only Strip: Output GST (Sales) - Input GST Credit (Purchases) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-sm text-slate-700 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-800">
                Input GST vs Output GST Estimate ({yearHeading} •{' '}
                {viewMode === 'COMBINED' ? 'Filed + Unfiled Combined' : 'Filed Only'})
              </div>
              <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-xs font-medium">
                For Reference Only
              </span>
            </div>

            {viewMode === 'COMBINED' ? (
              <div className="space-y-3.5">
                {/* Combined Net GST Payable Card */}
                <div className="min-w-0 p-4 rounded-xl bg-white border border-slate-200 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-slate-800">
                    <span>Combined Net GST to Pay (Filed + Unfiled)</span>
                    <span className="text-xs text-slate-500 font-medium">
                      {gstNetReference.combined.salesCount} sales /{' '}
                      {gstNetReference.combined.purchaseCount} purchases
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2">
                      <div className="flex justify-between gap-3 text-xs sm:text-sm font-semibold text-slate-800">
                        <span>Total Sales Output GST (Filed + Unfiled)</span>
                        <span className="tabular-nums whitespace-nowrap text-slate-900">
                          {formatINR(gstNetReference.combined.outputGst)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3 text-xs text-slate-600">
                        <span>• Already Filed Output GST ({gstNetReference.filed.salesCount})</span>
                        <span className="tabular-nums whitespace-nowrap font-medium text-slate-800">
                          {formatINR(gstNetReference.filed.outputGst)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3 text-xs text-slate-600">
                        <span>• Unfiled / Pending Output GST ({gstNetReference.unfiled.salesCount})</span>
                        <span className="tabular-nums whitespace-nowrap font-medium text-slate-800">
                          {formatINR(gstNetReference.unfiled.outputGst)}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2">
                      <div className="flex justify-between gap-3 text-xs sm:text-sm font-semibold text-slate-800">
                        <span>Less: Purchase Input GST Credit</span>
                        <span className="tabular-nums whitespace-nowrap text-slate-900">
                          {formatINR(gstNetReference.combined.inputGst)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3 text-xs text-slate-600">
                        <span>• Filed Purchase Input GST ({gstNetReference.filed.purchaseCount})</span>
                        <span className="tabular-nums whitespace-nowrap font-medium text-slate-800">
                          {formatINR(gstNetReference.filed.inputGst)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3 text-xs text-slate-600">
                        <span>• Unfiled Purchase Input GST ({gstNetReference.unfiled.purchaseCount})</span>
                        <span className="tabular-nums whitespace-nowrap font-medium text-slate-800">
                          {formatINR(gstNetReference.unfiled.inputGst)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-sm font-bold text-slate-900">
                    {gstNetReference.combined.netRaw >= 0 ? (
                      <>
                        <span>Net GST to Pay (Total Output − Total Input Credit)</span>
                        <span className="tabular-nums whitespace-nowrap text-base text-slate-900">
                          {formatINR(gstNetReference.combined.netPayable)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>Excess Input Credit Status (Not Payable)</span>
                        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-sm sm:text-base tabular-nums whitespace-nowrap">
                          Credit Left (Carry Forward): {formatINR(gstNetReference.combined.itcSurplus)}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Clear Filed vs Unfiled & Credit Offset Breakdown Note */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 flex flex-wrap items-center justify-between gap-3">
                    <div className="leading-relaxed">
                      {gstNetReference.filed.itcSurplus > 0 ? (
                        <span>
                          Filed Excess Credit ({formatINR(gstNetReference.filed.itcSurplus)}) applied against Unfiled Net Tax ({formatINR(gstNetReference.unfiled.netPayable)})
                          {gstNetReference.unfiled.itcSurplus > 0 &&
                            ` • Unfiled Excess Credit: ${formatINR(gstNetReference.unfiled.itcSurplus)}`}
                        </span>
                      ) : (
                        <span>
                          <strong>Filed Net Tax:</strong>{' '}
                          {formatINR(gstNetReference.filed.netPayable)} •{' '}
                          <strong>Unfiled Net Tax:</strong>{' '}
                          {gstNetReference.unfiled.netRaw >= 0
                            ? `${formatINR(gstNetReference.unfiled.netPayable)} payable`
                            : `${formatINR(gstNetReference.unfiled.itcSurplus)} excess input credit`}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 tabular-nums whitespace-nowrap">
                      <span className="font-bold text-slate-900">
                        Cash Tax Payable Now:{' '}
                        {gstNetReference.combined.netRaw >= 0
                          ? formatINR(
                              gstNetReference.filed.itcSurplus > 0
                                ? gstNetReference.combined.cashTaxRemainingAfterCredit
                                : gstNetReference.unfiled.netPayable
                            )
                          : formatINR(0)}
                      </span>
                      {gstNetReference.combined.netRaw < 0 && (
                        <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-xs">
                          Credit Left (Carry Forward): {formatINR(gstNetReference.combined.itcSurplus)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Side-by-Side Unfiled vs Filed Reference Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="min-w-0 p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-slate-800">
                      <span>Unfiled / Pending Split</span>
                      <span className="text-xs text-slate-500 font-normal">
                        {gstNetReference.unfiled.salesCount} sale / {gstNetReference.unfiled.purchaseCount} purchase
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 text-xs sm:text-sm text-slate-600">
                      <span>Unfiled Output − Unfiled Input</span>
                      <span className="tabular-nums whitespace-nowrap font-bold text-slate-900">
                        {gstNetReference.unfiled.netRaw >= 0
                          ? `${formatINR(gstNetReference.unfiled.netPayable)} payable`
                          : `${formatINR(gstNetReference.unfiled.itcSurplus)} ITC credit`}
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-slate-800">
                      <span>Already Filed Split</span>
                      <span className="text-xs text-slate-500 font-normal">
                        {gstNetReference.filed.salesCount} sale / {gstNetReference.filed.purchaseCount} purchase
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 text-xs sm:text-sm text-slate-600">
                      <span>Filed Output − Filed Input</span>
                      <span className="tabular-nums whitespace-nowrap font-bold text-slate-900">
                        {gstNetReference.filed.netRaw >= 0
                          ? `${formatINR(gstNetReference.filed.netPayable)} net filed`
                          : `${formatINR(gstNetReference.filed.itcSurplus)} excess credit`}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Filed Only Net GST Summary */
              <div className="min-w-0 p-4 rounded-xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-sm font-bold text-slate-800">
                  <span>Filed Docs — Net GST Summary</span>
                  <span className="text-xs text-slate-500 font-medium">
                    {gstNetReference.filed.salesCount} sale / {gstNetReference.filed.purchaseCount} purchase
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-xs sm:text-sm text-slate-600">
                  <span>Filed Sales Output GST</span>
                  <span className="tabular-nums whitespace-nowrap font-semibold text-slate-900">
                    {formatINR(gstNetReference.filed.outputGst)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-xs sm:text-sm text-slate-600">
                  <span>Less: Filed Purchase Input GST Credit</span>
                  <span className="tabular-nums whitespace-nowrap font-semibold text-slate-900">
                    {formatINR(gstNetReference.filed.inputGst)}
                  </span>
                </div>
                {gstNetReference.filed.salesProfit !== null && (
                  <div className="flex justify-between gap-3 text-xs text-slate-500">
                    <span>Profit Margin on Filed Tax Sales</span>
                    <span className="tabular-nums whitespace-nowrap font-medium text-slate-700">
                      {formatINR(gstNetReference.filed.salesProfit)}
                    </span>
                  </div>
                )}
                <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-sm font-bold text-slate-900">
                  {gstNetReference.filed.itcSurplus > 0 ? (
                    <>
                      <span>Net Filed GST (Cash Tax Payable: {formatINR(0)})</span>
                      <span className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-sm tabular-nums whitespace-nowrap">
                        Credit Left (Carry Forward): {formatINR(gstNetReference.filed.itcSurplus)}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>Net Filed GST (Output − Input)</span>
                      <span className="tabular-nums whitespace-nowrap text-base text-slate-900">
                        {formatINR(gstNetReference.filed.netPayable)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {onBulkFileMonth && (
        <BulkGstFilingModal
          open={bulkOpen}
          kind={kind}
          pendingInvoices={pendingInvoices}
          onClose={() => setBulkOpen(false)}
          onSave={onBulkFileMonth}
        />
      )}
    </div>
  );
}
