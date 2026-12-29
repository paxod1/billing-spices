'use client';

import React, { useEffect } from 'react';
import { X, Loader2, AlertCircle } from 'lucide-react';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: 'modal' | 'drawer';
  size?: 'md' | 'lg' | 'xl' | '2xl';
  error?: string | null;
  loading?: boolean;
  submitLabel?: string;
  submitVariant?: 'primary' | 'danger';
  onSubmit?: (e: React.FormEvent) => void;
  footerExtra?: React.ReactNode;
  hideFooter?: boolean;
  printable?: boolean;
  children: React.ReactNode;
}

const SIZE_CLASSES = {
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
  '2xl': 'max-w-6xl',
};

export function ModalShell({
  open,
  onClose,
  title,
  subtitle,
  variant = 'modal',
  size = 'lg',
  error,
  loading = false,
  submitLabel = 'Save',
  submitVariant = 'primary',
  onSubmit,
  footerExtra,
  hideFooter = false,
  printable = false,
  children,
}: ModalShellProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';

  const content = (
    <div
      className={
        isDrawer
          ? `w-full ${SIZE_CLASSES[size]} bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col ${printable ? 'print-reset' : ''}`
          : `w-full ${SIZE_CLASSES[size]} bg-white rounded-xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden ${printable ? 'print-reset' : ''}`
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className={`px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0 ${printable ? 'no-print' : ''}`}>
        <div>
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Form or Content Wrapper */}
      {onSubmit ? (
        <form noValidate onSubmit={onSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {error && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            {children}
          </div>

          {!hideFooter && (
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0">
              <div className="text-sm text-slate-600 font-medium">{footerExtra}</div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={loading}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60 rounded-lg shadow-sm transition-colors ${
                    submitVariant === 'danger'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-[#689D4B] hover:bg-[#55843B]'
                  }`}
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {submitLabel}
                </button>
              </div>
            </div>
          )}
        </form>
      ) : (
        <>
          <div className={`flex-1 overflow-y-auto px-6 py-5 space-y-5 ${printable ? 'print-reset' : ''}`}>
            {error && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            {children}
          </div>
          {!hideFooter && (
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0 no-print">
              <div className="text-sm text-slate-600 font-medium">{footerExtra}</div>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Close
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div
      className={
        isDrawer
          ? `fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex justify-end ${printable ? 'print-reset' : 'no-print'}`
          : `fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4 ${printable ? 'print-reset' : 'no-print'}`
      }
      onClick={() => !loading && onClose()}
    >
      {content}
    </div>
  );
}
