'use client';

import React, { useState } from 'react';
import { Leaf, Lock, User, Eye, EyeOff, Loader2, AlertCircle } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export function LoginScreen() {
  const { login, brand, showToast } = useApp();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      const msg = 'Please enter both username and password.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        {/* Top Brand Banner */}
        <div className="px-7 py-6 bg-[#689D4B] text-white flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <Leaf className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">{brand.companyName}</h1>
            <p className="text-xs text-white/85">
              Billing, Inventory &amp; Double-Entry Accounting • Admin Portal
            </p>
          </div>
        </div>

        {/* Login Form */}
        <form noValidate onSubmit={handleSubmit} className="p-7 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Sign in to Workspace</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Separate isolated workspaces for Admin &amp; Super Admin
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'admin', label: 'Admin Workspace' },
              { id: 'superadmin', label: 'Super Admin Workspace' },
            ].map((acct) => (
              <button
                key={acct.id}
                type="button"
                onClick={() => {
                  setUsername(acct.id);
                  setError(null);
                }}
                className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition-colors ${
                  username.trim().toLowerCase() === acct.id
                    ? 'bg-[#F4F9F1] border-[#689D4B] text-[#43682F]'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {acct.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                required
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter admin password"
                autoComplete="current-password"
                autoFocus
                required
                className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-[#689D4B] hover:bg-[#55843B] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-colors inline-flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading
              ? 'Signing in...'
              : username.trim().toLowerCase() === 'superadmin'
                ? 'Login as Super Admin'
                : 'Login as Admin'}
          </button>

          <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 text-center">
            Idukki, Kerala • Local SQLite Offline-First Workspace
          </div>
        </form>
      </div>
    </div>
  );
}
