import { prisma } from '../lib/prisma';
import { ACCOUNT_CODES, postJournalEntry, round2 } from '../utils/accounting';
import { getProductsWithFifoValuation } from './inventoryService';

export interface CashAdjustmentInput {
  date: Date;
  accountCode: string; // '1000' (Cash in Hand) or '1010' (Bank / UPI)
  amount: number;
  type: 'OPENING_CASH' | 'ADD_CAPITAL' | 'ADJUST_OUT';
  notes?: string;
}

export async function addOrAdjustCash(userId: number, input: CashAdjustmentInput) {
  const amount = round2(input.amount);
  if (amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  if (![ACCOUNT_CODES.CASH_IN_HAND, ACCOUNT_CODES.BANK_UPI].includes(input.accountCode as '1000' | '1010')) {
    throw new Error('Invalid cash/bank account selected.');
  }

  return prisma.$transaction(async (tx) => {
    const acc = await tx.account.findUnique({
      where: { userId_code: { userId, code: input.accountCode } },
    });
    if (!acc) throw new Error('Cash account not found.');

    if (input.type === 'ADJUST_OUT' && acc.balance < amount) {
      throw new Error(`Insufficient balance in ${acc.name}. Available: ₹${round2(acc.balance)}`);
    }

    const isInflow = input.type !== 'ADJUST_OUT';
    const refType = input.type === 'OPENING_CASH' ? 'OPENING_CASH' : 'CASH_ADJUSTMENT';
    const desc =
      input.notes?.trim() ||
      (input.type === 'OPENING_CASH'
        ? `Opening Balance added to ${acc.name}`
        : input.type === 'ADD_CAPITAL'
          ? `Capital Cash Added to ${acc.name}`
          : `Cash Capital Adjustment from ${acc.name}`);

    const journal = await postJournalEntry(tx, userId, {
      date: input.date,
      referenceType: refType,
      referenceId: acc.code,
      description: desc,
      lines: isInflow
        ? [
            { accountCode: input.accountCode, debit: amount, narration: desc },
            { accountCode: ACCOUNT_CODES.OWNER_CAPITAL, credit: amount, narration: 'Owner Capital Contribution' },
          ]
        : [
            { accountCode: ACCOUNT_CODES.OWNER_CAPITAL, debit: amount, narration: 'Capital Adjustment Out' },
            { accountCode: input.accountCode, credit: amount, narration: desc },
          ],
    });

    const updatedAcc = await tx.account.findUnique({
      where: { userId_code: { userId, code: input.accountCode } },
    });
    return { journal, account: updatedAcc };
  });
}

export async function getCashSummaryAndLedger(userId: number, accountCodeFilter?: string) {
  const [cashAccounts, partyControlAccounts, customerAdvAgg, supplierAdvAgg, productsWithValuation] =
    await Promise.all([
      prisma.account.findMany({
        where: { userId, code: { in: [ACCOUNT_CODES.CASH_IN_HAND, ACCOUNT_CODES.BANK_UPI] } },
        orderBy: { code: 'asc' },
      }),
      prisma.account.findMany({
        where: {
          userId,
          code: { in: [ACCOUNT_CODES.ACCOUNTS_RECEIVABLE, ACCOUNT_CODES.ACCOUNTS_PAYABLE] },
        },
      }),
      prisma.customer.aggregate({
        where: { userId },
        _sum: { advanceBalance: true },
      }),
      prisma.supplier.aggregate({
        where: { userId },
        _sum: { advanceBalance: true },
      }),
      getProductsWithFifoValuation(userId),
    ]);

  const targetCodes = accountCodeFilter
    ? [accountCodeFilter]
    : [ACCOUNT_CODES.CASH_IN_HAND, ACCOUNT_CODES.BANK_UPI];

  const targetAccountIds = cashAccounts
    .filter((a) => targetCodes.includes(a.code))
    .map((a) => a.id);

  const lines = await prisma.journalLine.findMany({
    where: {
      accountId: { in: targetAccountIds },
      journalEntry: { userId },
    },
    include: {
      account: true,
      journalEntry: true,
    },
    orderBy: [{ journalEntry: { date: 'asc' } }, { id: 'asc' }],
  });

  let runningBalance = 0;
  const ledger = lines.map((line) => {
    const inflow = round2(line.debit);
    const outflow = round2(line.credit);
    runningBalance = round2(runningBalance + inflow - outflow);
    return {
      id: line.id,
      date: line.journalEntry.date,
      voucherNumber: line.journalEntry.voucherNumber,
      referenceType: line.journalEntry.referenceType,
      referenceId: line.journalEntry.referenceId,
      accountCode: line.account.code,
      accountName: line.account.name,
      description: line.narration || line.journalEntry.description,
      inflow,
      outflow,
      runningBalance,
    };
  });

  const cashInHand = round2(
    cashAccounts.find((a) => a.code === ACCOUNT_CODES.CASH_IN_HAND)?.balance ?? 0
  );
  const bankBalance = round2(
    cashAccounts.find((a) => a.code === ACCOUNT_CODES.BANK_UPI)?.balance ?? 0
  );
  const totalLiquidCash = round2(cashInHand + bankBalance);

  const salesDue = round2(
    partyControlAccounts.find((a) => a.code === ACCOUNT_CODES.ACCOUNTS_RECEIVABLE)?.balance ?? 0
  );
  const purchaseDue = round2(
    partyControlAccounts.find((a) => a.code === ACCOUNT_CODES.ACCOUNTS_PAYABLE)?.balance ?? 0
  );
  const salesAdvance = round2(customerAdvAgg._sum.advanceBalance ?? 0);
  const purchaseAdvance = round2(supplierAdvAgg._sum.advanceBalance ?? 0);
  const netCashAndDues = round2(
    cashInHand + bankBalance + salesDue - purchaseDue + salesAdvance - purchaseAdvance
  );
  const stockValue = round2(
    productsWithValuation.reduce((sum, p) => sum + (p.fifoStockValue || 0), 0)
  );
  const totalCapitalAmount = round2(netCashAndDues + stockValue);

  return {
    cashInHand,
    bankBalance,
    totalLiquidCash,
    salesDue,
    purchaseDue,
    salesAdvance,
    purchaseAdvance,
    netCashAndDues,
    stockValue,
    totalCapitalAmount,
    accounts: cashAccounts,
    ledger: ledger.reverse(),
  };
}
