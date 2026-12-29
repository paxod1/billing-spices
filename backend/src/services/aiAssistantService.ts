import { prisma } from '../lib/prisma';
import { getCashSummaryAndLedger } from './cashService';
import { getMonthlyProfitVsWithdrawal } from './expenseDrawingService';
import { getProductsWithFifoValuation } from './inventoryService';
import { getCustomersWithSummary, getSuppliersWithSummary } from './partyService';
import { getJournalEntries, getProfitAndLoss, getTrialBalance } from './reportService';
import {
  getSuperAdminCashSummaryAndLedger,
  getSuperAdminCustomersSummary,
  getSuperAdminJournalEntries,
  getSuperAdminMonthlyProfitVsWithdrawal,
  getSuperAdminProductsWithValuation,
  getSuperAdminProfitAndLoss,
  getSuperAdminScopedDataset,
  getSuperAdminSuppliersSummary,
  getSuperAdminTrialBalance,
} from './superAdminViewService';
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
  periodLabel: string;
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
  isMonthQuery?: boolean;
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

function toMonthKey(d: Date | string): string {
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export function detectLanguage(query: string, preferred: PreferredLanguage = 'auto'): AssistantLanguage {
  if (preferred === 'ml') return 'ml';
  if (preferred === 'en') return 'en';

  if (/[\u0D00-\u0D7F]/.test(query)) return 'ml';

  const manglishRegex =
    /\b(ethra|entha|enthu|enthaa|ennu|aara|aare|kittan|kodukkan|laabham|labham|vilpana|maasam|maasathe|masam|innathe|innu|innale|kanakku|poyath|edutha|karanam|kaaranam|baaki|baki|paisa|chilav|chelav|undo|aanu|parayoo|parayu|kanikku|kaamikku|malayalam|koodi|varum|poyi|namaskaram|sugham|nandi|chetta|macha)\b/i;
  if (manglishRegex.test(query)) return 'ml';

  return 'en';
}

function parseDatePeriod(query: string, selectedMonth?: string): DateRangeMatch {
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
    return {
      startDate: s,
      endDate: e,
      startStr: toIsoDate(s),
      endStr: toIsoDate(e),
      labelEn,
      labelMl: 'കഴിഞ്ഞ മാസം',
      isMonthQuery: true,
    };
  }

  if (/\b(this month|current month|ee maasam|ee maasathe|ee masam)\b/.test(q) || query.includes('ഈ മാസ')) {
    const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const labelEn = s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    return {
      startDate: s,
      endDate: e,
      startStr: toIsoDate(s),
      endStr: toIsoDate(e),
      labelEn,
      labelMl: 'ഈ മാസം',
      isMonthQuery: true,
    };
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

  const ymMatch = q.match(/\b(20\d{2})-(\d{2})\b/);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]) - 1;
    const s = new Date(y, m, 1, 0, 0, 0, 0);
    const e = new Date(y, m + 1, 0, 23, 59, 59, 999);
    const label = s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    return { startDate: s, endDate: e, startStr: toIsoDate(s), endStr: toIsoDate(e), labelEn: label, labelMl: label, isMonthQuery: true };
  }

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
        isMonthQuery: true,
      };
    }
  }

  // Fallback to UI selectedMonth if not 'ALL'
  if (selectedMonth && selectedMonth !== 'ALL' && /^\d{4}-\d{2}$/.test(selectedMonth)) {
    const [y, m] = selectedMonth.split('-').map(Number);
    const s = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const e = new Date(y, m, 0, 23, 59, 59, 999);
    const label = s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    return {
      startDate: s,
      endDate: e,
      startStr: toIsoDate(s),
      endStr: toIsoDate(e),
      labelEn: label,
      labelMl: label,
      isMonthQuery: true,
    };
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
      'എല്ലാ ഡാറ്റയും മാസം തോറും കാണിക്കൂ',
      'കസ്റ്റമർ & സപ്ലയർ ഫണ്ടുകളും പെൻഡിംഗും',
      'സ്റ്റോക്ക് അളവും ശരാശരി വിലയും',
      'പാർട്ണർ വിത്ഡ്രോവലും കാരണവും',
    ];
  }
  return [
    'Give me full month-wise business report',
    'Customer & Supplier funds and pending dues',
    'Show stock quantity & average rates',
    'Partner drawings with reasons & profit',
  ];
}

export async function getAvailableAssistantMonths(userId: number, role: string = 'ADMIN') {
  const isSuper = role === 'SUPER_ADMIN';

  if (isSuper) {
    const [ds, expenses, drawings, jData] = await Promise.all([
      getSuperAdminScopedDataset(userId),
      prisma.expense.findMany({ where: { userId }, select: { date: true } }),
      prisma.ownerDrawing.findMany({ where: { userId }, select: { date: true } }),
      getSuperAdminJournalEntries(userId),
    ]);

    const set = new Set<string>();
    ds.salesInvoices.forEach((r) => set.add(toMonthKey(r.invoiceDate)));
    ds.purchaseInvoices.forEach((r) => set.add(toMonthKey(r.invoiceDate)));
    expenses.forEach((r) => set.add(toMonthKey(r.date)));
    drawings.forEach((r) => set.add(toMonthKey(r.date)));
    jData.entries.forEach((r) => set.add(toMonthKey(r.date)));

    return Array.from(set)
      .sort((a, b) => b.localeCompare(a))
      .map((key) => ({
        value: key,
        label: formatMonthKey(key),
      }));
  }

  const [sales, purchases, expenses, drawings, journals] = await Promise.all([
    prisma.salesInvoice.findMany({ where: { userId }, select: { invoiceDate: true } }),
    prisma.purchaseInvoice.findMany({ where: { userId }, select: { invoiceDate: true } }),
    prisma.expense.findMany({ where: { userId }, select: { date: true } }),
    prisma.ownerDrawing.findMany({ where: { userId }, select: { date: true } }),
    prisma.journalEntry.findMany({ where: { userId }, select: { date: true } }),
  ]);

  const set = new Set<string>();
  sales.forEach((r) => set.add(toMonthKey(r.invoiceDate)));
  purchases.forEach((r) => set.add(toMonthKey(r.invoiceDate)));
  expenses.forEach((r) => set.add(toMonthKey(r.date)));
  drawings.forEach((r) => set.add(toMonthKey(r.date)));
  journals.forEach((r) => set.add(toMonthKey(r.date)));

  return Array.from(set)
    .sort((a, b) => b.localeCompare(a))
    .map((key) => ({
      value: key,
      label: formatMonthKey(key),
    }));
}

