'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, UserPlus, PackagePlus } from 'lucide-react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { apiGet, apiPost, apiPut } from '@/lib/api';
import { convertToKg, formatINR, round2, toDateInputValue } from '@/lib/format';
import { useApp } from '@/context/AppContext';

interface Supplier {
  id: number;
  name: string;
  address?: string | null;
  advanceBalance?: number;
}

interface Product {
  id: number;
  name: string;
  unit: string;
  bagWeightKg: number;
  stockQty: number;
  avgCost: number;
  defaultTaxRate: number;
}

interface LineRow {
  productId: string;
  unit: string;
  qty: string;
  ratePerKg: string;
  taxPercent: string;
}

interface EditingPurchaseInvoice {
  id: number;
  invoiceNumber: string;
  supplierBillNo?: string | null;
  supplierId: number;
  companyAddress: string;
  supplierAddress?: string | null;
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
    ratePerKg: number;
    taxPercent: number;
  }>;
  payments: Array<{
    amount: number;
    isAdvance?: boolean;
    account?: { code: string };
  }>;
}

export function PurchaseInvoiceModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast, company, brand, cashInHand, bankBalance } =
    useApp();
  const isEdit = activeModal === 'EDIT_PURCHASE' && Boolean(modalPayload.purchaseInvoiceId);
  const open = activeModal === 'NEW_PURCHASE' || activeModal === 'EDIT_PURCHASE';
  const [editingInvoice, setEditingInvoice] = useState<EditingPurchaseInvoice | null>(null);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [supplierId, setSupplierId] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [supplierBillNo, setSupplierBillNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(toDateInputValue());
  const [withTax, setWithTax] = useState(false);
  const [taxType, setTaxType] = useState<'CGST_SGST' | 'IGST'>('CGST_SGST');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<LineRow[]>([
    { productId: '', unit: 'KG', qty: '', ratePerKg: '', taxPercent: '5' },
  ]);

  // Inline Quick-Add Supplier
  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupAddress, setNewSupAddress] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  // Inline Quick-Add Product
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdCat, setNewProdCat] = useState('Whole Spices');
  const [savingProd, setSavingProd] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const defaultCompanyAddressRef = useRef('');

  useEffect(() => {
    defaultCompanyAddressRef.current = company?.address || `${brand.companyName}, ${brand.address}`;
  }, [company, brand]);

  const reportError = (msg: string) => {
    setError(msg);
    showToast(msg, 'error');
  };

  // Pay Now / Partial Payment at Purchase Creation
  const [payMode, setPayMode] = useState<'UNPAID' | 'PARTIAL' | 'FULL'>('UNPAID');
  const [paidNow, setPaidNow] = useState('');
  const [paymentAccountCode, setPaymentAccountCode] = useState<'1000' | '1010'>('1000');

  useEffect(() => {
    if (!open) {
      setEditingInvoice(null);
      return;
    }
    setError(null);
    setInvoiceDate(toDateInputValue());
    setSupplierBillNo('');
    setWithTax(false);
    setTaxType('CGST_SGST');
    setNotes('');
    setPayMode('UNPAID');
    setPaidNow('');
    setPaymentAccountCode('1000');
    setShowNewSupplier(false);
    setShowNewProduct(false);
    setCompanyAddress(defaultCompanyAddressRef.current);
    setItems([{ productId: '', unit: 'KG', qty: '', ratePerKg: '', taxPercent: '5' }]);

    const editFetch =
      isEdit && modalPayload.purchaseInvoiceId
        ? apiGet<EditingPurchaseInvoice>(`/api/purchases/${modalPayload.purchaseInvoiceId}`)
        : Promise.resolve(null);

    Promise.all([apiGet<Supplier[]>('/api/suppliers'), apiGet<Product[]>('/api/products'), editFetch])
      .then(([sups, prods, inv]) => {
        setSuppliers(sups);
        setProducts(prods);
        if (inv) {
          setEditingInvoice(inv);
          setSupplierId(String(inv.supplierId));
          setSupplierBillNo(inv.supplierBillNo || '');
          setCompanyAddress(inv.companyAddress || '');
          setSupplierAddress(inv.supplierAddress || '');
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
            }))
          );
          const directPaid = round2(
            inv.payments
              .filter((p) => !p.isAdvance)
              .reduce((sum, p) => sum + p.amount, 0)
          );
          const acctCode = inv.payments[0]?.account?.code === '1010' ? '1010' : '1000';
          setPaymentAccountCode(acctCode);
          if (directPaid <= 0.005) {
            setPayMode('UNPAID');
            setPaidNow('');
          } else if (inv.balanceDue <= 0.005) {
            setPayMode('FULL');
            setPaidNow(String(directPaid));
          } else {
            setPayMode('PARTIAL');
            setPaidNow(String(directPaid));
          }
        } else if (modalPayload.supplierId) {
          setEditingInvoice(null);
          const idStr = String(modalPayload.supplierId);
          setSupplierId(idStr);
          const found = sups.find((s) => s.id === modalPayload.supplierId);
          setSupplierAddress(found?.address || '');
        } else {
          setEditingInvoice(null);
          setSupplierId('');
          setSupplierAddress('');
        }
      })
      .catch((e) => reportError(e instanceof Error ? e.message : 'Failed to load lookup data'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isEdit, modalPayload.purchaseInvoiceId, modalPayload.supplierId]);

  const handleSelectSupplier = (id: string) => {
    setSupplierId(id);
    const sup = suppliers.find((s) => String(s.id) === id);
    setSupplierAddress(sup?.address || '');
  };

  const handleInlineAddSupplier = async () => {
    if (!newSupName.trim()) {
      reportError('Please enter a supplier name.');
      return;
    }
    setSavingSup(true);
    setError(null);
    try {
      const created = await apiPost<Supplier>('/api/suppliers', {
        name: newSupName.trim(),
        phone: newSupPhone.trim() || undefined,
        address: newSupAddress.trim() || undefined,
      });
      setSuppliers((prev) => [...prev, created]);
      setSupplierId(String(created.id));
      setSupplierAddress(created.address || '');
      setShowNewSupplier(false);
      setNewSupName('');
      setNewSupPhone('');
      setNewSupAddress('');
      triggerRefresh();
      showToast(`Supplier "${created.name}" created & selected`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to add supplier');
    } finally {
      setSavingSup(false);
    }
  };

  const handleInlineAddProduct = async () => {
    if (!newProdName.trim()) {
      reportError('Please enter a spice name.');
      return;
    }
    setSavingProd(true);
    setError(null);
    try {
      const created = await apiPost<Product>('/api/products', {
        name: newProdName.trim(),
        category: newProdCat,
        unit: 'KG',
      });
      setProducts((prev) => [...prev, created]);
      setItems((prev) => {
        const emptyIdx = prev.findIndex((r) => !r.productId);
        if (emptyIdx >= 0) {
          return prev.map((r, i) =>
            i === emptyIdx
              ? {
                  ...r,
                  productId: String(created.id),
                  taxPercent: String(created.defaultTaxRate ?? 5),
                }
              : r
          );
        }
        return [
          ...prev,
          {
            productId: String(created.id),
            unit: 'KG',
            qty: '',
            ratePerKg: '',
            taxPercent: String(created.defaultTaxRate ?? 5),
          },
        ];
      });
      setShowNewProduct(false);
      setNewProdName('');
      triggerRefresh();
      showToast(`Spice "${created.name}" created & selected`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to add product');
    } finally {
      setSavingProd(false);
    }
  };

  const updateRow = (idx: number, patch: Partial<LineRow>) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let taxAmount = 0;
    const computedRows = items.map((row) => {
      const prod = products.find((p) => String(p.id) === row.productId);
      const qtyNum = Number(row.qty) || 0;
      const rateNum = Number(row.ratePerKg) || 0;
      const qtyKg = convertToKg(row.unit, qtyNum, prod?.bagWeightKg || 50);
      const lineSub = round2(qtyKg * rateNum);
      const taxPct = withTax ? Math.max(0, Number(row.taxPercent) || 0) : 0;
      const lineTax = withTax ? round2((lineSub * taxPct) / 100) : 0;
      subtotal = round2(subtotal + lineSub);
      taxAmount = round2(taxAmount + lineTax);
      return { qtyKg, lineSub, lineTax, lineTotal: round2(lineSub + lineTax) };
    });
    return {
      computedRows,
      subtotal,
      taxAmount: withTax ? taxAmount : 0,
      grandTotal: round2(subtotal + (withTax ? taxAmount : 0)),
    };
  }, [items, products, withTax]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => String(s.id) === supplierId) || null,
    [suppliers, supplierId]
  );

  const restoredEditAdvance =
    isEdit && editingInvoice && String(editingInvoice.supplierId) === supplierId
      ? editingInvoice.advanceApplied || 0
      : 0;
  const availableAdvance = round2(
    Math.max(0, (selectedSupplier?.advanceBalance || 0) + restoredEditAdvance)
  );
  const advanceApplied = round2(Math.min(availableAdvance, totals.grandTotal));
  const netPayableAfterAdvance = round2(Math.max(0, totals.grandTotal - advanceApplied));

  const effectivePaidNow = useMemo(() => {
    if (payMode === 'FULL') return netPayableAfterAdvance;
    if (payMode === 'PARTIAL') return round2(Math.max(0, Number(paidNow) || 0));
    return 0;
  }, [payMode, paidNow, netPayableAfterAdvance]);

  const balanceAfterPay = useMemo(() => {
    return round2(Math.max(0, netPayableAfterAdvance - effectivePaidNow));
  }, [netPayableAfterAdvance, effectivePaidNow]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) {
      reportError('Please select a supplier.');
      return;
    }
    if (!invoiceDate) {
      reportError('Please select an invoice date.');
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
        reportError(`Row #${i + 1}: Please enter a purchase rate per KG greater than zero.`);
        return;
      }
    }
    const validItems = items.filter((r) => r.productId && Number(r.qty) > 0 && Number(r.ratePerKg) > 0);
    if (validItems.length === 0) {
      reportError('Please complete at least one spice line item with quantity and rate per KG.');
      return;
    }
    if (payMode === 'PARTIAL' && effectivePaidNow <= 0) {
      reportError('Please enter a Pay Now amount greater than zero, or switch to Unpaid.');
      return;
    }
    if (effectivePaidNow > netPayableAfterAdvance + 0.01) {
      reportError(
        `Pay Now amount cannot exceed net payable after advance (${formatINR(netPayableAfterAdvance)}).`
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const payload = {
        supplierId: Number(supplierId),
        supplierBillNo: supplierBillNo.trim() || undefined,
        companyAddress: companyAddress.trim(),
        supplierAddress: supplierAddress.trim() || undefined,
        invoiceDate,
        withTax,
        taxType,
        notes: notes.trim() || undefined,
        paidNow: effectivePaidNow > 0 ? effectivePaidNow : 0,
        paymentAccountCode: effectivePaidNow > 0 ? paymentAccountCode : undefined,
        items: validItems.map((r) => ({
          productId: Number(r.productId),
          unit: r.unit,
          qty: Number(r.qty),
          ratePerKg: Number(r.ratePerKg),
          taxPercent: withTax ? Number(r.taxPercent) || 0 : 0,
        })),
      };
      const inv =
        isEdit && editingInvoice
          ? await apiPut<{ invoiceNumber: string; advanceApplied?: number }>(
              `/api/purchases/${editingInvoice.id}`,
              payload
            )
          : await apiPost<{ invoiceNumber: string; advanceApplied?: number }>('/api/purchases', payload);
      triggerRefresh();
      const advUsed = round2(inv.advanceApplied || 0);
      const verb = isEdit ? 'updated' : 'saved';
      if (advUsed > 0 && effectivePaidNow > 0) {
        showToast(
          `Purchase Invoice ${inv.invoiceNumber} ${verb} • Advance ${formatINR(advUsed)} deducted & Paid ${formatINR(effectivePaidNow)}`
        );
      } else if (advUsed > 0) {
        showToast(
          `Purchase Invoice ${inv.invoiceNumber} ${verb} • ${formatINR(advUsed)} Supplier Advance deducted`
        );
      } else if (effectivePaidNow > 0) {
        showToast(
          `Purchase Invoice ${inv.invoiceNumber} ${verb} • Paid ${formatINR(effectivePaidNow)}`
        );
      } else {
        showToast(`Purchase Invoice ${inv.invoiceNumber} ${verb} & stock updated`);
      }
      closeModal();
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to save purchase invoice');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={closeModal}
      title={
        isEdit && editingInvoice
          ? `Edit Purchase Invoice ${editingInvoice.invoiceNumber}`
          : 'New Purchase Invoice (Stock-In)'
      }
      subtitle={
        isEdit
          ? 'Editable within 24 hours of creation • Automatically reverses & recalculates stock, payments, advance & ledger'
          : 'Increases inventory stock (weighted avg cost) & credits Supplier Payable'
      }
      variant="modal"
      size="2xl"
      error={error}
      loading={loading}
      submitLabel={isEdit ? 'Save Purchase Changes' : 'Save Purchase Invoice'}
      onSubmit={handleSubmit}
      footerExtra={`Grand Total: ${formatINR(totals.grandTotal)}`}
    >
      {/* Invoice Header Section */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-1">
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-slate-700">Supplier *</label>
            <button
              type="button"
              onClick={() => setShowNewSupplier((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#689D4B] hover:text-[#43682F]"
            >
              <UserPlus className="w-3 h-3" /> + Add New
            </button>
          </div>
          <Dropdown
            value={supplierId}
            onChange={handleSelectSupplier}
            placeholder="-- Select Supplier --"
            options={suppliers.map((s) => ({
              value: String(s.id),
              label: s.name,
              sublabel:
                (s.advanceBalance || 0) > 0
                  ? `Advance Credit: ${formatINR(s.advanceBalance || 0)}`
                  : undefined,
            }))}
            emptyText="No suppliers found"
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
          <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Bill / Ref #</label>
          <input
            type="text"
            value={supplierBillNo}
            onChange={(e) => setSupplierBillNo(e.target.value)}
            placeholder="e.g. VPC-26-305"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      </div>

      {/* Inline Quick-Add Supplier Box */}
      {showNewSupplier && (
        <div className="p-3 rounded-lg bg-[#F4F9F1] border border-[#C9E2BA] space-y-2">
          <div className="text-xs font-semibold text-[#43682F]">Quick-Add New Supplier</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Supplier Name *"
              value={newSupName}
              onChange={(e) => setNewSupName(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Phone"
              value={newSupPhone}
              onChange={(e) => setNewSupPhone(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Address (Idukki, Kerala)"
              value={newSupAddress}
              onChange={(e) => setNewSupAddress(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewSupplier(false)}
              className="px-2.5 py-1 text-[11px] text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingSup}
              onClick={handleInlineAddSupplier}
              className="px-3 py-1 text-[11px] font-semibold bg-[#689D4B] text-white rounded-md hover:bg-[#55843B] disabled:opacity-50"
            >
              {savingSup ? 'Saving...' : 'Save & Select'}
            </button>
          </div>
        </div>
      )}

      {/* Supplier Advance Auto-Deduction Banner */}
      {availableAdvance > 0 && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
          <div>
            <strong>Supplier Advance Credit Available: {formatINR(availableAdvance)}</strong>
            <span className="ml-1.5 text-emerald-700">
              — {advanceApplied > 0 ? `${formatINR(advanceApplied)} will be automatically deducted from this purchase.` : 'Will be automatically applied to this purchase payable.'}
            </span>
          </div>
          {totals.grandTotal > 0 && (
            <span className="font-bold text-emerald-800 tabular-nums">
              Net Payable: {formatINR(netPayableAfterAdvance)}
            </span>
          )}
        </div>
      )}

      {/* Company "To" Address & Supplier "From" Address */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
            Bill To (Company Address — Editable)
          </label>
          <textarea
            rows={2}
            value={companyAddress}
            onChange={(e) => setCompanyAddress(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#689D4B]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
            Supplier Address
          </label>
          <textarea
            rows={2}
            value={supplierAddress}
            onChange={(e) => setSupplierAddress(e.target.value)}
            placeholder="Supplier location / estate address"
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#689D4B]"
          />
        </div>
      </div>

      {/* Tax Toggle Bar */}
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
              className="w-60"
              buttonClassName="py-1"
              value={taxType}
              onChange={(val) => setTaxType(val as 'CGST_SGST' | 'IGST')}
              options={[
                { value: 'CGST_SGST', label: 'CGST + SGST (Intra-State Kerala)' },
                { value: 'IGST', label: 'IGST (Inter-State)' },
              ]}
            />
          </div>
        )}
      </div>

      {/* Line Items */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">Spice Line Items</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowNewProduct((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#689D4B] hover:text-[#43682F]"
            >
              <PackagePlus className="w-3.5 h-3.5" /> + Quick-Add Spice
            </button>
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
        </div>

        {showNewProduct && (
          <div className="p-3 rounded-lg bg-[#F4F9F1] border border-[#C9E2BA] flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="New Spice Name *"
              value={newProdName}
              onChange={(e) => setNewProdName(e.target.value)}
              className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
            <Dropdown
              className="w-44"
              buttonClassName="py-1.5"
              value={newProdCat}
              onChange={setNewProdCat}
              options={[
                { value: 'Cardamom', label: 'Cardamom' },
                { value: 'Pepper', label: 'Pepper' },
                { value: 'Whole Spices', label: 'Whole Spices' },
                { value: 'Nutmeg & Mace', label: 'Nutmeg & Mace' },
                { value: 'Roots & Rhizomes', label: 'Roots & Rhizomes' },
              ]}
            />
            <button
              type="button"
              disabled={savingProd}
              onClick={handleInlineAddProduct}
              className="px-3 py-1.5 text-xs font-semibold bg-[#689D4B] text-white rounded-md hover:bg-[#55843B] disabled:opacity-50"
            >
              {savingProd ? 'Saving...' : 'Add Spice'}
            </button>
          </div>
        )}

        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2 font-semibold">Spice / Product</th>
                <th className="text-left px-2 py-2 font-semibold w-28 whitespace-nowrap">Unit</th>
                <th className="text-right px-2 py-2 font-semibold w-28 whitespace-nowrap">Qty</th>
                <th className="text-right px-2 py-2 font-semibold w-36 whitespace-nowrap">
                  {withTax ? 'Rate / KG (Excl. Tax ₹)' : 'Rate / KG (₹)'}
                </th>
                {withTax && (
                  <th className="text-right px-2 py-2 font-semibold w-24 whitespace-nowrap">GST %</th>
                )}
                <th className="text-right px-3 py-2 font-semibold w-36 whitespace-nowrap">Line Total</th>
                <th className="w-9" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((row, idx) => {
                const calc = totals.computedRows[idx];
                return (
                  <tr key={idx} className="bg-white">
                    <td className="px-3 py-2">
                      <Dropdown
                        value={row.productId}
                        onChange={(val) => {
                          const p = products.find((pr) => String(pr.id) === val);
                          updateRow(idx, {
                            productId: val,
                            taxPercent: p ? String(p.defaultTaxRate) : row.taxPercent,
                          });
                        }}
                        placeholder="-- Select Spice --"
                        options={products.map((p) => ({
                          value: String(p.id),
                          label: p.name,
                          sublabel: `Stock: ${p.stockQty.toFixed(2)} KG`,
                        }))}
                        emptyText="No spices in catalog"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Dropdown
                        value={row.unit}
                        onChange={(val) => updateRow(idx, { unit: val })}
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
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0"
                        value={row.qty}
                        onChange={(e) => updateRow(idx, { qty: e.target.value })}
                        className="w-full px-2 py-1.5 text-right border border-slate-300 rounded-md text-xs tabular-nums"
                      />
                      {row.unit !== 'KG' && Number(row.qty) > 0 && (
                        <div className="text-[10px] text-slate-400 text-right mt-0.5">
                          = {calc.qtyKg.toFixed(2)} KG
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={row.ratePerKg}
                        onChange={(e) => updateRow(idx, { ratePerKg: e.target.value })}
                        className="w-full px-2 py-1.5 text-right border border-slate-300 rounded-md text-xs tabular-nums"
                      />
                    </td>
                    {withTax && (
                      <td className="px-2 py-2">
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
                    <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                      <div>{formatINR(calc.lineTotal)}</div>
                      {withTax && calc.lineSub > 0 && (
                        <div className="text-[10px] font-normal text-slate-500">
                          Excl. Tax: {formatINR(calc.lineSub)}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 text-center">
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

      {/* Pay Now / Partial Payment Section */}
      <div className="p-4 rounded-lg bg-[#F8FBF6] border border-[#D8EAD0] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-800">Pay Supplier Now (Optional)</div>
            <div className="text-[11px] text-slate-500">
              Leave Unpaid for credit, or record a full/partial cash or bank payment immediately
            </div>
          </div>
          <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-white">
            <button
              type="button"
              onClick={() => {
                setPayMode('UNPAID');
                setPaidNow('');
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                payMode === 'UNPAID' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unpaid
            </button>
            <button
              type="button"
              onClick={() => {
                setPayMode('PARTIAL');
                if (!paidNow && totals.grandTotal > 0) {
                  setPaidNow('');
                }
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                payMode === 'PARTIAL' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pay Partial
            </button>
            <button
              type="button"
              onClick={() => {
                setPayMode('FULL');
                setPaidNow(netPayableAfterAdvance > 0 ? String(netPayableAfterAdvance) : '');
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                payMode === 'FULL' ? 'bg-[#689D4B] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pay Full
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Pay Now Amount (₹)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max={netPayableAfterAdvance || undefined}
              placeholder="0.00"
              value={
                payMode === 'FULL'
                  ? netPayableAfterAdvance > 0
                    ? String(netPayableAfterAdvance)
                    : '0'
                  : paidNow
              }
              onChange={(e) => {
                const raw = e.target.value;
                const val = Number(raw) || 0;
                setPaidNow(raw);
                if (val <= 0) {
                  setPayMode('UNPAID');
                } else if (
                  netPayableAfterAdvance > 0 &&
                  Math.abs(val - netPayableAfterAdvance) <= 0.01
                ) {
                  setPayMode('FULL');
                } else {
                  setPayMode('PARTIAL');
                }
              }}
              className={`w-full px-3 py-2 text-xs font-bold bg-white border rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 ${
                effectivePaidNow > netPayableAfterAdvance + 0.01
                  ? 'border-rose-400 text-rose-700'
                  : 'border-slate-300 text-slate-900'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Pay From Account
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
                balanceAfterPay > 0 ? 'text-amber-700' : 'text-[#43682F]'
              }`}
            >
              {formatINR(balanceAfterPay)}
            </span>
          </div>
        </div>
      </div>

      {/* Totals Summary & Notes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Moisture grade, lot details, or transport memo..."
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>
        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal (Taxable Value)</span>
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
                  <span className="tabular-nums">{formatINR(round2(totals.taxAmount - round2(totals.taxAmount / 2)))}</span>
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
            <span>Total Purchase</span>
            <span className="text-[#43682F] tabular-nums whitespace-nowrap">{formatINR(totals.grandTotal)}</span>
          </div>
          {advanceApplied > 0 && (
            <>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Less: Supplier Advance Applied</span>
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
        </div>
      </div>
    </ModalShell>
  );
}
