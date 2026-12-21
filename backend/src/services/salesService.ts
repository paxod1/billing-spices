import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import {
  ACCOUNT_CODES,
  assertWithin24Hours,
  convertToKg,
  deleteJournalEntriesByRefs,
  generateNextNumber,
  postJournalEntry,
  recomputeProductAvgCostFromLots,
  round2,
  upsertJournalEntryByRef,
} from '../utils/accounting';

export interface SalesLotAllocationInput {
  purchaseItemId: number;
  qtyKg: number;
}

export interface SalesItemInput {
  productId: number;
  unit: string;
  qty: number;
  ratePerKg: number;
  taxPercent?: number;
  lotAllocations?: SalesLotAllocationInput[];
}

export interface CreateSalesInvoiceInput {
  customerId: number;
  customerAddress?: string;
  invoiceDate: Date;
  withTax: boolean;
  taxType?: 'CGST_SGST' | 'IGST';
  notes?: string;
  receivedNow?: number;
  paymentAccountCode?: string;
  paymentNotes?: string;
  items: SalesItemInput[];
}

async function applySalesInvoiceInTx(
  tx: Prisma.TransactionClient,
  userId: number,
  input: CreateSalesInvoiceInput,
  existing?: {
    id: number;
    invoiceNumber: string;
    firstPayment?: { id: number; receiptNumber: string } | null;
  }
) {
  const customer = await tx.customer.findFirst({ where: { id: input.customerId, userId } });
  if (!customer) throw new Error('Selected customer does not exist.');

  let subtotal = 0;
  let totalTax = 0;
  let totalCogs = 0;

  const preparedItems: Array<{
    productId: number;
    unit: string;
    enteredQty: number;
    qtyKg: number;
    ratePerKg: number;
    costPerKg: number;
    cogsAmount: number;
    taxPercent: number;
    taxAmount: number;
    lineTotal: number;
    lotAllocations: Array<{
      purchaseItemId: number;
      qtyKg: number;
      ratePerKg: number;
      costAmount: number;
    }>;
  }> = [];

  for (const item of input.items) {
    if (item.qty <= 0 || item.ratePerKg <= 0) {
      throw new Error('Quantity and selling rate must be greater than zero.');
    }

    const product = await tx.product.findFirst({ where: { id: item.productId, userId } });
    if (!product) throw new Error(`Product ID ${item.productId} not found.`);

    const qtyKg = convertToKg(item.unit || 'KG', item.qty, product.bagWeightKg);
    if (qtyKg > product.stockQty + 0.0001) {
      throw new Error(
        `Insufficient stock for ${product.name}: Requested ${qtyKg} KG, Available ${product.stockQty} KG.`
      );
    }

    const lineSubtotal = round2(qtyKg * item.ratePerKg);
    const taxPercent = input.withTax ? Math.max(0, item.taxPercent ?? product.defaultTaxRate ?? 5) : 0;
    const taxAmount = input.withTax ? round2((lineSubtotal * taxPercent) / 100) : 0;
    const lineTotal = round2(lineSubtotal + taxAmount);

    const resolvedLots: Array<{
      purchaseItemId: number;
      qtyKg: number;
      ratePerKg: number;
      costAmount: number;
    }> = [];

    let cogsAmount = 0;

    if (item.lotAllocations && item.lotAllocations.length > 0) {
      const cleanAllocs = item.lotAllocations
        .map((a) => ({
          purchaseItemId: a.purchaseItemId,
          qtyKg: Math.round(a.qtyKg * 10000) / 10000,
        }))
        .filter((a) => a.qtyKg > 0.0001);

      const allocatedTotal =
        Math.round(cleanAllocs.reduce((s, a) => s + a.qtyKg, 0) * 10000) / 10000;

      if (Math.abs(allocatedTotal - qtyKg) > 0.005) {
        throw new Error(
          `Lot allocation mismatch for ${product.name}: Allocated ${allocatedTotal} KG != Selling ${qtyKg} KG.`
        );
      }

      for (const alloc of cleanAllocs) {
        const lot = await tx.purchaseItem.findFirst({
          where: {
            id: alloc.purchaseItemId,
            productId: product.id,
            purchaseInvoice: { userId },
          },
          include: { purchaseInvoice: { select: { invoiceNumber: true } } },
        });
        if (!lot) {
          throw new Error(`Purchase lot #${alloc.purchaseItemId} not found for ${product.name}.`);
        }
        if (alloc.qtyKg > lot.remainingQtyKg + 0.0001) {
          throw new Error(
            `Requested ${alloc.qtyKg} KG exceeds remaining balance (${lot.remainingQtyKg} KG) in ${lot.purchaseInvoice.invoiceNumber}.`
          );
        }
        const takeKg = Math.min(alloc.qtyKg, lot.remainingQtyKg);
        const newRem = Math.max(0, Math.round((lot.remainingQtyKg - takeKg) * 10000) / 10000);
        await tx.purchaseItem.update({
          where: { id: lot.id },
          data: { remainingQtyKg: newRem },
        });

        const lotCost = round2(takeKg * lot.ratePerKg);
        cogsAmount = round2(cogsAmount + lotCost);
        resolvedLots.push({
          purchaseItemId: lot.id,
          qtyKg: takeKg,
          ratePerKg: lot.ratePerKg,
          costAmount: lotCost,
        });
      }
    } else {
      let needKg = qtyKg;
      const availableLots = await tx.purchaseItem.findMany({
        where: { productId: product.id, remainingQtyKg: { gt: 0 } },
        orderBy: [
          { purchaseInvoice: { invoiceDate: 'desc' } },
          { purchaseInvoiceId: 'desc' },
          { id: 'desc' },
        ],
      });

      for (const lot of availableLots) {
        if (needKg <= 0.0001) break;
        const takeKg = Math.min(needKg, lot.remainingQtyKg);
        const roundedTake = Math.round(takeKg * 10000) / 10000;
        const newRem = Math.max(0, Math.round((lot.remainingQtyKg - roundedTake) * 10000) / 10000);
        await tx.purchaseItem.update({
          where: { id: lot.id },
          data: { remainingQtyKg: newRem },
        });
        const lotCost = round2(roundedTake * lot.ratePerKg);
        cogsAmount = round2(cogsAmount + lotCost);
        resolvedLots.push({
          purchaseItemId: lot.id,
          qtyKg: roundedTake,
          ratePerKg: lot.ratePerKg,
          costAmount: lotCost,
        });
        needKg = Math.max(0, Math.round((needKg - roundedTake) * 10000) / 10000);
      }

      if (needKg > 0.0001) {
        cogsAmount = round2(cogsAmount + needKg * product.avgCost);
      }
    }

    const costPerKg = qtyKg > 0 ? Math.round((cogsAmount / qtyKg) * 10000) / 10000 : product.avgCost;

    subtotal = round2(subtotal + lineSubtotal);
    totalTax = round2(totalTax + taxAmount);
    totalCogs = round2(totalCogs + cogsAmount);

    preparedItems.push({
      productId: product.id,
      unit: item.unit || 'KG',
      enteredQty: item.qty,
      qtyKg,
      ratePerKg: round2(item.ratePerKg),
      costPerKg,
      cogsAmount,
      taxPercent,
      taxAmount,
      lineTotal,
      lotAllocations: resolvedLots,
    });

    const remainingStock = Math.max(0, Math.round((product.stockQty - qtyKg) * 10000) / 10000);
    const nextAvgCost = await recomputeProductAvgCostFromLots(
      tx,
      product.id,
      remainingStock,
      product.avgCost
    );

    await tx.product.update({
      where: { id: product.id },
      data: {
        stockQty: remainingStock,
        avgCost: nextAvgCost,
      },
    });
  }

  const totalAmount = round2(subtotal + totalTax);
  const availableAdvance = round2(Math.max(0, customer.advanceBalance || 0));
  const advanceApplied = round2(Math.min(availableAdvance, totalAmount));
  const remainingAfterAdvance = round2(Math.max(0, totalAmount - advanceApplied));

  const requestedReceived = round2(Math.max(0, input.receivedNow || 0));
  if (requestedReceived > remainingAfterAdvance + 0.01) {
    throw new Error(
      `Collected amount ₹${requestedReceived} exceeds net payable balance ₹${remainingAfterAdvance} after ₹${advanceApplied} advance credit.`
    );
  }
  const actualReceivedNow =
    requestedReceived > 0 ? Math.min(requestedReceived, remainingAfterAdvance) : 0;
  const totalPaid = round2(advanceApplied + actualReceivedNow);
  const balanceDue = round2(Math.max(0, totalAmount - totalPaid));
  const invoiceStatus =
    balanceDue <= 0.005 ? 'PAID' : totalPaid > 0 ? 'PARTIAL' : 'UNPAID';

  let cashAccount: { id: number; code: string; name: string } | null = null;
  if (actualReceivedNow > 0) {
    cashAccount = await tx.account.findUnique({
      where: {
        userId_code: {
          userId,
          code: input.paymentAccountCode || ACCOUNT_CODES.CASH_IN_HAND,
        },
      },
    });
    if (!cashAccount) throw new Error('Receiving cash/bank account not found.');
  }

  const invoiceNumber =
    existing?.invoiceNumber ||
    (await generateNextNumber(tx, userId, 'INV', 'salesInvoice', 'invoiceNumber'));

  const itemCreateData = preparedItems.map((it) => ({
    productId: it.productId,
    unit: it.unit,
    enteredQty: it.enteredQty,
    qtyKg: it.qtyKg,
    ratePerKg: it.ratePerKg,
    costPerKg: it.costPerKg,
    cogsAmount: it.cogsAmount,
    taxPercent: it.taxPercent,
    taxAmount: it.taxAmount,
    lineTotal: it.lineTotal,
    lotAllocations: {
      create: it.lotAllocations,
    },
  }));

  const invoice = existing
    ? await tx.salesInvoice.update({
        where: { id: existing.id },
        data: {
          customerId: customer.id,
          customerAddress: input.customerAddress?.trim() || customer.billingAddress || null,
          invoiceDate: input.invoiceDate,
          withTax: input.withTax,
          taxType: input.taxType || 'CGST_SGST',
          subtotal,
          taxAmount: totalTax,
          totalAmount,
          totalCogs,
          advanceApplied,
          paidAmount: totalPaid,
          balanceDue,
          status: invoiceStatus,
          notes: input.notes?.trim() || null,
          items: { create: itemCreateData },
        },
        include: {
          customer: true,
          items: { include: { product: true, lotAllocations: true } },
          payments: { include: { account: true } },
        },
      })
    : await tx.salesInvoice.create({
        data: {
          userId,
          invoiceNumber,
          customerId: customer.id,
          customerAddress: input.customerAddress?.trim() || customer.billingAddress || null,
          invoiceDate: input.invoiceDate,
          withTax: input.withTax,
          taxType: input.taxType || 'CGST_SGST',
          subtotal,
          taxAmount: totalTax,
          totalAmount,
          totalCogs,
          advanceApplied,
          paidAmount: totalPaid,
          balanceDue,
          status: invoiceStatus,
          notes: input.notes?.trim() || null,
          items: { create: itemCreateData },
        },
        include: {
          customer: true,
          items: { include: { product: true, lotAllocations: true } },
          payments: { include: { account: true } },
        },
      });

  const journalLines = [
    {
      accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
      debit: totalAmount,
      narration: `Receivable from ${customer.name} — ${invoiceNumber}`,
    },
    {
      accountCode: ACCOUNT_CODES.SALES_REVENUE,
      credit: subtotal,
      narration: `Spice sales revenue — ${invoiceNumber}`,
    },
    ...(totalTax > 0
      ? [
          {
            accountCode: ACCOUNT_CODES.OUTPUT_GST_PAYABLE,
            credit: totalTax,
            narration: `Output GST (${input.taxType || 'CGST_SGST'}) on ${invoiceNumber}`,
          },
        ]
      : []),
    ...(totalCogs > 0
      ? [
          {
            accountCode: ACCOUNT_CODES.COGS,
            debit: totalCogs,
            narration: `Cost of goods sold — ${invoiceNumber}`,
          },
          {
            accountCode: ACCOUNT_CODES.INVENTORY_ASSET,
            credit: totalCogs,
            narration: `Inventory dispatched — ${invoiceNumber}`,
          },
        ]
      : []),
  ];

  await upsertJournalEntryByRef(tx, userId, {
    date: input.invoiceDate,
    referenceType: 'SALE',
    referenceId: invoiceNumber,
    description: `Sales Invoice ${invoiceNumber} to ${customer.name}`,
    lines: journalLines,
  });

  if (advanceApplied > 0) {
    await tx.account.upsert({
      where: { userId_code: { userId, code: ACCOUNT_CODES.CUSTOMER_ADVANCES } },
      update: {},
      create: {
        userId,
        code: ACCOUNT_CODES.CUSTOMER_ADVANCES,
        name: 'Customer Advances',
        type: 'LIABILITY',
        normalBalance: 'CREDIT',
        isSystem: true,
        balance: 0,
      },
    });

    await tx.customer.update({
      where: { id: customer.id },
      data: {
        advanceBalance: round2(Math.max(0, availableAdvance - advanceApplied)),
      },
    });

    await upsertJournalEntryByRef(tx, userId, {
      date: input.invoiceDate,
      referenceType: 'ADVANCE_APPLIED',
      referenceId: invoiceNumber,
      description: `Applied Customer Advance (${customer.name}) to ${invoiceNumber}`,
      lines: [
        {
          accountCode: ACCOUNT_CODES.CUSTOMER_ADVANCES,
          debit: advanceApplied,
          narration: `Customer advance adjusted against ${invoiceNumber}`,
        },
        {
          accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
          credit: advanceApplied,
          narration: `Advance settled receivable for ${invoiceNumber}`,
        },
      ],
    });
  } else if (existing) {
    await deleteJournalEntriesByRefs(tx, userId, [
      { referenceType: 'ADVANCE_APPLIED', referenceId: invoiceNumber },
    ]);
  }

  const reusedPayment = existing?.firstPayment || null;
  if (actualReceivedNow > 0 && cashAccount) {
    const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';
    let receiptNumber: string;

    if (reusedPayment) {
      receiptNumber = reusedPayment.receiptNumber;
      await tx.salesPayment.update({
        where: { id: reusedPayment.id },
        data: {
          customerId: customer.id,
          accountId: cashAccount.id,
          paymentDate: input.invoiceDate,
          amount: actualReceivedNow,
          paymentMode,
          notes: input.paymentNotes?.trim() || `Collected at sale ${invoiceNumber}`,
        },
      });
    } else {
      receiptNumber = await generateNextNumber(
        tx,
        userId,
        'RCP',
        'salesPayment',
        'receiptNumber'
      );
      await tx.salesPayment.create({
        data: {
          userId,
          receiptNumber,
          customerId: customer.id,
          salesInvoiceId: invoice.id,
          accountId: cashAccount.id,
          paymentDate: input.invoiceDate,
          amount: actualReceivedNow,
          isAdvance: false,
          paymentMode,
          notes: input.paymentNotes?.trim() || `Collected at sale ${invoiceNumber}`,
        },
      });
    }

    await upsertJournalEntryByRef(tx, userId, {
      date: input.invoiceDate,
      referenceType: 'SALES_PAYMENT',
      referenceId: receiptNumber,
      description: `Customer Receipt ${receiptNumber} from ${customer.name} for ${invoiceNumber}`,
      lines: [
        {
          accountCode: cashAccount.code,
          debit: actualReceivedNow,
          narration: `Received into ${cashAccount.name} — ${receiptNumber}`,
        },
        {
          accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
          credit: actualReceivedNow,
          narration: `Settled ${invoiceNumber} (${customer.name})`,
        },
      ],
    });
  } else if (reusedPayment) {
    await deleteJournalEntriesByRefs(tx, userId, [
      { referenceType: 'SALES_PAYMENT', referenceId: reusedPayment.receiptNumber },
    ]);
    await tx.salesPayment.delete({ where: { id: reusedPayment.id } });
  }

  // Ensure no liquid cash/bank account went negative after updating/removing receipts
  if (existing) {
    const liquidAccounts = await tx.account.findMany({
      where: { userId, code: { in: [ACCOUNT_CODES.CASH_IN_HAND, ACCOUNT_CODES.BANK_UPI] } },
    });
    for (const acc of liquidAccounts) {
      if (acc.balance < -0.005) {
        throw new Error(
          `Cannot modify ${invoiceNumber}: ${acc.name} balance cannot become negative after adjusting receipts.`
        );
      }
    }
  }

  return invoice;
}

