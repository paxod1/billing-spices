'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, UserPlus, AlertTriangle, Layers } from 'lucide-react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { LotSelectorModal, LotSelectionTarget } from '@/components/modals/LotSelectorModal';
import { apiGet, apiPost, apiPut } from '@/lib/api';
import { convertToKg, formatINR, round2, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

interface Customer {
  id: number;
  name: string;
  billingAddress?: string | null;
  advanceBalance?: number;
}

interface Product {
  id: number;
  name: string;
  unit: string;
  bagWeightKg: number;
  stockQty: number;
  avgCost: number;
  weightedAvgCost?: number;
  fifoAvgRatePerKg?: number;
  defaultTaxRate: number;
}

interface SalesLineRow {
  productId: string;
  unit: string;
  qty: string;
  ratePerKg: string; // Empty manual numeric input!
  taxPercent: string;
  lotAllocations?: Array<{ purchaseItemId: number; qtyKg: number }>;
  selectedLotAvgRate?: number;
  lotsConfirmed?: boolean;
}

interface EditingSalesInvoice {
  id: number;
  invoiceNumber: string;
  customerId: number;
  customerAddress?: string | null;
  invoiceDate: string;
  withTax: boolean;
  taxType: string;
  advanceApplied?: number;
  paidAmount: number;
  balanceDue: number;
  notes?: string | null;
  items: Array<{
    productId: number;
    unit: string;
    enteredQty: number;
    qtyKg: number;
    ratePerKg: number;
    costPerKg: number;
    taxPercent: number;
    lotAllocations?: Array<{ purchaseItemId: number; qtyKg: number }>;
  }>;
  payments: Array<{
    amount: number;
    isAdvance?: boolean;
    account?: { code: string };
  }>;
}

export function SalesInvoiceModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast, cashInHand, bankBalance } =
    useApp();
  const isEdit = activeModal === 'EDIT_SALE' && Boolean(modalPayload.salesInvoiceId);
  const open = activeModal === 'NEW_SALE' || activeModal === 'EDIT_SALE';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [rawProducts, setRawProducts] = useState<Product[]>([]);
  const [editingInvoice, setEditingInvoice] = useState<EditingSalesInvoice | null>(null);

  const [customerId, setCustomerId] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(toDateInputValue());
  const [withTax, setWithTax] = useState(false);
  const [taxType, setTaxType] = useState<'CGST_SGST' | 'IGST'>('CGST_SGST');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<SalesLineRow[]>([
    { productId: '', unit: 'KG', qty: '', ratePerKg: '', taxPercent: '5' },
  ]);

  // Inline Quick-Add Customer
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCusName, setNewCusName] = useState('');
  const [newCusPhone, setNewCusPhone] = useState('');
  const [newCusAddress, setNewCusAddress] = useState('');
  const [savingCus, setSavingCus] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reportError = (msg: string) => {
    setError(msg);
    showToast(msg, 'error');
  };

  // Collect / Receive Payment Now at Sale Creation
  const [collectMode, setCollectMode] = useState<'UNPAID' | 'PARTIAL' | 'FULL'>('UNPAID');
  const [receivedNow, setReceivedNow] = useState('');
  const [paymentAccountCode, setPaymentAccountCode] = useState<'1000' | '1010'>('1000');

  // Optional Purchase Lot Selection Popup state
  const [lotModalOpen, setLotModalOpen] = useState(false);
  const [lotModalMode, setLotModalMode] = useState<'APPLY_ONLY' | 'SUBMIT_SALE'>('SUBMIT_SALE');
  const [lotModalTargets, setLotModalTargets] = useState<LotSelectionTarget[]>([]);

  useEffect(() => {
    if (!open) {
      setEditingInvoice(null);
      return;
    }
    setError(null);
    setInvoiceDate(toDateInputValue());
    setWithTax(false);
    setTaxType('CGST_SGST');
    setNotes('');
    setCollectMode('UNPAID');
    setReceivedNow('');
    setPaymentAccountCode('1000');
    setShowNewCustomer(false);
    setItems([{ productId: '', unit: 'KG', qty: '', ratePerKg: '', taxPercent: '5' }]);

    const editFetch =
      isEdit && modalPayload.salesInvoiceId
        ? apiGet<EditingSalesInvoice>(`/api/sales/${modalPayload.salesInvoiceId}`)
        : Promise.resolve(null);

    Promise.all([apiGet<Customer[]>('/api/customers'), apiGet<Product[]>('/api/products'), editFetch])
      .then(([custs, prods, inv]) => {
        setCustomers(custs);
        setRawProducts(prods);
        if (inv) {
          setEditingInvoice(inv);
          setCustomerId(String(inv.customerId));
          setCustomerAddress(inv.customerAddress || '');
          setInvoiceDate(toDateInputValue(inv.invoiceDate));
          setWithTax(inv.withTax);
          setTaxType((inv.taxType === 'IGST' ? 'IGST' : 'CGST_SGST') as 'CGST_SGST' | 'IGST');
          setNotes(inv.notes || '');
          setItems(
            inv.items.map((it) => ({
              productId: String(it.productId),
              unit: it.unit || 'KG',
              qty: String(it.enteredQty),
              ratePerKg: String(it.ratePerKg),
              taxPercent: String(it.taxPercent ?? 5),
              lotAllocations:
                it.lotAllocations && it.lotAllocations.length > 0
                  ? it.lotAllocations.map((l) => ({
                      purchaseItemId: l.purchaseItemId,
                      qtyKg: l.qtyKg,
                    }))
                  : undefined,
              selectedLotAvgRate:
                it.lotAllocations && it.lotAllocations.length > 0 ? it.costPerKg : undefined,
              lotsConfirmed: Boolean(it.lotAllocations && it.lotAllocations.length > 0),
            }))
          );
          const directReceived = round2(
            inv.payments
              .filter((p) => !p.isAdvance)
              .reduce((sum, p) => sum + p.amount, 0)
          );
          const acctCode = inv.payments[0]?.account?.code === '1010' ? '1010' : '1000';
          setPaymentAccountCode(acctCode);
          if (directReceived <= 0.005) {
            setCollectMode('UNPAID');
            setReceivedNow('');
          } else if (inv.balanceDue <= 0.005) {
            setCollectMode('FULL');
            setReceivedNow(String(directReceived));
          } else {
            setCollectMode('PARTIAL');
            setReceivedNow(String(directReceived));
          }
        } else if (modalPayload.customerId) {
          setEditingInvoice(null);
          setCustomerId(String(modalPayload.customerId));
          const found = custs.find((c) => c.id === modalPayload.customerId);
          setCustomerAddress(found?.billingAddress || '');
        } else {
          setEditingInvoice(null);
          setCustomerId('');
          setCustomerAddress('');
        }
      })
      .catch((e) => reportError(e instanceof Error ? e.message : 'Failed to load lookup data'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isEdit, modalPayload.salesInvoiceId, modalPayload.customerId]);

  const products = useMemo(() => {
    if (!isEdit || !editingInvoice) return rawProducts;
    const heldByProduct = new Map<number, number>();
    for (const it of editingInvoice.items) {
      heldByProduct.set(it.productId, (heldByProduct.get(it.productId) || 0) + it.qtyKg);
    }
    return rawProducts.map((p) => {
      const held = heldByProduct.get(p.id) || 0;
      if (held <= 0) return p;
      return {
        ...p,
        stockQty: Math.round((p.stockQty + held) * 10000) / 10000,
      };
    });
  }, [rawProducts, isEdit, editingInvoice]);

  const handleSelectCustomer = (id: string) => {
    setCustomerId(id);
    const cus = customers.find((c) => String(c.id) === id);
    setCustomerAddress(cus?.billingAddress || '');
  };

  const handleInlineAddCustomer = async () => {
    if (!newCusName.trim()) {
      reportError('Please enter a customer name.');
      return;
    }
    setSavingCus(true);
    setError(null);
    try {
      const created = await apiPost<Customer>('/api/customers', {
        name: newCusName.trim(),
        phone: newCusPhone.trim() || undefined,
        billingAddress: newCusAddress.trim() || undefined,
      });
      setCustomers((prev) => [...prev, created]);
      setCustomerId(String(created.id));
      setCustomerAddress(created.billingAddress || '');
      setShowNewCustomer(false);
      setNewCusName('');
      setNewCusPhone('');
      setNewCusAddress('');
      triggerRefresh();
      showToast(`Customer "${created.name}" created & selected`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to add customer');
    } finally {
      setSavingCus(false);
    }
  };

  const updateRow = (idx: number, patch: Partial<SalesLineRow>) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let taxAmount = 0;
    let totalEstCost = 0;
    let hasStockError = false;

    const computedRows = items.map((row) => {
      const prod = products.find((p) => String(p.id) === row.productId);
      const qtyNum = Number(row.qty) || 0;
      const rateNum = Number(row.ratePerKg) || 0;
      const qtyKg = convertToKg(row.unit, qtyNum, prod?.bagWeightKg || 50);
      const stockExceeded = Boolean(prod && qtyKg > prod.stockQty + 0.0001);
      if (stockExceeded) hasStockError = true;

      const stockAvgRate =
        row.selectedLotAvgRate ?? (prod ? prod.fifoAvgRatePerKg ?? prod.avgCost : 0);
      const lineSub = round2(qtyKg * rateNum);
      const lineEstCost = round2(qtyKg * stockAvgRate);
      const lineEstProfit = rateNum > 0 && qtyKg > 0 ? round2(lineSub - lineEstCost) : 0;
      const rateDiffPerKg = rateNum > 0 && prod ? round2(rateNum - stockAvgRate) : 0;

      const taxPct = withTax ? Math.max(0, Number(row.taxPercent) || 0) : 0;
      const lineTax = withTax ? round2((lineSub * taxPct) / 100) : 0;
      subtotal = round2(subtotal + lineSub);
      taxAmount = round2(taxAmount + lineTax);
      if (rateNum > 0 && qtyKg > 0) {
        totalEstCost = round2(totalEstCost + lineEstCost);
      }
      return {
        prod,
        qtyKg,
        rateNum,
        stockAvgRate,
        rateDiffPerKg,
        lineEstProfit,
        stockExceeded,
        lineSub,
        lineTax,
        lineTotal: round2(lineSub + lineTax),
      };
    });

    const totalEstProfit = round2(subtotal - totalEstCost);

    return {
      computedRows,
      hasStockError,
      subtotal,
      taxAmount: withTax ? taxAmount : 0,
      grandTotal: round2(subtotal + (withTax ? taxAmount : 0)),
      totalEstCost,
      totalEstProfit,
    };
  }, [items, products, withTax]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => String(c.id) === customerId) || null,
    [customers, customerId]
  );

  const restoredEditAdvance =
    isEdit && editingInvoice && String(editingInvoice.customerId) === customerId
      ? editingInvoice.advanceApplied || 0
      : 0;
  const availableAdvance = round2(
    Math.max(0, (selectedCustomer?.advanceBalance || 0) + restoredEditAdvance)
  );
  const advanceApplied = round2(Math.min(availableAdvance, totals.grandTotal));
  const netPayableAfterAdvance = round2(Math.max(0, totals.grandTotal - advanceApplied));

  const effectiveReceivedNow = useMemo(() => {
    if (collectMode === 'FULL') return netPayableAfterAdvance;
    if (collectMode === 'PARTIAL') return round2(Math.max(0, Number(receivedNow) || 0));
    return 0;
  }, [collectMode, receivedNow, netPayableAfterAdvance]);

  const balanceAfterCollect = useMemo(() => {
    return round2(Math.max(0, netPayableAfterAdvance - effectiveReceivedNow));
  }, [netPayableAfterAdvance, effectiveReceivedNow]);

  const submitSale = async (rowsToSubmit: SalesLineRow[], useManualLots: boolean) => {
    const validItems = rowsToSubmit.filter(
      (r) => r.productId && Number(r.qty) > 0 && Number(r.ratePerKg) > 0
    );
    const submittedGrandTotal = round2(
      validItems.reduce((sum, r) => {
        const prod = products.find((p) => String(p.id) === r.productId);
        const qtyKg = convertToKg(r.unit, Number(r.qty) || 0, prod?.bagWeightKg || 50);
        const sub = round2(qtyKg * (Number(r.ratePerKg) || 0));
        const tax = withTax ? round2((sub * Math.max(0, Number(r.taxPercent) || 0)) / 100) : 0;
        return sum + sub + tax;
      }, 0)
    );
    const submittedNetPayable = round2(
      Math.max(0, submittedGrandTotal - Math.min(availableAdvance, submittedGrandTotal))
    );
    const finalReceivedNow =
      collectMode === 'FULL'
        ? submittedNetPayable
        : collectMode === 'PARTIAL'
          ? round2(Math.max(0, Number(receivedNow) || 0))
          : 0;

    if (finalReceivedNow > submittedNetPayable + 0.01) {
      reportError(
        `Collected amount cannot exceed net payable balance (${formatINR(submittedNetPayable)}).`
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const payload = {
        customerId: Number(customerId),
        customerAddress: customerAddress.trim() || undefined,
        invoiceDate,
        withTax,
        taxType,
        notes: notes.trim() || undefined,
        receivedNow: finalReceivedNow > 0 ? finalReceivedNow : 0,
        paymentAccountCode: finalReceivedNow > 0 ? paymentAccountCode : undefined,
        items: validItems.map((r) => ({
          productId: Number(r.productId),
          unit: r.unit,
          qty: Number(r.qty),
          ratePerKg: Number(r.ratePerKg),
          taxPercent: withTax ? Number(r.taxPercent) || 0 : 0,
          lotAllocations: useManualLots ? r.lotAllocations : undefined,
        })),
      };
      const inv =
        isEdit && editingInvoice
          ? await apiPut<{ invoiceNumber: string; advanceApplied?: number }>(
              `/api/sales/${editingInvoice.id}`,
              payload
            )
          : await apiPost<{ invoiceNumber: string; advanceApplied?: number }>('/api/sales', payload);
      triggerRefresh();
      const advUsed = round2(inv.advanceApplied || 0);
      const verb = isEdit ? 'updated' : 'created';
      if (advUsed > 0 && finalReceivedNow > 0) {
        showToast(
          `Sales Invoice ${inv.invoiceNumber} ${verb} • Advance ${formatINR(advUsed)} deducted & Collected ${formatINR(finalReceivedNow)}`
        );
      } else if (advUsed > 0) {
        showToast(
          `Sales Invoice ${inv.invoiceNumber} ${verb} • ${formatINR(advUsed)} Customer Advance deducted`
        );
      } else if (finalReceivedNow > 0) {
        showToast(
          `Sales Invoice ${inv.invoiceNumber} ${verb} • Collected ${formatINR(finalReceivedNow)}`
        );
      } else {
        showToast(`Sales Invoice ${inv.invoiceNumber} ${verb} & stock updated`);
      }
      closeModal();
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to save sales invoice');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      reportError('Please select a customer.');
      return;
    }
    if (!invoiceDate) {
      reportError('Please select an invoice date.');
      return;
    }
    if (totals.hasStockError) {
      reportError('One or more items exceed available stock. Please adjust quantities.');
      return;
    }
    for (let i = 0; i < items.length; i++) {
      const row = items[i];
      const touched = Boolean(row.productId || row.qty.trim() || row.ratePerKg.trim());
      if (!touched) continue;
      if (!row.productId) {
        reportError(`Row #${i + 1}: Please select a spice.`);
        return;
      }
      if (!(Number(row.qty) > 0)) {
        reportError(`Row #${i + 1}: Please enter a quantity greater than zero.`);
        return;
      }
      if (!(Number(row.ratePerKg) > 0)) {
        reportError(`Row #${i + 1}: Please enter a selling rate per KG greater than zero.`);
        return;
      }
    }
    const validItems = items.filter((r) => r.productId && Number(r.qty) > 0 && Number(r.ratePerKg) > 0);
    if (validItems.length === 0) {
      reportError('Please enter spice, quantity, and manual selling rate per KG.');
      return;
    }
    if (collectMode === 'PARTIAL' && effectiveReceivedNow <= 0) {
      reportError('Please enter a Collect Now amount greater than zero, or switch to Unpaid.');
      return;
    }
    if (effectiveReceivedNow > netPayableAfterAdvance + 0.01) {
      reportError(
        `Collected amount cannot exceed net payable after advance (${formatINR(netPayableAfterAdvance)}).`
      );
      return;
    }

    await submitSale(items, true);
  };

  return (
    <>
    <ModalShell
      open={open}
      onClose={closeModal}
      title={
        isEdit && editingInvoice
          ? `Edit Sales Invoice ${editingInvoice.invoiceNumber}`
          : 'New Sales Invoice'
      }
      subtitle={
        isEdit
          ? 'Editable within 24 hours of creation • Automatically reverses & recalculates stock lots, receipts, advance & COGS'
          : 'Deducts stock, records COGS, and posts Accounts Receivable + Sales Revenue'
      }
      variant="modal"
      size="2xl"
      error={error}
      loading={loading}
      submitLabel={isEdit ? 'Save Sales Changes' : 'Create Sales Invoice'}
      onSubmit={handleSubmit}
      footerExtra={`Grand Total: ${formatINR(totals.grandTotal)}`}
    >
      {/* Customer & Date Header */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-slate-700">Customer *</label>
            <button
              type="button"
              onClick={() => setShowNewCustomer((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#689D4B] hover:text-[#43682F]"
            >
              <UserPlus className="w-3 h-3" /> + Add New
            </button>
          </div>
          <Dropdown
            value={customerId}
            onChange={handleSelectCustomer}
            placeholder="-- Select Customer --"
            options={customers.map((c) => ({
              value: String(c.id),
              label: c.name,
              sublabel:
                (c.advanceBalance || 0) > 0
                  ? `Advance Credit: ${formatINR(c.advanceBalance || 0)}`
                  : undefined,
            }))}
            emptyText="No customers found"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date *</label>
          <input
            type="date"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
            required
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Customer Billing Address</label>
          <input
            type="text"
            value={customerAddress}
            onChange={(e) => setCustomerAddress(e.target.value)}
            placeholder="Delivery / Billing address"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      </div>

      {/* Inline Quick-Add Customer Box */}
      {showNewCustomer && (
        <div className="p-3 rounded-lg bg-[#F4F9F1] border border-[#C9E2BA] space-y-2">
          <div className="text-xs font-semibold text-[#43682F]">Quick-Add New Customer</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Customer Name *"
              value={newCusName}
              onChange={(e) => setNewCusName(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Phone"
              value={newCusPhone}
              onChange={(e) => setNewCusPhone(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Billing Address"
              value={newCusAddress}
              onChange={(e) => setNewCusAddress(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewCustomer(false)}
              className="px-2.5 py-1 text-[11px] text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingCus}
              onClick={handleInlineAddCustomer}
              className="px-3 py-1 text-[11px] font-semibold bg-[#689D4B] text-white rounded-md hover:bg-[#55843B] disabled:opacity-50"
            >
              {savingCus ? 'Saving...' : 'Save & Select'}
            </button>
          </div>
        </div>
      )}

      {/* Customer Advance Auto-Deduction Banner */}
      {availableAdvance > 0 && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
          <div>
            <strong>Customer Advance Credit Available: {formatINR(availableAdvance)}</strong>
            <span className="ml-1.5 text-emerald-700">
              — {advanceApplied > 0 ? `${formatINR(advanceApplied)} will be automatically deducted from this invoice.` : 'Will be automatically applied to this invoice total.'}
            </span>
          </div>
          {totals.grandTotal > 0 && (
            <span className="font-bold text-emerald-800 tabular-nums">
              Net Payable: {formatINR(netPayableAfterAdvance)}
            </span>
          )}
        </div>
      )}

      {/* Tax Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-slate-700">Tax Mode:</span>
          <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-slate-100">
            <button
              type="button"
              onClick={() => setWithTax(false)}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                !withTax ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Without Tax (₹0.00)
            </button>
            <button
              type="button"
              onClick={() => setWithTax(true)}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                withTax ? 'bg-[#689D4B] text-white shadow-2xs' : 'text-slate-600'
              }`}
            >
              With Tax (GST)
            </button>
          </div>
        </div>

        {withTax && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-600">GST Structure:</span>
            <Dropdown
              className="w-40"
              buttonClassName="py-1"
              value={taxType}
              onChange={(val) => setTaxType(val as 'CGST_SGST' | 'IGST')}
              options={[
                { value: 'CGST_SGST', label: 'CGST + SGST' },
                { value: 'IGST', label: 'IGST' },
              ]}
            />
          </div>
        )}
      </div>

      {/* Spice Line Items */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">
            Spice Line Items (Enter daily fluctuating selling rate manually)
          </span>
          <button
            type="button"
            onClick={() =>
              setItems((prev) => [
                ...prev,
                { productId: '', unit: 'KG', qty: '', ratePerKg: '', taxPercent: '5' },
              ])
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md"
          >
            <Plus className="w-3.5 h-3.5" /> Add Row
          </button>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2 font-semibold">Spice (with Live Available Stock)</th>
                <th className="text-left px-2 py-2 font-semibold w-28 whitespace-nowrap">Unit</th>
                <th className="text-right px-2 py-2 font-semibold w-28 whitespace-nowrap">Qty</th>
                <th className="text-right px-2 py-2 font-semibold w-44 whitespace-nowrap">
                  {withTax ? 'Selling Rate / KG (Excl. Tax ₹)' : 'Selling Rate / KG (₹)'}
                </th>
                {withTax && (
                  <th className="text-right px-2 py-2 font-semibold w-24 whitespace-nowrap">Tax %</th>
                )}
                <th className="text-right px-3 py-2 font-semibold w-36 whitespace-nowrap">Line Total</th>
                <th className="w-9" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((row, idx) => {
                const calc = totals.computedRows[idx];
                return (
                  <tr key={idx} className={calc.stockExceeded ? 'bg-rose-50/60' : 'bg-white'}>
                    <td className="px-3 py-2">
                      <Dropdown
                        value={row.productId}
                        onChange={(val) => {
                          const p = products.find((pr) => String(pr.id) === val);
                          updateRow(idx, {
                            productId: val,
                            taxPercent: p ? String(p.defaultTaxRate) : row.taxPercent,
                            lotAllocations: undefined,
                            selectedLotAvgRate: undefined,
                            lotsConfirmed: false,
                          });
                        }}
                        placeholder="-- Select Spice --"
                        options={products.map((p) => ({
                          value: String(p.id),
                          label: `${p.name} — Stock: ${p.stockQty.toFixed(2)} KG`,
                          disabled: p.stockQty <= 0,
                        }))}
                        emptyText="No spices in stock"
                      />
                      {calc.prod && calc.stockExceeded && (
                        <div className="text-xs text-rose-600 font-semibold mt-1 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Exceeds Stock ({calc.prod.stockQty.toFixed(2)} KG)
                        </div>
                      )}
                      {calc.prod && !calc.stockExceeded && calc.qtyKg > 0 && (
                        <div className="mt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setLotModalTargets([
                                {
                                  rowIndex: idx,
                                  productId: calc.prod!.id,
                                  productName: calc.prod!.name,
                                  targetQtyKg: calc.qtyKg,
                                  currentStockKg: calc.prod!.stockQty,
                                  sellingRatePerKg: calc.rateNum,
                                  initialAllocations: row.lotAllocations,
                                },
                              ]);
                              setLotModalMode('APPLY_ONLY');
                              setLotModalOpen(true);
                            }}
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border transition-colors ${
                              row.lotAllocations?.length
                                ? 'bg-[#F4F9F1] text-[#43682F] border-[#C9E2BA]'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-[#689D4B] hover:text-[#43682F]'
                            }`}
                          >
                            <Layers className="w-3 h-3" />
                            {row.lotAllocations?.length
                              ? `Selected ${row.lotAllocations.length} Lot(s) ✓`
                              : 'Select Purchase Lots (Optional)'}
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 align-top">
                      <Dropdown
                        value={row.unit}
                        onChange={(val) =>
                          updateRow(idx, {
                            unit: val,
                            lotAllocations: undefined,
                            selectedLotAvgRate: undefined,
                            lotsConfirmed: false,
                          })
                        }
                        buttonClassName="px-2.5"
                        searchable={false}
                        options={[
                          { value: 'KG', label: 'KG' },
                          { value: 'Quintal', label: 'Quintal' },
                          { value: 'Gram', label: 'Gram' },
                          { value: 'Bag', label: 'Bag' },
                        ]}
                      />
                    </td>
                    <td className="px-2 py-2 align-top">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0"
                        value={row.qty}
                        onChange={(e) =>
                          updateRow(idx, {
                            qty: e.target.value,
                            lotAllocations: undefined,
                            selectedLotAvgRate: undefined,
                            lotsConfirmed: false,
                          })
                        }
                        className={`w-full px-2 py-1.5 text-right border rounded-md text-xs tabular-nums ${
                          calc.stockExceeded ? 'border-rose-400 bg-white' : 'border-slate-300'
                        }`}
                      />
                      {row.unit !== 'KG' && Number(row.qty) > 0 && (
                        <div className="text-[10px] text-slate-400 text-right mt-0.5">
                          = {calc.qtyKg.toFixed(2)} KG
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 align-top">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Enter rate"
                        value={row.ratePerKg}
                        onChange={(e) => updateRow(idx, { ratePerKg: e.target.value })}
                        className="w-full px-2 py-1.5 text-right border border-slate-300 rounded-md text-xs font-medium tabular-nums focus:border-[#689D4B]"
                      />
                      {calc.prod && (
                        <div className="mt-1 space-y-0.5 text-right text-[11px] leading-tight">
                          <div className="text-slate-500">
                            {row.selectedLotAvgRate !== undefined ? 'Selected Lots Avg:' : 'Stock Avg:'}{' '}
                            <span className="font-semibold text-slate-700 tabular-nums">
                              {formatINR(calc.stockAvgRate)}/KG
                            </span>
                          </div>
                          {calc.rateNum > 0 && (
                            <div
                              className={`font-semibold tabular-nums ${
                                calc.rateDiffPerKg >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {calc.rateDiffPerKg >= 0
                                ? `+${formatINR(calc.rateDiffPerKg)}/KG`
                                : `Below Avg (${formatINR(calc.rateDiffPerKg)}/KG)`}
                              {calc.qtyKg > 0 && (
                                <span className="ml-1 font-normal">
                                  ({calc.lineEstProfit >= 0 ? 'Profit' : 'Loss'}:{' '}
                                  {formatINR(calc.lineEstProfit)})
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    {withTax && (
                      <td className="px-2 py-2 align-top">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="28"
                          value={row.taxPercent}
                          onChange={(e) => updateRow(idx, { taxPercent: e.target.value })}
                          className="w-full px-2 py-1.5 text-right border border-slate-300 rounded-md text-xs tabular-nums"
                        />
                      </td>
                    )}
                    <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums align-middle whitespace-nowrap">
                      <div>{formatINR(calc.lineTotal)}</div>
                      {withTax && calc.lineSub > 0 && (
                        <div className="text-[10px] font-normal text-slate-500">
                          Excl. Tax: {formatINR(calc.lineSub)}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 text-center align-middle">
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Collect / Receive Money Now Section */}
      <div className="p-4 rounded-lg bg-[#F8FBF6] border border-[#D8EAD0] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-800">Collect Payment Now (Optional)</div>
            <div className="text-[11px] text-slate-500">
              Leave Unpaid for credit, or collect a full/partial cash or bank receipt immediately
            </div>
          </div>
          <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-white">
            <button
              type="button"
              onClick={() => {
                setCollectMode('UNPAID');
                setReceivedNow('');
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                collectMode === 'UNPAID'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unpaid
            </button>
            <button
              type="button"
              onClick={() => {
                setCollectMode('PARTIAL');
                if (!receivedNow && totals.grandTotal > 0) {
                  setReceivedNow('');
                }
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                collectMode === 'PARTIAL'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Collect Partial
            </button>
            <button
              type="button"
              onClick={() => {
                setCollectMode('FULL');
                setReceivedNow(netPayableAfterAdvance > 0 ? String(netPayableAfterAdvance) : '');
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                collectMode === 'FULL'
                  ? 'bg-[#689D4B] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Collect Full
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Collect Now Amount (₹)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max={netPayableAfterAdvance || undefined}
              placeholder="0.00"
              value={
                collectMode === 'FULL'
                  ? netPayableAfterAdvance > 0
                    ? String(netPayableAfterAdvance)
                    : '0'
                  : receivedNow
              }
              onChange={(e) => {
                const raw = e.target.value;
                const val = Number(raw) || 0;
                setReceivedNow(raw);
                if (val <= 0) {
                  setCollectMode('UNPAID');
                } else if (
                  netPayableAfterAdvance > 0 &&
                  Math.abs(val - netPayableAfterAdvance) <= 0.01
                ) {
                  setCollectMode('FULL');
                } else {
                  setCollectMode('PARTIAL');
                }
              }}
              className={`w-full px-3 py-2 text-xs font-bold bg-white border rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 ${
                effectiveReceivedNow > netPayableAfterAdvance + 0.01
                  ? 'border-rose-400 text-rose-700'
                  : 'border-slate-300 text-slate-900'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Deposit Into Account
            </label>
            <Dropdown
              value={paymentAccountCode}
              onChange={(val) => setPaymentAccountCode(val as '1000' | '1010')}
              searchable={false}
              options={[
                { value: '1000', label: `Cash in Hand (${formatINR(cashInHand)})` },
                { value: '1010', label: `Bank / UPI (${formatINR(bankBalance)})` },
              ]}
            />
          </div>

          <div className="min-w-0 px-3 py-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600">Balance Due:</span>
            <span
              className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                balanceAfterCollect > 0 ? 'text-amber-700' : 'text-[#43682F]'
              }`}
            >
              {formatINR(balanceAfterCollect)}
            </span>
          </div>
        </div>
      </div>

      {/* Totals & Notes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Dispatch instructions, vehicle number, or grading notes..."
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="font-medium tabular-nums">{formatINR(totals.subtotal)}</span>
          </div>
          {withTax ? (
            taxType === 'CGST_SGST' ? (
              <>
                <div className="flex justify-between text-slate-600">
                  <span>CGST</span>
                  <span className="tabular-nums">{formatINR(round2(totals.taxAmount / 2))}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>SGST</span>
                  <span className="tabular-nums">
                    {formatINR(round2(totals.taxAmount - round2(totals.taxAmount / 2)))}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-slate-600">
                <span>IGST</span>
                <span className="tabular-nums">{formatINR(totals.taxAmount)}</span>
              </div>
            )
          ) : (
            <div className="flex justify-between text-slate-500">
              <span>Tax (Without Tax)</span>
              <span className="tabular-nums">{formatINR(0)}</span>
            </div>
          )}
          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-slate-900">
            <span>Invoice Total</span>
            <span className="text-[#43682F] tabular-nums whitespace-nowrap">{formatINR(totals.grandTotal)}</span>
          </div>
          {advanceApplied > 0 && (
            <>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Less: Customer Advance Applied</span>
                <span className="tabular-nums">- {formatINR(advanceApplied)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-dashed border-slate-200">
                <span>Net Payable After Advance</span>
                <span className="text-[#43682F] tabular-nums">
                  {formatINR(netPayableAfterAdvance)}
                </span>
              </div>
            </>
          )}
          {totals.subtotal > 0 && (
            <div className="pt-1.5 border-t border-dashed border-slate-200 flex justify-between text-xs">
              <span className="text-slate-500">
                Stock Cost: <strong className="tabular-nums">{formatINR(totals.totalEstCost)}</strong>
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  totals.totalEstProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                Est. Profit: {formatINR(totals.totalEstProfit)}
              </span>
            </div>
          )}
        </div>
      </div>
    </ModalShell>

    <LotSelectorModal
      open={lotModalOpen}
      targets={lotModalTargets}
      submitMode={lotModalMode}
      excludeSalesInvoiceId={isEdit && editingInvoice ? editingInvoice.id : undefined}
      onClose={() => setLotModalOpen(false)}
      onApply={(allocsByRow) => {
        const nextItems = items.map((r, idx) => {
          const picked = allocsByRow[idx];
          if (!picked) return r;
          return {
            ...r,
            ratePerKg:
              picked.sellingRatePerKg && picked.sellingRatePerKg > 0
                ? String(picked.sellingRatePerKg)
                : r.ratePerKg,
            lotAllocations: picked.allocations,
            selectedLotAvgRate: picked.selectedAvgRate,
            lotsConfirmed: true,
          };
        });
        setItems(nextItems);
        setLotModalOpen(false);
        if (lotModalMode === 'SUBMIT_SALE') {
          submitSale(nextItems, true);
        }
      }}
      onSkipAuto={(updatedRatesByRow) => {
        const nextItems = updatedRatesByRow
          ? items.map((r, idx) =>
              updatedRatesByRow[idx] && updatedRatesByRow[idx] > 0
                ? { ...r, ratePerKg: String(updatedRatesByRow[idx]) }
                : r
            )
          : items;
        if (updatedRatesByRow) {
          setItems(nextItems);
        }
        setLotModalOpen(false);
        submitSale(nextItems, false);
      }}
    />
    </>
  );
}
