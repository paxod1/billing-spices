'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { apiGet, apiPost, TAB_TOKEN_STORAGE_KEY } from '@/lib/api';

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
  login: (password: string, username?: string) => Promise<void>;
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
  toast: { id: number; message: string; type: 'success' | 'error'; title?: string } | null;
  toasts: Array<{ id: number; message: string; type: 'success' | 'error'; title?: string }>;
  showToast: (message: string, type?: 'success' | 'error', title?: string) => void;
  dismissToast: (id?: number) => void;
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
  const [toasts, setToasts] = useState<
    Array<{ id: number; message: string; type: 'success' | 'error'; title?: string }>
  >([]);
  const toastTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id?: number) => {
    if (id === undefined) {
      toastTimersRef.current.forEach((timer) => clearTimeout(timer));
      toastTimersRef.current.clear();
      setToasts([]);
      return;
    }
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' = 'success', title?: string) => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-3), { id, message, type, title }]);
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  // Global uncaught error / unhandled rejection handler ("bug time" toast)
  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      if (!event.message || event.message.includes('ResizeObserver')) return;
      showToast(event.message, 'error', 'unexpected error!');
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : 'An unexpected error occurred.';
      if (!msg || msg.includes('ResizeObserver')) return;
      showToast(msg, 'error', 'error!');
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [showToast]);

  // Fetch active brand identity & verify existing per-tab session (require re-login when reopened after closing)
  useEffect(() => {
    const TAB_SESSION_KEY = 'isra_erp_tab_active';
    const hasTabSession =
      typeof window !== 'undefined' &&
      window.sessionStorage.getItem(TAB_SESSION_KEY) === '1' &&
      Boolean(window.sessionStorage.getItem(TAB_TOKEN_STORAGE_KEY));

    apiGet<BrandInfo>('/api/brand')
      .then(setBrand)
      .catch(() => {});

    if (!hasTabSession) {
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(TAB_SESSION_KEY);
        window.sessionStorage.removeItem(TAB_TOKEN_STORAGE_KEY);
      }
      setUser(null);
      setAuthLoading(false);
      return;
    }

    apiGet<{ user: AuthUser }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(TAB_SESSION_KEY);
          window.sessionStorage.removeItem(TAB_TOKEN_STORAGE_KEY);
        }
        setUser(null);
      })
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
    async (password: string, username?: string) => {
      const res = await apiPost<{ user: AuthUser; token?: string }>('/api/auth/login', {
        password,
        ...(username?.trim() ? { username: username.trim() } : {}),
      });
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('isra_erp_tab_active', '1');
        if (res.token) {
          window.sessionStorage.setItem(TAB_TOKEN_STORAGE_KEY, res.token);
        }
      }
      setUser(res.user);
      setRefreshTick((t) => t + 1);
      showToast(`Welcome back, ${res.user.name}`);
    },
    [showToast]
  );

  const logout = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem('isra_erp_tab_active');
      window.sessionStorage.removeItem(TAB_TOKEN_STORAGE_KEY);
    }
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
        toast: toasts[toasts.length - 1] || null,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
      {typeof document !== 'undefined' &&
        toasts.length > 0 &&
        createPortal(
          <div
            className="fixed top-5 left-1/2 -translate-x-1/2 flex flex-col gap-3 items-center pointer-events-none no-print"
            style={{
              position: 'fixed',
              top: '20px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 99999,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              alignItems: 'center',
              pointerEvents: 'none',
            }}
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                role="alert"
                className="pointer-events-auto relative bg-white rounded-xl border border-slate-200 px-5 py-3.5 flex items-center gap-3.5 min-w-[290px] max-w-md transition-all"
                style={{
                  pointerEvents: 'auto',
                  position: 'relative',
                  backgroundColor: '#FFFFFF',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  padding: '14px 20px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  minWidth: '290px',
                  maxWidth: '420px',
                  boxShadow: '0 12px 32px rgba(15, 23, 42, 0.14)',
                }}
              >
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Close notification"
                  className="absolute w-6 h-6 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-500 hover:text-slate-900 hover:border-slate-300 transition-colors"
                  style={{
                    position: 'absolute',
                    top: '-10px',
                    left: '-10px',
                    width: '24px',
                    height: '24px',
                    borderRadius: '9999px',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #CBD5E1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#64748B',
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(15, 23, 42, 0.12)',
                  }}
                >
                  <X className="w-3.5 h-3.5" style={{ width: '14px', height: '14px' }} />
                </button>

                {t.type === 'error' ? (
                  <AlertCircle
                    className="w-6 h-6 text-rose-500 shrink-0"
                    strokeWidth={2}
                    style={{ width: '24px', height: '24px', color: '#E11D48', flexShrink: 0 }}
                  />
                ) : (
                  <CheckCircle2
                    className="w-6 h-6 text-[#16A34A] shrink-0"
                    strokeWidth={2}
                    style={{ width: '24px', height: '24px', color: '#16A34A', flexShrink: 0 }}
                  />
                )}

                <div className="min-w-0 flex-1" style={{ minWidth: 0, flex: 1 }}>
                  <div
                    className={`text-sm font-bold leading-tight ${
                      t.type === 'error' ? 'text-rose-600' : 'text-[#16A34A]'
                    }`}
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      lineHeight: 1.25,
                      color: t.type === 'error' ? '#E11D48' : '#16A34A',
                    }}
                  >
                    {t.title || (t.type === 'error' ? 'error!' : 'success!')}
                  </div>
                  <div
                    className="text-[13px] font-medium text-slate-600 leading-snug mt-0.5 break-words"
                    style={{
                      fontSize: '13px',
                      fontWeight: 500,
                      lineHeight: 1.35,
                      color: '#475569',
                      marginTop: '2px',
                      wordBreak: 'break-word',
                    }}
                  >
                    {t.message}
                  </div>
                </div>
              </div>
            ))}
          </div>,
          document.body
        )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
