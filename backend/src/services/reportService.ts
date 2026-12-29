import { prisma } from '../lib/prisma';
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
    allPurchases,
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
      select: {
        invoiceDate: true,
        subtotal: true,
        taxAmount: true,
        totalAmount: true,
        totalCogs: true,
        withTax: true,
        taxType: true,
        gstFiled: true,
      },
    }),
    prisma.purchaseInvoice.findMany({
      where: { userId, isInternalSort: false },
      select: {
        invoiceDate: true,
        subtotal: true,
        taxAmount: true,
        totalAmount: true,
        withTax: true,
        taxType: true,
        gstFiled: true,
      },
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

  // Daily breakdown per month for Current Month / single-month growth trend
  const dailyBuckets = new Map<
    string,
    {
      dayKey: string;
      monthKey: string;
      label: string;
      sales: number;
      expenses: number;
      profit: number;
      drawings: number;
    }
  >();

  const touchDay = (dt: Date) => {
    const d = new Date(dt);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const monthKey = `${y}-${m}`;
    const dayKey = `${monthKey}-${day}`;
    if (!dailyBuckets.has(dayKey)) {
      dailyBuckets.set(dayKey, {
        dayKey,
        monthKey,
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        sales: 0,
        expenses: 0,
        profit: 0,
        drawings: 0,
      });
    }
    return dailyBuckets.get(dayKey)!;
  };

  for (const s of salesInvoices) {
    const db = touchDay(s.invoiceDate);
    db.sales = round2(db.sales + s.subtotal);
    db.profit = round2(db.profit + s.subtotal - s.totalCogs);
  }
  for (const e of expenses) {
    const db = touchDay(e.date);
    db.expenses = round2(db.expenses + e.amount);
    db.profit = round2(db.profit - e.amount);
  }
  for (const sl of stockLossLines) {
    const amt = round2(sl.debit - sl.credit);
    const db = touchDay(sl.journalEntry.date);
    db.expenses = round2(db.expenses + amt);
    db.profit = round2(db.profit - amt);
  }
  for (const d of drawings) {
    const db = touchDay(d.date);
    db.drawings = round2(db.drawings + d.amount);
  }

  const dailySeries = Array.from(dailyBuckets.values()).sort((a, b) =>
    a.dayKey.localeCompare(b.dayKey)
  );

  // Filed + Unfiled GST Estimate & ITC Summary
  const taxSales = salesInvoices.filter((s) => s.withTax);
  const taxPurchases = allPurchases.filter((p) => p.withTax);

  const totalSalesGst = round2(taxSales.reduce((sum, s) => sum + s.taxAmount, 0));
  const totalPurchaseGst = round2(taxPurchases.reduce((sum, p) => sum + p.taxAmount, 0));
  const filedSalesGst = round2(
    taxSales.filter((s) => s.gstFiled).reduce((sum, s) => sum + s.taxAmount, 0)
  );
  const filedPurchaseGst = round2(
    taxPurchases.filter((p) => p.gstFiled).reduce((sum, p) => sum + p.taxAmount, 0)
  );
  const outputCgst = round2(
    taxSales.reduce((sum, s) => sum + (s.taxType === 'IGST' ? 0 : round2(s.taxAmount / 2)), 0)
  );
  const outputSgst = round2(
    taxSales.reduce(
      (sum, s) => sum + (s.taxType === 'IGST' ? 0 : round2(s.taxAmount - round2(s.taxAmount / 2))),
      0
    )
  );
  const outputIgst = round2(
    taxSales.reduce((sum, s) => sum + (s.taxType === 'IGST' ? s.taxAmount : 0), 0)
  );
  const netGstRaw = round2(totalSalesGst - totalPurchaseGst);

  const gstMonthMap = new Map<
    string,
    { monthKey: string; salesGst: number; purchaseGst: number; salesCount: number; purchaseCount: number }
  >();
  const touchGstMonth = (dt: Date) => {
    const d = new Date(dt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!gstMonthMap.has(key)) {
      gstMonthMap.set(key, {
        monthKey: key,
        salesGst: 0,
        purchaseGst: 0,
        salesCount: 0,
        purchaseCount: 0,
      });
    }
    return gstMonthMap.get(key)!;
  };
  for (const s of taxSales) {
    const gm = touchGstMonth(s.invoiceDate);
    gm.salesGst = round2(gm.salesGst + s.taxAmount);
    gm.salesCount += 1;
  }
  for (const p of taxPurchases) {
    const gm = touchGstMonth(p.invoiceDate);
    gm.purchaseGst = round2(gm.purchaseGst + p.taxAmount);
    gm.purchaseCount += 1;
  }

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
    dailySeries,
    gstOverview: {
      totalSalesGst,
      totalPurchaseGst,
      filedSalesGst,
      filedPurchaseGst,
      unfiledSalesGst: round2(totalSalesGst - filedSalesGst),
      unfiledPurchaseGst: round2(totalPurchaseGst - filedPurchaseGst),
      outputCgst,
      outputSgst,
      outputIgst,
      salesCount: taxSales.length,
      purchaseCount: taxPurchases.length,
      netRaw: netGstRaw,
      netPayable: round2(Math.max(0, netGstRaw)),
      excessCredit: round2(Math.max(0, -netGstRaw)),
      monthly: Array.from(gstMonthMap.values()).map((m) => {
        const diff = round2(m.salesGst - m.purchaseGst);
        return {
          ...m,
          netPayable: round2(Math.max(0, diff)),
          excessCredit: round2(Math.max(0, -diff)),
        };
      }),
    },
    needsOpeningCashSetup: totalCash === 0 && recentJournals.length === 0,
  };
}
