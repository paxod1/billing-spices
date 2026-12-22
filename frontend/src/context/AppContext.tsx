'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';

export type ActiveModalType =
  | null
  | 'CASH_ADJUST'
  | 'NEW_PURCHASE'
  | 'EDIT_PURCHASE'
  | 'PURCHASE_PAYMENT'
  | 'NEW_SALE'
  | 'EDIT_SALE'
  | 'SALES_PAYMENT'
  | 'NEW_EXPENSE'
  | 'OWNER_DRAWING'
  | 'DRAWING_REFUND'
  | 'NEW_PRODUCT'
  | 'NEW_SUPPLIER'
  | 'EDIT_SUPPLIER'
  | 'NEW_CUSTOMER'
  | 'EDIT_CUSTOMER';

export interface ModalPayload {
  supplierId?: number;
  customerId?: number;
  partnerId?: number;
  drawingId?: number;
  salesInvoiceId?: number;
  purchaseInvoiceId?: number;
  cashMode?: 'OPENING_CASH' | 'ADD_CAPITAL' | 'ADJUST_OUT';
  supplierData?: {
    id: number;
    name: string;
    phone?: string | null;
    gstin?: string | null;
    address?: string | null;
  };
  customerData?: {
    id: number;
    name: string;
    phone?: string | null;
    gstin?: string | null;
    billingAddress?: string | null;
    shippingAddress?: string | null;
  };
}

export interface CompanySetting {
  id: number;
  companyName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  gstin: string;
  defaultUnit: string;
}

export interface BrandInfo {
  companyName: string;
  tagline: string;
  subTagline: string;
  address: string;
}

export interface AuthUser {
  id: number;
  username: string;
  name: string;
  role: string;
}

interface AppContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshTick: number;
  triggerRefresh: () => void;
  activeModal: ActiveModalType;
  modalPayload: ModalPayload;
  openModal: (modal: ActiveModalType, payload?: ModalPayload) => void;
  closeModal: () => void;
  cashInHand: number;
  bankBalance: number;
  totalLiquidCash: number;
  company: CompanySetting | null;
  brand: BrandInfo;
  toast: { id: number; message: string; type: 'success' | 'error' } | null;
  showToast: (message: string, type?: 'success' | 'error') => void;
  dismissToast: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [modalPayload, setModalPayload] = useState<ModalPayload>({});
  const [cashInHand, setCashInHand] = useState(0);
  const [bankBalance, setBankBalance] = useState(0);
  const [totalLiquidCash, setTotalLiquidCash] = useState(0);
  const [company, setCompany] = useState<CompanySetting | null>(null);
  const [brand, setBrand] = useState<BrandInfo>({
    companyName: process.env.NEXT_PUBLIC_BRAND_NAME || 'Isra Spices',
    tagline: process.env.NEXT_PUBLIC_BRAND_TAGLINE || 'Wholesale & Retail Spice Merchants',
    subTagline: process.env.NEXT_PUBLIC_BRAND_SUBTAGLINE || 'Spice Billing & Accounting ERP',
    address: process.env.NEXT_PUBLIC_BRAND_ADDRESS || 'Kerala, India',
  });
  const [toast, setToast] = useState<{ id: number; message: string; type: 'success' | 'error' } | null>(
    null
  );
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    const id = Date.now() + Math.random();
    setToast({ id, message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  // Fetch active brand identity & verify existing session on startup
  useEffect(() => {
    apiGet<BrandInfo>('/api/brand')
      .then(setBrand)
      .catch(() => {});
    apiGet<{ user: AuthUser }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    const activeName = company?.companyName || brand.companyName;
    if (activeName && typeof document !== 'undefined') {
      document.title = `${activeName} — Billing, Inventory & Accounting`;
    }
  }, [company?.companyName, brand.companyName]);

  const loadGlobals = useCallback(async () => {
    if (!user) return;
    try {
      const [cashRes, settingsRes] = await Promise.all([
        apiGet<{ cashInHand: number; bankBalance: number; totalLiquidCash: number }>('/api/cash'),
        apiGet<CompanySetting>('/api/settings'),
      ]);
      setCashInHand(cashRes.cashInHand);
      setBankBalance(cashRes.bankBalance);
      setTotalLiquidCash(cashRes.totalLiquidCash);
      setCompany(settingsRes);
    } catch {
      // Ignore transient errors
    }
  }, [user]);

  useEffect(() => {
    loadGlobals();
  }, [loadGlobals, refreshTick]);

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await apiPost<{ user: AuthUser }>('/api/auth/login', { username, password });
      setUser(res.user);
      setRefreshTick((t) => t + 1);
      showToast(`Welcome back, ${res.user.name}`);
    },
    [showToast]
  );

  const logout = useCallback(async () => {
    try {
      await apiPost('/api/auth/logout', {});
    } catch {
      // Proceed with local logout even if network call fails
    }
    setUser(null);
    setActiveModal(null);
    setModalPayload({});
    setCashInHand(0);
    setBankBalance(0);
    setTotalLiquidCash(0);
    setCompany(null);
    showToast('Logged out successfully');
  }, [showToast]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const openModal = useCallback((modal: ActiveModalType, payload?: ModalPayload) => {
    setModalPayload(payload || {});
    setActiveModal(modal);
  }, []);

  const closeModal = useCallback(() => {
    setActiveModal(null);
    setModalPayload({});
  }, []);

  // Desktop keyboard shortcuts (active only when logged in)
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        openModal('NEW_SALE');
      } else if (key === 'p') {
        e.preventDefault();
        openModal('NEW_PURCHASE');
      } else if (key === 'r') {
        e.preventDefault();
        openModal('SALES_PAYMENT');
      } else if (key === 'v') {
        e.preventDefault();
        openModal('PURCHASE_PAYMENT');
      } else if (key === 'e') {
        e.preventDefault();
        openModal('NEW_EXPENSE');
      } else if (key === 'd') {
        e.preventDefault();
        openModal('OWNER_DRAWING');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, openModal]);

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        login,
        logout,
        refreshTick,
        triggerRefresh,
        activeModal,
        modalPayload,
        openModal,
        closeModal,
        cashInHand,
        bankBalance,
        totalLiquidCash,
        company,
        brand,
        toast,
        showToast,
        dismissToast,
      }}
    >
      {children}
      {toast && (
        <div className="fixed top-4 right-4 z-[200] max-w-md no-print">
          <div
            role="alert"
            className={`px-4 py-3 rounded-xl shadow-xl border text-xs font-semibold flex items-start gap-2.5 ${
              toast.type === 'error'
                ? 'bg-rose-600 text-white border-rose-700'
                : 'bg-[#43682F] text-white border-[#375328]'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-100 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-100 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-relaxed">{toast.message}</span>
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Close notification"
              className="p-0.5 rounded hover:bg-white/15 text-white/80 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
