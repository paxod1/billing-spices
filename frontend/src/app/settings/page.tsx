'use client';

import React, { useEffect, useState } from 'react';
import { Save, Loader2, KeyRound } from 'lucide-react';
import { apiGet, apiPost, apiPut } from '@/lib/api';
import { useApp, CompanySetting } from '@/context/AppContext';

export default function SettingsPage() {
  const { user, triggerRefresh, showToast, brand } = useApp();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const accountLabel = isSuperAdmin ? 'Super Admin' : 'Admin';
  const [form, setForm] = useState({
    companyName: brand.companyName,
    tagline: brand.tagline,
    address: '',
    phone: '',
    email: '',
    gstin: '',
    defaultUnit: 'KG',
  });
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  useEffect(() => {
    apiGet<CompanySetting>('/api/settings')
      .then((s) =>
        setForm({
          companyName: s.companyName,
          tagline: s.tagline,
          address: s.address,
          phone: s.phone,
          email: s.email,
          gstin: s.gstin,
          defaultUnit: s.defaultUnit,
        })
      )
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load company settings', 'error');
      });
  }, [showToast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.companyName.trim()) {
      showToast('Company Name is required.', 'error');
      return;
    }
    if (!form.address.trim()) {
      showToast('Default Company Address is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiPut('/api/settings', form);
      triggerRefresh();
      showToast('Company profile & invoice header updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      showToast('Current password is required.', 'error');
      return;
    }
    if (newPassword.length < 4) {
      showToast('New password must be at least 4 characters', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('New password and confirmation do not match', 'error');
      return;
    }
    setUpdatingPw(true);
    try {
      const res = await apiPost<{ ok: boolean; message?: string }>('/api/auth/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast(res.message || `${accountLabel} password updated successfully`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update password', 'error');
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Company Profile &amp; Invoice Settings</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Configure {form.companyName || brand.companyName}&apos;s default billing address, GSTIN &amp; print header details
        </p>
      </div>

      <form
        noValidate
        onSubmit={handleSave}
        className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 shadow-2xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Company Name</label>
            <input
              type="text"
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              required
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Default Company Address (Printed &amp; Pre-filled on Purchase Invoices)
          </label>
          <textarea
            rows={2}
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            required
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Settings
          </button>
        </div>
      </form>

      {/* Account Security / Password Update */}
      <form
        noValidate
        onSubmit={handlePasswordChange}
        className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 shadow-2xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#689D4B]" />
            <h2 className="text-sm font-bold text-slate-900">
              {accountLabel} Password &amp; Security
            </h2>
          </div>
          {user && (
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
              Signed in as {user.username}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Confirm New Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#689D4B]"
            />
          </div>
        </div>
        <div className="pt-1 flex justify-end">
          <button
            type="submit"
            disabled={updatingPw}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg disabled:opacity-60"
          >
            {updatingPw && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Update {accountLabel} Password
          </button>
        </div>
      </form>
    </div>
  );
}
