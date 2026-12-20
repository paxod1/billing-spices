import { prisma } from '../lib/prisma';
import { ACCOUNT_CODES, generateNextNumber, postJournalEntry, round2 } from '../utils/accounting';

export interface CreateExpenseInput {
  date: Date;
  category: string;
  amount: number;
  accountCode?: string; // '1000' or '1010'
  notes?: string;
}

export async function createExpense(userId: number, input: CreateExpenseInput) {
  const amount = round2(input.amount);
  if (amount <= 0) throw new Error('Expense amount must be greater than zero.');
  if (!input.category?.trim()) throw new Error('Expense category is required.');

  const accountCode = input.accountCode || ACCOUNT_CODES.CASH_IN_HAND;

  return prisma.$transaction(async (tx) => {
    const cashAccount = await tx.account.findUnique({
      where: { userId_code: { userId, code: accountCode } },
    });
    if (!cashAccount) throw new Error('Payment account not found.');

    if (cashAccount.balance + 0.005 < amount) {
      throw new Error(
        `Insufficient balance in ${cashAccount.name} (Available: ₹${round2(cashAccount.balance).toLocaleString('en-IN')}).`
      );
    }

    const expenseNumber = await generateNextNumber(tx, userId, 'EXP', 'expense', 'expenseNumber');
    const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';

    const expense = await tx.expense.create({
      data: {
        userId,
        expenseNumber,
        date: input.date,
        category: input.category.trim(),
        amount,
        accountId: cashAccount.id,
        paymentMode,
        notes: input.notes?.trim() || null,
      },
      include: { account: true },
    });

    await postJournalEntry(tx, userId, {
      date: input.date,
      referenceType: 'EXPENSE',
      referenceId: expenseNumber,
      description: `Expense ${expenseNumber}: ${expense.category}${expense.notes ? ` (${expense.notes})` : ''}`,
      lines: [
        {
          accountCode: ACCOUNT_CODES.OPERATING_EXPENSES,
          debit: amount,
          narration: `${expense.category} — ${expenseNumber}`,
        },
        {
          accountCode: cashAccount.code,
          credit: amount,
          narration: `Paid from ${cashAccount.name} — ${expenseNumber}`,
        },
      ],
    });

    return expense;
  });
}

export interface CreateOwnerDrawingInput {
  date: Date;
  amount: number;
  reason: string;
  partnerId?: number;
  takenFor?: string;
  accountCode?: string; // '1000' or '1010'
  notes?: string;
}

export async function createOwnerDrawing(userId: number, input: CreateOwnerDrawingInput) {
  const amount = round2(input.amount);
  if (amount <= 0) throw new Error('Withdrawal amount must be greater than zero.');
  if (!input.reason?.trim()) throw new Error('Reason / Purpose is mandatory for owner drawings.');

  const accountCode = input.accountCode || ACCOUNT_CODES.CASH_IN_HAND;

  return prisma.$transaction(async (tx) => {
    const cashAccount = await tx.account.findUnique({
      where: { userId_code: { userId, code: accountCode } },
    });
    if (!cashAccount) throw new Error('Payment account not found.');

    if (cashAccount.balance + 0.005 < amount) {
      throw new Error(
        `Insufficient balance in ${cashAccount.name} (Available: ₹${round2(cashAccount.balance).toLocaleString('en-IN')}).`
      );
    }

    let partnerName = input.takenFor?.trim() || null;
    let resolvedPartnerId: number | null = null;

    if (input.partnerId) {
      const partner = await tx.partner.findFirst({ where: { id: input.partnerId, userId } });
      if (!partner) {
        throw new Error('Selected Partner / Person account does not exist.');
      }
      resolvedPartnerId = partner.id;
      partnerName = partner.name;
    }

    const drawingNumber = await generateNextNumber(tx, userId, 'DRW', 'ownerDrawing', 'drawingNumber');
    const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';

    const drawing = await tx.ownerDrawing.create({
      data: {
        userId,
        drawingNumber,
        date: input.date,
        amount,
        reason: input.reason.trim(),
        partnerId: resolvedPartnerId,
        takenFor: partnerName,
        accountId: cashAccount.id,
        paymentMode,
        notes: input.notes?.trim() || null,
      },
      include: { account: true, partner: true },
    });

    await postJournalEntry(tx, userId, {
      date: input.date,
      referenceType: 'OWNER_DRAWING',
      referenceId: drawingNumber,
      description: `Owner Drawing ${drawingNumber}${partnerName ? ` — ${partnerName}` : ''}: ${drawing.reason}`,
      lines: [
        {
          accountCode: ACCOUNT_CODES.OWNER_DRAWINGS,
          debit: amount,
          narration: `${partnerName ? `${partnerName} — ` : ''}${drawing.reason}`,
        },
        {
          accountCode: cashAccount.code,
          credit: amount,
          narration: `Withdrawn from ${cashAccount.name} — ${drawingNumber}`,
        },
      ],
    });

    return drawing;
  });
}