async function reverseSalesInvoiceImpact(
  tx: Prisma.TransactionClient,
  userId: number,
  invoiceId: number,
  keepJournalsForEdit = false
) {
  const existing = await tx.salesInvoice.findFirst({
    where: { id: invoiceId, userId },
    include: {
      customer: true,
      items: {
        include: {
          product: true,
          lotAllocations: true,
        },
      },
      payments: {
        include: { account: true },
      },
    },
  });

  if (!existing) {
    throw new Error('Sales invoice not found.');
  }

  if (keepJournalsForEdit) {
    assertWithin24Hours(existing.createdAt, `Sales Invoice ${existing.invoiceNumber}`);
  }

  if (!keepJournalsForEdit) {
    // Verify liquid cash/bank accounts have sufficient funds to reverse any linked receipts
    const accountRequired = new Map<number, { name: string; balance: number; needed: number }>();
    for (const pay of existing.payments) {
      const prev = accountRequired.get(pay.accountId) || {
        name: pay.account.name,
        balance: pay.account.balance,
        needed: 0,
      };
      prev.needed = round2(prev.needed + pay.amount);
      accountRequired.set(pay.accountId, prev);
    }
    for (const entry of accountRequired.values()) {
      if (entry.balance + 0.005 < entry.needed) {
        throw new Error(
          `Cannot reverse ${existing.invoiceNumber}: insufficient balance in ${entry.name} (Available: ₹${round2(entry.balance).toLocaleString('en-IN')}, Reversal needed: ₹${entry.needed.toLocaleString('en-IN')}).`
        );
      }
    }
  }

  // Restore consumed lots first so recomputeProductAvgCostFromLots reflects restored lots
  for (const item of existing.items) {
    for (const lot of item.lotAllocations) {
      await tx.purchaseItem.update({
        where: { id: lot.purchaseItemId },
        data: { remainingQtyKg: { increment: lot.qtyKg } },
      });
    }
  }

  await tx.salesItem.deleteMany({ where: { salesInvoiceId: existing.id } });

  for (const item of existing.items) {
    const product = await tx.product.findFirst({ where: { id: item.productId, userId } });
    if (!product) continue;
    const newStock = Math.round((product.stockQty + item.qtyKg) * 10000) / 10000;
    const fallbackAvg =
      newStock > 0
        ? Math.round(
            ((Math.max(0, product.stockQty) * product.avgCost + item.cogsAmount) / newStock) * 10000
          ) / 10000
        : item.costPerKg;
    const nextAvgCost = await recomputeProductAvgCostFromLots(
      tx,
      product.id,
      newStock,
      fallbackAvg
    );
    await tx.product.update({
      where: { id: product.id },
      data: {
        stockQty: newStock,
        avgCost: nextAvgCost,
      },
    });
  }

  if (existing.advanceApplied > 0) {
    await tx.customer.update({
      where: { id: existing.customerId },
      data: { advanceBalance: { increment: round2(existing.advanceApplied) } },
    });
  }

  if (!keepJournalsForEdit) {
    const journalRefs: Array<{ referenceType: string; referenceId: string }> = [
      { referenceType: 'SALE', referenceId: existing.invoiceNumber },
    ];
    if (existing.advanceApplied > 0) {
      journalRefs.push({ referenceType: 'ADVANCE_APPLIED', referenceId: existing.invoiceNumber });
    }
    for (const pay of existing.payments) {
      journalRefs.push({ referenceType: 'SALES_PAYMENT', referenceId: pay.receiptNumber });
    }

    await deleteJournalEntriesByRefs(tx, userId, journalRefs);

    if (existing.payments.length > 0) {
      await tx.salesPayment.deleteMany({
        where: { salesInvoiceId: existing.id, userId },
      });
    }
  } else if (existing.payments.length > 1) {
    const extraPayments = existing.payments.slice(1);
    await deleteJournalEntriesByRefs(
      tx,
      userId,
      extraPayments.map((p) => ({
        referenceType: 'SALES_PAYMENT',
        referenceId: p.receiptNumber,
      }))
    );
    await tx.salesPayment.deleteMany({
      where: { id: { in: extraPayments.map((p) => p.id) }, userId },
    });
  }

  return existing;
}

