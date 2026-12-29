'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ShoppingCart,
  PackagePlus,
  Boxes,
  Wallet,
  Users,
  Truck,
  ReceiptText,
  TrendingUp,
  BookOpen,
  Scale,
  BarChart3,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  Leaf,
  LogOut,
  Loader2,
  ShieldCheck,
  Calculator,
  Bot,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { formatINR } from '@/lib/format';
import { LoginScreen } from '@/components/auth/LoginScreen';
import { PhoneCalculator } from '@/components/ui/PhoneCalculator';
import { AIChatModal } from '@/components/modals/AIChatModal';
import { CashAdjustModal } from '@/components/modals/CashAdjustModal';
import {
  QuickCustomerModal,
  QuickProductModal,
  QuickSupplierModal,
} from '@/components/modals/QuickPartyModals';
import { PurchaseInvoiceModal } from '@/components/modals/PurchaseInvoiceModal';
import { PurchasePaymentModal } from '@/components/modals/PurchasePaymentModal';
import { SalesInvoiceModal } from '@/components/modals/SalesInvoiceModal';
import { SalesPaymentModal } from '@/components/modals/SalesPaymentModal';
import { ExpenseModal } from '@/components/modals/ExpenseModal';
import { OwnerDrawingModal } from '@/components/modals/OwnerDrawingModal';

