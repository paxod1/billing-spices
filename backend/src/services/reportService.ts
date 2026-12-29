Work on the `billing-spices-main` project in the workspace.

### STRICT GIT RULE (NO AUTO-PUSH / NO AUTO-COMMIT)
- Do NOT run `git push`, `git commit`, or any Git remote/branch mutation commands.
- Leave all edits as local working-tree changes so I can review, test, and push manually.
- At the end, output a clear **Created & Modified Changes Summary** (exact file paths, what changed in each file, backend/frontend math fixes, and any manual verification steps).

### 1. Growth Chart Fix (Single-Line Primary Growth + Accurate Data)
In `frontend/src/components/charts/DashboardChart.tsx`, `frontend/src/components/charts/AnalyticsChart.tsx`, and `frontend/src/app/page.tsx` (backed by `backend/src/services/reportService.ts` and `backend/src/routes/reportRoutes.ts`):
- Replace the cluttered multi-line overlap in **Company Growth & Drawings Trend Line** with a **single primary growth line** by default (e.g., `Sales Revenue` or `Net Profit`), plus a compact series toggle (`Revenue`, `Net Profit`, `Operating Exp.`, `Owner Drawings`) so one line clearly communicates company growth at a glance.
- Keep `Operating Exp.` and `Owner Drawings` as optional toggleable/dashed overlay series (or in the tooltip/breakdown) rather than flat overlapping lines along `₹0`.
- Fix month bucketing and negative-value scaling so months with zero activity don't distort curves, and tooltips display exact INR formatting (`format.ts`), month label, and `Filed + Unfiled` context where applicable.

### 2. Dashboard UI Redesign & Data Accuracy
Redesign `frontend/src/app/page.tsx` (and coordinate with `AppShell.tsx`, `globals.css`, and `GstFilingControl.tsx` where needed):
- Use a crisp, high-readability spice-trading executive layout: clean white surfaces (`#ffffff`) with restrained botanical green accents (`#689D4B` / `#556B2F`), clear KPI hierarchy, and scannable spacing.
- Ensure every dashboard KPI, stock summary, profit/loss figure, and GST callout pulls from a single consistent source of truth (`reportService.ts` / `salesService.ts` / `purchaseService.ts` / `inventoryService.ts` / `cashService.ts`):
  - Separate **Sales Output GST**, **Purchase Input GST Credit**, **Net GST Payable / Excess ITC Carry-Forward**, and **Stock Valuation** so users never confuse GST credit with cash owed or profit.
  - Keep `Filed Only` vs `Filed + Unfiled` consistency aligned with `GstFilingControl.tsx`.

### 3. Final Output Required
- Exact list of **created and modified files**
- Brief explanation of the **data/calculation fixes**
- Exact local build/typecheck commands to run before my manual `git add` / `git commit` / `git push`import { prisma } from '../lib/prisma';
import { ACCOUNT_CODES, round2 } from '../utils/accounting';

export async function getJournalEntries(
  userId: number,
  filters?: {
    referenceType?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }
) {
  const where: Record<string, unknown> = { userId };

  if (filters?.referenceType && filters.referenceType !== 'ALL') {
    where.referenceType = filters.referenceType;
  }
  if (filters?.startDate || filters?.endDate) {
    where.date = {
      ...(filters.startDate ? { gte: new Date(filters.startDate) } : {}),
      ...(filters.endDate ? { lte: new Date(new Date(filters.endDate).setHours(23, 59, 59, 999)) } : {}),
    };
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { voucherNumber: { contains: q } },
      { description: { contains: q } },
      { referenceId: { contains: q } },
    ];
  }

  const entries = await prisma.journalEntry.findMany({
    where,
    include: {
      lines: {
        include: { account: true },
        orderBy: { id: 'asc' },
      },
    },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
  });

  const totalDebit = round2(entries.reduce((s, e) => s + e.totalDebit, 0));
  const totalCredit = round2(entries.reduce((s, e) => s + e.totalCredit, 0));

  return {
    entries,
    summary: {
      count: entries.length,
      totalDebit,
      totalCredit,
      isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
    },
  };
}

export async function getTrialBalance(userId: number) {
  const accounts = await prisma.account.findMany({
    where: { userId },
    include: {
      journalLines: {
        select: { debit: true, credit: true },
      },
    },
    orderBy: { code: 'asc' },
  });

  let totalDebit = 0;
  let totalCredit = 0;

  const rows = accounts.map((acc) => {
    const sumDebit = round2(acc.journalLines.reduce((s, l) => s + l.debit, 0));
    const sumCredit = round2(acc.journalLines.reduce((s, l) => s + l.credit, 0));
    const net = round2(sumDebit - sumCredit);

    const debitBalance = net > 0 ? net : 0;
    const creditBalance = net < 0 ? Math.abs(net) : 0;

    totalDebit = round2(totalDebit + debitBalance);
    totalCredit = round2(totalCredit + creditBalance);

    return {
      id: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      normalBalance: acc.normalBalance,
      cachedBalance: round2(acc.balance),
      totalDebitsPosted: sumDebit,
      totalCreditsPosted: sumCredit,
      debitBalance,
      creditBalance,
    };
  });

  return {
    rows,
    totalDebit,
    totalCredit,
    difference: round2(totalDebit - totalCredit),
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
  };
}

