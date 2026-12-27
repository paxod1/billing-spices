import { prisma } from '../lib/prisma';
import { getCashSummaryAndLedger } from './cashService';
import { getMonthlyProfitVsWithdrawal } from './expenseDrawingService';
import { getCustomersWithSummary, getSuppliersWithSummary } from './partyService';
import { getProfitAndLoss } from './reportService';
import { round2 } from '../utils/accounting';

export type AssistantLanguage = 'en' | 'ml';
export type PreferredLanguage = 'auto' | 'en' | 'ml';

export interface AssistantHighlight {
  label: string;
  value: string;
  tone?: 'green' | 'amber' | 'rose' | 'blue' | 'slate';
}

export interface AssistantTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface AssistantReply {
  language: AssistantLanguage;
  intent: string;
  reply: string;
  speechText: string;
  highlights: AssistantHighlight[];
  table?: AssistantTable;
  secondaryTable?: AssistantTable;
  suggestions: string[];
}

interface DateRangeMatch {
  startDate?: Date;
  endDate?: Date;
  startStr?: string;
  endStr?: string;
  labelEn: string;
  labelMl: string;
}

const MONTH_TOKENS: Array<{ patterns: string[]; monthIndex: number; en: string; ml: string }> = [
  { patterns: ['january', 'jan', 'ജനുവരി'], monthIndex: 0, en: 'January', ml: 'ജനുവരി' },
  { patterns: ['february', 'feb', 'ഫെബ്രുവരി'], monthIndex: 1, en: 'February', ml: 'ഫെബ്രുവരി' },
  { patterns: ['march', 'mar', 'മാർച്ച്'], monthIndex: 2, en: 'March', ml: 'മാർച്ച്' },
  { patterns: ['april', 'apr', 'ഏപ്രിൽ'], monthIndex: 3, en: 'April', ml: 'ഏപ്രിൽ' },
  { patterns: ['may', 'മെയ്', 'മേയ്'], monthIndex: 4, en: 'May', ml: 'മെയ്' },
  { patterns: ['june', 'jun', 'ജൂൺ'], monthIndex: 5, en: 'June', ml: 'ജൂൺ' },
  { patterns: ['july', 'jul', 'ജൂലൈ'], monthIndex: 6, en: 'July', ml: 'ജൂലൈ' },
  { patterns: ['august', 'aug', 'ഓഗസ്റ്റ്'], monthIndex: 7, en: 'August', ml: 'ഓഗസ്റ്റ്' },
  { patterns: ['september', 'sep', 'sept', 'സെപ്റ്റംബർ'], monthIndex: 8, en: 'September', ml: 'സെപ്റ്റംബർ' },
  { patterns: ['october', 'oct', 'ഒക്ടോബർ'], monthIndex: 9, en: 'October', ml: 'ഒക്ടോബർ' },
  { patterns: ['november', 'nov', 'നവംബർ'], monthIndex: 10, en: 'November', ml: 'നവംബർ' },
  { patterns: ['december', 'dec', 'ഡിസംബർ'], monthIndex: 11, en: 'December', ml: 'ഡിസംബർ' },
];

