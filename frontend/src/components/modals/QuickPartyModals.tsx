'use client';

import React, { useEffect, useState } from 'react';
import { ModalShell } from '@/components/ui/ModalShell';
import { Dropdown } from '@/components/ui/Dropdown';
import { apiPost, apiPut } from '@/lib/api';
import { useApp } from '@/context/AppContext';

export function QuickProductModal() {
  const { activeModal, closeModal, triggerRefresh, showToast } = useApp();
  const open = activeModal === 'NEW_PRODUCT';

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('Whole Spices');
  const [bagWeightKg, setBagWeightKg] = useState('50');
  const [defaultTaxRate, setDefaultTaxRate] = useState('5');
  const [minStockAlert, setMinStockAlert] = useState('25');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setSku('');
      setCategory('Whole Spices');
      setBagWeightKg('50');
      setDefaultTaxRate('5');
      setMinStockAlert('25');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      const msg = 'Spice / Product name is required.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (Number(bagWeightKg) <= 0) {
      const msg = 'Bag weight must be greater than zero.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiPost('/api/products', {
        name: name.trim(),
        sku: sku.trim() || undefined,
        category,
        unit: 'KG',
        bagWeightKg: Number(bagWeightKg) || 50,
        defaultTaxRate: Number(defaultTaxRate) || 5,
        minStockAlert: Number(minStockAlert) || 25,
      });
      triggerRefresh();
      showToast(`Added product "${name.trim()}"`);
      closeModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create product';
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
      title="Add New Spice Product"
      subtitle="Base inventory unit is KG; supports KG, Quintal, Gram & Bag conversions"
      size="md"
      error={error}
      loading={loading}
      submitLabel="Save Product"
      onSubmit={handleSubmit}
    >
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Spice Name *</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. White Pepper (Whole)"
          required
          autoFocus
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">SKU / Code</label>
          <input
            type="text"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="e.g. ISP-WPEP"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
          <Dropdown
            value={category}
            onChange={setCategory}
            options={[
              { value: 'Cardamom', label: 'Cardamom' },
              { value: 'Pepper', label: 'Pepper' },
              { value: 'Whole Spices', label: 'Whole Spices' },
              { value: 'Nutmeg & Mace', label: 'Nutmeg & Mace' },
              { value: 'Roots & Rhizomes', label: 'Roots & Rhizomes' },
              { value: 'Bark & Quills', label: 'Bark & Quills' },
              { value: 'Chillies', label: 'Chillies' },
              { value: 'Seeds', label: 'Seeds' },
            ]}
          />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">1 Bag = (KG)</label>
          <input
            type="number"
            step="0.5"
            min="1"
            value={bagWeightKg}
            onChange={(e) => setBagWeightKg(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Default GST (%)</label>
          <input
            type="number"
            step="0.5"
            min="0"
            max="28"
            value={defaultTaxRate}
            onChange={(e) => setDefaultTaxRate(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Low Stock Alert (KG)</label>
          <input
            type="number"
            step="1"
            min="0"
            value={minStockAlert}
            onChange={(e) => setMinStockAlert(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      </div>
    </ModalShell>
  );
}

export function QuickSupplierModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast } = useApp();
  const isEdit = activeModal === 'EDIT_SUPPLIER' && Boolean(modalPayload.supplierData);
  const open = activeModal === 'NEW_SUPPLIER' || activeModal === 'EDIT_SUPPLIER';

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (isEdit && modalPayload.supplierData) {
      setName(modalPayload.supplierData.name || '');
      setPhone(modalPayload.supplierData.phone || '');
      setGstin(modalPayload.supplierData.gstin || '');
      setAddress(modalPayload.supplierData.address || '');
      setOpeningBalance('0');
    } else {
      setName('');
      setPhone('');
      setGstin('');
      setAddress('');
      setOpeningBalance('0');
    }
  }, [open, isEdit, modalPayload.supplierData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      const msg = 'Supplier name is required.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!isEdit && Number(openingBalance) < 0) {
      const msg = 'Opening balance cannot be negative.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (isEdit && modalPayload.supplierData) {
        await apiPut(`/api/suppliers/${modalPayload.supplierData.id}`, {
          name: name.trim(),
          phone: phone.trim() || null,
          gstin: gstin.trim() || null,
          address: address.trim() || null,
        });
        triggerRefresh();
        showToast(`Updated supplier "${name.trim()}"`);
      } else {
        await apiPost('/api/suppliers', {
          name: name.trim(),
          phone: phone.trim() || undefined,
          gstin: gstin.trim() || undefined,
          address: address.trim() || undefined,
          openingBalance: Number(openingBalance) || 0,
        });
        triggerRefresh();
        showToast(`Added supplier "${name.trim()}"`);
      }
      closeModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save supplier';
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
      title={isEdit ? 'Edit Supplier Details' : 'Add New Supplier'}
      subtitle={
        isEdit
          ? 'Update supplier name, contact phone, GSTIN, or address'
          : 'Add a spice estate, auctioneer, or wholesale vendor'
      }
      size="md"
      error={error}
      loading={loading}
      submitLabel={isEdit ? 'Update Supplier' : 'Save Supplier'}
      onSubmit={handleSubmit}
    >
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Name *</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Kattappana Cardamom Growers"
          required
          autoFocus
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98470 ..."
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN (Optional)</label>
          <input
            type="text"
            value={gstin}
            onChange={(e) => setGstin(e.target.value)}
            placeholder="32AAAAA0000A1Z5"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
        <textarea
          rows={2}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Idukki, Kerala"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
      {!isEdit && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Opening Payable Balance (₹)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      )}
    </ModalShell>
  );
}