export async function getProfitAndLoss(userId: number, startDate?: string, endDate?: string) {
  const dateFilter =
    startDate || endDate
      ? {
          ...(startDate ? { gte: new Date(startDate) } : {}),
          ...(endDate ? { lte: new Date(new Date(endDate).setHours(23, 59, 59, 999)) } : {}),
        }
      : undefined;

  const lines = await prisma.journalLine.findMany({
    where: {
      journalEntry: {
        userId,
        ...(dateFilter ? { date: dateFilter } : {}),
      },
    },
    include: { account: true, journalEntry: true },
  });

  let grossSales = 0;
  let cogs = 0;
  let operatingExpenses = 0;
  let ownerDrawings = 0;

  for (const l of lines) {
    if (l.account.code === ACCOUNT_CODES.SALES_REVENUE) {
      grossSales = round2(grossSales + l.credit - l.debit);
    } else if (l.account.code === ACCOUNT_CODES.COGS) {
      cogs = round2(cogs + l.debit - l.credit);
    } else if (l.account.code === ACCOUNT_CODES.OPERATING_EXPENSES) {
      operatingExpenses = round2(operatingExpenses + l.debit - l.credit);
    } else if (l.account.code === ACCOUNT_CODES.OWNER_DRAWINGS) {
      ownerDrawings = round2(ownerDrawings + l.debit - l.credit);
    }
  }

  const expenses = await prisma.expense.findMany({
    where: {
      userId,
      ...(dateFilter ? { date: dateFilter } : {}),
    },
    select: { category: true, amount: true },
  });

  const categoryMap = new Map<string, number>();
  for (const exp of expenses) {
    categoryMap.set(exp.category, round2((categoryMap.get(exp.category) || 0) + exp.amount));
  }
  for (const l of lines) {
    if (
      l.account.code === ACCOUNT_CODES.OPERATING_EXPENSES &&
      (l.journalEntry.referenceType === 'STOCK_LOSS' || l.journalEntry.referenceType === 'STOCK_GAIN')
    ) {
      const amt = round2(l.debit - l.credit);
      categoryMap.set(
        'Stock Loss / Wastage (Adjustments)',
        round2((categoryMap.get('Stock Loss / Wastage (Adjustments)') || 0) + amt)
      );
    }
  }

  const expenseBreakdown = Array.from(categoryMap.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const grossProfit = round2(grossSales - cogs);
  const netProfit = round2(grossProfit - operatingExpenses);
  const grossMarginPercent = grossSales > 0 ? round2((grossProfit / grossSales) * 100) : 0;
  const netMarginPercent = grossSales > 0 ? round2((netProfit / grossSales) * 100) : 0;

  return {
    period: {
      startDate: startDate || null,
      endDate: endDate || null,
    },
    grossSales,
    cogs,
    grossProfit,
    grossMarginPercent,
    operatingExpenses,
    expenseBreakdown,
    netProfit,
    netMarginPercent,
    ownerDrawingsMemo: ownerDrawings,
    retainedSurplusAfterDrawings: round2(netProfit - ownerDrawings),
  };
}

export async function getDashboardSummary(userId: number) {
  const [
    accounts,
    products,
    pendingSales,
    pendingPurchases,
    recentJournals,
    salesInvoices,
    expenses,
    drawings,
    stockLossLines,
  ] = await Promise.all([
    prisma.account.findMany({ where: { userId } }),
    prisma.product.findMany({ where: { userId, isActive: true }, orderBy: { stockQty: 'asc' } }),
    prisma.salesInvoice.findMany({
      where: { userId, balanceDue: { gt: 0 } },
      include: { customer: true },
      orderBy: { invoiceDate: 'desc' },
    }),
    prisma.purchaseInvoice.findMany({
      where: { userId, isInternalSort: false, balanceDue: { gt: 0 } },
      include: { supplier: true },
      orderBy: { invoiceDate: 'desc' },
    }),
    prisma.journalEntry.findMany({
      where: { userId },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: 8,
    }),
    prisma.salesInvoice.findMany({
      where: { userId },
      select: { invoiceDate: true, subtotal: true, totalAmount: true, totalCogs: true },
    }),
    prisma.expense.findMany({ where: { userId }, select: { date: true, amount: true } }),
    prisma.ownerDrawing.findMany({ where: { userId }, select: { date: true, amount: true } }),
    prisma.journalLine.findMany({
      where: {
        account: { userId, code: ACCOUNT_CODES.OPERATING_EXPENSES },
        journalEntry: { userId, referenceType: { in: ['STOCK_LOSS', 'STOCK_GAIN'] } },
      },
      include: { journalEntry: { select: { date: true } } },
    }),
  ]);

  const accMap = new Map(accounts.map((a) => [a.code, round2(a.balance)]));
  const cashInHand = accMap.get(ACCOUNT_CODES.CASH_IN_HAND) ?? 0;
  const bankBalance = accMap.get(ACCOUNT_CODES.BANK_UPI) ?? 0;
  const totalCash = round2(cashInHand + bankBalance);
  const accountsReceivable = accMap.get(ACCOUNT_CODES.ACCOUNTS_RECEIVABLE) ?? 0;
  const accountsPayable = accMap.get(ACCOUNT_CODES.ACCOUNTS_PAYABLE) ?? 0;
  const inventoryLedgerValue = accMap.get(ACCOUNT_CODES.INVENTORY_ASSET) ?? 0;

  const totalStockKg = round2(products.reduce((s, p) => s + p.stockQty, 0));
  const lowStockProducts = products.filter((p) => p.stockQty <= p.minStockAlert).slice(0, 6);
  const stockWatchlist = products.slice(0, 6);

  const now = new Date();
  const curMonth = now.getMonth();
  const curYear = now.getFullYear();

  const isCurrentMonth = (d: Date) => {
    const dt = new Date(d);
    return dt.getMonth() === curMonth && dt.getFullYear() === curYear;
  };

  const monthlySales = round2(
    salesInvoices.filter((s) => isCurrentMonth(s.invoiceDate)).reduce((sum, s) => sum + s.subtotal, 0)
  );
  const monthlyCogs = round2(
    salesInvoices.filter((s) => isCurrentMonth(s.invoiceDate)).reduce((sum, s) => sum + s.totalCogs, 0)
  );
  const monthlyStockLoss = round2(
    stockLossLines
      .filter((l) => isCurrentMonth(l.journalEntry.date))
      .reduce((sum, l) => sum + (l.debit - l.credit), 0)
  );
  const monthlyExpenses = round2(
    expenses.filter((e) => isCurrentMonth(e.date)).reduce((sum, e) => sum + e.amount, 0) +
      monthlyStockLoss
  );
  const monthlyDrawings = round2(
    drawings.filter((d) => isCurrentMonth(d.date)).reduce((sum, d) => sum + d.amount, 0)
  );
  const monthlyNetProfit = round2(monthlySales - monthlyCogs - monthlyExpenses);

  const monthBuckets = new Map<
    string,
    { monthKey: string; label: string; sales: number; expenses: number; profit: number; drawings: number }
  >();

  const touchBucket = (dt: Date) => {
    const d = new Date(dt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!monthBuckets.has(key)) {
      monthBuckets.set(key, {
        monthKey: key,
        label: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
        sales: 0,
        expenses: 0,
        profit: 0,
        drawings: 0,
      });
    }
    return monthBuckets.get(key)!;
  };

  for (const s of salesInvoices) {
    const b = touchBucket(s.invoiceDate);
    b.sales = round2(b.sales + s.subtotal);
    b.profit = round2(b.profit + s.subtotal - s.totalCogs);
  }
  for (const e of expenses) {
    const b = touchBucket(e.date);
    b.expenses = round2(b.expenses + e.amount);
    b.profit = round2(b.profit - e.amount);
  }
  for (const sl of stockLossLines) {
    const amt = round2(sl.debit - sl.credit);
    const b = touchBucket(sl.journalEntry.date);
    b.expenses = round2(b.expenses + amt);
    b.profit = round2(b.profit - amt);
  }
  for (const d of drawings) {
    const b = touchBucket(d.date);
    b.drawings = round2(b.drawings + d.amount);
  }

  const chartSeries = Array.from(monthBuckets.values()).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );

  return {
    kpis: {
      cashInHand,
      bankBalance,
      totalCash,
      inventoryValue: inventoryLedgerValue,
      totalStockKg,
      accountsReceivable,
      accountsPayable,
      monthlySales,
      monthlyNetProfit,
      monthlyDrawings,
      totalProducts: products.length,
    },
    lowStockProducts,
    stockWatchlist,
    pendingReceivables: pendingSales.slice(0, 5),
    pendingPayables: pendingPurchases.slice(0, 5),
    recentJournals,
    chartSeries,
    needsOpeningCashSetup: totalCash === 0 && recentJournals.length === 0,
  };
}
