'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Printer, X, FileText, Receipt, SlidersHorizontal } from 'lucide-react';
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
  partyShippingAddress?: string | null;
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
    hsnCode?: string | null;
    productCategory?: string | null;
    unit: string;
    enteredQty: number;
    qtyKg: number;
    ratePerKg: number;
    taxPercent: number;
    taxAmount: number;
    lineTotal: number;
  }>;
}

interface InvoicePrintProfile {
  proprietorName: string;
  bankAccountName: string;
  bankName: string;
  bankAccountNo: string;
  bankIfsc: string;
  jurisdiction: string;
}

const DEFAULT_PRINT_PROFILE: InvoicePrintProfile = {
  proprietorName: '',
  bankAccountName: '',
  bankName: '',
  bankAccountNo: '',
  bankIfsc: '',
  jurisdiction: 'Idukki (Kerala)',
};

const GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

function getStateLabelFromGstin(gstin?: string | null, fallbackAddress?: string | null): string {
  const clean = (gstin || '').trim();
  if (clean.length >= 2) {
    const code = clean.slice(0, 2);
    const stateName = GST_STATE_CODES[code];
    if (stateName) return `${stateName} (${code})`;
  }
  const addr = (fallbackAddress || '').toLowerCase();
  if (addr.includes('tamil')) return 'Tamil Nadu (33)';
  if (addr.includes('karnataka') || addr.includes('bengaluru') || addr.includes('bangalore')) {
    return 'Karnataka (29)';
  }
  if (addr.includes('maharashtra') || addr.includes('mumbai') || addr.includes('pune')) {
    return 'Maharashtra (27)';
  }
  if (addr.includes('delhi')) return 'Delhi (07)';
  if (addr.includes('gujarat')) return 'Gujarat (24)';
  return 'Kerala (32)';
}

function inferSpiceHsn(name: string, category?: string | null, sku?: string | null): string {
  const cleanSku = (sku || '').trim();
  if (/^\d{4,8}$/.test(cleanSku)) return cleanSku;
  const text = `${name} ${category || ''}`.toLowerCase();
  if (text.includes('pepper') || text.includes('chilli') || text.includes('chili')) return '0904';
  if (text.includes('vanilla')) return '0905';
  if (text.includes('cinnamon') || text.includes('cassia')) return '0906';
  if (text.includes('clove')) return '0907';
  if (text.includes('cardamom') || text.includes('nutmeg') || text.includes('mace')) return '0908';
  if (
    text.includes('coriander') ||
    text.includes('cumin') ||
    text.includes('jeera') ||
    text.includes('fennel') ||
    text.includes('anise')
  ) {
    return '0909';
  }
  if (text.includes('ginger') || text.includes('turmeric') || text.includes('saffron')) return '0910';
  return '0908';
}

function formatPlainINR(val: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(round2(Math.abs(val)));
}