function fmtINR(amount: number): string {
  const rounded = round2(amount);
  const abs = Math.abs(rounded);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${rounded < 0 ? '-' : ''}₹ ${formatted}`;
}

function fmtSpokenINR(amount: number, lang: AssistantLanguage): string {
  const rounded = Math.round(round2(amount));
  const numStr = Math.abs(rounded).toLocaleString('en-IN');
  const sign = rounded < 0 ? (lang === 'ml' ? 'മൈനസ് ' : 'minus ') : '';
  return lang === 'ml' ? `${sign}${numStr} രൂപ` : `${sign}${numStr} rupees`;
}

function fmtKg(qty: number): string {
  const val = Math.round(qty * 100) / 100;
  return `${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })} KG`;
}

function fmtDate(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function detectLanguage(query: string, preferred: PreferredLanguage = 'auto'): AssistantLanguage {
  if (preferred === 'ml') return 'ml';
  if (preferred === 'en') return 'en';

  if (/[\u0D00-\u0D7F]/.test(query)) return 'ml';

  const manglishRegex =
    /\b(ethra|entha|enthu|enthaa|ennu|aara|aare|kittan|kodukkan|laabham|labham|vilpana|maasam|maasathe|masam|innathe|innu|innale|kanakku|poyath|edutha|karanam|kaaranam|baaki|baki|paisa|chilav|chelav|undo|aanu|parayoo|parayu|kanikku|kaamikku|malayalam|koodi|varum|poyi|namaskaram|sugham)\b/i;
  if (manglishRegex.test(query)) return 'ml';

  return 'en';
}

function parseDatePeriod(query: string): DateRangeMatch {
  const q = query.toLowerCase();
  const now = new Date();

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (/\b(today|innathe|innu)\b/.test(q) || query.includes('ഇന്ന്') || query.includes('ഇന്നത്തെ')) {
    const s = startOfDay(now);
    const e = endOfDay(now);
    return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn: 'Today', labelMl: 'ഇന്ന്' };
  }

  if (/\b(yesterday|innale)\b/.test(q) || query.includes('ഇന്നലെ')) {
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const s = startOfDay(y);
    const e = endOfDay(y);
    return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn: 'Yesterday', labelMl: 'ഇന്നലെ' };
  }

  if (/\b(this week|ee aazhcha)\b/.test(q) || query.includes('ഈ ആഴ്ച')) {
    const day = now.getDay();
    const diff = day === 0 ? 6 : day - 1;
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff, 0, 0, 0, 0);
    const e = endOfDay(now);
    return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn: 'This Week', labelMl: 'ഈ ആഴ്ച' };
  }

  if (/\b(last month|kazhinja maasam|kazhinja masam)\b/.test(q) || query.includes('കഴിഞ്ഞ മാസ')) {
    const s = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    const labelEn = s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn, labelMl: 'കഴിഞ്ഞ മാസം' };
  }

  if (/\b(this month|current month|ee maasam|ee maasathe|ee masam)\b/.test(q) || query.includes('ഈ മാസ')) {
    const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const labelEn = s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn, labelMl: 'ഈ മാസം' };
  }

  if (/\b(this year|ee varsham)\b/.test(q) || query.includes('ഈ വർഷ')) {
    const s = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
    return {
      startDate: s,
      endDate: e,
      startStr: toIsoDate(s),
      endStr: toIsoDate(e),
      labelEn: `${now.getFullYear()}`,
      labelMl: `${now.getFullYear()} വർഷം`,
    };
  }

  // Exact YYYY-MM-DD
  const isoMatch = q.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    if (!Number.isNaN(d.getTime())) {
      const s = startOfDay(d);
      const e = endOfDay(d);
      const formatted = fmtDate(s);
      return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn: formatted, labelMl: formatted };
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = q.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b/);
  if (dmyMatch) {
    const d = new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    if (!Number.isNaN(d.getTime())) {
      const s = startOfDay(d);
      const e = endOfDay(d);
      const formatted = fmtDate(s);
      return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn: formatted, labelMl: formatted };
    }
  }

  // YYYY-MM
  const ymMatch = q.match(/\b(20\d{2})-(\d{2})\b/);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]) - 1;
    const s = new Date(y, m, 1, 0, 0, 0, 0);
    const e = new Date(y, m + 1, 0, 23, 59, 59, 999);
    const label = s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn: label, labelMl: label };
  }

  // Named month (+ optional 4-digit year)
  for (const mTok of MONTH_TOKENS) {
    const found = mTok.patterns.some((p) => {
      if (/[\u0D00-\u0D7F]/.test(p)) return query.includes(p);
      return new RegExp(`\\b${p}\\b`, 'i').test(q);
    });
    if (found) {
      const yearMatch = q.match(/\b(20\d{2})\b/);
      const y = yearMatch ? Number(yearMatch[1]) : now.getFullYear();
      const s = new Date(y, mTok.monthIndex, 1, 0, 0, 0, 0);
      const e = new Date(y, mTok.monthIndex + 1, 0, 23, 59, 59, 999);
      return {
        startDate: s,
        endDate: e,
        startStr: toIsoDate(s),
        endStr: toIsoDate(e),
        labelEn: `${mTok.en} ${y}`,
        labelMl: `${y} ${mTok.ml}`,
      };
    }
  }

  return { labelEn: 'All-Time', labelMl: 'മുഴുവൻ കാലയളവ്' };
}

function findMatchingEntity<T extends { name: string }>(query: string, entities: T[]): T | null {
  const q = query.toLowerCase();
  const sorted = [...entities].sort((a, b) => b.name.length - a.name.length);
  for (const ent of sorted) {
    const nameLower = ent.name.trim().toLowerCase();
    if (nameLower.length >= 2 && q.includes(nameLower)) {
      return ent;
    }
  }
  for (const ent of sorted) {
    const tokens = ent.name
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 4);
    if (tokens.some((tok) => new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q))) {
      return ent;
    }
  }
  return null;
}

function inDateRange(d: Date | string, range: DateRangeMatch): boolean {
  if (!range.startDate && !range.endDate) return true;
  const ts = new Date(d).getTime();
  if (range.startDate && ts < range.startDate.getTime()) return false;
  if (range.endDate && ts > range.endDate.getTime()) return false;
  return true;
}

function defaultSuggestions(lang: AssistantLanguage): string[] {
  if (lang === 'ml') {
    return [
      'പെൻഡിംഗ് പേയ്‌മെന്റുകൾ എത്രയുണ്ട്?',
      'പാർട്ണർ വിത്ഡ്രോവലും കാരണവും കാണിക്കൂ',
      'ഈ മാസത്തെ ലാഭം എത്രയാണ്?',
      'സെയിൽസ്, അളവ്, കസ്റ്റമർ വിവരങ്ങൾ',
    ];
  }
  return [
    'Show pending customer & supplier payments',
    'Show partner drawings with reasons',
    'What is our profit this month?',
    'Show recent sales with date, qty & customer',
  ];
}

export async function processAiChatQuery(
  userId: number,
  rawQuery: string,
  preferredLanguage: PreferredLanguage = 'auto'
): Promise<AssistantReply> {
  const query = rawQuery.trim();
  const lang = detectLanguage(query, preferredLanguage);
  const q = query.toLowerCase();
  const period = parseDatePeriod(query);

  // Load lightweight master names for entity matching
  const [customers, suppliers, partners, products] = await Promise.all([
    getCustomersWithSummary(userId),
    getSuppliersWithSummary(userId),
    prisma.partner.findMany({ where: { userId }, orderBy: { name: 'asc' } }),
    prisma.product.findMany({ where: { userId }, orderBy: { name: 'asc' } }),
  ]);

  const matchedCustomer = findMatchingEntity(query, customers);
  const matchedSupplier = findMatchingEntity(query, suppliers);
  const matchedPartner = findMatchingEntity(query, partners);
  const matchedProduct = findMatchingEntity(query, products);

  const wantsDrawings =
    /\b(drawing|drawings|withdraw|withdrawal|withdrawals|partner|partners|reason|reasons|purpose|taken|karanam|kaaranam|edutha)\b/.test(q) ||
    query.includes('ഡ്രോയി') ||
    query.includes('പിൻവലി') ||
    query.includes('പാർട്ണർ') ||
    query.includes('കാരണം') ||
    Boolean(matchedPartner);

  const wantsPending =
    /\b(pending|due|dues|receivable|receivables|payable|payables|unpaid|partial|owe|collect|credit|kittan|kodukkan|baaki|baki)\b/.test(q) ||
    query.includes('പെൻഡി') ||
    query.includes('പെന്റി') ||
    query.includes('ബാക്കി') ||
    query.includes('കുടിശ്ശിക') ||
    query.includes('കിട്ടാനുള്ള') ||
    query.includes('കൊടുക്കാനുള്ള') ||
    query.includes('അടയ്ക്കാൻ');

  const wantsProfit =
    /\b(profit|margin|loss|surplus|retained|earning|income|pnl|laabham|labham)\b/.test(q) ||
    query.includes('ലാഭ') ||
    query.includes('പ്രോഫിറ്റ്') ||
    query.includes('നഷ്ട') ||
    query.includes('മിച്ചം');

  const wantsSales =
    /\b(sale|sales|sold|sell|invoice|invoices|billing|qty|quantity|quintal|gram|bag|kg|vilpana|sels)\b/.test(q) ||
    query.includes('സെയിൽ') ||
    query.includes('വിൽപ്പന') ||
    query.includes('വിറ്റ') ||
    query.includes('അളവ്') ||
    query.includes('കിലോ') ||
    query.includes('ബിൽ') ||
    (Boolean(matchedCustomer) && !wantsPending) ||
    Boolean(matchedProduct);

  const wantsCashOrStock =
    /\b(cash|bank|upi|capital|stock|inventory|summary|overview|report|status|balance|hello|hi|help|namaskaram)\b/.test(q) ||
    query.includes('ക്യാഷ്') ||
    query.includes('സ്റ്റോക്ക്') ||
    query.includes('മൂലധനം') ||
    query.includes('വിവര') ||
    query.includes('നമസ്കാരം') ||
    query.includes('സഹായം');

  const replySections: string[] = [];
  const speechSections: string[] = [];
  const highlights: AssistantHighlight[] = [];
  let primaryTable: AssistantTable | undefined;
  let secondaryTable: AssistantTable | undefined;
  const matchedIntents: string[] = [];

  // 1. PENDING PAYMENTS (Customer Receivables & Supplier Payables)
  if (wantsPending) {
    matchedIntents.push('PENDING_PAYMENTS');
    const [pendingSalesInvs, pendingPurchaseInvs] = await Promise.all([
      prisma.salesInvoice.findMany({
        where: {
          userId,
          balanceDue: { gt: 0.005 },
          ...(matchedCustomer ? { customerId: matchedCustomer.id } : {}),
        },
        include: { customer: true },
        orderBy: [{ invoiceDate: 'asc' }, { id: 'asc' }],
      }),
      prisma.purchaseInvoice.findMany({
        where: {
          userId,
          balanceDue: { gt: 0.005 },
          ...(matchedSupplier ? { supplierId: matchedSupplier.id } : {}),
        },
        include: { supplier: true },
        orderBy: [{ invoiceDate: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const onlySupplier =
      Boolean(matchedSupplier) ||
      (/\b(supplier|suppliers|vendor|purchase|payable|payables|kodukkan)\b/.test(q) ||
        query.includes('സപ്ലയർ') ||
        query.includes('കൊടുക്കാനുള്ള')) &&
        !/\b(customer|customers|sale|sales|receivable|receivables|kittan)\b/.test(q) &&
        !query.includes('കസ്റ്റമർ') &&
        !query.includes('കിട്ടാനുള്ള');

    const onlyCustomer =
      Boolean(matchedCustomer) ||
      (/\b(customer|customers|sale|sales|receivable|receivables|kittan)\b/.test(q) ||
        query.includes('കസ്റ്റമർ') ||
        query.includes('കിട്ടാനുള്ള')) &&
        !/\b(supplier|suppliers|vendor|purchase|payable|payables|kodukkan)\b/.test(q) &&
        !query.includes('സപ്ലയർ') &&
        !query.includes('കൊടുക്കാനുള്ള');

    const activeCustomers = (matchedCustomer ? [matchedCustomer] : customers).filter(
      (c) => c.balanceDue > 0.005
    );
    const activeSuppliers = (matchedSupplier ? [matchedSupplier] : suppliers).filter(
      (s) => s.balanceDue > 0.005
    );

    const totalReceivable = round2(activeCustomers.reduce((s, c) => s + c.balanceDue, 0));
    const totalPayable = round2(activeSuppliers.reduce((s, sup) => s + sup.balanceDue, 0));
    const totalCustAdvance = round2(customers.reduce((s, c) => s + (c.advanceBalance || 0), 0));

    if (!onlySupplier) {
      highlights.push({
        label: lang === 'ml' ? 'കിട്ടാനുള്ള തുക (Receivable)' : 'Customer Pending Due',
        value: fmtINR(totalReceivable),
        tone: totalReceivable > 0 ? 'amber' : 'green',
      });
    }
    if (!onlyCustomer) {
      highlights.push({
        label: lang === 'ml' ? 'കൊടുക്കാനുള്ള തുക (Payable)' : 'Supplier Pending Due',
        value: fmtINR(totalPayable),
        tone: totalPayable > 0 ? 'rose' : 'green',
      });
    }

    if (matchedCustomer) {
      const textEn = `Pending payment for customer ${matchedCustomer.name}: Total Due is ${fmtINR(
        matchedCustomer.balanceDue
      )} (Opening Due: ${fmtINR(matchedCustomer.openingBalanceDue)}, Pending Invoices: ${
        pendingSalesInvs.length
      }, Advance Credit: ${fmtINR(matchedCustomer.advanceBalance)}).`;
      const textMl = `കസ്റ്റമർ ${matchedCustomer.name}-ൽ നിന്ന് കിട്ടാനുള്ള ബാക്കി തുക ${fmtINR(
        matchedCustomer.balanceDue
      )} ആണ് (ഓപ്പണിംഗ് ബാലൻസ്: ${fmtINR(matchedCustomer.openingBalanceDue)}, പെൻഡിംഗ് ബില്ലുകൾ: ${
        pendingSalesInvs.length
      }, അഡ്വാൻസ്: ${fmtINR(matchedCustomer.advanceBalance)}).`;
      replySections.push(lang === 'ml' ? textMl : textEn);
      speechSections.push(
        lang === 'ml'
          ? `${matchedCustomer.name} എന്ന കസ്റ്റമറിൽ നിന്ന് കിട്ടാനുള്ള തുക ${fmtSpokenINR(matchedCustomer.balanceDue, 'ml')} ആണ്.`
          : `${matchedCustomer.name} has a pending balance of ${fmtSpokenINR(matchedCustomer.balanceDue, 'en')}.`
      );
    } else if (matchedSupplier) {
      const textEn = `Pending payable to supplier ${matchedSupplier.name}: Total Due is ${fmtINR(
        matchedSupplier.balanceDue
      )} (Opening Due: ${fmtINR(matchedSupplier.openingBalanceDue)}, Pending Bills: ${
        pendingPurchaseInvs.length
      }, Advance Credit: ${fmtINR(matchedSupplier.advanceBalance)}).`;
      const textMl = `സപ്ലയർ ${matchedSupplier.name}-ന് കൊടുക്കാനുള്ള ബാക്കി തുക ${fmtINR(
        matchedSupplier.balanceDue
      )} ആണ് (ഓപ്പണിംഗ് ബാലൻസ്: ${fmtINR(matchedSupplier.openingBalanceDue)}, പെൻഡിംഗ് ബില്ലുകൾ: ${
        pendingPurchaseInvs.length
      }, അഡ്വാൻസ്: ${fmtINR(matchedSupplier.advanceBalance)}).`;
      replySections.push(lang === 'ml' ? textMl : textEn);
      speechSections.push(
        lang === 'ml'
          ? `${matchedSupplier.name} എന്ന സപ്ലയർക്ക് കൊടുക്കാനുള്ള തുക ${fmtSpokenINR(matchedSupplier.balanceDue, 'ml')} ആണ്.`
          : `Pending payable to ${matchedSupplier.name} is ${fmtSpokenINR(matchedSupplier.balanceDue, 'en')}.`
      );
    } else {
      const partsEn: string[] = [];
      const partsMl: string[] = [];
      const spEn: string[] = [];
      const spMl: string[] = [];

      if (!onlySupplier) {
        partsEn.push(
          `Customer Receivables Pending: ${fmtINR(totalReceivable)} across ${activeCustomers.length} customer(s)${
            totalCustAdvance > 0 ? ` (Customer Advance Credits: ${fmtINR(totalCustAdvance)})` : ''
          }.`
        );
        partsMl.push(
          `കസ്റ്റമർമാരിൽ നിന്ന് കിട്ടാനുള്ളത്: ${activeCustomers.length} കസ്റ്റമർമാരിൽ നിന്നായി ആകെ ${fmtINR(totalReceivable)} ബാക്കിയുണ്ട്.`
        );
        spEn.push(
          `Customer pending receivables are ${fmtSpokenINR(totalReceivable, 'en')} across ${activeCustomers.length} customers.`
        );
        spMl.push(
          `${activeCustomers.length} കസ്റ്റമർമാരിൽ നിന്നായി കിട്ടാനുള്ള പെൻഡിംഗ് തുക ${fmtSpokenINR(totalReceivable, 'ml')} ആണ്.`
        );
      }
      if (!onlyCustomer) {
        partsEn.push(
          `Supplier Payables Pending: ${fmtINR(totalPayable)} across ${activeSuppliers.length} supplier(s).`
        );
        partsMl.push(
          `സപ്ലയർമാർക്ക് കൊടുക്കാനുള്ളത്: ${activeSuppliers.length} സപ്ലയർമാർക്കായി ആകെ ${fmtINR(totalPayable)} കൊടുക്കാനുണ്ട്.`
        );
        spEn.push(
          `Supplier pending payables are ${fmtSpokenINR(totalPayable, 'en')} across ${activeSuppliers.length} suppliers.`
        );
        spMl.push(
          `${activeSuppliers.length} സപ്ലയർമാർക്കായി കൊടുക്കാനുള്ള തുക ${fmtSpokenINR(totalPayable, 'ml')} ആണ്.`
        );
      }
      replySections.push((lang === 'ml' ? partsMl : partsEn).join('\n'));
      speechSections.push((lang === 'ml' ? spMl : spEn).join(' '));
    }

    const pendingTableRows: string[][] = [];
    if (!onlySupplier) {
      for (const c of activeCustomers) {
        pendingTableRows.push([
          lang === 'ml' ? 'കസ്റ്റമർ (കിട്ടാനുള്ളത്)' : 'Customer (Receivable)',
          c.name,
          fmtINR(c.openingBalanceDue),
          fmtINR(round2(c.balanceDue - c.openingBalanceDue)),
          fmtINR(c.balanceDue),
        ]);
      }
    }
    if (!onlyCustomer) {
      for (const s of activeSuppliers) {
        pendingTableRows.push([
          lang === 'ml' ? 'സപ്ലയർ (കൊടുക്കാനുള്ളത്)' : 'Supplier (Payable)',
          s.name,
          fmtINR(s.openingBalanceDue),
          fmtINR(round2(s.balanceDue - s.openingBalanceDue)),
          fmtINR(s.balanceDue),
        ]);
      }
    }
    if (pendingTableRows.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? 'പെൻഡിംഗ് പേയ്‌മെന്റുകൾ' : 'Pending Payments Breakdown',
        columns:
          lang === 'ml'
            ? ['വിഭാഗം', 'പാർട്ടി', 'ഓപ്പണിംഗ് ബാക്കി', 'ബിൽ ബാക്കി', 'ആകെ ബാക്കി']
            : ['Type', 'Party Name', 'Opening Due', 'Invoices Due', 'Total Pending'],
        rows: pendingTableRows.slice(0, 15),
      };
    }
  }

  // 2. OWNER DRAWINGS & PARTNERS WITH REASONS
  if (wantsDrawings) {
    matchedIntents.push('DRAWINGS_PARTNERS');
    const allDrawings = await prisma.ownerDrawing.findMany({
      where: {
        userId,
        amount: { gt: 0.005 },
        ...(matchedPartner ? { partnerId: matchedPartner.id } : {}),
      },
      include: { partner: true, account: true },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });

    const filteredDrawings = allDrawings.filter((d) => inDateRange(d.date, period));
    const totalWithdrawn = round2(filteredDrawings.reduce((s, d) => s + d.amount, 0));

    // Group by partner & reasons
    const partnerAgg = new Map<string, { total: number; count: number; reasons: Map<string, number> }>();
    for (const d of filteredDrawings) {
      const pName = d.partner?.name || d.takenFor?.trim() || 'Self / Owner';
      const entry = partnerAgg.get(pName) || { total: 0, count: 0, reasons: new Map<string, number>() };
      entry.total = round2(entry.total + d.amount);
      entry.count += 1;
      const rName = d.reason.trim();
      entry.reasons.set(rName, round2((entry.reasons.get(rName) || 0) + d.amount));
      partnerAgg.set(pName, entry);
    }

    highlights.push({
      label: lang === 'ml' ? 'ആകെ പിൻവലിക്കൽ (Drawings)' : 'Total Drawings',
      value: fmtINR(totalWithdrawn),
      tone: 'blue',
    });
    highlights.push({
      label: lang === 'ml' ? 'പാർട്ണർമാർ' : 'Partners Withdrawn',
      value: String(partnerAgg.size),
      tone: 'slate',
    });

    if (filteredDrawings.length === 0) {
      const noDrwEn = matchedPartner
        ? `No active withdrawals found for partner ${matchedPartner.name} (${period.labelEn}).`
        : `No owner/partner drawings found for ${period.labelEn}.`;
      const noDrwMl = matchedPartner
        ? `${matchedPartner.name} എന്ന പാർട്ണറുടെ പേരിൽ വിത്ഡ്രോവലുകൾ ഒന്നും കണ്ടെത്തിയില്ല (${period.labelMl}).`
        : `${period.labelMl} കാലയളവിൽ ഡ്രോയിംഗ്സ് / പിൻവലിക്കലുകൾ ഒന്നും രേഖപ്പെടുത്തിയിട്ടില്ല.`;
      replySections.push(lang === 'ml' ? noDrwMl : noDrwEn);
      speechSections.push(lang === 'ml' ? noDrwMl : noDrwEn);
    } else {
      const partnerLinesEn = Array.from(partnerAgg.entries()).map(([pName, info]) => {
        const rStr = Array.from(info.reasons.entries())
          .map(([r, amt]) => `${r}: ${fmtINR(amt)}`)
          .join(', ');
        return `• ${pName}: ${fmtINR(info.total)} (${info.count} entry/entries — ${rStr})`;
      });
      const partnerLinesMl = Array.from(partnerAgg.entries()).map(([pName, info]) => {
        const rStr = Array.from(info.reasons.entries())
          .map(([r, amt]) => `${r}: ${fmtINR(amt)}`)
          .join(', ');
        return `• ${pName}: ${fmtINR(info.total)} (${info.count} തവണ — കാരണം: ${rStr})`;
      });

      const headerEn = matchedPartner
        ? `Withdrawals for ${matchedPartner.name} (${period.labelEn}): ${fmtINR(totalWithdrawn)} across ${filteredDrawings.length} entry/entries.`
        : `Partner Drawings (${period.labelEn}): Total ${fmtINR(totalWithdrawn)} across ${filteredDrawings.length} withdrawal(s).`;
      const headerMl = matchedPartner
        ? `${matchedPartner.name}-ന്റെ പിൻവലിക്കലുകൾ (${period.labelMl}): ആകെ ${fmtINR(totalWithdrawn)} (${filteredDrawings.length} തവണ).`
        : `പാർട്ണർ / ഉടമ വിത്ഡ്രോവലുകൾ (${period.labelMl}): ആകെ ${fmtINR(totalWithdrawn)} (${filteredDrawings.length} തവണ).`;

      replySections.push(
        `${lang === 'ml' ? headerMl : headerEn}\n${(lang === 'ml' ? partnerLinesMl : partnerLinesEn).join('\n')}`
      );

      const topPartnerEntries = Array.from(partnerAgg.entries())
        .slice(0, 3)
        .map(([pName, info]) => {
          const topReason = Array.from(info.reasons.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
          return lang === 'ml'
            ? `${pName} ${fmtSpokenINR(info.total, 'ml')} (${topReason})`
            : `${pName} ${fmtSpokenINR(info.total, 'en')} for ${topReason}`;
        })
        .join(lang === 'ml' ? ', ' : ', ');

      speechSections.push(
        lang === 'ml'
          ? `${period.labelMl} കാലയളവിലെ ആകെ പിൻവലിക്കൽ ${fmtSpokenINR(totalWithdrawn, 'ml')} ആണ്. ${topPartnerEntries}.`
          : `Total partner drawings for ${period.labelEn} are ${fmtSpokenINR(totalWithdrawn, 'en')}. ${topPartnerEntries}.`
      );

      const tbl: AssistantTable = {
        title: lang === 'ml' ? 'വിത്ഡ്രോവലുകളും കാരണങ്ങളും' : 'Drawings by Partner & Reason',
        columns:
          lang === 'ml'
            ? ['തീയതി', 'വൗച്ചർ', 'പാർട്ണർ / വ്യക്തി', 'കാരണം', 'തുക']
            : ['Date', 'Voucher #', 'Partner / Person', 'Reason / Purpose', 'Amount'],
        rows: filteredDrawings.slice(0, 15).map((d) => [
          fmtDate(d.date),
          d.drawingNumber,
          d.partner?.name || d.takenFor || 'Owner',
          d.reason,
          fmtINR(d.amount),
        ]),
      };
      if (!primaryTable) primaryTable = tbl;
      else secondaryTable = tbl;
    }
  }

  // 3. PROFIT SUMMARY
  if (wantsProfit) {
    matchedIntents.push('PROFIT');
    const [pnl, analytics] = await Promise.all([
      getProfitAndLoss(userId, period.startStr, period.endStr),
      getMonthlyProfitVsWithdrawal(userId),
    ]);

    highlights.push({
      label: lang === 'ml' ? 'മൊത്തം ലാഭം (Net Profit)' : `Net Profit (${period.labelEn})`,
      value: fmtINR(pnl.netProfit),
      tone: pnl.netProfit >= 0 ? 'green' : 'rose',
    });
    highlights.push({
      label: lang === 'ml' ? 'ആകെ വിൽപ്പന (Sales)' : 'Gross Sales',
      value: fmtINR(pnl.grossSales),
      tone: 'blue',
    });
    highlights.push({
      label: lang === 'ml' ? 'ചെലവുകൾ (Expenses)' : 'Operating Exp.',
      value: fmtINR(pnl.operatingExpenses),
      tone: 'amber',
    });

    const profEn = `Profit Summary (${period.labelEn}):\n• Gross Sales: ${fmtINR(pnl.grossSales)} | COGS: ${fmtINR(
      pnl.cogs
    )}\n• Gross Profit: ${fmtINR(pnl.grossProfit)} (${pnl.grossMarginPercent}%)\n• Operating Expenses: ${fmtINR(
      pnl.operatingExpenses
    )}\n• Net Business Profit: ${fmtINR(pnl.netProfit)} (${pnl.netMarginPercent}%)\n• Owner Drawings: ${fmtINR(
      pnl.ownerDrawingsMemo
    )} | Retained Surplus: ${fmtINR(pnl.retainedSurplusAfterDrawings)}`;

    const profMl = `ലാഭനഷ്ട വിവരങ്ങൾ (${period.labelMl}):\n• ആകെ വിൽപ്പന (Sales): ${fmtINR(
      pnl.grossSales
    )} | COGS: ${fmtINR(pnl.cogs)}\n• ഗ്രോസ് പ്രോഫിറ്റ്: ${fmtINR(pnl.grossProfit)} (${
      pnl.grossMarginPercent
    }%)\n• ബിസിനസ്സ് ചെലവുകൾ: ${fmtINR(pnl.operatingExpenses)}\n• അറ്റാദായം (Net Profit): ${fmtINR(
      pnl.netProfit
    )} (${pnl.netMarginPercent}%)\n• ഉടമ വിത്ഡ്രോവൽ: ${fmtINR(
      pnl.ownerDrawingsMemo
    )} | ബാക്കി മിച്ചം (Retained): ${fmtINR(pnl.retainedSurplusAfterDrawings)}`;

    replySections.push(lang === 'ml' ? profMl : profEn);
    speechSections.push(
      lang === 'ml'
        ? `${period.labelMl} കാലയളവിലെ ആകെ വിൽപ്പന ${fmtSpokenINR(pnl.grossSales, 'ml')} ഉം, ചെലവുകൾ കഴിഞ്ഞ് അറ്റാദായം ${fmtSpokenINR(pnl.netProfit, 'ml')} ഉം ആണ്.`
        : `For ${period.labelEn}, gross sales are ${fmtSpokenINR(pnl.grossSales, 'en')}, and net business profit after expenses is ${fmtSpokenINR(pnl.netProfit, 'en')}.`
    );

    if (analytics.monthly.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? 'മാസം തോറുമുള്ള ലാഭവും വിത്ഡ്രോവലും' : 'Monthly Profit vs. Withdrawals',
        columns:
          lang === 'ml'
            ? ['മാസം', 'വിൽപ്പന', 'ചെലവ്', 'അറ്റാദായം', 'വിത്ഡ്രോവൽ']
            : ['Month', 'Sales', 'Expenses', 'Net Profit', 'Drawings'],
        rows: [...analytics.monthly]
          .reverse()
          .slice(0, 12)
          .map((m) => [
            m.monthLabel,
            fmtINR(m.totalSales),
            fmtINR(m.operatingExpenses),
            fmtINR(m.netProfit),
            fmtINR(m.ownerWithdrawals),
          ]),
      };
    }
  }

  // 4. SALES WITH DATE, QUANTITY & CUSTOMER DATA
  if (wantsSales) {
    matchedIntents.push('SALES_DETAILS');
    const salesList = await prisma.salesInvoice.findMany({
      where: {
        userId,
        ...(matchedCustomer ? { customerId: matchedCustomer.id } : {}),
        ...(period.startDate || period.endDate
          ? {
              invoiceDate: {
                ...(period.startDate ? { gte: period.startDate } : {}),
                ...(period.endDate ? { lte: period.endDate } : {}),
              },
            }
          : {}),
      },
      include: {
        customer: true,
        items: { include: { product: true } },
      },
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    });

    const filteredSales = matchedProduct
      ? salesList.filter((inv) => inv.items.some((it) => it.productId === matchedProduct.id))
      : salesList;

    let totalSalesAmt = 0;
    let totalQtyKg = 0;
    let totalEstProfit = 0;
    let totalPaid = 0;
    let totalDue = 0;

    for (const inv of filteredSales) {
      totalSalesAmt = round2(totalSalesAmt + inv.totalAmount);
      totalPaid = round2(totalPaid + inv.paidAmount);
      totalDue = round2(totalDue + inv.balanceDue);
      totalEstProfit = round2(totalEstProfit + (inv.subtotal - inv.totalCogs));
      for (const it of inv.items) {
        if (!matchedProduct || it.productId === matchedProduct.id) {
          totalQtyKg += it.qtyKg;
        }
      }
    }

    highlights.push({
      label: lang === 'ml' ? 'വിൽപ്പന തുക (Sales)' : 'Sales Amount',
      value: fmtINR(totalSalesAmt),
      tone: 'green',
    });
    highlights.push({
      label: lang === 'ml' ? 'വിറ്റ അളവ് (Qty)' : 'Quantity Sold',
      value: fmtKg(totalQtyKg),
      tone: 'blue',
    });
    if (totalDue > 0) {
      highlights.push({
        label: lang === 'ml' ? 'ബാക്കി കിട്ടാനുള്ളത്' : 'Pending From Sales',
        value: fmtINR(totalDue),
        tone: 'amber',
      });
    }

    const scopeLabelEn = [
      matchedCustomer ? `Customer: ${matchedCustomer.name}` : '',
      matchedProduct ? `Spice: ${matchedProduct.name}` : '',
      period.labelEn,
    ]
      .filter(Boolean)
      .join(' • ');
    const scopeLabelMl = [
      matchedCustomer ? `കസ്റ്റമർ: ${matchedCustomer.name}` : '',
      matchedProduct ? `ഉൽപ്പന്നം: ${matchedProduct.name}` : '',
      period.labelMl,
    ]
      .filter(Boolean)
      .join(' • ');

    if (filteredSales.length === 0) {
      const noneEn = `No sales invoices found (${scopeLabelEn}).`;
      const noneMl = `${scopeLabelMl} പ്രകാരം സെയിൽസ് ഇൻവോയ്‌സുകൾ ഒന്നും കണ്ടെത്തിയില്ല.`;
      replySections.push(lang === 'ml' ? noneMl : noneEn);
      speechSections.push(lang === 'ml' ? noneMl : noneEn);
    } else {
      const sEn = `Sales Report (${scopeLabelEn}): ${filteredSales.length} invoice(s), Total Sold Qty: ${fmtKg(
        totalQtyKg
      )}, Total Amount: ${fmtINR(totalSalesAmt)} (Received: ${fmtINR(totalPaid)}, Due: ${fmtINR(
        totalDue
      )}, Gross Margin: ${fmtINR(totalEstProfit)}).`;
      const sMl = `സെയിൽസ് വിവരങ്ങൾ (${scopeLabelMl}): ${filteredSales.length} ബില്ലുകളിലായി ആകെ ${fmtKg(
        totalQtyKg
      )} വിൽപ്പന നടന്നു. ആകെ തുക: ${fmtINR(totalSalesAmt)} (ലഭിച്ചത്: ${fmtINR(totalPaid)}, ബാക്കി: ${fmtINR(
        totalDue
      )}, ലാഭം: ${fmtINR(totalEstProfit)}).`;

      replySections.push(lang === 'ml' ? sMl : sEn);
      speechSections.push(
        lang === 'ml'
          ? `${scopeLabelMl} പ്രകാരം ${filteredSales.length} ബില്ലുകളിലായി ${Math.round(totalQtyKg * 100) / 100} കിലോ വിൽപ്പനയും, ആകെ ${fmtSpokenINR(totalSalesAmt, 'ml')} വിറ്റുവരവും ഉണ്ടായി.`
          : `Sales for ${scopeLabelEn} include ${filteredSales.length} invoices totaling ${Math.round(totalQtyKg * 100) / 100} KG and ${fmtSpokenINR(totalSalesAmt, 'en')}.`
      );

      const tbl: AssistantTable = {
        title: lang === 'ml' ? 'സെയിൽസ്, തീയതി, അളവ് & കസ്റ്റമർ' : 'Sales Invoices (Date, Qty & Customer)',
        columns:
          lang === 'ml'
            ? ['തീയതി', 'ബിൽ #', 'കസ്റ്റമർ', 'ഉൽപ്പന്നവും അളവും', 'ആകെ തുക', 'നില']
            : ['Date', 'Invoice #', 'Customer', 'Spices & Qty', 'Total', 'Status'],
        rows: filteredSales.slice(0, 15).map((inv) => {
          const itemStr = inv.items
            .filter((it) => !matchedProduct || it.productId === matchedProduct.id)
            .map((it) => `${it.product.name} (${it.enteredQty} ${it.unit})`)
            .join(', ');
          return [
            fmtDate(inv.invoiceDate),
            inv.invoiceNumber,
            `${inv.customer.name}${inv.customer.phone ? ` (${inv.customer.phone})` : ''}`,
            itemStr || '—',
            fmtINR(inv.totalAmount),
            inv.balanceDue > 0.005 ? `${inv.status} (${fmtINR(inv.balanceDue)} due)` : inv.status,
          ];
        }),
      };
      if (!primaryTable) primaryTable = tbl;
      else if (!secondaryTable) secondaryTable = tbl;
    }
  }

  // 5. DEFAULT / CASH & STOCK / BUSINESS OVERVIEW
  if (matchedIntents.length === 0 || wantsCashOrStock) {
    if (matchedIntents.length === 0) matchedIntents.push('OVERVIEW');
    const [cash, pnl] = await Promise.all([
      getCashSummaryAndLedger(userId),
      getProfitAndLoss(userId),
    ]);

    if (matchedIntents.length === 1) {
      highlights.push({
        label: lang === 'ml' ? 'ക്യാഷ് & ബാങ്ക്' : 'Liquid Cash & Bank',
        value: fmtINR(cash.totalLiquidCash),
        tone: 'green',
      });
      highlights.push({
        label: lang === 'ml' ? 'മൊത്തം മൂലധനം (Capital)' : 'Total Capital',
        value: fmtINR(cash.totalCapitalAmount),
        tone: 'blue',
      });
      highlights.push({
        label: lang === 'ml' ? 'സ്റ്റോക്ക് മൂല്യം' : 'Stock Value',
        value: fmtINR(cash.stockValue),
        tone: 'slate',
      });
      highlights.push({
        label: lang === 'ml' ? 'മൊത്തം ലാഭം' : 'Net Profit',
        value: fmtINR(pnl.netProfit),
        tone: pnl.netProfit >= 0 ? 'green' : 'rose',
      });

      const ovEn = `Business Overview:\n• Cash in Hand: ${fmtINR(cash.cashInHand)} | Bank/UPI: ${fmtINR(
        cash.bankBalance
      )}\n• Stock Value: ${fmtINR(cash.stockValue)} | Total Capital: ${fmtINR(
        cash.totalCapitalAmount
      )}\n• Customer Receivables Due: ${fmtINR(cash.salesDue)} | Supplier Payables Due: ${fmtINR(
        cash.purchaseDue
      )}\n• All-Time Net Profit: ${fmtINR(pnl.netProfit)} | Owner Drawings: ${fmtINR(
        pnl.ownerDrawingsMemo
      )}`;

      const ovMl = `ബിസിനസ്സ് സംഗ്രഹം:\n• ക്യാഷ് ഇൻ ഹാൻഡ്: ${fmtINR(cash.cashInHand)} | ബാങ്ക്/UPI: ${fmtINR(
        cash.bankBalance
      )}\n• സ്റ്റോക്ക് മൂല്യം: ${fmtINR(cash.stockValue)} | ആകെ മൂലധനം (Total Capital): ${fmtINR(
        cash.totalCapitalAmount
      )}\n• കസ്റ്റമർ ബാക്കി കിട്ടാനുള്ളത്: ${fmtINR(cash.salesDue)} | സപ്ലയർക്ക് കൊടുക്കാനുള്ളത്: ${fmtINR(
        cash.purchaseDue
      )}\n• ആകെ അറ്റാദായം: ${fmtINR(pnl.netProfit)} | ഉടമ വിത്ഡ്രോവൽ: ${fmtINR(
        pnl.ownerDrawingsMemo
      )}`;

      replySections.push(lang === 'ml' ? ovMl : ovEn);
      speechSections.push(
        lang === 'ml'
          ? `നിലവിൽ കയ്യിലുള്ള പണം ${fmtSpokenINR(cash.totalLiquidCash, 'ml')} ആണ്. ആകെ മൂലധനം ${fmtSpokenINR(cash.totalCapitalAmount, 'ml')} ഉം, കസ്റ്റമർമാരിൽ നിന്ന് കിട്ടാനുള്ളത് ${fmtSpokenINR(cash.salesDue, 'ml')} ഉം ആണ്.`
          : `You currently have ${fmtSpokenINR(cash.totalLiquidCash, 'en')} in liquid cash, total capital of ${fmtSpokenINR(cash.totalCapitalAmount, 'en')}, and pending receivables of ${fmtSpokenINR(cash.salesDue, 'en')}.`
      );
    }
  }

  return {
    language: lang,
    intent: matchedIntents.join('+'),
    reply: replySections.join('\n\n'),
    speechText: speechSections.join(' '),
    highlights,
    table: primaryTable,
    secondaryTable,
    suggestions: defaultSuggestions(lang),
  };
}