export interface RefundOwnerDrawingInput {
  drawingId: number;
  date: Date;
  amount: number;
  accountCode?: string; // '1000' or '1010'
  notes?: string;
}

export async function refundOwnerDrawing(userId: number, input: RefundOwnerDrawingInput) {
  const amount = round2(input.amount);
  if (amount <= 0) {
    throw new Error('Refund amount must be greater than zero.');
  }

  const accountCode = input.accountCode || ACCOUNT_CODES.CASH_IN_HAND;

  return prisma.$transaction(async (tx) => {
    const drawing = await tx.ownerDrawing.findFirst({
      where: { id: input.drawingId, userId },
      include: { partner: true, account: true },
    });
    if (!drawing) {
      throw new Error('Selected withdrawal record not found.');
    }
    if (drawing.amount <= 0.005) {
      throw new Error(`Withdrawal ${drawing.drawingNumber} has already been fully refunded.`);
    }
    if (amount > drawing.amount + 0.005) {
      throw new Error(
        `Refund amount ₹${amount.toLocaleString('en-IN')} exceeds remaining withdrawn amount ₹${round2(drawing.amount).toLocaleString('en-IN')} for ${drawing.drawingNumber}.`
      );
    }

    const cashAccount = await tx.account.findUnique({
      where: { userId_code: { userId, code: accountCode } },
    });
    if (!cashAccount) {
      throw new Error('Receiving cash/bank account not found.');
    }

    const actualRefund = Math.min(amount, drawing.amount);
    const remainingWithdrawn = round2(Math.max(0, drawing.amount - actualRefund));
    const finalAmount = remainingWithdrawn <= 0.005 ? 0 : remainingWithdrawn;

    const personLabel = drawing.partner?.name || drawing.takenFor || 'Owner';
    const refundDateStr = input.date.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const refundAuditNote = `Refunded ₹${actualRefund.toLocaleString('en-IN')} into ${cashAccount.name} on ${refundDateStr}${
      input.notes?.trim() ? ` (${input.notes.trim()})` : ''
    }`;
    const updatedNotes = drawing.notes?.trim()
      ? `${drawing.notes.trim()} | ${refundAuditNote}`
      : refundAuditNote;

    const updatedDrawing = await tx.ownerDrawing.update({
      where: { id: drawing.id },
      data: {
        amount: finalAmount,
        notes: updatedNotes,
      },
      include: { account: true, partner: true },
    });

    await postJournalEntry(tx, userId, {
      date: input.date,
      referenceType: 'DRAWING_REFUND',
      referenceId: drawing.drawingNumber,
      description: `Withdrawal Refund for ${drawing.drawingNumber} (${personLabel} — ${drawing.reason})`,
      lines: [
        {
          accountCode: cashAccount.code,
          debit: actualRefund,
          narration: `Refund added to ${cashAccount.name} from ${personLabel} — ${drawing.drawingNumber}`,
        },
        {
          accountCode: ACCOUNT_CODES.OWNER_DRAWINGS,
          credit: actualRefund,
          narration: `Reduced withdrawal (${drawing.reason}) — ${drawing.drawingNumber}`,
        },
      ],
    });

    return {
      drawing: updatedDrawing,
      refundedAmount: actualRefund,
      remainingWithdrawnAmount: finalAmount,
    };
  });
}