export async function processAiChatQuery(
  userId: number,
  rawQuery: string,
  preferredLanguage: PreferredLanguage = 'auto',
  selectedMonth?: string,
  role: string = 'ADMIN'
): Promise<AssistantReply> {
  const query = rawQuery.trim();
  const lang = detectLanguage(query, preferredLanguage);
  const q = query.toLowerCase();
  const period = parseDatePeriod(query, selectedMonth);
  const isSuper = role === 'SUPER_ADMIN';

  const [companySetting, customers, suppliers, partners, productsValuation, superDataset] = await Promise.all([
    prisma.companySetting.findFirst({ where: { userId } }),
    isSuper ? getSuperAdminCustomersSummary(userId) : getCustomersWithSummary(userId),
    isSuper ? getSuperAdminSuppliersSummary(userId) : getSuppliersWithSummary(userId),
    prisma.partner.findMany({ where: { userId }, orderBy: { name: 'asc' } }),
    isSuper ? getSuperAdminProductsWithValuation(userId) : getProductsWithFifoValuation(userId),
    isSuper ? getSuperAdminScopedDataset(userId) : Promise.resolve(null),
  ]);

  const brandName = companySetting?.companyName || 'Isra Spices';

  const matchedCustomer = findMatchingEntity(query, customers);
  const matchedSupplier = findMatchingEntity(query, suppliers);
  const matchedPartner = findMatchingEntity(query, partners);
  const matchedProduct = findMatchingEntity(query, productsValuation);

  const isGreeting =
    /^(hi|hello|hey|good morning|good afternoon|good evening|namaskaram|sugham|how are you|who are you|thanks|thank you|nandi|നമസ്കാരം|ഹായ്|ഹലോ|സുഖമാണോ|നന്ദി)\b/i.test(
      q
    ) ||
    (q.length <= 18 && /\b(hi|hello|hey|thanks|namaskaram|nandi)\b/.test(q));

  const wantsMonthlyAll =
    /\b(all data|all details|all menus|everything|full summary|full report|month wise|month-wise|monthly summary|month based|monthly report|complete report|ellasam|ellam)\b/.test(
      q
    ) ||
    query.includes('എല്ലാ') ||
    query.includes('മുഴുവൻ') ||
    query.includes('മാസം തോറും') ||
    query.includes('കണക്കുകൾ');

  const wantsFundsOrPending =
    /\b(pending|due|dues|fund|funds|advance|advances|receivable|receivables|payable|payables|unpaid|partial|owe|collect|credit|kittan|kodukkan|baaki|baki)\b/.test(
      q
    ) ||
    query.includes('പെൻഡി') ||
    query.includes('പെന്റി') ||
    query.includes('ബാക്കി') ||
    query.includes('കുടിശ്ശിക') ||
    query.includes('കിട്ടാനുള്ള') ||
    query.includes('കൊടുക്കാനുള്ള') ||
    query.includes('അഡ്വാൻസ്') ||
    query.includes('ഫണ്ട്');

  const wantsDrawings =
    /\b(drawing|drawings|withdraw|withdrawal|withdrawals|partner|partners|reason|reasons|purpose|taken|karanam|kaaranam|edutha)\b/.test(
      q
    ) ||
    query.includes('ഡ്രോയി') ||
    query.includes('പിൻവലി') ||
    query.includes('പാർട്ണർ') ||
    query.includes('കാരണം') ||
    Boolean(matchedPartner);

  const wantsProfit =
    /\b(profit|margin|loss|surplus|retained|earning|income|pnl|p&l|laabham|labham)\b/.test(q) ||
    query.includes('ലാഭ') ||
    query.includes('പ്രോഫിറ്റ്') ||
    query.includes('നഷ്ട') ||
    query.includes('മിച്ചം');

  const wantsSales =
    /\b(sale|sales|sold|sell|total sales|billing|qty|quantity|quintal|gram|bag|vilpana|sels)\b/.test(q) ||
    query.includes('സെയിൽ') ||
    query.includes('വിൽപ്പന') ||
    query.includes('വിറ്റ') ||
    query.includes('അളവ്') ||
    query.includes('കിലോ') ||
    (Boolean(matchedCustomer) && !wantsFundsOrPending);

  const wantsPurchases =
    /\b(purchase|purchases|purchased|buy|bought|procurement|supplier bill|vangi)\b/.test(q) ||
    query.includes('പർച്ചേ') ||
    query.includes('വാങ്ങി') ||
    (Boolean(matchedSupplier) && !wantsFundsOrPending);

  const wantsInventory =
    /\b(stock|inventory|spice|spices|avg|average|rate|rates|valuation|low stock|cardamom|pepper|clove|cinnamon|nutmeg|ginger|turmeric)\b/.test(
      q
    ) ||
    query.includes('സ്റ്റോക്ക്') ||
    query.includes('ശരാശരി') ||
    query.includes('വില') ||
    query.includes('ഇൻവെന്ററി') ||
    Boolean(matchedProduct);

  const wantsExpenses =
    /\b(expense|expenses|cost|costs|freight|transport|rent|labor|packaging|chilav|chelav)\b/.test(q) ||
    query.includes('ചെലവ്') ||
    query.includes('ചെലവുകൾ') ||
    query.includes('എക്സ്പെൻസ്');

  const wantsCashCapital =
    /\b(cash|bank|upi|capital|liquid)\b/.test(q) ||
    query.includes('ക്യാഷ്') ||
    query.includes('ബാങ്ക്') ||
    query.includes('മൂലധനം');

  const wantsTrialBalance =
    /\b(trial balance|trial|ledger balance|accounts balance)\b/.test(q) ||
    query.includes('ട്രയൽ ബാലൻസ്');

  const wantsJournal =
    /\b(journal|voucher|vouchers|entries|double entry)\b/.test(q) ||
    query.includes('ജേണൽ') ||
    query.includes('വൗച്ചർ');

  const replySections: string[] = [];
  const speechSections: string[] = [];
  const highlights: AssistantHighlight[] = [];
  let primaryTable: AssistantTable | undefined;
  let secondaryTable: AssistantTable | undefined;
  const matchedIntents: string[] = [];

  // Realistic human employee opening line
  const humanIntroEn = isGreeting
    ? `Hi! I'm Nihal, your Accounts & Operations Assistant at ${brandName}. Everything is synced live—here's our current status:`
    : `Sure! I've pulled the latest figures from ${brandName}'s accounts (${period.labelEn}):`;
  const humanIntroMl = isGreeting
    ? `നമസ്കാരം! ഞാൻ ${brandName}-ന്റെ അക്കൗണ്ട്സ് അസിസ്റ്റന്റ് നിഹാൽ ആണ്. നമ്മുടെ ഇപ്പോഴത്തെ ബിസിനസ്സ് വിവരങ്ങൾ താഴെ നൽകുന്നു:`
    : `തീർച്ചയായും! ${brandName}-ന്റെ അക്കൗണ്ട്സ് ബുക്കിൽ നിന്നുള്ള കൃത്യമായ വിവരങ്ങൾ ഇതാ (${period.labelMl}):`;

  // 1. FULL MONTH-BASED MASTER SUMMARY ("all data with month-based data")
  if (wantsMonthlyAll) {
    matchedIntents.push('ALL_MENUS_MONTHLY');
    const [cash, analytics, pnl, allPurchases, allSales] = await Promise.all([
      isSuper ? getSuperAdminCashSummaryAndLedger(userId) : getCashSummaryAndLedger(userId),
      isSuper ? getSuperAdminMonthlyProfitVsWithdrawal(userId) : getMonthlyProfitVsWithdrawal(userId),
      isSuper ? getSuperAdminProfitAndLoss(userId, period.startStr, period.endStr) : getProfitAndLoss(userId, period.startStr, period.endStr),
      superDataset
        ? Promise.resolve(superDataset.purchaseInvoices)
        : prisma.purchaseInvoice.findMany({
            where: { userId, isInternalSort: false },
            include: { items: true },
          }),
      superDataset
        ? Promise.resolve(superDataset.salesInvoices)
        : prisma.salesInvoice.findMany({
            where: { userId },
            include: { items: true },
          }),
    ]);

    const scopedSales = allSales.filter((s) => inDateRange(s.invoiceDate, period));
    const scopedPurchases = allPurchases.filter((p) => inDateRange(p.invoiceDate, period));
    const totalSalesPeriod = round2(scopedSales.reduce((s, inv) => s + inv.totalAmount, 0));
    const totalSalesQtyPeriod = round2(
      scopedSales.reduce((s, inv) => s + inv.items.reduce((qSum, it) => qSum + it.qtyKg, 0), 0)
    );
    const totalPurchasesPeriod = round2(scopedPurchases.reduce((s, inv) => s + inv.totalAmount, 0));
    const totalPurchaseQtyPeriod = round2(
      scopedPurchases.reduce((s, inv) => s + inv.items.reduce((qSum, it) => qSum + it.qtyKg, 0), 0)
    );

    const totalStockKg = round2(productsValuation.reduce((s, p) => s + p.stockQty, 0));
    const avgStockRate = totalStockKg > 0 ? round2(cash.stockValue / totalStockKg) : 0;

    highlights.push(
      { label: lang === 'ml' ? 'ആകെ മൂലധനം' : 'Total Capital', value: fmtINR(cash.totalCapitalAmount), tone: 'green' },
      { label: lang === 'ml' ? 'ആകെ വിൽപ്പന' : `Total Sales (${period.labelEn})`, value: fmtINR(totalSalesPeriod), tone: 'blue' },
      { label: lang === 'ml' ? 'കസ്റ്റമർ ബാക്കി / ഫണ്ട്' : 'Customer Due / Adv', value: `${fmtINR(cash.salesDue)} / ${fmtINR(cash.salesAdvance)}`, tone: 'amber' },
      { label: lang === 'ml' ? 'സപ്ലയർ ബാക്കി / ഫണ്ട്' : 'Supplier Due / Adv', value: `${fmtINR(cash.purchaseDue)} / ${fmtINR(cash.purchaseAdvance)}`, tone: 'rose' },
      { label: lang === 'ml' ? 'സ്റ്റോക്ക് & ശരാശരി നിരക്ക്' : 'Stock & Avg Rate', value: `${fmtKg(totalStockKg)} @ ${fmtINR(avgStockRate)}/KG`, tone: 'slate' },
      { label: lang === 'ml' ? 'അറ്റാദായം (Net Profit)' : 'Net Profit', value: fmtINR(pnl.netProfit), tone: pnl.netProfit >= 0 ? 'green' : 'rose' }
    );

    const enAll = [
      `• Cash & Capital: Cash in Hand ${fmtINR(cash.cashInHand)}, Bank/UPI ${fmtINR(cash.bankBalance)}, Total Capital ${fmtINR(cash.totalCapitalAmount)}.`,
      `• Customer Funds & Pending: Pending Receivables ${fmtINR(cash.salesDue)}, Customer Advance Funds Held ${fmtINR(cash.salesAdvance)}.`,
      `• Supplier Funds & Pending: Pending Payables ${fmtINR(cash.purchaseDue)}, Supplier Advance Paid ${fmtINR(cash.purchaseAdvance)}.`,
      `• Sales & Purchases (${period.labelEn}): Total Sales ${fmtINR(totalSalesPeriod)} (${fmtKg(totalSalesQtyPeriod)} across ${scopedSales.length} bills) | Total Purchases ${fmtINR(totalPurchasesPeriod)} (${fmtKg(totalPurchaseQtyPeriod)} across ${scopedPurchases.length} bills).`,
      `• Stock & Avg Valuation: ${fmtKg(totalStockKg)} in stock, worth ${fmtINR(cash.stockValue)} (Overall Avg Rate: ${fmtINR(avgStockRate)}/KG).`,
      `• Profit & Drawings (${period.labelEn}): Operating Expenses ${fmtINR(pnl.operatingExpenses)}, Net Profit ${fmtINR(pnl.netProfit)}, Owner Drawings ${fmtINR(pnl.ownerDrawingsMemo)}, Retained Surplus ${fmtINR(pnl.retainedSurplusAfterDrawings)}.`,
    ].join('\n');

    const mlAll = [
      `• ക്യാഷ് & മൂലധനം: കയ്യിലുള്ള പണം ${fmtINR(cash.cashInHand)}, ബാങ്ക്/UPI ${fmtINR(cash.bankBalance)}, ആകെ മൂലധനം ${fmtINR(cash.totalCapitalAmount)}.`,
      `• കസ്റ്റമർ ഫണ്ട് & പെൻഡിംഗ്: കിട്ടാനുള്ളത് ${fmtINR(cash.salesDue)}, കസ്റ്റമർ അഡ്വാൻസ് ഫണ്ട് ${fmtINR(cash.salesAdvance)}.`,
      `• സപ്ലയർ ഫണ്ട് & പെൻഡിംഗ്: കൊടുക്കാനുള്ളത് ${fmtINR(cash.purchaseDue)}, സപ്ലയർ അഡ്വാൻസ് ഫണ്ട് ${fmtINR(cash.purchaseAdvance)}.`,
      `• വിൽപ്പനയും വാങ്ങലും (${period.labelMl}): ആകെ വിൽപ്പന ${fmtINR(totalSalesPeriod)} (${fmtKg(totalSalesQtyPeriod)}), ആകെ പർച്ചേസ് ${fmtINR(totalPurchasesPeriod)} (${fmtKg(totalPurchaseQtyPeriod)}).`,
      `• സ്റ്റോക്ക് & ശരാശരി നിരക്ക്: ആകെ ${fmtKg(totalStockKg)} സ്റ്റോക്ക്, മൂല്യം ${fmtINR(cash.stockValue)} (ശരാശരി വില: ${fmtINR(avgStockRate)}/KG).`,
      `• ലാഭവും ഡ്രോയിംഗ്സും (${period.labelMl}): ചെലവുകൾ ${fmtINR(pnl.operatingExpenses)}, അറ്റാദായം ${fmtINR(pnl.netProfit)}, പാർട്ണർ വിത്ഡ്രോവൽ ${fmtINR(pnl.ownerDrawingsMemo)}, മിച്ചം ${fmtINR(pnl.retainedSurplusAfterDrawings)}.`,
    ].join('\n');

    replySections.push(lang === 'ml' ? mlAll : enAll);
    speechSections.push(
      lang === 'ml'
        ? `${period.labelMl} പ്രകാരം ആകെ വിൽപ്പന ${fmtSpokenINR(totalSalesPeriod, 'ml')}, അറ്റാദായം ${fmtSpokenINR(pnl.netProfit, 'ml')}, ആകെ മൂലധനം ${fmtSpokenINR(cash.totalCapitalAmount, 'ml')} ആണ്. കസ്റ്റമർമാരിൽ നിന്ന് കിട്ടാനുള്ളത് ${fmtSpokenINR(cash.salesDue, 'ml')} ഉം, സപ്ലയർമാർക്ക് കൊടുക്കാനുള്ളത് ${fmtSpokenINR(cash.purchaseDue, 'ml')} ഉം, നിലവിലെ സ്റ്റോക്ക് ${Math.round(totalStockKg)} കിലോയും ആണ്.`
        : `For ${period.labelEn}, total sales are ${fmtSpokenINR(totalSalesPeriod, 'en')}, net profit is ${fmtSpokenINR(pnl.netProfit, 'en')}, and total capital is ${fmtSpokenINR(cash.totalCapitalAmount, 'en')}. Customer pending is ${fmtSpokenINR(cash.salesDue, 'en')}, supplier pending is ${fmtSpokenINR(cash.purchaseDue, 'en')}, and stock is ${Math.round(totalStockKg)} KG at an average of ${fmtSpokenINR(avgStockRate, 'en')} per KG.`
    );

    // Build Month-wise master table including Purchases too!
    const purchaseByMonth = new Map<string, number>();
    for (const p of allPurchases) {
      const k = toMonthKey(p.invoiceDate);
      purchaseByMonth.set(k, round2((purchaseByMonth.get(k) || 0) + p.totalAmount));
    }
    const salesByMonthTotal = new Map<string, number>();
    for (const s of allSales) {
      const k = toMonthKey(s.invoiceDate);
      salesByMonthTotal.set(k, round2((salesByMonthTotal.get(k) || 0) + s.totalAmount));
    }
    const allMonthKeys = Array.from(
      new Set([
        ...analytics.monthly.map((m) => m.monthKey),
        ...Array.from(purchaseByMonth.keys()),
        ...Array.from(salesByMonthTotal.keys()),
      ])
    ).sort((a, b) => b.localeCompare(a));

    primaryTable = {
      title: lang === 'ml' ? 'മാസം തോറുമുള്ള മുഴുവൻ ബിസിനസ്സ് കണക്കുകൾ' : 'Month-Wise Complete Business Summary',
      columns:
        lang === 'ml'
          ? ['മാസം', 'വിൽപ്പന', 'പർച്ചേസ്', 'ചെലവ്', 'അറ്റാദായം', 'വിത്ഡ്രോവൽ']
          : ['Month', 'Total Sales', 'Purchases', 'Expenses', 'Net Profit', 'Drawings'],
      rows: allMonthKeys.map((k) => {
        const mRow = analytics.monthly.find((m) => m.monthKey === k);
        return [
          mRow?.monthLabel || formatMonthKey(k),
          fmtINR(salesByMonthTotal.get(k) ?? mRow?.totalSales ?? 0),
          fmtINR(purchaseByMonth.get(k) ?? 0),
          fmtINR(mRow?.operatingExpenses ?? 0),
          fmtINR(mRow?.netProfit ?? 0),
          fmtINR(mRow?.ownerWithdrawals ?? 0),
        ];
      }),
    };
  }

  // 2. CUSTOMER & SUPPLIER FUNDS + PENDING PAYMENTS
  if (wantsFundsOrPending) {
    matchedIntents.push('PENDING_FUNDS');
    const [pendingSalesInvs, pendingPurchaseInvs, periodSalesPays, periodPurchasePays] = superDataset
      ? [
          superDataset.salesInvoices
            .filter(
              (inv) =>
                inv.balanceDue > 0.005 &&
                (!matchedCustomer ||
                  inv.customerId === matchedCustomer.id ||
                  inv.customer.name.trim().toLowerCase() === matchedCustomer.name.trim().toLowerCase())
            )
            .sort((a, b) => new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime() || a.id - b.id),
          superDataset.purchaseInvoices
            .filter(
              (inv) =>
                inv.balanceDue > 0.005 &&
                (!matchedSupplier ||
                  inv.supplierId === matchedSupplier.id ||
                  (inv.supplier?.name || '').trim().toLowerCase() === matchedSupplier.name.trim().toLowerCase())
            )
            .sort((a, b) => new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime() || a.id - b.id),
          superDataset.salesPayments.filter((p) => inDateRange(p.paymentDate, period)),
          superDataset.purchasePayments.filter((p) => inDateRange(p.paymentDate, period)),
        ]
      : await Promise.all([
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
          prisma.salesPayment.findMany({
            where: {
              userId,
              ...(period.startDate || period.endDate
                ? {
                    paymentDate: {
                      ...(period.startDate ? { gte: period.startDate } : {}),
                      ...(period.endDate ? { lte: period.endDate } : {}),
                    },
                  }
                : {}),
            },
          }),
          prisma.purchasePayment.findMany({
            where: {
              userId,
              ...(period.startDate || period.endDate
                ? {
                    paymentDate: {
                      ...(period.startDate ? { gte: period.startDate } : {}),
                      ...(period.endDate ? { lte: period.endDate } : {}),
                    },
                  }
                : {}),
            },
          }),
        ]);

    const onlySupplier =
      Boolean(matchedSupplier) ||
      ((/\b(supplier|suppliers|vendor|purchase|payable|payables|kodukkan)\b/.test(q) ||
        query.includes('സപ്ലയർ') ||
        query.includes('കൊടുക്കാനുള്ള')) &&
        !/\b(customer|customers|sale|sales|receivable|receivables|kittan)\b/.test(q) &&
        !query.includes('കസ്റ്റമർ') &&
        !query.includes('കിട്ടാനുള്ള'));

    const onlyCustomer =
      Boolean(matchedCustomer) ||
      ((/\b(customer|customers|sale|sales|receivable|receivables|kittan)\b/.test(q) ||
        query.includes('കസ്റ്റമർ') ||
        query.includes('കിട്ടാനുള്ള')) &&
        !/\b(supplier|suppliers|vendor|purchase|payable|payables|kodukkan)\b/.test(q) &&
        !query.includes('സപ്ലയർ') &&
        !query.includes('കൊടുക്കാനുള്ള'));

    const activeCustomers = (matchedCustomer ? [matchedCustomer] : customers).filter(
      (c) => c.balanceDue > 0.005 || c.advanceBalance > 0.005
    );
    const activeSuppliers = (matchedSupplier ? [matchedSupplier] : suppliers).filter(
      (s) => s.balanceDue > 0.005 || s.advanceBalance > 0.005
    );

    const totalReceivable = round2(customers.reduce((s, c) => s + c.balanceDue, 0));
    const totalCustAdvance = round2(customers.reduce((s, c) => s + (c.advanceBalance || 0), 0));
    const totalPayable = round2(suppliers.reduce((s, sup) => s + sup.balanceDue, 0));
    const totalSupAdvance = round2(suppliers.reduce((s, sup) => s + (sup.advanceBalance || 0), 0));

    const collectedInPeriod = round2(periodSalesPays.reduce((s, p) => s + p.amount, 0));
    const paidInPeriod = round2(periodPurchasePays.reduce((s, p) => s + p.amount, 0));

    if (!onlySupplier) {
      highlights.push({
        label: lang === 'ml' ? 'കസ്റ്റമർ പെൻഡിംഗ് (Due)' : 'Customer Pending Due',
        value: fmtINR(matchedCustomer ? matchedCustomer.balanceDue : totalReceivable),
        tone: 'amber',
      });
      highlights.push({
        label: lang === 'ml' ? 'കസ്റ്റമർ അഡ്വാൻസ് ഫണ്ട്' : 'Customer Advance Funds',
        value: fmtINR(matchedCustomer ? matchedCustomer.advanceBalance : totalCustAdvance),
        tone: 'green',
      });
    }
    if (!onlyCustomer) {
      highlights.push({
        label: lang === 'ml' ? 'സപ്ലയർ പെൻഡിംഗ് (Due)' : 'Supplier Pending Due',
        value: fmtINR(matchedSupplier ? matchedSupplier.balanceDue : totalPayable),
        tone: 'rose',
      });
      highlights.push({
        label: lang === 'ml' ? 'സപ്ലയർ അഡ്വാൻസ് ഫണ്ട്' : 'Supplier Advance Funds',
        value: fmtINR(matchedSupplier ? matchedSupplier.advanceBalance : totalSupAdvance),
        tone: 'blue',
      });
    }

    if (matchedCustomer) {
      const en = `Customer ${matchedCustomer.name}: Pending Due is ${fmtINR(matchedCustomer.balanceDue)} (Opening Due: ${fmtINR(
        matchedCustomer.openingBalanceDue
      )}, Pending Invoices: ${pendingSalesInvs.length}), and Customer Advance Fund held is ${fmtINR(
        matchedCustomer.advanceBalance
      )}.`;
      const ml = `കസ്റ്റമർ ${matchedCustomer.name}-ന്റെ കണക്ക്: കിട്ടാനുള്ള പെൻഡിംഗ് തുക ${fmtINR(
        matchedCustomer.balanceDue
      )} (ഓപ്പണിംഗ്: ${fmtINR(matchedCustomer.openingBalanceDue)}, പെൻഡിംഗ് ബില്ലുകൾ: ${
        pendingSalesInvs.length
      }) | കസ്റ്റമർ അഡ്വാൻസ് ഫണ്ട്: ${fmtINR(matchedCustomer.advanceBalance)}.`;
      replySections.push(lang === 'ml' ? ml : en);
      speechSections.push(
        lang === 'ml'
          ? `${matchedCustomer.name} എന്ന കസ്റ്റമറിൽ നിന്ന് കിട്ടാനുള്ളത് ${fmtSpokenINR(matchedCustomer.balanceDue, 'ml')} ഉം, അഡ്വാൻസ് ഫണ്ട് ${fmtSpokenINR(matchedCustomer.advanceBalance, 'ml')} ഉം ആണ്.`
          : `${matchedCustomer.name} owes ${fmtSpokenINR(matchedCustomer.balanceDue, 'en')}, with advance fund balance of ${fmtSpokenINR(matchedCustomer.advanceBalance, 'en')}.`
      );
    } else if (matchedSupplier) {
      const en = `Supplier ${matchedSupplier.name}: Pending Payable is ${fmtINR(matchedSupplier.balanceDue)} (Opening Due: ${fmtINR(
        matchedSupplier.openingBalanceDue
      )}, Pending Bills: ${pendingPurchaseInvs.length}), and Supplier Advance Fund paid is ${fmtINR(
        matchedSupplier.advanceBalance
      )}.`;
      const ml = `സപ്ലയർ ${matchedSupplier.name}-ന്റെ കണക്ക്: കൊടുക്കാനുള്ള പെൻഡിംഗ് തുക ${fmtINR(
        matchedSupplier.balanceDue
      )} (ഓപ്പണിംഗ്: ${fmtINR(matchedSupplier.openingBalanceDue)}, പെൻഡിംഗ് ബില്ലുകൾ: ${
        pendingPurchaseInvs.length
      }) | സപ്ലയർ അഡ്വാൻസ് ഫണ്ട്: ${fmtINR(matchedSupplier.advanceBalance)}.`;
      replySections.push(lang === 'ml' ? ml : en);
      speechSections.push(
        lang === 'ml'
          ? `${matchedSupplier.name} എന്ന സപ്ലയർക്ക് കൊടുക്കാനുള്ളത് ${fmtSpokenINR(matchedSupplier.balanceDue, 'ml')} ഉം, സപ്ലയർ അഡ്വാൻസ് ഫണ്ട് ${fmtSpokenINR(matchedSupplier.advanceBalance, 'ml')} ഉം ആണ്.`
          : `Pending payable to ${matchedSupplier.name} is ${fmtSpokenINR(matchedSupplier.balanceDue, 'en')}, and supplier advance fund is ${fmtSpokenINR(matchedSupplier.advanceBalance, 'en')}.`
      );
    } else {
      const linesEn: string[] = [];
      const linesMl: string[] = [];
      const spEn: string[] = [];
      const spMl: string[] = [];
      if (!onlySupplier) {
        linesEn.push(
          `• Customer Funds & Pending: Total Receivable Due ${fmtINR(totalReceivable)} | Customer Advance Funds Held ${fmtINR(
            totalCustAdvance
          )}${period.startDate ? ` | Collected (${period.labelEn}): ${fmtINR(collectedInPeriod)}` : ''}.`
        );
        linesMl.push(
          `• കസ്റ്റമർ ഫണ്ട് & പെൻഡിംഗ്: കിട്ടാനുള്ള പെൻഡിംഗ് ${fmtINR(totalReceivable)} | കസ്റ്റമർ അഡ്വാൻസ് ഫണ്ട് ${fmtINR(
            totalCustAdvance
          )}${period.startDate ? ` | ${period.labelMl} പിരിച്ചെടുത്തത്: ${fmtINR(collectedInPeriod)}` : ''}.`
        );
        spEn.push(
          `Customer pending receivables are ${fmtSpokenINR(totalReceivable, 'en')} and customer advance funds are ${fmtSpokenINR(totalCustAdvance, 'en')}.`
        );
        spMl.push(
          `കസ്റ്റമർമാരിൽ നിന്ന് കിട്ടാനുള്ളത് ${fmtSpokenINR(totalReceivable, 'ml')} ഉം, കസ്റ്റമർ അഡ്വാൻസ് ഫണ്ട് ${fmtSpokenINR(totalCustAdvance, 'ml')} ഉം ആണ്.`
        );
      }
      if (!onlyCustomer) {
        linesEn.push(
          `• Supplier Funds & Pending: Total Payable Due ${fmtINR(totalPayable)} | Supplier Advance Funds Paid ${fmtINR(
            totalSupAdvance
          )}${period.startDate ? ` | Paid (${period.labelEn}): ${fmtINR(paidInPeriod)}` : ''}.`
        );
        linesMl.push(
          `• സപ്ലയർ ഫണ്ട് & പെൻഡിംഗ്: കൊടുക്കാനുള്ള പെൻഡിംഗ് ${fmtINR(totalPayable)} | സപ്ലയർ അഡ്വാൻസ് ഫണ്ട് ${fmtINR(
            totalSupAdvance
          )}${period.startDate ? ` | ${period.labelMl} നൽകിയത്: ${fmtINR(paidInPeriod)}` : ''}.`
        );
        spEn.push(
          `Supplier pending payables are ${fmtSpokenINR(totalPayable, 'en')} and supplier advance funds are ${fmtSpokenINR(totalSupAdvance, 'en')}.`
        );
        spMl.push(
          `സപ്ലയർമാർക്ക് കൊടുക്കാനുള്ളത് ${fmtSpokenINR(totalPayable, 'ml')} ഉം, സപ്ലയർ അഡ്വാൻസ് ഫണ്ട് ${fmtSpokenINR(totalSupAdvance, 'ml')} ഉം ആണ്.`
        );
      }
      replySections.push((lang === 'ml' ? linesMl : linesEn).join('\n'));
      speechSections.push((lang === 'ml' ? spMl : spEn).join(' '));
    }

    const rows: string[][] = [];
    if (!onlySupplier) {
      for (const c of activeCustomers) {
        rows.push([
          lang === 'ml' ? 'കസ്റ്റമർ' : 'Customer',
          c.name,
          fmtINR(c.openingBalanceDue),
          fmtINR(round2(c.balanceDue - c.openingBalanceDue)),
          fmtINR(c.balanceDue),
          fmtINR(c.advanceBalance),
        ]);
      }
    }
    if (!onlyCustomer) {
      for (const s of activeSuppliers) {
        rows.push([
          lang === 'ml' ? 'സപ്ലയർ' : 'Supplier',
          s.name,
          fmtINR(s.openingBalanceDue),
          fmtINR(round2(s.balanceDue - s.openingBalanceDue)),
          fmtINR(s.balanceDue),
          fmtINR(s.advanceBalance),
        ]);
      }
    }
    if (rows.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? 'കസ്റ്റമർ & സപ്ലയർ ഫണ്ടുകളും പെൻഡിംഗും' : 'Customer & Supplier Funds and Pending Dues',
        columns:
          lang === 'ml'
            ? ['വിഭാഗം', 'പാർട്ടി', 'ഓപ്പണിംഗ് ബാക്കി', 'ബിൽ ബാക്കി', 'ആകെ പെൻഡിംഗ്', 'അഡ്വാൻസ് ഫണ്ട്']
            : ['Type', 'Party Name', 'Opening Due', 'Bills Due', 'Total Pending', 'Advance Fund'],
        rows: rows.slice(0, 20),
      };
    }
  }

  // 3. OWNER DRAWINGS & PARTNERS WITH REASONS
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
      label: lang === 'ml' ? 'ആകെ പിൻവലിക്കൽ (Drawings)' : `Total Drawings (${period.labelEn})`,
      value: fmtINR(totalWithdrawn),
      tone: 'blue',
    });
    highlights.push({
      label: lang === 'ml' ? 'പാർട്ണർമാർ' : 'Partners Count',
      value: String(partnerAgg.size),
      tone: 'slate',
    });

    if (filteredDrawings.length === 0) {
      const msgEn = matchedPartner
        ? `No drawings recorded for partner ${matchedPartner.name} in ${period.labelEn}.`
        : `No partner drawings recorded in ${period.labelEn}.`;
      const msgMl = matchedPartner
        ? `${period.labelMl} കാലയളവിൽ ${matchedPartner.name}-ന്റെ പേരിൽ ഡ്രോയിംഗ്സ് ഒന്നുമില്ല.`
        : `${period.labelMl} കാലയളവിൽ പാർട്ണർ ഡ്രോയിംഗ്സ് ഒന്നും രേഖപ്പെടുത്തിയിട്ടില്ല.`;
      replySections.push(lang === 'ml' ? msgMl : msgEn);
      speechSections.push(lang === 'ml' ? msgMl : msgEn);
    } else {
      const partnerLines = Array.from(partnerAgg.entries()).map(([pName, info]) => {
        const rStr = Array.from(info.reasons.entries())
          .map(([r, amt]) => `${r}: ${fmtINR(amt)}`)
          .join(', ');
        return lang === 'ml'
          ? `• ${pName}: ${fmtINR(info.total)} (${info.count} തവണ — കാരണം: ${rStr})`
          : `• ${pName}: ${fmtINR(info.total)} (${info.count} withdrawal(s) — ${rStr})`;
      });
      replySections.push(
        `${
          lang === 'ml'
            ? `പാർട്ണർ / ഉടമ വിത്ഡ്രോവലുകൾ (${period.labelMl}) — ആകെ ${fmtINR(totalWithdrawn)}:`
            : `Partner Drawings & Reasons (${period.labelEn}) — Total ${fmtINR(totalWithdrawn)}:`
        }\n${partnerLines.join('\n')}`
      );
      const topSummary = Array.from(partnerAgg.entries())
        .slice(0, 3)
        .map(([pName, info]) => {
          const topR = Array.from(info.reasons.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
          return lang === 'ml'
            ? `${pName} ${fmtSpokenINR(info.total, 'ml')} (${topR})`
            : `${pName} took ${fmtSpokenINR(info.total, 'en')} for ${topR}`;
        })
        .join(', ');
      speechSections.push(
        lang === 'ml'
          ? `${period.labelMl} കാലയളവിലെ ആകെ വിത്ഡ്രോവൽ ${fmtSpokenINR(totalWithdrawn, 'ml')} ആണ്. ${topSummary}.`
          : `Total partner drawings for ${period.labelEn} are ${fmtSpokenINR(totalWithdrawn, 'en')}. ${topSummary}.`
      );

      const tbl: AssistantTable = {
        title: lang === 'ml' ? 'ഡ്രോയിംഗ്സും കാരണങ്ങളും' : 'Drawings by Partner & Reason',
        columns:
          lang === 'ml'
            ? ['തീയതി', 'വൗച്ചർ', 'പാർട്ണർ', 'കാരണം', 'അക്കൗണ്ട്', 'തുക']
            : ['Date', 'Voucher #', 'Partner / Person', 'Reason / Purpose', 'Account', 'Amount'],
        rows: filteredDrawings.slice(0, 20).map((d) => [
          fmtDate(d.date),
          d.drawingNumber,
          d.partner?.name || d.takenFor || 'Owner',
          d.reason,
          d.account.name,
          fmtINR(d.amount),
        ]),
      };
      if (!primaryTable) primaryTable = tbl;
      else if (!secondaryTable) secondaryTable = tbl;
    }
  }

  // 4. TOTAL SALES WITH DATE, QTY, CUSTOMER & MONTHLY BREAKDOWN
  if (wantsSales) {
    matchedIntents.push('TOTAL_SALES');
    const allSales = superDataset
      ? superDataset.salesInvoices.filter(
          (inv) =>
            !matchedCustomer ||
            inv.customerId === matchedCustomer.id ||
            inv.customer.name.trim().toLowerCase() === matchedCustomer.name.trim().toLowerCase()
        )
      : await prisma.salesInvoice.findMany({
          where: {
            userId,
            ...(matchedCustomer ? { customerId: matchedCustomer.id } : {}),
          },
          include: {
            customer: true,
            items: { include: { product: true } },
          },
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
        });

    const filteredByPeriod = allSales.filter((inv) => inDateRange(inv.invoiceDate, period));
    const filteredSales = matchedProduct
      ? filteredByPeriod.filter((inv) =>
          inv.items.some(
            (it) =>
              it.productId === matchedProduct.id ||
              it.product.name.trim().toLowerCase() === matchedProduct.name.trim().toLowerCase()
          )
        )
      : filteredByPeriod;

    let totalSalesAmt = 0;
    let totalSubtotal = 0;
    let totalQtyKg = 0;
    let totalPaid = 0;
    let totalDue = 0;
    let totalMargin = 0;

    const monthSalesMap = new Map<string, { bills: number; qtyKg: number; total: number; paid: number; due: number }>();

    for (const inv of filteredSales) {
      totalSalesAmt = round2(totalSalesAmt + inv.totalAmount);
      totalSubtotal = round2(totalSubtotal + inv.subtotal);
      totalPaid = round2(totalPaid + inv.paidAmount);
      totalDue = round2(totalDue + inv.balanceDue);
      totalMargin = round2(totalMargin + (inv.subtotal - inv.totalCogs));

      const invQty = inv.items
        .filter((it) => !matchedProduct || it.productId === matchedProduct.id)
        .reduce((s, it) => s + it.qtyKg, 0);
      totalQtyKg += invQty;

      const mk = toMonthKey(inv.invoiceDate);
      const prev = monthSalesMap.get(mk) || { bills: 0, qtyKg: 0, total: 0, paid: 0, due: 0 };
      prev.bills += 1;
      prev.qtyKg = Math.round((prev.qtyKg + invQty) * 100) / 100;
      prev.total = round2(prev.total + inv.totalAmount);
      prev.paid = round2(prev.paid + inv.paidAmount);
      prev.due = round2(prev.due + inv.balanceDue);
      monthSalesMap.set(mk, prev);
    }

    highlights.push(
      { label: lang === 'ml' ? 'ആകെ വിൽപ്പന (Total Sales)' : `Total Sales (${period.labelEn})`, value: fmtINR(totalSalesAmt), tone: 'green' },
      { label: lang === 'ml' ? 'വിറ്റ അളവ് (Qty)' : 'Sold Qty', value: fmtKg(totalQtyKg), tone: 'blue' },
      { label: lang === 'ml' ? 'ബില്ലുകൾ / പെൻഡിംഗ്' : 'Bills / Pending', value: `${filteredSales.length} (${fmtINR(totalDue)} due)`, tone: 'amber' }
    );

    if (filteredSales.length === 0) {
      const noEn = `No sales invoices recorded for ${period.labelEn}.`;
      const noMl = `${period.labelMl} കാലയളവിൽ സെയിൽസ് ഇൻവോയ്‌സുകൾ ഒന്നും കണ്ടെത്തിയില്ല.`;
      replySections.push(lang === 'ml' ? noMl : noEn);
      speechSections.push(lang === 'ml' ? noMl : noEn);
    } else {
      const monthBreakdownStr = Array.from(monthSalesMap.entries())
        .map(([mk, v]) => `• ${formatMonthKey(mk)}: ${fmtINR(v.total)} (${fmtKg(v.qtyKg)}, ${v.bills} bill(s))`)
        .join('\n');

      const sEn = `Total Sales (${period.labelEn}): ${fmtINR(totalSalesAmt)} across ${filteredSales.length} invoice(s) • Total Quantity Sold: ${fmtKg(
        totalQtyKg
      )} • Collected: ${fmtINR(totalPaid)} | Pending: ${fmtINR(totalDue)} | Gross Margin: ${fmtINR(totalMargin)}.${
        monthSalesMap.size > 1 ? `\nMonthly Sales:\n${monthBreakdownStr}` : ''
      }`;
      const sMl = `ആകെ വിൽപ്പന (${period.labelMl}): ${filteredSales.length} ബില്ലുകളിലായി ${fmtINR(
        totalSalesAmt
      )} • വിറ്റ അളവ്: ${fmtKg(totalQtyKg)} • ലഭിച്ച തുക: ${fmtINR(totalPaid)} | ബാക്കി: ${fmtINR(
        totalDue
      )} | ലാഭം: ${fmtINR(totalMargin)}.${monthSalesMap.size > 1 ? `\nമാസം തിരിച്ചുള്ള വിൽപ്പന:\n${monthBreakdownStr}` : ''}`;

      replySections.push(lang === 'ml' ? sMl : sEn);
      speechSections.push(
        lang === 'ml'
          ? `${period.labelMl} കാലയളവിലെ ആകെ വിൽപ്പന ${fmtSpokenINR(totalSalesAmt, 'ml')} ഉം, വിറ്റ അളവ് ${Math.round(totalQtyKg * 100) / 100} കിലോയും ആണ്.`
          : `Total sales for ${period.labelEn} are ${fmtSpokenINR(totalSalesAmt, 'en')} across ${filteredSales.length} invoices, totaling ${Math.round(totalQtyKg * 100) / 100} KG.`
      );

      const salesTable: AssistantTable = {
        title: lang === 'ml' ? 'സെയിൽസ് വിവരങ്ങൾ (തീയതി, അളവ്, കസ്റ്റമർ)' : 'Sales Invoices (Date, Qty & Customer)',
        columns:
          lang === 'ml'
            ? ['തീയതി', 'ബിൽ #', 'കസ്റ്റമർ', 'ഉൽപ്പന്നം & അളവ്', 'തുക', 'നില']
            : ['Date', 'Invoice #', 'Customer', 'Spices & Qty', 'Total', 'Status'],
        rows: filteredSales.slice(0, 20).map((inv) => {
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
            inv.balanceDue > 0.005 ? `${inv.status} (${fmtINR(inv.balanceDue)})` : inv.status,
          ];
        }),
      };
      if (!primaryTable) primaryTable = salesTable;
      else if (!secondaryTable) secondaryTable = salesTable;
    }
  }

  // 5. PURCHASES & STOCK-IN
  if (wantsPurchases) {
    matchedIntents.push('PURCHASES');
    const allPurchases = superDataset
      ? superDataset.purchaseInvoices.filter(
          (inv) =>
            !matchedSupplier ||
            inv.supplierId === matchedSupplier.id ||
            (inv.supplier?.name || '').trim().toLowerCase() === matchedSupplier.name.trim().toLowerCase()
        )
      : await prisma.purchaseInvoice.findMany({
          where: {
            userId,
            isInternalSort: false,
            ...(matchedSupplier ? { supplierId: matchedSupplier.id } : {}),
          },
          include: {
            supplier: true,
            items: { include: { product: true } },
          },
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
        });

    const filteredPurchases = allPurchases
      .filter((inv) => inDateRange(inv.invoiceDate, period))
      .filter((inv) =>
        matchedProduct
          ? inv.items.some(
              (it) =>
                it.productId === matchedProduct.id ||
                it.product.name.trim().toLowerCase() === matchedProduct.name.trim().toLowerCase()
            )
          : true
      );

    const totalPurchAmt = round2(filteredPurchases.reduce((s, inv) => s + inv.totalAmount, 0));
    const totalPurchPaid = round2(filteredPurchases.reduce((s, inv) => s + inv.paidAmount, 0));
    const totalPurchDue = round2(filteredPurchases.reduce((s, inv) => s + inv.balanceDue, 0));
    const totalPurchQty = round2(
      filteredPurchases.reduce(
        (s, inv) =>
          s +
          inv.items
            .filter((it) => !matchedProduct || it.productId === matchedProduct.id)
            .reduce((qSum, it) => qSum + it.qtyKg, 0),
        0
      )
    );

    highlights.push(
      { label: lang === 'ml' ? 'ആകെ പർച്ചേസ്' : `Purchases (${period.labelEn})`, value: fmtINR(totalPurchAmt), tone: 'blue' },
      { label: lang === 'ml' ? 'വാങ്ങിയ അളവ്' : 'Purchased Qty', value: fmtKg(totalPurchQty), tone: 'slate' },
      { label: lang === 'ml' ? 'ബാക്കി കൊടുക്കാനുള്ളത്' : 'Payable Balance', value: fmtINR(totalPurchDue), tone: totalPurchDue > 0 ? 'rose' : 'green' }
    );

    const pEn = `Purchases (${period.labelEn}): ${filteredPurchases.length} bill(s), Total Purchased: ${fmtINR(
      totalPurchAmt
    )} (${fmtKg(totalPurchQty)}) • Paid: ${fmtINR(totalPurchPaid)} | Payable Due: ${fmtINR(totalPurchDue)}.`;
    const pMl = `പർച്ചേസ് വിവരങ്ങൾ (${period.labelMl}): ${filteredPurchases.length} ബില്ലുകളിലായി ആകെ ${fmtINR(
      totalPurchAmt
    )} (${fmtKg(totalPurchQty)}) • അടച്ചത്: ${fmtINR(totalPurchPaid)} | ബാക്കി കൊടുക്കാനുള്ളത്: ${fmtINR(totalPurchDue)}.`;
    replySections.push(lang === 'ml' ? pMl : pEn);
    speechSections.push(
      lang === 'ml'
        ? `${period.labelMl} കാലയളവിലെ ആകെ പർച്ചേസ് ${fmtSpokenINR(totalPurchAmt, 'ml')} ആണ്, വാങ്ങിയ അളവ് ${Math.round(totalPurchQty)} കിലോ.`
        : `Purchases for ${period.labelEn} total ${fmtSpokenINR(totalPurchAmt, 'en')} for ${Math.round(totalPurchQty)} KG.`
    );

    if (filteredPurchases.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? 'പർച്ചേസ് ബില്ലുകൾ' : 'Purchase Invoices',
        columns:
          lang === 'ml'
            ? ['തീയതി', 'ബിൽ #', 'സപ്ലയർ', 'ഉൽപ്പന്നം & അളവ്', 'തുക', 'ബാക്കി']
            : ['Date', 'Bill #', 'Supplier', 'Spices & Qty', 'Total', 'Balance Due'],
        rows: filteredPurchases.slice(0, 20).map((inv) => [
          fmtDate(inv.invoiceDate),
          inv.invoiceNumber,
          inv.supplier?.name || 'Supplier',
          inv.items.map((it) => `${it.product.name} (${it.enteredQty} ${it.unit})`).join(', '),
          fmtINR(inv.totalAmount),
          fmtINR(inv.balanceDue),
        ]),
      };
    }
  }

  // 6. INVENTORY STOCK & AVERAGE RATE
  if (wantsInventory) {
    matchedIntents.push('INVENTORY_STOCK');
    const itemsList = matchedProduct ? [matchedProduct] : productsValuation;
    const activeItems = itemsList.filter((p) => p.stockQty > 0.0001 || Boolean(matchedProduct));
    const totalKg = round2(itemsList.reduce((s, p) => s + p.stockQty, 0));
    const totalVal = round2(itemsList.reduce((s, p) => s + (p.fifoStockValue || 0), 0));
    const overallAvg = totalKg > 0.0001 ? round2(totalVal / totalKg) : 0;
    const lowStockItems = productsValuation.filter((p) => p.stockQty <= p.minStockAlert);

    highlights.push(
      { label: lang === 'ml' ? 'നിലവിലെ സ്റ്റോക്ക്' : 'Available Stock', value: fmtKg(totalKg), tone: 'green' },
      { label: lang === 'ml' ? 'ശരാശരി നിരക്ക് / KG' : 'Avg Stock Rate / KG', value: fmtINR(overallAvg), tone: 'blue' },
      { label: lang === 'ml' ? 'സ്റ്റോക്ക് മൂല്യം' : 'Total Stock Value', value: fmtINR(totalVal), tone: 'slate' }
    );

    if (matchedProduct) {
      const en = `Stock for ${matchedProduct.name}: Available ${fmtKg(matchedProduct.stockQty)} • Latest-Lots Average Rate: ${fmtINR(
        matchedProduct.fifoAvgRatePerKg
      )} / KG • Total Stock Value: ${fmtINR(matchedProduct.fifoStockValue)} (${matchedProduct.activeLotsCount} active purchase lot(s)).`;
      const ml = `${matchedProduct.name} സ്റ്റോക്ക് വിവരം: ലഭ്യമായ അളവ് ${fmtKg(
        matchedProduct.stockQty
      )} • ശരാശരി നിരക്ക്: ${fmtINR(matchedProduct.fifoAvgRatePerKg)} / KG • ആകെ സ്റ്റോക്ക് മൂല്യം: ${fmtINR(
        matchedProduct.fifoStockValue
      )} (${matchedProduct.activeLotsCount} ലോട്ടുകൾ).`;
      replySections.push(lang === 'ml' ? ml : en);
      speechSections.push(
        lang === 'ml'
          ? `${matchedProduct.name} ഇപ്പോൾ ${Math.round(matchedProduct.stockQty * 100) / 100} കിലോ സ്റ്റോക്കുണ്ട്. കിലോയ്ക്ക് ശരാശരി വില ${fmtSpokenINR(matchedProduct.fifoAvgRatePerKg, 'ml')} ആണ്.`
          : `${matchedProduct.name} has ${Math.round(matchedProduct.stockQty * 100) / 100} KG in stock at an average rate of ${fmtSpokenINR(matchedProduct.fifoAvgRatePerKg, 'en')} per KG.`
      );
    } else {
      const topLines = activeItems
        .slice(0, 6)
        .map(
          (p) =>
            `• ${p.name}: ${fmtKg(p.stockQty)} @ Avg ${fmtINR(p.fifoAvgRatePerKg)}/KG (Value: ${fmtINR(
              p.fifoStockValue
            )})`
        )
        .join('\n');
      const en = `Spice Inventory Summary: ${fmtKg(totalKg)} total stock worth ${fmtINR(
        totalVal
      )} (Blended Avg Rate: ${fmtINR(overallAvg)}/KG, Low Stock Alerts: ${lowStockItems.length}).\n${topLines}`;
      const ml = `സ്റ്റോക്ക് & ശരാശരി നിരക്ക് വിവരങ്ങൾ: ആകെ ${fmtKg(totalKg)} സ്റ്റോക്ക്, മൂല്യം ${fmtINR(
        totalVal
      )} (ശരാശരി വില: ${fmtINR(overallAvg)}/KG, ലോ സ്റ്റോക്ക് ഇനങ്ങൾ: ${lowStockItems.length}).\n${topLines}`;
      replySections.push(lang === 'ml' ? ml : en);
      speechSections.push(
        lang === 'ml'
          ? `നിലവിൽ ആകെ ${Math.round(totalKg)} കിലോ സ്റ്റോക്ക് ഉണ്ട്, മൂല്യം ${fmtSpokenINR(totalVal, 'ml')} ഉം ശരാശരി കിലോ വില ${fmtSpokenINR(overallAvg, 'ml')} ഉം ആണ്.`
          : `Total inventory is ${Math.round(totalKg)} KG valued at ${fmtSpokenINR(totalVal, 'en')}, with an overall average rate of ${fmtSpokenINR(overallAvg, 'en')} per KG.`
      );
    }

    const stockTbl: AssistantTable = {
      title: lang === 'ml' ? 'സ്റ്റോക്കും ശരാശരി നിരക്കും' : 'Live Spice Stock & Average Rates',
      columns:
        lang === 'ml'
          ? ['ഇനം', 'വിഭാഗം', 'സ്റ്റോക്ക് (KG)', 'ശരാശരി നിരക്ക് / KG', 'സ്റ്റോക്ക് മൂല്യം', 'ലോട്ടുകൾ']
          : ['Spice Name', 'Category', 'Stock (KG)', 'Avg Rate / KG', 'Stock Value', 'Active Lots'],
      rows: (activeItems.length > 0 ? activeItems : itemsList).slice(0, 20).map((p) => [
        p.name,
        p.category,
        fmtKg(p.stockQty),
        fmtINR(p.fifoAvgRatePerKg),
        fmtINR(p.fifoStockValue),
        String(p.activeLotsCount),
      ]),
    };
    if (!primaryTable) primaryTable = stockTbl;
    else if (!secondaryTable) secondaryTable = stockTbl;
  }

  // 7. OPERATING EXPENSES (MONTH-BASED)
  if (wantsExpenses) {
    matchedIntents.push('EXPENSES');
    const allExpenses = await prisma.expense.findMany({
      where: { userId },
      include: { account: true },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
    const scopedExpenses = allExpenses.filter((e) => inDateRange(e.date, period));
    const totalExp = round2(scopedExpenses.reduce((s, e) => s + e.amount, 0));

    const catMap = new Map<string, number>();
    for (const e of scopedExpenses) {
      catMap.set(e.category, round2((catMap.get(e.category) || 0) + e.amount));
    }
    const catSummary = Array.from(catMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([c, amt]) => `• ${c}: ${fmtINR(amt)}`)
      .join('\n');

    highlights.push({
      label: lang === 'ml' ? 'ബിസിനസ്സ് ചെലവുകൾ' : `Operating Expenses (${period.labelEn})`,
      value: fmtINR(totalExp),
      tone: 'amber',
    });

    replySections.push(
      `${
        lang === 'ml'
          ? `ബിസിനസ്സ് ചെലവുകൾ (${period.labelMl}) — ആകെ ${fmtINR(totalExp)} (${scopedExpenses.length} എൻട്രികൾ):`
          : `Operating Expenses (${period.labelEn}) — Total ${fmtINR(totalExp)} (${scopedExpenses.length} entry/entries):`
      }${catSummary ? `\n${catSummary}` : ''}`
    );
    speechSections.push(
      lang === 'ml'
        ? `${period.labelMl} കാലയളവിലെ ആകെ ബിസിനസ്സ് ചെലവ് ${fmtSpokenINR(totalExp, 'ml')} ആണ്.`
        : `Total operating expenses for ${period.labelEn} are ${fmtSpokenINR(totalExp, 'en')}.`
    );

    if (scopedExpenses.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? 'ചെലവ് വിവരങ്ങൾ' : 'Operating Expenses Breakdown',
        columns:
          lang === 'ml'
            ? ['തീയതി', 'വൗച്ചർ #', 'വിഭാഗം', 'അക്കൗണ്ട്', 'കുറിപ്പ്', 'തുക']
            : ['Date', 'Voucher #', 'Category', 'Paid From', 'Notes', 'Amount'],
        rows: scopedExpenses.slice(0, 20).map((e) => [
          fmtDate(e.date),
          e.expenseNumber,
          e.category,
          e.account.name,
          e.notes || '—',
          fmtINR(e.amount),
        ]),
      };
    }
  }

  // 8. PROFIT & LOSS (MONTH-BASED)
  if (wantsProfit) {
    matchedIntents.push('PROFIT_PNL');
    const [pnl, analytics] = await Promise.all([
      isSuper ? getSuperAdminProfitAndLoss(userId, period.startStr, period.endStr) : getProfitAndLoss(userId, period.startStr, period.endStr),
      isSuper ? getSuperAdminMonthlyProfitVsWithdrawal(userId) : getMonthlyProfitVsWithdrawal(userId),
    ]);

    highlights.push(
      { label: lang === 'ml' ? 'അറ്റാദായം (Net Profit)' : `Net Profit (${period.labelEn})`, value: fmtINR(pnl.netProfit), tone: pnl.netProfit >= 0 ? 'green' : 'rose' },
      { label: lang === 'ml' ? 'ഗ്രോസ് പ്രോഫിറ്റ്' : 'Gross Profit', value: `${fmtINR(pnl.grossProfit)} (${pnl.grossMarginPercent}%)`, tone: 'blue' }
    );

    const pEn = `Profit & Loss (${period.labelEn}): Gross Sales ${fmtINR(pnl.grossSales)} - COGS ${fmtINR(
      pnl.cogs
    )} = Gross Profit ${fmtINR(pnl.grossProfit)} (${pnl.grossMarginPercent}%). Less Expenses ${fmtINR(
      pnl.operatingExpenses
    )} = Net Profit ${fmtINR(pnl.netProfit)} (${pnl.netMarginPercent}%). Owner Drawings: ${fmtINR(
      pnl.ownerDrawingsMemo
    )} | Retained Surplus: ${fmtINR(pnl.retainedSurplusAfterDrawings)}.`;
    const pMl = `ലാഭനഷ്ട കണക്ക് (${period.labelMl}): ആകെ വിൽപ്പന ${fmtINR(pnl.grossSales)} - COGS ${fmtINR(
      pnl.cogs
    )} = ഗ്രോസ് പ്രോഫിറ്റ് ${fmtINR(pnl.grossProfit)} (${pnl.grossMarginPercent}%). ചെലവുകൾ ${fmtINR(
      pnl.operatingExpenses
    )} കുറച്ചാൽ അറ്റാദായം ${fmtINR(pnl.netProfit)} (${pnl.netMarginPercent}%). വിത്ഡ്രോവൽ: ${fmtINR(
      pnl.ownerDrawingsMemo
    )} | ബാക്കി മിച്ചം: ${fmtINR(pnl.retainedSurplusAfterDrawings)}.`;

    replySections.push(lang === 'ml' ? pMl : pEn);
    speechSections.push(
      lang === 'ml'
        ? `${period.labelMl} കാലയളവിലെ ആകെ വിൽപ്പന ${fmtSpokenINR(pnl.grossSales, 'ml')} ഉം അറ്റാദായം ${fmtSpokenINR(pnl.netProfit, 'ml')} ഉം ആണ്.`
        : `Net profit for ${period.labelEn} is ${fmtSpokenINR(pnl.netProfit, 'en')} on gross sales of ${fmtSpokenINR(pnl.grossSales, 'en')}.`
    );

    if (analytics.monthly.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? 'മാസം തോറുമുള്ള ലാഭവും വിത്ഡ്രോവലും' : 'Monthly Profit vs. Withdrawals',
        columns:
          lang === 'ml'
            ? ['മാസം', 'വിൽപ്പന', 'ചെലവ്', 'അറ്റാദായം', 'വിത്ഡ്രോവൽ', 'മിച്ചം']
            : ['Month', 'Sales', 'Expenses', 'Net Profit', 'Drawings', 'Retained'],
        rows: [...analytics.monthly]
          .reverse()
          .map((m) => [
            m.monthLabel,
            fmtINR(m.totalSales),
            fmtINR(m.operatingExpenses),
            fmtINR(m.netProfit),
            fmtINR(m.ownerWithdrawals),
            fmtINR(m.retainedSurplus),
          ]),
      };
    }
  }

  // 9. CASH & CAPITAL LEDGER
  if (wantsCashCapital) {
    matchedIntents.push('CASH_CAPITAL');
    const cash = isSuper ? await getSuperAdminCashSummaryAndLedger(userId) : await getCashSummaryAndLedger(userId);
    const scopedCashLedger = cash.ledger.filter((r) => inDateRange(r.date, period));

    highlights.push(
      { label: lang === 'ml' ? 'ക്യാഷ് ഇൻ ഹാൻഡ്' : 'Cash in Hand', value: fmtINR(cash.cashInHand), tone: 'green' },
      { label: lang === 'ml' ? 'ബാങ്ക് / UPI' : 'Bank / UPI', value: fmtINR(cash.bankBalance), tone: 'blue' },
      { label: lang === 'ml' ? 'ആകെ മൂലധനം' : 'Total Capital', value: fmtINR(cash.totalCapitalAmount), tone: 'slate' }
    );

    const cEn = `Cash & Capital Breakdown: Cash in Hand ${fmtINR(cash.cashInHand)} + Bank/UPI ${fmtINR(
      cash.bankBalance
    )} + Sales Due ${fmtINR(cash.salesDue)} - Purchase Due ${fmtINR(cash.purchaseDue)} - Customer Advance ${fmtINR(
      cash.salesAdvance
    )} + Supplier Advance ${fmtINR(cash.purchaseAdvance)} + Stock Value ${fmtINR(cash.stockValue)} = Total Capital ${fmtINR(
      cash.totalCapitalAmount
    )}.`;
    const cMl = `ക്യാഷ് & മൂലധന വിവരങ്ങൾ: കയ്യിലുള്ള പണം ${fmtINR(cash.cashInHand)} + ബാങ്ക്/UPI ${fmtINR(
      cash.bankBalance
    )} + കിട്ടാനുള്ളത് ${fmtINR(cash.salesDue)} - കൊടുക്കാനുള്ളത് ${fmtINR(
      cash.purchaseDue
    )} - കസ്റ്റമർ അഡ്വാൻസ് ${fmtINR(cash.salesAdvance)} + സപ്ലയർ അഡ്വാൻസ് ${fmtINR(
      cash.purchaseAdvance
    )} + സ്റ്റോക്ക് മൂല്യം ${fmtINR(cash.stockValue)} = ആകെ മൂലധനം ${fmtINR(cash.totalCapitalAmount)}.`;
    replySections.push(lang === 'ml' ? cMl : cEn);
    speechSections.push(
      lang === 'ml'
        ? `നിലവിൽ കയ്യിലുള്ള പണം ${fmtSpokenINR(cash.cashInHand, 'ml')}, ബാങ്കിൽ ${fmtSpokenINR(cash.bankBalance, 'ml')}, ആകെ മൂലധനം ${fmtSpokenINR(cash.totalCapitalAmount, 'ml')} ആണ്.`
        : `Cash in hand is ${fmtSpokenINR(cash.cashInHand, 'en')}, bank balance is ${fmtSpokenINR(cash.bankBalance, 'en')}, and total capital is ${fmtSpokenINR(cash.totalCapitalAmount, 'en')}.`
    );

    if (scopedCashLedger.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? `ക്യാഷ് ലെഡ്ജർ (${period.labelMl})` : `Cash Ledger (${period.labelEn})`,
        columns:
          lang === 'ml'
            ? ['തീയതി', 'വൗച്ചർ', 'അക്കൗണ്ട്', 'വിവരണം', 'വരവ് (+)', 'ചെലവ് (-)']
            : ['Date', 'Voucher #', 'Account', 'Description', 'Cash In (+)', 'Cash Out (-)'],
        rows: scopedCashLedger.slice(0, 20).map((r) => [
          fmtDate(r.date),
          r.voucherNumber,
          r.accountName,
          r.description,
          r.inflow > 0 ? fmtINR(r.inflow) : '—',
          r.outflow > 0 ? fmtINR(r.outflow) : '—',
        ]),
      };
    }
  }

  // 10. TRIAL BALANCE
  if (wantsTrialBalance) {
    matchedIntents.push('TRIAL_BALANCE');
    const tb = isSuper ? await getSuperAdminTrialBalance(userId) : await getTrialBalance(userId);
    highlights.push(
      { label: lang === 'ml' ? 'ആകെ ഡെബിറ്റ്' : 'Total Debits', value: fmtINR(tb.totalDebit), tone: 'green' },
      { label: lang === 'ml' ? 'ആകെ ക്രെഡിറ്റ്' : 'Total Credits', value: fmtINR(tb.totalCredit), tone: 'green' },
      { label: lang === 'ml' ? 'ബാലൻസ് നില' : 'Status', value: tb.isBalanced ? '100% BALANCED' : 'DIFF', tone: tb.isBalanced ? 'green' : 'rose' }
    );
    const tbEn = `Trial Balance is ${tb.isBalanced ? '100% balanced' : 'unbalanced'}: Total Debits ${fmtINR(
      tb.totalDebit
    )} = Total Credits ${fmtINR(tb.totalCredit)}.`;
    const tbMl = `ട്രയൽ ബാലൻസ് ${tb.isBalanced ? '100% കൃത്യമാണ്' : 'വ്യത്യാസമുണ്ട്'}: ആകെ ഡെബിറ്റ് ${fmtINR(
      tb.totalDebit
    )} = ആകെ ക്രെഡിറ്റ് ${fmtINR(tb.totalCredit)}.`;
    replySections.push(lang === 'ml' ? tbMl : tbEn);
    speechSections.push(lang === 'ml' ? tbMl : tbEn);

    if (!primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? 'ട്രയൽ ബാലൻസ് അക്കൗണ്ടുകൾ' : 'Trial Balance Accounts',
        columns: lang === 'ml' ? ['കോഡ്', 'അക്കൗണ്ട്', 'വിഭാഗം', 'ഡെബിറ്റ്', 'ക്രെഡിറ്റ്'] : ['Code', 'Account', 'Type', 'Debit', 'Credit'],
        rows: tb.rows.map((r) => [
          r.code,
          r.name,
          r.type,
          r.debitBalance > 0 ? fmtINR(r.debitBalance) : '—',
          r.creditBalance > 0 ? fmtINR(r.creditBalance) : '—',
        ]),
      };
    }
  }

  // 11. JOURNAL ENTRIES
  if (wantsJournal) {
    matchedIntents.push('JOURNAL');
    const jData = isSuper
      ? await getSuperAdminJournalEntries(userId, {
          startDate: period.startStr,
          endDate: period.endStr,
        })
      : await getJournalEntries(userId, {
          startDate: period.startStr,
          endDate: period.endStr,
        });
    highlights.push(
      { label: lang === 'ml' ? 'വൗച്ചറുകൾ' : 'Journal Vouchers', value: String(jData.summary.count), tone: 'blue' },
      { label: lang === 'ml' ? 'ആകെ ഡെബിറ്റ് / ക്രെഡിറ്റ്' : 'Total Debits = Credits', value: fmtINR(jData.summary.totalDebit), tone: jData.summary.isBalanced ? 'green' : 'rose' }
    );
    const jEn = `Journal Entries (${period.labelEn}): ${jData.summary.count} voucher(s), Total Debits ${fmtINR(
      jData.summary.totalDebit
    )} = Total Credits ${fmtINR(jData.summary.totalCredit)}.`;
    const jMl = `ജേണൽ എൻട്രികൾ (${period.labelMl}): ${jData.summary.count} വൗച്ചറുകൾ, ആകെ തുക ${fmtINR(
      jData.summary.totalDebit
    )}.`;
    replySections.push(lang === 'ml' ? jMl : jEn);
    speechSections.push(lang === 'ml' ? jMl : jEn);

    if (jData.entries.length > 0 && !primaryTable) {
      primaryTable = {
        title: lang === 'ml' ? `ജേണൽ വൗച്ചറുകൾ (${period.labelMl})` : `Journal Entries (${period.labelEn})`,
        columns: lang === 'ml' ? ['തീയതി', 'വൗച്ചർ #', 'വിഭാഗം', 'വിവരണം', 'തുക'] : ['Date', 'Voucher #', 'Type', 'Description', 'Amount'],
        rows: jData.entries.slice(0, 20).map((e) => [
          fmtDate(e.date),
          e.voucherNumber,
          e.referenceType,
          e.description,
          fmtINR(e.totalDebit),
        ]),
      };
    }
  }

  // 12. GREETING OR GENERAL OVERVIEW FALLBACK
  if (matchedIntents.length === 0) {
    matchedIntents.push(isGreeting ? 'GREETING_OVERVIEW' : 'OVERVIEW');
    const [cash, pnl] = await Promise.all([
      isSuper ? getSuperAdminCashSummaryAndLedger(userId) : getCashSummaryAndLedger(userId),
      isSuper ? getSuperAdminProfitAndLoss(userId, period.startStr, period.endStr) : getProfitAndLoss(userId, period.startStr, period.endStr),
    ]);
    const totalStockKg = round2(productsValuation.reduce((s, p) => s + p.stockQty, 0));
    const avgRate = totalStockKg > 0 ? round2(cash.stockValue / totalStockKg) : 0;

    highlights.push(
      { label: lang === 'ml' ? 'ക്യാഷ് & ബാങ്ക്' : 'Liquid Cash', value: fmtINR(cash.totalLiquidCash), tone: 'green' },
      { label: lang === 'ml' ? 'ആകെ മൂലധനം' : 'Total Capital', value: fmtINR(cash.totalCapitalAmount), tone: 'blue' },
      { label: lang === 'ml' ? 'കസ്റ്റമർ / സപ്ലയർ ബാക്കി' : 'Recv / Pay Due', value: `${fmtINR(cash.salesDue)} / ${fmtINR(cash.purchaseDue)}`, tone: 'amber' },
      { label: lang === 'ml' ? 'സ്റ്റോക്ക് & ശരാശരി' : 'Stock & Avg Rate', value: `${fmtKg(totalStockKg)} @ ${fmtINR(avgRate)}/KG`, tone: 'slate' }
    );

    const ovEn = `• Cash & Capital: Liquid Funds ${fmtINR(cash.totalLiquidCash)} | Total Capital ${fmtINR(
      cash.totalCapitalAmount
    )}\n• Customer Funds & Pending: Pending ${fmtINR(cash.salesDue)} | Customer Advance ${fmtINR(
      cash.salesAdvance
    )}\n• Supplier Funds & Pending: Pending ${fmtINR(cash.purchaseDue)} | Supplier Advance ${fmtINR(
      cash.purchaseAdvance
    )}\n• Sales & Profit (${period.labelEn}): Total Sales ${fmtINR(pnl.grossSales)} | Net Profit ${fmtINR(
      pnl.netProfit
    )} | Drawings ${fmtINR(pnl.ownerDrawingsMemo)}\n• Stock & Avg Rate: ${fmtKg(totalStockKg)} worth ${fmtINR(
      cash.stockValue
    )} (Avg ${fmtINR(avgRate)}/KG).\n\nFeel free to ask me about any specific month, customer, supplier, partner, or spice!`;

    const ovMl = `• ക്യാഷ് & മൂലധനം: കയ്യിലും ബാങ്കിലുമായി ${fmtINR(cash.totalLiquidCash)} | ആകെ മൂലധനം ${fmtINR(
      cash.totalCapitalAmount
    )}\n• കസ്റ്റമർ ഫണ്ട് & പെൻഡിംഗ്: കിട്ടാനുള്ളത് ${fmtINR(cash.salesDue)} | അഡ്വാൻസ് ഫണ്ട് ${fmtINR(
      cash.salesAdvance
    )}\n• സപ്ലയർ ഫണ്ട് & പെൻഡിംഗ്: കൊടുക്കാനുള്ളത് ${fmtINR(cash.purchaseDue)} | അഡ്വാൻസ് ഫണ്ട് ${fmtINR(
      cash.purchaseAdvance
    )}\n• വിൽപ്പനയും ലാഭവും (${period.labelMl}): ആകെ വിൽപ്പന ${fmtINR(pnl.grossSales)} | അറ്റാദായം ${fmtINR(
      pnl.netProfit
    )} | വിത്ഡ്രോവൽ ${fmtINR(pnl.ownerDrawingsMemo)}\n• സ്റ്റോക്കും ശരാശരി വിലയും: ${fmtKg(totalStockKg)} (${fmtINR(
      cash.stockValue
    )}, ശരാശരി ${fmtINR(avgRate)}/KG).\n\nഏതെങ്കിലും മാസത്തെ കണക്കോ കസ്റ്റമർ/സപ്ലയർ/പാർട്ണർ വിവരങ്ങളോ വേണമെങ്കിൽ ചോദിക്കൂ!`;

    replySections.push(lang === 'ml' ? ovMl : ovEn);
    speechSections.push(
      lang === 'ml'
        ? `നമസ്കാരം! നിലവിൽ കയ്യിലുള്ള പണം ${fmtSpokenINR(cash.totalLiquidCash, 'ml')}, ആകെ മൂലധനം ${fmtSpokenINR(cash.totalCapitalAmount, 'ml')}, കസ്റ്റമർ പെൻഡിംഗ് ${fmtSpokenINR(cash.salesDue, 'ml')}, സപ്ലയർ പെൻഡിംഗ് ${fmtSpokenINR(cash.purchaseDue, 'ml')} ആണ്.`
        : `Hi, I am Nihal. Currently liquid cash is ${fmtSpokenINR(cash.totalLiquidCash, 'en')}, total capital is ${fmtSpokenINR(cash.totalCapitalAmount, 'en')}, customer pending is ${fmtSpokenINR(cash.salesDue, 'en')}, and supplier pending is ${fmtSpokenINR(cash.purchaseDue, 'en')}.`
    );
  }

  const finalReply = `${lang === 'ml' ? humanIntroMl : humanIntroEn}\n\n${replySections.join('\n\n')}`;
  const finalSpeech = isGreeting
    ? speechSections.join(' ')
    : `${lang === 'ml' ? '' : ''}${speechSections.join(' ')}`;

  return {
    language: lang,
    intent: matchedIntents.join('+'),
    periodLabel: lang === 'ml' ? period.labelMl : period.labelEn,
    reply: finalReply,
    speechText: finalSpeech,
    highlights,
    table: primaryTable,
    secondaryTable,
    suggestions: defaultSuggestions(lang),
  };
}
