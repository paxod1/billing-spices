'use client';

import React, { useState } from 'react';
import { Printer, X, FileText, Receipt } from 'lucide-react';
import { formatDate, formatINR, round2 } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { StatusBadge } from '@/components/ui/StatusBadge';

export interface PrintableInvoice {
  kind: 'SALE' | 'PURCHASE';
  invoiceNumber: string;
  supplierBillNo?: string | null;
  invoiceDate: string;
  partyName: string;
  partyPhone?: string | null;
  partyGstin?: string | null;
  partyAddress?: string | null;
  companyAddress?: string | null;
  withTax: boolean;
  taxType: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: string;
  notes?: string | null;
  items: Array<{
    id: number;
    productName: string;
    unit: string;
    enteredQty: number;
    qtyKg: number;
    ratePerKg: number;
    taxPercent: number;
    taxAmount: number;
    lineTotal: number;
  }>;
}

export function InvoicePrintModal({
  invoice,
  onClose,
}: {
  invoice: PrintableInvoice | null;
  onClose: () => void;
}) {
  const { company } = useApp();
  const [format, setFormat] = useState<'A4' | 'THERMAL'>('A4');

  if (!invoice) return null;

  const isPurchase = invoice.kind === 'PURCHASE';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto print-reset"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden print-reset"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Toolbar (Hidden on Print) */}
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between no-print">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-900">
              {isPurchase ? 'Purchase Invoice' : 'Tax / Retail Invoice'} — {invoice.invoiceNumber}
            </span>
            <StatusBadge status={invoice.status} />
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-white">
              <button
                type="button"
                onClick={() => setFormat('A4')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                  format === 'A4' ? 'bg-[#689D4B] text-white' : 'text-slate-600'
                }`}
              >
                <FileText className="w-3.5 h-3.5" /> A4 Sheet
              </button>
              <button
                type="button"
                onClick={() => setFormat('THERMAL')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                  format === 'THERMAL' ? 'bg-[#689D4B] text-white' : 'text-slate-600'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" /> 80mm Thermal
              </button>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#689D4B] hover:bg-[#55843B] text-white rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Sheet */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-100/70 print-reset">
          {format === 'A4' ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 mx-auto max-w-3xl shadow-sm print-reset text-slate-900">
              {/* Brand Header */}
              <div className="flex justify-between items-start border-b-2 border-[#689D4B] pb-5">
                <div>
                  <h1 className="text-2xl font-bold text-[#43682F] tracking-tight">
                    {company?.companyName || 'Isra Spices'}
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {company?.tagline || 'Wholesale & Retail Spice Merchants'}
                  </p>
                  <p className="text-xs text-slate-600 mt-2 max-w-xs">
                    {invoice.companyAddress ||
                      company?.address ||
                      'Main Bazaar Road, Kumily, Idukki, Kerala - 685509'}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Ph: {company?.phone || '+91 94470 55123'}
                    {company?.gstin ? ` • GSTIN: ${company.gstin}` : ''}
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-widest text-slate-400">
                    {isPurchase ? 'Purchase Voucher' : invoice.withTax ? 'Tax Invoice' : 'Bill of Supply'}
                  </div>
                  <div className="text-lg font-bold text-slate-900 mt-1">{invoice.invoiceNumber}</div>
                  <div className="text-xs text-slate-600 mt-1">
                    Date: <span className="font-semibold">{formatDate(invoice.invoiceDate)}</span>
                  </div>
                  {invoice.supplierBillNo && (
                    <div className="text-xs text-slate-600">Vendor Bill #: {invoice.supplierBillNo}</div>
                  )}
                </div>
              </div>

              {/* Party Block */}
              <div className="grid grid-cols-2 gap-6 py-4 border-b border-slate-200 text-xs">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    {isPurchase ? 'Supplier (From)' : 'Billed To (Customer)'}
                  </div>
                  <div className="text-sm font-bold text-slate-900 mt-1">{invoice.partyName}</div>
                  {invoice.partyAddress && <div className="text-slate-600 mt-0.5">{invoice.partyAddress}</div>}
                  {invoice.partyPhone && <div className="text-slate-600 mt-0.5">Ph: {invoice.partyPhone}</div>}
                  {invoice.partyGstin && <div className="text-slate-600 mt-0.5">GSTIN: {invoice.partyGstin}</div>}
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    {isPurchase ? 'Deliver / Bill To' : 'Payment Status'}
                  </div>
                  {isPurchase ? (
                    <div className="text-slate-700 mt-1">
                      <div className="font-semibold">{company?.companyName || 'Isra Spices'}</div>
                      <div>{invoice.companyAddress || company?.address}</div>
                    </div>
                  ) : (
                    <div className="mt-1 space-y-1">
                      <div>
                        Status: <span className="font-bold">{invoice.status}</span>
                      </div>
                      <div>Paid: {formatINR(invoice.paidAmount)}</div>
                      <div className="font-bold text-rose-700">Balance Due: {formatINR(invoice.balanceDue)}</div>
                    </div>
                  )}
                </div>
              </div>

              {/* Items Table */}
              <table className="w-full text-xs mt-5 border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-300 text-slate-700">
                    <th className="py-2 px-2 text-left font-semibold">#</th>
                    <th className="py-2 px-2 text-left font-semibold">Spice Description</th>
                    <th className="py-2 px-2 text-right font-semibold">Qty (Entered)</th>
                    <th className="py-2 px-2 text-right font-semibold">Net Weight (KG)</th>
                    <th className="py-2 px-2 text-right font-semibold">Rate / KG</th>
                    {invoice.withTax && <th className="py-2 px-2 text-right font-semibold">GST</th>}
                    <th className="py-2 px-2 text-right font-semibold">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {invoice.items.map((item, idx) => (
                    <tr key={item.id}>
                      <td className="py-2.5 px-2 text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-2 font-medium text-slate-900">{item.productName}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">
                        {item.enteredQty} {item.unit}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{item.qtyKg.toFixed(2)} KG</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{formatINR(item.ratePerKg)}</td>
                      {invoice.withTax && (
                        <td className="py-2.5 px-2 text-right tabular-nums">
                          {item.taxPercent}% ({formatINR(item.taxAmount)})
                        </td>
                      )}
                      <td className="py-2.5 px-2 text-right font-semibold tabular-nums">
                        {formatINR(item.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals Footer */}
              <div className="flex justify-between items-start mt-6 pt-4 border-t border-slate-200 text-xs">
                <div className="max-w-xs text-slate-500">
                  {invoice.notes && (
                    <>
                      <div className="font-semibold text-slate-700">Notes:</div>
                      <div>{invoice.notes}</div>
                    </>
                  )}
                  <div className="mt-6 pt-6 border-t border-dashed border-slate-300 text-[11px]">
                    Authorised Signatory — {company?.companyName || 'Isra Spices'}
                  </div>
                </div>
                <div className="w-64 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Subtotal:</span>
                    <span className="tabular-nums font-medium">{formatINR(invoice.subtotal)}</span>
                  </div>
                  {invoice.withTax && invoice.taxType === 'CGST_SGST' && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-600">CGST:</span>
                        <span className="tabular-nums">{formatINR(round2(invoice.taxAmount / 2))}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">SGST:</span>
                        <span className="tabular-nums">
                          {formatINR(round2(invoice.taxAmount - round2(invoice.taxAmount / 2)))}
                        </span>
                      </div>
                    </>
                  )}
                  {invoice.withTax && invoice.taxType === 'IGST' && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">IGST:</span>
                      <span className="tabular-nums">{formatINR(invoice.taxAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-slate-300 text-sm font-bold text-slate-900">
                    <span>Grand Total:</span>
                    <span className="tabular-nums">{formatINR(invoice.totalAmount)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Paid:</span>
                    <span className="tabular-nums">{formatINR(invoice.paidAmount)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-rose-700">
                    <span>Balance Due:</span>
                    <span className="tabular-nums">{formatINR(invoice.balanceDue)}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* 80mm Thermal Receipt Format */
            <div className="bg-white border border-slate-300 p-4 mx-auto w-[320px] font-mono text-[11px] text-slate-900 shadow-sm print-reset">
              <div className="text-center border-b border-dashed border-slate-400 pb-2">
                <div className="text-sm font-bold">{company?.companyName || 'ISRA SPICES'}</div>
                <div>{company?.address || 'Kumily, Idukki, Kerala'}</div>
                <div>Ph: {company?.phone || '+91 94470 55123'}</div>
                {invoice.withTax && company?.gstin && <div>GSTIN: {company.gstin}</div>}
              </div>
              <div className="py-2 border-b border-dashed border-slate-400 space-y-0.5">
                <div className="flex justify-between">
                  <span>{isPurchase ? 'PUR #' : 'INV #'}:</span>
                  <span className="font-bold">{invoice.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span>DATE:</span>
                  <span>{formatDate(invoice.invoiceDate)}</span>
                </div>
                <div>PARTY: {invoice.partyName}</div>
              </div>
              <div className="py-2 border-b border-dashed border-slate-400 space-y-1.5">
                {invoice.items.map((it) => (
                  <div key={it.id}>
                    <div className="font-bold">{it.productName}</div>
                    <div className="flex justify-between">
                      <span>
                        {it.qtyKg.toFixed(2)} KG x {it.ratePerKg.toFixed(2)}
                      </span>
                      <span>{formatINR(it.lineTotal)}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="py-2 space-y-1">
                <div className="flex justify-between">
                  <span>SUBTOTAL</span>
                  <span>{formatINR(invoice.subtotal)}</span>
                </div>
                {invoice.withTax && (
                  <div className="flex justify-between">
                    <span>GST</span>
                    <span>{formatINR(invoice.taxAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-xs border-t border-dashed border-slate-400 pt-1">
                  <span>TOTAL</span>
                  <span>{formatINR(invoice.totalAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>PAID</span>
                  <span>{formatINR(invoice.paidAmount)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>BALANCE DUE</span>
                  <span>{formatINR(invoice.balanceDue)}</span>
                </div>
              </div>
              <div className="text-center pt-3 border-t border-dashed border-slate-400">
                Thank you for trading with Isra Spices!
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