export async function createSalesInvoice(userId: number, input: CreateSalesInvoiceInput) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one line item is required.');
  }

  return prisma.$transaction(async (tx) => {
    return applySalesInvoiceInTx(tx, userId, input);
  });
}

export async function updateSalesInvoice(
  userId: number,
  invoiceId: number,
  input: CreateSalesInvoiceInput
) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one line item is required.');
  }

  return prisma.$transaction(async (tx) => {
    const existing = await reverseSalesInvoiceImpact(tx, userId, invoiceId, true);
    const firstPayment = existing.payments[0]
      ? { id: existing.payments[0].id, receiptNumber: existing.payments[0].receiptNumber }
      : null;
    return applySalesInvoiceInTx(tx, userId, input, {
      id: existing.id,
      invoiceNumber: existing.invoiceNumber,
      firstPayment,
    });
  });
}

export async function deleteSalesInvoice(userId: number, invoiceId: number) {
  return prisma.$transaction(async (tx) => {
    const existing = await reverseSalesInvoiceImpact(tx, userId, invoiceId, false);
    await tx.salesInvoice.delete({ where: { id: existing.id } });
    return {
      deleted: true,
      invoiceNumber: existing.invoiceNumber,
      reversedTotalAmount: existing.totalAmount,
      reversedPaidAmount: existing.paidAmount,
      reversedAdvanceApplied: existing.advanceApplied,
      reversedReceiptsCount: existing.payments.length,
    };
  });
}