function getMonthKey(date: Date): string {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export async function getMonthlyProfitVsWithdrawal(userId: number, year?: number) {
  const [salesInvoices, expenses, drawings, stockLossLines] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { userId },
      select: { invoiceDate: true, subtotal: true, totalCogs: true },
    }),
    prisma.expense.findMany({
      where: { userId },
      select: { date: true, amount: true, category: true },
    }),
    prisma.ownerDrawing.findMany({
      where: { userId },
      include: { account: true, partner: true },
      orderBy: { date: 'desc' },
    }),
    prisma.journalLine.findMany({
      where: {
        account: { userId, code: ACCOUNT_CODES.OPERATING_EXPENSES },
        journalEntry: { userId, referenceType: { in: ['STOCK_LOSS', 'STOCK_GAIN'] } },
      },
      include: { journalEntry: { select: { date: true } } },
    }),
  ]);

  const monthMap = new Map<
    string,
    {
      monthKey: string;
      monthLabel: string;
      totalSales: number;
      cogs: number;
      operatingExpenses: number;
      netProfit: number;
      ownerWithdrawals: number;
      retainedSurplus: number;
    }
  >();

  const ensureMonth = (key: string) => {
    if (!monthMap.has(key)) {
      monthMap.set(key, {
        monthKey: key,
        monthLabel: formatMonthLabel(key),
        totalSales: 0,
        cogs: 0,
        operatingExpenses: 0,
        netProfit: 0,
        ownerWithdrawals: 0,
        retainedSurplus: 0,
      });
    }
    return monthMap.get(key)!;
  };

  for (const inv of salesInvoices) {
    const key = getMonthKey(inv.invoiceDate);
    if (year && !key.startsWith(`${year}-`)) continue;
    const row = ensureMonth(key);
    row.totalSales = round2(row.totalSales + inv.subtotal);
    row.cogs = round2(row.cogs + inv.totalCogs);
  }

  for (const exp of expenses) {
    const key = getMonthKey(exp.date);
    if (year && !key.startsWith(`${year}-`)) continue;
    const row = ensureMonth(key);
    row.operatingExpenses = round2(row.operatingExpenses + exp.amount);
  }

  for (const sl of stockLossLines) {
    const key = getMonthKey(sl.journalEntry.date);
    if (year && !key.startsWith(`${year}-`)) continue;
    const row = ensureMonth(key);
    row.operatingExpenses = round2(row.operatingExpenses + (sl.debit - sl.credit));
  }

  for (const drw of drawings) {
    const key = getMonthKey(drw.date);
    if (year && !key.startsWith(`${year}-`)) continue;
    const row = ensureMonth(key);
    row.ownerWithdrawals = round2(row.ownerWithdrawals + drw.amount);
  }

  const monthly = Array.from(monthMap.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((m) => {
      const netProfit = round2(m.totalSales - m.cogs - m.operatingExpenses);
      const retainedSurplus = round2(netProfit - m.ownerWithdrawals);
      return {
        ...m,
        netProfit,
        retainedSurplus,
      };
    });

  const filteredDrawings = year
    ? drawings.filter((d) => new Date(d.date).getFullYear() === year)
    : drawings;

  const byReasonMap = new Map<string, { reason: string; count: number; totalAmount: number }>();
  const byPersonMap = new Map<string, { person: string; count: number; totalAmount: number }>();

  for (const d of filteredDrawings) {
    if (d.amount <= 0.005) continue;
    const rKey = d.reason.trim();
    const rPrev = byReasonMap.get(rKey) || { reason: rKey, count: 0, totalAmount: 0 };
    rPrev.count += 1;
    rPrev.totalAmount = round2(rPrev.totalAmount + d.amount);
    byReasonMap.set(rKey, rPrev);

    const pKey = d.partner?.name || d.takenFor?.trim() || 'Self / Unspecified';
    const pPrev = byPersonMap.get(pKey) || { person: pKey, count: 0, totalAmount: 0 };
    pPrev.count += 1;
    pPrev.totalAmount = round2(pPrev.totalAmount + d.amount);
    byPersonMap.set(pKey, pPrev);
  }

  const totals = monthly.reduce(
    (acc, m) => ({
      totalSales: round2(acc.totalSales + m.totalSales),
      cogs: round2(acc.cogs + m.cogs),
      operatingExpenses: round2(acc.operatingExpenses + m.operatingExpenses),
      netProfit: round2(acc.netProfit + m.netProfit),
      ownerWithdrawals: round2(acc.ownerWithdrawals + m.ownerWithdrawals),
      retainedSurplus: round2(acc.retainedSurplus + m.retainedSurplus),
    }),
    { totalSales: 0, cogs: 0, operatingExpenses: 0, netProfit: 0, ownerWithdrawals: 0, retainedSurplus: 0 }
  );

  return {
    monthly,
    totals,
    byReason: Array.from(byReasonMap.values()).sort((a, b) => b.totalAmount - a.totalAmount),
    byPerson: Array.from(byPersonMap.values()).sort((a, b) => b.totalAmount - a.totalAmount),
    drawings: filteredDrawings,
  };
}