const NAV_GROUPS = [
  {
    title: 'Overview',
    items: [{ label: 'Dashboard', href: '/', icon: LayoutDashboard }],
  },
  {
    title: 'Trading & Stock',
    items: [
      { label: 'Sales & Billing', href: '/sales', icon: ShoppingCart },
      { label: 'Purchases & Stock-In', href: '/purchases', icon: PackagePlus },
      { label: 'Spice Inventory', href: '/inventory', icon: Boxes },
      { label: 'Cash & Capital', href: '/cash', icon: Wallet },
    ],
  },
  {
    title: 'Party 360° Ledgers',
    items: [
      { label: 'Customers', href: '/customers', icon: Users },
      { label: 'Suppliers', href: '/suppliers', icon: Truck },
    ],
  },
  {
    title: 'Expenses & Profit',
    items: [
      { label: 'Expenses, Drawings & Profit', href: '/expenses', icon: ReceiptText },
    ],
  },
  {
    title: 'Double-Entry Books',
    items: [
      { label: 'Journal Entries', href: '/reports/journal', icon: BookOpen },
      { label: 'Trial Balance', href: '/reports/trial-balance', icon: Scale },
      { label: 'Profit & Loss', href: '/reports/pnl', icon: BarChart3 },
      { label: 'Company Settings', href: '/settings', icon: Settings },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, authLoading, logout, cashInHand, bankBalance, openModal, company, brand } = useApp();
  const brandName = company?.companyName || brand.companyName;
  const brandSub = brand.subTagline || company?.tagline || 'Spice Billing ERP';
  const [collapsed, setCollapsed] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setCalcOpen((v) => !v);
      } else if (e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAiChatOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-xs font-medium text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#689D4B]" />
          Loading {brandName} ERP...
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A] print:block print:min-h-0 print:bg-white">
      {/* Persistent Collapsible Left Sidebar */}
      <aside
        className={`${
          collapsed ? 'w-16' : 'w-60'
        } shrink-0 bg-white border-r border-slate-200 flex flex-col transition-all duration-150 sticky top-0 h-screen no-print`}
      >
        {/* Brand Header */}
        <div className="h-14 px-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          {!collapsed && (
            <Link href="/" className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#689D4B] flex items-center justify-center text-white shrink-0 shadow-2xs">
                <Leaf className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 leading-tight truncate">
                  {brandName}
                </div>
                <div className="text-[10px] font-medium text-[#55843B] truncate">
                  {brandSub}
                </div>
              </div>
            </Link>
          )}
          {collapsed && (
            <div className="w-8 h-8 mx-auto rounded-lg bg-[#689D4B] flex items-center justify-center text-white">
              <Leaf className="w-4 h-4" />
            </div>
          )}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="mx-auto mt-2 p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            title="Expand sidebar"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-3.5 space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              {!collapsed && (
                <div className="px-2.5 mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {group.title}
                </div>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    item.href === '/'
                      ? pathname === '/'
                      : pathname === item.href || pathname.startsWith(item.href + '/');
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#F4F9F1] text-[#43682F] font-semibold border border-[#C9E2BA]/70'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#689D4B]' : 'text-slate-400'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Cash Pill & Admin Logout */}
        <div className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-2">
          {!collapsed && (
            <button
              type="button"
              onClick={() => openModal('CASH_ADJUST', { cashMode: 'ADD_CAPITAL' })}
              className="w-full text-left p-2.5 rounded-lg bg-white border border-slate-200 hover:border-[#689D4B] transition-colors"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Cash in Hand
              </div>
              <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                {formatINR(cashInHand)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                Bank/UPI: {formatINR(bankBalance)}
              </div>
            </button>
          )}
          <div className="flex items-center justify-between gap-2 px-1">
            {!collapsed && (
              <div className="flex items-center gap-1.5 min-w-0">
                <ShieldCheck className="w-3.5 h-3.5 text-[#689D4B] shrink-0" />
                <span className="text-[11px] font-semibold text-slate-700 truncate">
                  {user.username} ({user.role})
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={logout}
              title="Logout"
              className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-rose-700 hover:bg-rose-50 border border-rose-200 transition-colors ${
                collapsed ? 'w-full' : ''
              }`}
            >
              <LogOut className="w-3 h-3" />
              {!collapsed && <span>Logout</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col print:block">
        {/* Top Quick-Action Desktop Bar */}
        <header className="h-12 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-2 sticky top-0 z-30 no-print overflow-x-auto">
          <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
            <button
              type="button"
              onClick={() => openModal('NEW_SALE')}
              title="New Sales Invoice (Alt+S)"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white shadow-2xs transition-colors whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              New Sale
              <kbd className="hidden 2xl:inline-block ml-0.5 px-1 py-0.5 text-[9px] bg-white/20 rounded">
                Alt+S
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => openModal('NEW_PURCHASE')}
              title="New Purchase Invoice (Alt+P)"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white shadow-2xs transition-colors whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              New Purchase
              <kbd className="hidden 2xl:inline-block ml-0.5 px-1 py-0.5 text-[9px] bg-white/15 rounded">
                Alt+P
              </kbd>
            </button>

            <div className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />

            <button
              type="button"
              onClick={() => openModal('SALES_PAYMENT')}
              title="Receive Customer Payment (Alt+R)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white border border-slate-300 hover:border-[#689D4B] hover:bg-[#F4F9F1] text-slate-700 transition-colors whitespace-nowrap"
            >
              <ArrowDownLeft className="w-3 h-3 text-emerald-600" />
              Receive
            </button>

            <button
              type="button"
              onClick={() => openModal('PURCHASE_PAYMENT')}
              title="Pay Supplier (Alt+V)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-700 transition-colors whitespace-nowrap"
            >
              <ArrowUpRight className="w-3 h-3 text-amber-600" />
              Pay Supplier
            </button>

            <button
              type="button"
              onClick={() => openModal('NEW_EXPENSE')}
              title="Record Business Expense (Alt+E)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 transition-colors whitespace-nowrap"
            >
              + Expense
            </button>

            <button
              type="button"
              onClick={() => openModal('OWNER_DRAWING')}
              title="Owner / Partner Withdrawal (Alt+D)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 transition-colors whitespace-nowrap"
            >
              + Drawing
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
            <button
              type="button"
              onClick={() => setAiChatOpen((v) => !v)}
              title="Open AI Voice & Chat Assistant — English & Malayalam (Alt+A)"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                aiChatOpen
                  ? 'bg-[#689D4B] text-white border-[#55843B]'
                  : 'bg-[#F4F9F1] text-[#43682F] border-[#C9E2BA] hover:bg-[#E5F1DE]'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              AI Bot
            </button>
            <button
              type="button"
              onClick={() => setCalcOpen((v) => !v)}
              title="Open Phone Calculator (Alt+C)"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                calcOpen
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Calculator className="w-3.5 h-3.5 text-[#689D4B]" />
              Calculator
            </button>
            <span
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap ${
                user.role === 'SUPER_ADMIN'
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              {user.username}
            </span>
            <Link
              href="/cash"
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F4F9F1] border border-[#C9E2BA] text-[11px] font-semibold text-[#43682F] whitespace-nowrap"
            >
              <Wallet className="w-3 h-3 text-[#689D4B]" />
              <span className="tabular-nums">Cash: {formatINR(cashInHand + bankBalance)}</span>
            </Link>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-rose-700 bg-rose-50/70 hover:bg-rose-100 border border-rose-200 transition-colors whitespace-nowrap"
              title="Log out of session"
            >
              <LogOut className="w-3 h-3" />
              Logout
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 min-w-0 p-6 lg:p-7 max-w-[1800px] w-full mx-auto print:p-0 print:max-w-none">{children}</main>
      </div>

      {/* Global Modal-Driven Workflow Registry */}
      <CashAdjustModal />
      <QuickProductModal />
      <QuickSupplierModal />
      <QuickCustomerModal />
      <PurchaseInvoiceModal />
      <PurchasePaymentModal />
      <SalesInvoiceModal />
      <SalesPaymentModal />
      <ExpenseModal />
      <OwnerDrawingModal />
      <PhoneCalculator open={calcOpen} onClose={() => setCalcOpen(false)} />
      <AIChatModal key={user.id} open={aiChatOpen} onClose={() => setAiChatOpen(false)} />
    </div>
  );
}