function formatDateSlash(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]}-${ONES[o]}` : TENS[t];
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(`${ONES[h]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

function numberToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  const crore = Math.floor(num / 10_000_000);
  const lakh = Math.floor((num % 10_000_000) / 100_000);
  const thousand = Math.floor((num % 100_000) / 1_000);
  const rest = num % 1_000;
  const parts: string[] = [];
  if (crore > 0) parts.push(`${numberToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (rest > 0) parts.push(threeDigitsToWords(rest));
  return parts.join(' ');
}

function amountInWordsINR(amount: number): string {
  const safe = round2(Math.max(0, amount));
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  const rupeeWords = `Rupees ${numberToIndianWords(rupees)}`;
  if (paise > 0) {
    return `${rupeeWords} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `${rupeeWords} Only`;
}

export function InvoicePrintModal({
  invoice,
  onClose,
}: {
  invoice: PrintableInvoice | null;
  onClose: () => void;
}) {
  const { company, brand, user } = useApp();
  const [format, setFormat] = useState<'A4' | 'THERMAL'>('A4');
  const [showSetup, setShowSetup] = useState(false);
  const [showPaymentRows, setShowPaymentRows] = useState(false);
  const [vehicleNo, setVehicleNo] = useState('');
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [profile, setProfile] = useState<InvoicePrintProfile>(DEFAULT_PRINT_PROFILE);

  const storageKey = `invoice_print_profile_${user?.id || 1}`;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        setProfile({ ...DEFAULT_PRINT_PROFILE, ...JSON.parse(saved) });
      }
    } catch {
      // Ignore invalid stored JSON
    }
  }, [storageKey]);

  useEffect(() => {
    setVehicleNo('');
    setEwayBillNo('');
    setShowSetup(false);
  }, [invoice?.invoiceNumber]);

  const updateProfile = (patch: Partial<InvoicePrintProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
      }
      return next;
    });
  };

  const hsnSummaryGroups = useMemo(() => {
    if (!invoice || !invoice.withTax) return [];
    const map = new Map<
      string,
      { hsn: string; gstRate: number; taxable: number; tax: number }
    >();
    for (const item of invoice.items) {
      const hsn = inferSpiceHsn(item.productName, item.productCategory, item.hsnCode);
      const itemTaxable = round2(item.lineTotal - item.taxAmount);
      const key = `${hsn}|${item.taxPercent}`;
      const prev = map.get(key) || { hsn, gstRate: item.taxPercent, taxable: 0, tax: 0 };
      prev.taxable = round2(prev.taxable + itemTaxable);
      prev.tax = round2(prev.tax + item.taxAmount);
      map.set(key, prev);
    }
    return Array.from(map.values());
  }, [invoice]);

  if (!invoice) return null;

  const isPurchase = invoice.kind === 'PURCHASE';
  const brandName = company?.companyName || brand.companyName;
  const companyAddr = invoice.companyAddress || company?.address || brand.address;
  const companyStateLabel = getStateLabelFromGstin(company?.gstin, companyAddr);
  const partyStateLabel = getStateLabelFromGstin(invoice.partyGstin, invoice.partyAddress);
  const placeOfSupply = isPurchase ? companyStateLabel : partyStateLabel;
  const supplyType = invoice.taxType === 'IGST' ? 'Inter-State' : 'Intra-State';

  const effectiveGstRate =
    invoice.subtotal > 0 ? round2((invoice.taxAmount / invoice.subtotal) * 100) : 0;
  const halfRate = round2(effectiveGstRate / 2);
  const cgstAmt = round2(invoice.taxAmount / 2);
  const sgstAmt = round2(invoice.taxAmount - cgstAmt);

  const proprietorLine = profile.proprietorName.trim()
    ? `${profile.proprietorName.trim()} (Proprietor)`
    : company?.tagline || brand.tagline;

  const forSignatoryLine = profile.proprietorName.trim()
    ? `${profile.proprietorName.trim()} (${brandName})`
    : brandName;

  const shipToAddress = invoice.partyShippingAddress || invoice.partyAddress;
  const spacerRowsCount = Math.max(0, 3 - invoice.items.length);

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
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 space-y-2.5 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">
                {isPurchase ? 'Purchase Voucher' : invoice.withTax ? 'Tax Invoice' : 'Bill of Supply'} —{' '}
                {invoice.invoiceNumber}
              </span>
              <StatusBadge status={invoice.status} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-white">
                <button
                  type="button"
                  onClick={() => setFormat('A4')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                    format === 'A4' ? 'bg-[#1B365D] text-white' : 'text-slate-600'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" /> A4 Sheet
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('THERMAL')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                    format === 'THERMAL' ? 'bg-[#1B365D] text-white' : 'text-slate-600'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" /> 80mm Thermal
                </button>
              </div>
              {format === 'A4' && (
                <button
                  type="button"
                  onClick={() => setShowSetup((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border ${
                    showSetup
                      ? 'bg-slate-200 border-slate-400 text-slate-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" /> Bank / Vehicle Details
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#1B365D] hover:bg-[#152B4A] text-white rounded-lg"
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

          {/* Optional Print Setup Drawer */}
          {showSetup && format === 'A4' && (
            <div className="p-3 rounded-lg bg-white border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                  Proprietor Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. CHIKU BINOY"
                  value={profile.proprietorName}
                  onChange={(e) => updateProfile({ proprietorName: e.target.value })}
                  className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                  Vehicle No. (This Bill)
                </label>
                <input
                  type="text"
                  placeholder="Leave blank for underline"
                  value={vehicleNo}
                  onChange={(e) => setVehicleNo(e.target.value)}
                  className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                  E-Way Bill No. (This Bill)
                </label>
                <input
                  type="text"
                  placeholder="Leave blank for underline"
                  value={ewayBillNo}
                  onChange={(e) => setEwayBillNo(e.target.value)}
                  className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                  Bank Account Name
                </label>
                <input
                  type="text"
                  placeholder={brandName}
                  value={profile.bankAccountName}
                  onChange={(e) => updateProfile({ bankAccountName: e.target.value })}
                  className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                  Bank Name
                </label>
                <input
                  type="text"
                  placeholder="Leave blank for underline"
                  value={profile.bankName}
                  onChange={(e) => updateProfile({ bankName: e.target.value })}
                  className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                    A/C No.
                  </label>
                  <input
                    type="text"
                    placeholder="Account No."
                    value={profile.bankAccountNo}
                    onChange={(e) => updateProfile({ bankAccountNo: e.target.value })}
                    className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                    IFSC
                  </label>
                  <input
                    type="text"
                    placeholder="IFSC Code"
                    value={profile.bankIfsc}
                    onChange={(e) => updateProfile({ bankIfsc: e.target.value })}
                    className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                  Jurisdiction Footer
                </label>
                <input
                  type="text"
                  value={profile.jurisdiction}
                  onChange={(e) => updateProfile({ jurisdiction: e.target.value })}
                  className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded"
                />
              </div>
              <label className="flex items-center gap-2 pt-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showPaymentRows}
                  onChange={(e) => setShowPaymentRows(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#1B365D]"
                />
                <span className="text-xs text-slate-700 font-medium">Show Paid / Balance rows</span>
              </label>
            </div>
          )}
        </div>

        {/* Printable Sheet */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-100/70 print-reset">
          {format === 'A4' ? (
            <div className="bg-white mx-auto max-w-[790px] shadow-sm print-reset text-slate-900 text-[11px] leading-snug">
              {/* Top Navy Banner */}
              <div className="bg-[#1B365D] text-white px-5 py-4 flex justify-between items-start gap-4">
                <div className="space-y-0.5 max-w-md">
                  <h1 className="text-2xl font-bold tracking-tight text-white">{brandName}</h1>
                  <div className="text-[11px] text-slate-200">{proprietorLine}</div>
                  <div className="text-[11px] text-slate-200 whitespace-pre-line">{companyAddr}</div>
                  {company?.gstin && (
                    <div className="text-[11px] font-bold text-white pt-0.5">
                      GSTIN: {company.gstin}
                    </div>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <div className="text-2xl font-bold tracking-wide text-white uppercase">
                    {isPurchase ? 'PURCHASE VOUCHER' : invoice.withTax ? 'TAX INVOICE' : 'BILL OF SUPPLY'}
                  </div>
                  {invoice.supplierBillNo && (
                    <div className="text-[11px] text-slate-200 mt-1">
                      Vendor Bill #: {invoice.supplierBillNo}
                    </div>
                  )}
                </div>
              </div>

              {/* 4-Column Metadata Strip */}
              <div className="mt-2.5 grid grid-cols-4 border border-slate-300 bg-[#EDF2F7] divide-x divide-slate-300">
                <div className="px-3 py-2">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    INVOICE NO.
                  </div>
                  <div className="text-[11px] font-semibold text-slate-900 mt-0.5">
                    {invoice.invoiceNumber || '____________'}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    INVOICE DATE
                  </div>
                  <div className="text-[11px] font-medium text-slate-900 mt-0.5 tabular-nums">
                    {formatDateSlash(invoice.invoiceDate)}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    PLACE OF SUPPLY
                  </div>
                  <div className="text-[11px] font-medium text-slate-900 mt-0.5">
                    {placeOfSupply}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    SUPPLY TYPE
                  </div>
                  <div className="text-[11px] font-medium text-slate-900 mt-0.5">{supplyType}</div>
                </div>
              </div>

              {/* 2-Column Bill To / Ship To */}
              <div className="mt-2.5 grid grid-cols-2 border border-slate-300 divide-x divide-slate-300">
                <div className="px-3.5 py-2.5 space-y-0.5">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    {isPurchase ? 'SUPPLIER (FROM)' : 'BILL TO'}
                  </div>
                  <div className="text-xs font-bold text-slate-900 uppercase">
                    {invoice.partyName}
                  </div>
                  {invoice.partyAddress && (
                    <div className="text-[11px] text-slate-700 whitespace-pre-line">
                      {invoice.partyAddress}
                    </div>
                  )}
                  {invoice.partyPhone && (
                    <div className="text-[11px] text-slate-700">Phone: {invoice.partyPhone}</div>
                  )}
                  {invoice.partyGstin && (
                    <div className="text-[11px] text-slate-900">
                      <span className="font-bold">GSTIN:</span> {invoice.partyGstin}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-900">
                    <span className="font-bold">State:</span> {partyStateLabel}
                  </div>
                </div>

                <div className="px-3.5 py-2.5 space-y-0.5">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    {isPurchase ? 'DELIVER / SHIP TO' : 'SHIP TO'}
                  </div>
                  <div className="text-xs font-bold text-slate-900 uppercase">
                    {isPurchase ? brandName : invoice.partyName}
                  </div>
                  {(isPurchase ? companyAddr : shipToAddress) && (
                    <div className="text-[11px] text-slate-700 whitespace-pre-line">
                      {isPurchase ? companyAddr : shipToAddress}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-900 pt-1">
                    <span className="font-bold">Vehicle No.:</span>{' '}
                    {vehicleNo.trim() || '__________________'}
                  </div>
                  <div className="text-[11px] text-slate-900">
                    <span className="font-bold">E-Way Bill No.:</span>{' '}
                    {ewayBillNo.trim() || '__________________'}
                  </div>
                </div>
              </div>

              {/* Items Table + Totals Box */}
              <div className="mt-2.5 border border-slate-300">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-[#1B365D] text-white">
                      <th className="py-2 px-2.5 text-left font-semibold w-9 border-r border-white/15">
                        #
                      </th>
                      <th className="py-2 px-2.5 text-left font-semibold border-r border-white/15">
                        Description
                      </th>
                      <th className="py-2 px-2.5 text-center font-semibold w-16 border-r border-white/15">
                        HSN
                      </th>
                      <th className="py-2 px-2.5 text-right font-semibold w-24 border-r border-white/15">
                        Qty
                      </th>
                      <th className="py-2 px-2.5 text-right font-semibold w-24 border-r border-white/15">
                        Rate (₹)
                      </th>
                      <th className="py-2 px-2.5 text-center font-semibold w-14 border-r border-white/15">
                        GST
                      </th>
                      <th className="py-2 px-2.5 text-right font-semibold w-32">
                        Taxable Value (₹)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {invoice.items.map((item, idx) => {
                      const hsn = inferSpiceHsn(
                        item.productName,
                        item.productCategory,
                        item.hsnCode
                      );
                      const taxableValue = round2(item.lineTotal - item.taxAmount);
                      return (
                        <tr key={item.id} className="divide-x divide-slate-300">
                          <td className="py-2.5 px-2.5 text-slate-700 text-center">{idx + 1}</td>
                          <td className="py-2.5 px-2.5 font-semibold text-slate-900">
                            {item.productName}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-slate-700 tabular-nums">
                            {hsn}
                          </td>
                          <td className="py-2.5 px-2.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                            {item.qtyKg.toFixed(2)} kg
                            {item.unit !== 'KG' ? ` (${item.enteredQty} ${item.unit})` : ''}
                          </td>
                          <td className="py-2.5 px-2.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                            {formatPlainINR(item.ratePerKg)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-slate-700 tabular-nums">
                            {invoice.withTax ? `${item.taxPercent}%` : '0%'}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-medium text-slate-900 tabular-nums whitespace-nowrap">
                            {formatPlainINR(taxableValue)}
                          </td>
                        </tr>
                      );
                    })}
                    {spacerRowsCount > 0 &&
                      Array.from({ length: spacerRowsCount }).map((_, i) => (
                        <tr key={`sp-${i}`} className="divide-x divide-slate-300 h-7">
                          <td />
                          <td />
                          <td />
                          <td />
                          <td />
                          <td />
                          <td />
                        </tr>
                      ))}
                  </tbody>
                </table>

                {/* Amount in Words + Tax Summary | Right Totals */}
                <div className="border-t border-slate-300 grid grid-cols-12">
                  <div className="col-span-7 px-3.5 py-3 border-r border-slate-300 space-y-2.5">
                    <div>
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                        AMOUNT IN WORDS
                      </div>
                      <div className="text-[11px] font-bold text-slate-900 mt-0.5 leading-snug">
                        {amountInWordsINR(invoice.totalAmount)}
                      </div>
                    </div>

                    {invoice.withTax && hsnSummaryGroups.length > 0 && (
                      <div>
                        <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                          TAX SUMMARY
                        </div>
                        <div className="text-[10.5px] text-slate-700 mt-0.5 space-y-0.5 tabular-nums">
                          {hsnSummaryGroups.map((grp) => (
                            <div key={`${grp.hsn}-${grp.gstRate}`}>
                              <div>
                                HSN {grp.hsn} · Taxable ₹{formatPlainINR(grp.taxable)}
                              </div>
                              <div>
                                {invoice.taxType === 'IGST' ? (
                                  <>
                                    IGST {grp.gstRate}% ₹{formatPlainINR(grp.tax)}
                                  </>
                                ) : (
                                  <>
                                    CGST {round2(grp.gstRate / 2)}% ₹
                                    {formatPlainINR(round2(grp.tax / 2))} · SGST{' '}
                                    {round2(grp.gstRate / 2)}% ₹
                                    {formatPlainINR(round2(grp.tax - round2(grp.tax / 2)))}
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                          <div className="font-medium text-slate-900">
                            Total tax ₹{formatPlainINR(invoice.taxAmount)}
                          </div>
                        </div>
                      </div>
                    )}

                    {invoice.notes && (
                      <div className="text-[10.5px] text-slate-600 pt-0.5">
                        <span className="font-semibold text-slate-800">Notes:</span> {invoice.notes}
                      </div>
                    )}
                  </div>

                  <div className="col-span-5 flex flex-col justify-between divide-y divide-slate-200 text-[11px]">
                    <div className="px-3.5 py-2 flex justify-between items-center">
                      <span className="text-slate-700">Taxable Value</span>
                      <span className="tabular-nums font-medium text-slate-900">
                        {formatPlainINR(invoice.subtotal)}
                      </span>
                    </div>

                    {invoice.withTax && invoice.taxType === 'CGST_SGST' && (
                      <>
                        <div className="px-3.5 py-2 flex justify-between items-center">
                          <span className="text-slate-700">CGST @ {halfRate}%</span>
                          <span className="tabular-nums text-slate-900">
                            {formatPlainINR(cgstAmt)}
                          </span>
                        </div>
                        <div className="px-3.5 py-2 flex justify-between items-center">
                          <span className="text-slate-700">SGST @ {halfRate}%</span>
                          <span className="tabular-nums text-slate-900">
                            {formatPlainINR(sgstAmt)}
                          </span>
                        </div>
                      </>
                    )}

                    {invoice.withTax && invoice.taxType === 'IGST' && (
                      <div className="px-3.5 py-2 flex justify-between items-center">
                        <span className="text-slate-700">IGST @ {effectiveGstRate}%</span>
                        <span className="tabular-nums text-slate-900">
                          {formatPlainINR(invoice.taxAmount)}
                        </span>
                      </div>
                    )}

                    <div className="bg-[#1B365D] text-white px-3.5 py-2.5 flex justify-between items-center font-bold text-xs">
                      <span>TOTAL (₹)</span>
                      <span className="tabular-nums">{formatPlainINR(invoice.totalAmount)}</span>
                    </div>

                    {showPaymentRows && (
                      <div className="px-3.5 py-2 bg-slate-50 flex justify-between items-center text-[10.5px] text-slate-700">
                        <span>Paid: ₹{formatPlainINR(invoice.paidAmount)}</span>
                        <span className="font-semibold text-rose-700">
                          Balance: ₹{formatPlainINR(invoice.balanceDue)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Bank Details & Terms & Conditions */}
              <div className="mt-2.5 grid grid-cols-2 border border-slate-300 bg-[#F8FAFC] divide-x divide-slate-300">
                <div className="px-3.5 py-2.5 space-y-1 text-[11px]">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    BANK DETAILS
                  </div>
                  <div className="text-slate-800">
                    Account Name: {profile.bankAccountName.trim() || brandName}
                  </div>
                  <div className="text-slate-800">
                    Bank: {profile.bankName.trim() || '___________________________'}
                  </div>
                  <div className="text-slate-800">
                    A/C No.: {profile.bankAccountNo.trim() || '_________________________'}
                  </div>
                  <div className="text-slate-800">
                    IFSC: {profile.bankIfsc.trim() || '___________________________'}
                  </div>
                </div>

                <div className="px-3.5 py-2.5 space-y-1 text-[11px]">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D]">
                    TERMS &amp; CONDITIONS
                  </div>
                  <div className="text-slate-700">1. Goods once sold will not be taken back.</div>
                  <div className="text-slate-700">2. Payment due as agreed between parties.</div>
                  <div className="text-slate-700">
                    3. Interest may be charged on delayed payments.
                  </div>
                </div>
              </div>

              {/* Signature Block */}
              <div className="mt-4 px-1">
                <div className="text-right text-[11px] text-slate-900">
                  For <span className="font-bold">{forSignatoryLine}</span>
                </div>
                <div className="flex justify-between items-end mt-12">
                  <div className="space-y-8">
                    <div className="text-[10px] text-slate-600">Receiver&apos;s Signature</div>
                    <div className="w-36 border-t border-slate-400" />
                  </div>
                  <div className="text-center">
                    <div className="w-40 border-t border-slate-800 pt-1 text-[11px] font-medium text-slate-900">
                      Authorised Signatory
                    </div>
                  </div>
                </div>
              </div>

              {/* Jurisdiction Footer */}
              <div className="mt-10 pt-2 text-center text-[10px] text-slate-500">
                This is a computer-generated invoice. Subject to {profile.jurisdiction || 'Idukki (Kerala)'}{' '}
                jurisdiction.
              </div>
            </div>
          ) : (
            /* 80mm Thermal Receipt Format */
            <div className="bg-white border border-slate-300 p-4 mx-auto w-[320px] font-mono text-[11px] text-slate-900 shadow-sm print-reset">
              <div className="text-center border-b border-dashed border-slate-400 pb-2">
                <div className="text-sm font-bold">{brandName.toUpperCase()}</div>
                <div>{company?.address || brand.address}</div>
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
                Thank you for trading with {brandName}!
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
