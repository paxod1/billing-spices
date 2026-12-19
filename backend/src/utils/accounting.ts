import { Prisma } from '@prisma/client';

export const ACCOUNT_CODES = {
  CASH_IN_HAND: '1000',
  BANK_UPI: '1010',
  ACCOUNTS_RECEIVABLE: '1100',
  INVENTORY_ASSET: '1200',
  INPUT_GST_RECEIVABLE: '1300',
  SUPPLIER_ADVANCES: '1400',
  ACCOUNTS_PAYABLE: '2000',
  OUTPUT_GST_PAYABLE: '2100',
  CUSTOMER_ADVANCES: '2200',
  OWNER_CAPITAL: '3000',
  OWNER_DRAWINGS: '3100',
  SALES_REVENUE: '4000',
  COGS: '5000',
  OPERATING_EXPENSES: '5100',
} as const;

export const STANDARD_ACCOUNTS = [
  { code: '1000', name: 'Cash in Hand', type: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1010', name: 'Bank / UPI Account', type: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1100', name: 'Accounts Receivable', type: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1200', name: 'Inventory Asset', type: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1300', name: 'Input GST Receivable', type: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1400', name: 'Supplier Advances', type: 'ASSET', normalBalance: 'DEBIT' },
  { code: '2000', name: 'Accounts Payable', type: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '2100', name: 'Output GST Payable', type: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '2200', name: 'Customer Advances', type: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '3000', name: 'Owner Capital', type: 'EQUITY', normalBalance: 'CREDIT' },
  { code: '3100', name: 'Owner Drawings', type: 'EQUITY', normalBalance: 'DEBIT' },
  { code: '4000', name: 'Sales Revenue', type: 'REVENUE', normalBalance: 'CREDIT' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '5100', name: 'Operating Expenses', type: 'EXPENSE', normalBalance: 'DEBIT' },
] as const;

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function convertToKg(unit: string, qty: number, bagWeightKg = 50): number {
  const normalized = unit.trim().toLowerCase();
  if (normalized === 'kg') return round2(qty * 1000) / 1000;
  if (normalized === 'quintal') return round2(qty * 100 * 1000) / 1000;
  if (normalized === 'gram') return Math.round((qty / 1000) * 10000) / 10000;
  if (normalized === 'bag') return round2(qty * bagWeightKg * 1000) / 1000;
  throw new Error(`Unsupported weight unit: ${unit}`);
}

export async function generateNextNumber(
  tx: Prisma.TransactionClient,
  userId: number,
  prefix: string,
  table:
    | 'journalEntry'
    | 'purchaseInvoice'
    | 'purchasePayment'
    | 'salesInvoice'
    | 'salesPayment'
    | 'expense'
    | 'ownerDrawing',
  field: string
): Promise<string> {
  let rows: Array<Record<string, unknown>> = [];
  if (table === 'journalEntry') {
    rows = await tx.journalEntry.findMany({
      where: { userId },
      select: { voucherNumber: true },
      orderBy: { id: 'desc' },
      take: 20,
    });
  } else if (table === 'purchaseInvoice') {
    rows = await tx.purchaseInvoice.findMany({
      where: { userId, invoiceNumber: { startsWith: `${prefix}-` } },
      select: { invoiceNumber: true },
      orderBy: { id: 'desc' },
      take: 20,
    });
  } else if (table === 'purchasePayment') {
    rows = await tx.purchasePayment.findMany({
      where: { userId },
      select: { paymentNumber: true },
      orderBy: { id: 'desc' },
      take: 20,
    });
  } else if (table === 'salesInvoice') {
    rows = await tx.salesInvoice.findMany({
      where: { userId },
      select: { invoiceNumber: true },
      orderBy: { id: 'desc' },
      take: 20,
    });
  } else if (table === 'salesPayment') {
    rows = await tx.salesPayment.findMany({
      where: { userId },
      select: { receiptNumber: true },
      orderBy: { id: 'desc' },
      take: 20,
    });
  } else if (table === 'expense') {
    rows = await tx.expense.findMany({
      where: { userId },
      select: { expenseNumber: true },
      orderBy: { id: 'desc' },
      take: 20,
    });
  } else if (table === 'ownerDrawing') {
    rows = await tx.ownerDrawing.findMany({
      where: { userId },
      select: { drawingNumber: true },
      orderBy: { id: 'desc' },
      take: 20,
    });
  }

  let maxNum = 0;
  for (const r of rows) {
    const val = String(r[field] ?? '');
    const match = val.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

export async function getAccountByCode(tx: Prisma.TransactionClient, userId: number, code: string) {
  const acc = await tx.account.findUnique({ where: { userId_code: { userId, code } } });
  if (!acc) {
    throw new Error(`System ledger account ${code} not found for this workspace.`);
  }
  return acc;
}

export interface JournalLineInput {
  accountCode?: string;
  accountId?: number;
  debit?: number;
  credit?: number;
  narration?: string;
}

export interface PostJournalInput {
  date: Date;
  referenceType: string;
  referenceId?: string;
  description: string;
  lines: JournalLineInput[];
}

async function prepareJournalLines(
  tx: Prisma.TransactionClient,
  userId: number,
  lines: JournalLineInput[]
) {
  const preparedLines: Array<{
    accountId: number;
    normalBalance: string;
    debit: number;
    credit: number;
    narration?: string;
  }> = [];

  for (const line of lines) {
    const debit = round2(line.debit ?? 0);
    const credit = round2(line.credit ?? 0);
    if (debit === 0 && credit === 0) continue;
    if (debit < 0 || credit < 0) {
      throw new Error('Journal line amounts cannot be negative.');
    }

    let account;
    if (line.accountId) {
      account = await tx.account.findFirst({ where: { id: line.accountId, userId } });
    } else if (line.accountCode) {
      account = await tx.account.findUnique({
        where: { userId_code: { userId, code: line.accountCode } },
      });
    }
    if (!account) {
      throw new Error(`Account not found for journal line (${line.accountCode || line.accountId}).`);
    }

    preparedLines.push({
      accountId: account.id,
      normalBalance: account.normalBalance,
      debit,
      credit,
      narration: line.narration,
    });
  }

  if (preparedLines.length < 2) {
    throw new Error('A valid double-entry journal must have at least two non-zero lines.');
  }

  const totalDebit = round2(preparedLines.reduce((sum, l) => sum + l.debit, 0));
  const totalCredit = round2(preparedLines.reduce((sum, l) => sum + l.credit, 0));

  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new Error(
      `Unbalanced journal entry rejected: Total Debits (₹${totalDebit}) != Total Credits (₹${totalCredit}).`
    );
  }

  return { preparedLines, totalDebit, totalCredit };
}

export async function postJournalEntry(
  tx: Prisma.TransactionClient,
  userId: number,
  input: PostJournalInput
) {
  const { preparedLines, totalDebit, totalCredit } = await prepareJournalLines(
    tx,
    userId,
    input.lines
  );

  const voucherNumber = await generateNextNumber(tx, userId, 'JV', 'journalEntry', 'voucherNumber');

  const entry = await tx.journalEntry.create({
    data: {
      userId,
      voucherNumber,
      date: input.date,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      totalDebit,
      totalCredit,
      lines: {
        create: preparedLines.map((l) => ({
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          narration: l.narration,
        })),
      },
    },
    include: {
      lines: {
        include: { account: true },
      },
    },
  });

  for (const l of preparedLines) {
    const delta = l.normalBalance === 'DEBIT' ? round2(l.debit - l.credit) : round2(l.credit - l.debit);
    await tx.account.update({
      where: { id: l.accountId },
      data: {
        balance: { increment: delta },
      },
    });
  }

  return entry;
}

export async function upsertJournalEntryByRef(
  tx: Prisma.TransactionClient,
  userId: number,
  input: PostJournalInput
) {
  const existing = input.referenceId
    ? await tx.journalEntry.findFirst({
        where: {
          userId,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
        },
        include: {
          lines: { include: { account: true } },
        },
        orderBy: { id: 'asc' },
      })
    : null;

  if (!existing) {
    return postJournalEntry(tx, userId, input);
  }

  const { preparedLines, totalDebit, totalCredit } = await prepareJournalLines(
    tx,
    userId,
    input.lines
  );

  // Revert previous lines' balance effect before applying updated lines
  for (const oldLine of existing.lines) {
    const oldDelta =
      oldLine.account.normalBalance === 'DEBIT'
        ? round2(oldLine.debit - oldLine.credit)
        : round2(oldLine.credit - oldLine.debit);
    await tx.account.update({
      where: { id: oldLine.accountId },
      data: { balance: { decrement: oldDelta } },
    });
  }

  const updated = await tx.journalEntry.update({
    where: { id: existing.id },
    data: {
      date: input.date,
      description: input.description,
      totalDebit,
      totalCredit,
      lines: {
        deleteMany: {},
        create: preparedLines.map((l) => ({
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          narration: l.narration,
        })),
      },
    },
    include: {
      lines: { include: { account: true } },
    },
  });

  for (const l of preparedLines) {
    const delta = l.normalBalance === 'DEBIT' ? round2(l.debit - l.credit) : round2(l.credit - l.debit);
    await tx.account.update({
      where: { id: l.accountId },
      data: { balance: { increment: delta } },
    });
  }

  return updated;
}

export const INVOICE_MODIFY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function assertWithin24Hours(createdAt: Date, documentLabel: string) {
  const ageMs = Date.now() - createdAt.getTime();
  if (ageMs > INVOICE_MODIFY_WINDOW_MS) {
    throw new Error(
      `${documentLabel} is older than 24 hours and is locked from editing or deleting.`
    );
  }
}

export async function deleteJournalEntriesByRefs(
  tx: Prisma.TransactionClient,
  userId: number,
  refs: Array<{ referenceType: string; referenceId: string }>
) {
  if (refs.length === 0) return;

  const entries = await tx.journalEntry.findMany({
    where: {
      userId,
      OR: refs.map((r) => ({
        referenceType: r.referenceType,
        referenceId: r.referenceId,
      })),
    },
    include: {
      lines: { include: { account: true } },
    },
  });

  if (entries.length === 0) return;

  for (const entry of entries) {
    for (const l of entry.lines) {
      const delta =
        l.account.normalBalance === 'DEBIT'
          ? round2(l.debit - l.credit)
          : round2(l.credit - l.debit);
      await tx.account.update({
        where: { id: l.accountId },
        data: {
          balance: { decrement: delta },
        },
      });
    }
  }

  await tx.journalEntry.deleteMany({
    where: {
      userId,
      id: { in: entries.map((e) => e.id) },
    },
  });
}

export async function recomputeProductAvgCostFromLots(
  tx: Prisma.TransactionClient,
  productId: number,
  currentStockKg: number,
  fallbackAvgCost = 0
): Promise<number> {
  if (currentStockKg <= 0.0001) return 0;
  const survivingLots = await tx.purchaseItem.findMany({
    where: { productId, remainingQtyKg: { gt: 0.0001 } },
    select: { remainingQtyKg: true, ratePerKg: true },
  });
  const totalLotKg = survivingLots.reduce((s, l) => s + l.remainingQtyKg, 0);
  const totalLotValue = survivingLots.reduce((s, l) => s + l.remainingQtyKg * l.ratePerKg, 0);
  if (totalLotKg > 0.0001) {
    return Math.round((totalLotValue / totalLotKg) * 10000) / 10000;
  }
  return Math.max(0, fallbackAvgCost);
}