export function QuickCustomerModal() {
  const { activeModal, modalPayload, closeModal, triggerRefresh, showToast } = useApp();
  const isEdit = activeModal === 'EDIT_CUSTOMER' && Boolean(modalPayload.customerData);
  const open = activeModal === 'NEW_CUSTOMER' || activeModal === 'EDIT_CUSTOMER';

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (isEdit && modalPayload.customerData) {
      setName(modalPayload.customerData.name || '');
      setPhone(modalPayload.customerData.phone || '');
      setGstin(modalPayload.customerData.gstin || '');
      setBillingAddress(modalPayload.customerData.billingAddress || '');
      setShippingAddress(modalPayload.customerData.shippingAddress || '');
      setOpeningBalance('0');
    } else {
      setName('');
      setPhone('');
      setGstin('');
      setBillingAddress('');
      setShippingAddress('');
      setOpeningBalance('0');
    }
  }, [open, isEdit, modalPayload.customerData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      const msg = 'Customer name is required.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!isEdit && Number(openingBalance) < 0) {
      const msg = 'Opening balance cannot be negative.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (isEdit && modalPayload.customerData) {
        await apiPut(`/api/customers/${modalPayload.customerData.id}`, {
          name: name.trim(),
          phone: phone.trim() || null,
          gstin: gstin.trim() || null,
          billingAddress: billingAddress.trim() || null,
          shippingAddress: shippingAddress.trim() || billingAddress.trim() || null,
        });
        triggerRefresh();
        showToast(`Updated customer "${name.trim()}"`);
      } else {
        await apiPost('/api/customers', {
          name: name.trim(),
          phone: phone.trim() || undefined,
          gstin: gstin.trim() || undefined,
          billingAddress: billingAddress.trim() || undefined,
          shippingAddress: shippingAddress.trim() || billingAddress.trim() || undefined,
          openingBalance: Number(openingBalance) || 0,
        });
        triggerRefresh();
        showToast(`Added customer "${name.trim()}"`);
      }
      closeModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save customer';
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
      title={isEdit ? 'Edit Customer Details' : 'Add New Customer'}
      subtitle={
        isEdit
          ? 'Update customer name, phone, GSTIN, billing or shipping address'
          : 'Add a wholesale buyer, exporter, or retail customer'
      }
      size="md"
      error={error}
      loading={loading}
      submitLabel={isEdit ? 'Update Customer' : 'Save Customer'}
      onSubmit={handleSubmit}
    >
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Cochin Spice House"
          required
          autoFocus
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98950 ..."
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN (Optional)</label>
          <input
            type="text"
            value={gstin}
            onChange={(e) => setGstin(e.target.value)}
            placeholder="32AAAAA0000A1Z5"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Billing Address</label>
        <textarea
          rows={2}
          value={billingAddress}
          onChange={(e) => setBillingAddress(e.target.value)}
          placeholder="City, State, PIN"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Shipping Address (Optional)</label>
        <input
          type="text"
          value={shippingAddress}
          onChange={(e) => setShippingAddress(e.target.value)}
          placeholder="Leave blank if same as billing address"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
        />
      </div>
      {!isEdit && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Opening Receivable Balance (₹)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />
        </div>
      )}
    </ModalShell>
  );
}