export interface RecordSalesPaymentInput {
  customerId?: number;
  salesInvoiceId?: number;
  paymentDate: Date;
  amount: number;
  accountCode: string; // '1000' or '1010'
  notes?: string;
}

export async function recordSalesPayment(userId: number, input: RecordSalesPaymentInput) {
  const amount = round2(input.amount);
  if (amount <= 0) {
    throw new Error('Receiving amount must be greater than zero.');
  }

  return prisma.$transaction(async (tx) => {
    let customerId = input.customerId;
    if (!customerId && input.salesInvoiceId) {
      const refInv = await tx.salesInvoice.findFirst({
        where: { id: input.salesInvoiceId, userId },
        select: { customerId: true },
      });
      if (!refInv) throw new Error('Sales invoice not found.');
      customerId = refInv.customerId;
    }
    if (!customerId) {
      throw new Error('Please select a customer.');
    }

    const customer = await tx.customer.findFirst({
      where: { id: customerId, userId },
    });
    if (!customer) throw new Error('Customer not found.');

    const cashAccount = await tx.account.findUnique({
      where: {
        userId_code: { userId, code: input.accountCode || ACCOUNT_CODES.CASH_IN_HAND },
      },
    });
    if (!cashAccount) throw new Error('Receiving cash/bank account not found.');

    const openingPaidAgg = await tx.salesPayment.aggregate({
      where: {
        userId,
        customerId: customer.id,
        salesInvoiceId: null,
        isAdvance: false,
      },
      _sum: { amount: true },
    });
    const openingPaidBefore = round2(openingPaidAgg._sum.amount || 0);
    const openingDueBefore = round2(Math.max(0, (customer.openingBalance || 0) - openingPaidBefore));

    // Fetch all pending invoices for this customer from oldest to latest (FIFO)
    const pendingInvoices = await tx.salesInvoice.findMany({
      where: {
        userId,
        customerId: customer.id,
        balanceDue: { gt: 0.005 },
      },
      orderBy: [{ invoiceDate: 'asc' }, { id: 'asc' }],
    });

    const invoicesPendingBefore = round2(
      pendingInvoices.reduce((sum, inv) => sum + inv.balanceDue, 0)
    );
    const totalPendingBefore = round2(openingDueBefore + invoicesPendingBefore);
    const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';

    let remainingAmount = amount;
    let settledTotal = 0;
    const createdReceipts = [];

    // Settle Opening Receivable Balance first (FIFO before newer invoices)
    if (openingDueBefore > 0.005 && remainingAmount > 0.005) {
      const payForOpening = round2(Math.min(remainingAmount, openingDueBefore));
      if (payForOpening > 0) {
        const receiptNumber = await generateNextNumber(
          tx,
          userId,
          'RCP',
          'salesPayment',
          'receiptNumber'
        );

        const openingReceipt = await tx.salesPayment.create({
          data: {
            userId,
            receiptNumber,
            customerId: customer.id,
            salesInvoiceId: null,
            accountId: cashAccount.id,
            paymentDate: input.paymentDate,
            amount: payForOpening,
            isAdvance: false,
            paymentMode,
            notes: input.notes?.trim() || 'Against Opening Receivable Balance',
          },
          include: {
            customer: true,
            salesInvoice: true,
            account: true,
          },
        });

        await postJournalEntry(tx, userId, {
          date: input.paymentDate,
          referenceType: 'SALES_PAYMENT',
          referenceId: receiptNumber,
          description: `Customer Receipt ${receiptNumber} from ${customer.name} for Opening Receivable Balance`,
          lines: [
            {
              accountCode: cashAccount.code,
              debit: payForOpening,
              narration: `Received into ${cashAccount.name} — ${receiptNumber}`,
            },
            {
              accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
              credit: payForOpening,
              narration: `Settled Opening Balance (${customer.name})`,
            },
          ],
        });

        createdReceipts.push(openingReceipt);
        settledTotal = round2(settledTotal + payForOpening);
        remainingAmount = round2(remainingAmount - payForOpening);
      }
    }

    for (const inv of pendingInvoices) {
      if (remainingAmount <= 0.005) break;

      const payForInv = round2(Math.min(remainingAmount, inv.balanceDue));
      if (payForInv <= 0) continue;

      const newPaidAmount = round2(inv.paidAmount + payForInv);
      const newBalanceDue = round2(Math.max(0, inv.totalAmount - newPaidAmount));
      const newStatus = newBalanceDue <= 0.005 ? 'PAID' : 'PARTIAL';

      await tx.salesInvoice.update({
        where: { id: inv.id },
        data: {
          paidAmount: newPaidAmount,
          balanceDue: newBalanceDue,
          status: newStatus,
        },
      });

      const receiptNumber = await generateNextNumber(
        tx,
        userId,
        'RCP',
        'salesPayment',
        'receiptNumber'
      );

      const receipt = await tx.salesPayment.create({
        data: {
          userId,
          receiptNumber,
          customerId: customer.id,
          salesInvoiceId: inv.id,
          accountId: cashAccount.id,
          paymentDate: input.paymentDate,
          amount: payForInv,
          isAdvance: false,
          paymentMode,
          notes: input.notes?.trim() || null,
        },
        include: {
          customer: true,
          salesInvoice: true,
          account: true,
        },
      });

      await postJournalEntry(tx, userId, {
        date: input.paymentDate,
        referenceType: 'SALES_PAYMENT',
        referenceId: receiptNumber,
        description: `Customer Receipt ${receiptNumber} from ${customer.name} for ${inv.invoiceNumber}`,
        lines: [
          {
            accountCode: cashAccount.code,
            debit: payForInv,
            narration: `Received into ${cashAccount.name} — ${receiptNumber}`,
          },
          {
            accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
            credit: payForInv,
            narration: `Settled ${inv.invoiceNumber} (${customer.name})`,
          },
        ],
      });

      createdReceipts.push(receipt);
      settledTotal = round2(settledTotal + payForInv);
      remainingAmount = round2(remainingAmount - payForInv);
    }

    // Any excess beyond total pending invoices becomes Customer Advance Credit
    const advanceAdded = remainingAmount > 0.005 ? round2(remainingAmount) : 0;
    let newCustomerAdvanceBalance = round2(customer.advanceBalance || 0);

    if (advanceAdded > 0) {
      await tx.account.upsert({
        where: { userId_code: { userId, code: ACCOUNT_CODES.CUSTOMER_ADVANCES } },
        update: {},
        create: {
          userId,
          code: ACCOUNT_CODES.CUSTOMER_ADVANCES,
          name: 'Customer Advances',
          type: 'LIABILITY',
          normalBalance: 'CREDIT',
          isSystem: true,
          balance: 0,
        },
      });

      newCustomerAdvanceBalance = round2(newCustomerAdvanceBalance + advanceAdded);
      await tx.customer.update({
        where: { id: customer.id },
        data: { advanceBalance: newCustomerAdvanceBalance },
      });

      const advReceiptNumber = await generateNextNumber(
        tx,
        userId,
        'RCP',
        'salesPayment',
        'receiptNumber'
      );

      const advReceipt = await tx.salesPayment.create({
        data: {
          userId,
          receiptNumber: advReceiptNumber,
          customerId: customer.id,
          salesInvoiceId: null,
          accountId: cashAccount.id,
          paymentDate: input.paymentDate,
          amount: advanceAdded,
          isAdvance: true,
          paymentMode,
          notes: input.notes?.trim() || 'Customer Advance Credit (auto-deduct on next sale)',
        },
        include: {
          customer: true,
          salesInvoice: true,
          account: true,
        },
      });

      await postJournalEntry(tx, userId, {
        date: input.paymentDate,
        referenceType: 'SALES_PAYMENT',
        referenceId: advReceiptNumber,
        description: `Customer Advance Receipt ${advReceiptNumber} from ${customer.name}`,
        lines: [
          {
            accountCode: cashAccount.code,
            debit: advanceAdded,
            narration: `Advance received into ${cashAccount.name} — ${advReceiptNumber}`,
          },
          {
            accountCode: ACCOUNT_CODES.CUSTOMER_ADVANCES,
            credit: advanceAdded,
            narration: `Advance credit held for ${customer.name}`,
          },
        ],
      });

      createdReceipts.push(advReceipt);
    }

    return {
      customerId: customer.id,
      customerName: customer.name,
      totalReceived: amount,
      totalPendingBefore,
      settledTotal,
      advanceAdded,
      remainingPendingTotal: round2(Math.max(0, totalPendingBefore - settledTotal)),
      newCustomerAdvanceBalance,
      receipts: createdReceipts,
    };
  });
}
