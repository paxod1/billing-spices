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
import { getBrandConfig } from '../utils/brand';

export interface PurchaseItemInput {
  productId: number;
  unit: string;
  qty: number;
  ratePerKg: number;
  taxPercent?: number;
}

export interface CreatePurchaseInvoiceInput {
  supplierId: number;
  supplierBillNo?: string;
  companyAddress?: string;
  supplierAddress?: string;
  invoiceDate: Date;
  withTax: boolean;
  taxType?: 'CGST_SGST' | 'IGST';
  notes?: string;
  paidNow?: number;
  paymentAccountCode?: string;
  paymentNotes?: string;
  items: PurchaseItemInput[];
}

async function applyPurchaseInvoiceInTx(
  tx: Prisma.TransactionClient,
  userId: number,
  input: CreatePurchaseInvoiceInput,
  existing?: {
    id: number;
    invoiceNumber: string;
    firstPayment?: { id: number; paymentNumber: string } | null;
  }
) {
  const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, userId } });
  if (!supplier) throw new Error('Selected supplier does not exist.');

  const company = await tx.companySetting.findUnique({ where: { userId } });
  const brand = getBrandConfig();
  const companyAddress =
    input.companyAddress?.trim() ||
    company?.address ||
    `${brand.companyName}, ${brand.address}`;

  let subtotal = 0;
  let totalTax = 0;

  const preparedItems: Array<{
    productId: number;
    unit: string;
    enteredQty: number;
    qtyKg: number;
    ratePerKg: number;
    taxPercent: number;
    taxAmount: number;
    lineTotal: number;
    lineSubtotal: number;
  }> = [];

  for (const item of input.items) {
    if (item.qty <= 0 || item.ratePerKg <= 0) {
      throw new Error('Quantity and rate must be greater than zero.');
    }

    const product = await tx.product.findFirst({ where: { id: item.productId, userId } });
    if (!product) throw new Error(`Product ID ${item.productId} not found.`);

    const qtyKg = convertToKg(item.unit || 'KG', item.qty, product.bagWeightKg);
    const lineSubtotal = round2(qtyKg * item.ratePerKg);
    const taxPercent = input.withTax ? Math.max(0, item.taxPercent ?? product.defaultTaxRate ?? 5) : 0;
    const taxAmount = input.withTax ? round2((lineSubtotal * taxPercent) / 100) : 0;
    const lineTotal = round2(lineSubtotal + taxAmount);

    subtotal = round2(subtotal + lineSubtotal);
    totalTax = round2(totalTax + taxAmount);

    preparedItems.push({
      productId: product.id,
      unit: item.unit || 'KG',
      enteredQty: item.qty,
      qtyKg,
      ratePerKg: round2(item.ratePerKg),
      taxPercent,
      taxAmount,
      lineTotal,
      lineSubtotal,
    });

    const existingStock = Math.max(0, product.stockQty);
    const existingValue = existingStock * product.avgCost;
    const newStock = Math.round((existingStock + qtyKg) * 10000) / 10000;
    const newAvgCost =
      newStock > 0
        ? Math.round(((existingValue + lineSubtotal) / newStock) * 10000) / 10000
        : item.ratePerKg;

    await tx.product.update({
      where: { id: product.id },
      data: {
        stockQty: newStock,
        avgCost: newAvgCost,
      },
    });
  }

  const totalAmount = round2(subtotal + totalTax);
  const availableAdvance = round2(Math.max(0, supplier.advanceBalance || 0));
  const advanceApplied = round2(Math.min(availableAdvance, totalAmount));
  const remainingAfterAdvance = round2(Math.max(0, totalAmount - advanceApplied));

  const requestedPaid = round2(Math.max(0, input.paidNow || 0));
  if (requestedPaid > remainingAfterAdvance + 0.01) {
    throw new Error(
      `Pay now amount ₹${requestedPaid} exceeds net payable balance ₹${remainingAfterAdvance} after ₹${advanceApplied} advance credit.`
    );
  }
  const actualPaidNow =
    requestedPaid > 0 ? Math.min(requestedPaid, remainingAfterAdvance) : 0;
  const totalPaid = round2(advanceApplied + actualPaidNow);
  const balanceDue = round2(Math.max(0, totalAmount - totalPaid));
  const invoiceStatus =
    balanceDue <= 0.005 ? 'PAID' : totalPaid > 0 ? 'PARTIAL' : 'UNPAID';

  let cashAccount: { id: number; code: string; name: string; balance: number } | null = null;
  if (actualPaidNow > 0) {
    cashAccount = await tx.account.findUnique({
      where: {
        userId_code: {
          userId,
          code: input.paymentAccountCode || ACCOUNT_CODES.CASH_IN_HAND,
        },
      },
    });
    if (!cashAccount) throw new Error('Payment account not found.');
    if (!existing && cashAccount.balance + 0.005 < actualPaidNow) {
      throw new Error(
        `Insufficient balance in ${cashAccount.name} (Available: ₹${round2(cashAccount.balance).toLocaleString('en-IN')}, Needed: ₹${actualPaidNow.toLocaleString('en-IN')}). Please add Cash/Capital first or save as Unpaid.`
      );
    }
  }

  const invoiceNumber =
    existing?.invoiceNumber ||
    (await generateNextNumber(tx, userId, 'PUR', 'purchaseInvoice', 'invoiceNumber'));

  const itemCreateData = preparedItems.map((i) => ({
    productId: i.productId,
    unit: i.unit,
    enteredQty: i.enteredQty,
    qtyKg: i.qtyKg,
    remainingQtyKg: i.qtyKg,
    ratePerKg: i.ratePerKg,
    taxPercent: i.taxPercent,
    taxAmount: i.taxAmount,
    lineTotal: i.lineTotal,
  }));

  const invoice = existing
    ? await tx.purchaseInvoice.update({
        where: { id: existing.id },
        data: {
          supplierBillNo: input.supplierBillNo?.trim() || null,
          supplierId: supplier.id,
          companyAddress,
          supplierAddress: input.supplierAddress?.trim() || supplier.address || null,
          invoiceDate: input.invoiceDate,
          withTax: input.withTax,
          taxType: input.taxType || 'CGST_SGST',
          subtotal,
          taxAmount: totalTax,
          totalAmount,
          advanceApplied,
          paidAmount: totalPaid,
          balanceDue,
          status: invoiceStatus,
          notes: input.notes?.trim() || null,
          items: { create: itemCreateData },
        },
        include: {
          supplier: true,
          items: { include: { product: true } },
          payments: { include: { account: true } },
        },
      })
    : await tx.purchaseInvoice.create({
        data: {
          userId,
          invoiceNumber,
          supplierBillNo: input.supplierBillNo?.trim() || null,
          supplierId: supplier.id,
          companyAddress,
          supplierAddress: input.supplierAddress?.trim() || supplier.address || null,
          invoiceDate: input.invoiceDate,
          withTax: input.withTax,
          taxType: input.taxType || 'CGST_SGST',
          subtotal,
          taxAmount: totalTax,
          totalAmount,
          advanceApplied,
          paidAmount: totalPaid,
          balanceDue,
          status: invoiceStatus,
          notes: input.notes?.trim() || null,
          items: { create: itemCreateData },
        },
        include: {
          supplier: true,
          items: { include: { product: true } },
          payments: { include: { account: true } },
        },
      });

  const journalLines = [
    {
      accountCode: ACCOUNT_CODES.INVENTORY_ASSET,
      debit: subtotal,
      narration: `Spice stock purchased — ${invoiceNumber}`,
    },
    ...(totalTax > 0
      ? [
          {
            accountCode: ACCOUNT_CODES.INPUT_GST_RECEIVABLE,
            debit: totalTax,
            narration: `Input GST (${input.taxType || 'CGST_SGST'}) on ${invoiceNumber}`,
          },
        ]
      : []),
    {
      accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE,
      credit: totalAmount,
      narration: `Payable to ${supplier.name} — ${invoiceNumber}`,
    },
  ];

  await upsertJournalEntryByRef(tx, userId, {
    date: input.invoiceDate,
    referenceType: 'PURCHASE',
    referenceId: invoiceNumber,
    description: `Purchase Invoice ${invoiceNumber} from ${supplier.name}`,
    lines: journalLines,
  });

  if (advanceApplied > 0) {
    await tx.account.upsert({
      where: { userId_code: { userId, code: ACCOUNT_CODES.SUPPLIER_ADVANCES } },
      update: {},
      create: {
        userId,
        code: ACCOUNT_CODES.SUPPLIER_ADVANCES,
        name: 'Supplier Advances',
        type: 'ASSET',
        normalBalance: 'DEBIT',
        isSystem: true,
        balance: 0,
      },
    });

    await tx.supplier.update({
      where: { id: supplier.id },
      data: {
        advanceBalance: round2(Math.max(0, availableAdvance - advanceApplied)),
      },
    });

    await upsertJournalEntryByRef(tx, userId, {
      date: input.invoiceDate,
      referenceType: 'ADVANCE_APPLIED',
      referenceId: invoiceNumber,
      description: `Applied Supplier Advance (${supplier.name}) to ${invoiceNumber}`,
      lines: [
        {
          accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE,
          debit: advanceApplied,
          narration: `Advance adjusted against ${invoiceNumber}`,
        },
        {
          accountCode: ACCOUNT_CODES.SUPPLIER_ADVANCES,
          credit: advanceApplied,
          narration: `Supplier advance used on ${invoiceNumber}`,
        },
      ],
    });
  } else if (existing) {
    await deleteJournalEntriesByRefs(tx, userId, [
      { referenceType: 'ADVANCE_APPLIED', referenceId: invoiceNumber },
    ]);
  }

  const reusedPayment = existing?.firstPayment || null;
  if (actualPaidNow > 0 && cashAccount) {
    const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';
    let paymentNumber: string;

    if (reusedPayment) {
      paymentNumber = reusedPayment.paymentNumber;
      await tx.purchasePayment.update({
        where: { id: reusedPayment.id },
        data: {
          supplierId: supplier.id,
          accountId: cashAccount.id,
          paymentDate: input.invoiceDate,
          amount: actualPaidNow,
          paymentMode,
          notes: input.paymentNotes?.trim() || `Paid with invoice ${invoiceNumber}`,
        },
      });
    } else {
      paymentNumber = await generateNextNumber(
        tx,
        userId,
        'PAY',
        'purchasePayment',
        'paymentNumber'
      );
      await tx.purchasePayment.create({
        data: {
          userId,
          paymentNumber,
          supplierId: supplier.id,
          purchaseInvoiceId: invoice.id,
          accountId: cashAccount.id,
          paymentDate: input.invoiceDate,
          amount: actualPaidNow,
          paymentMode,
          notes: input.paymentNotes?.trim() || `Paid with invoice ${invoiceNumber}`,
        },
      });
    }

    await upsertJournalEntryByRef(tx, userId, {
      date: input.invoiceDate,
      referenceType: 'PURCHASE_PAYMENT',
      referenceId: paymentNumber,
      description: `Vendor Payment ${paymentNumber} to ${supplier.name} for ${invoiceNumber}`,
      lines: [
        {
          accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE,
          debit: actualPaidNow,
          narration: `Settled ${invoiceNumber} (${supplier.name})`,
        },
        {
          accountCode: cashAccount.code,
          credit: actualPaidNow,
          narration: `Paid via ${cashAccount.name} — ${paymentNumber}`,
        },
      ],
    });

    const latestCash = await tx.account.findUnique({ where: { id: cashAccount.id } });
    if (latestCash && latestCash.balance < -0.005) {
      throw new Error(
        `Insufficient balance in ${cashAccount.name} for updated payment ₹${actualPaidNow.toLocaleString('en-IN')}. Please add Cash/Capital first or lower Pay Now amount.`
      );
    }
  } else if (reusedPayment) {
    await deleteJournalEntriesByRefs(tx, userId, [
      { referenceType: 'PURCHASE_PAYMENT', referenceId: reusedPayment.paymentNumber },
    ]);
    await tx.purchasePayment.delete({ where: { id: reusedPayment.id } });
  }

  return invoice;
}

async function reversePurchaseInvoiceImpact(
  tx: Prisma.TransactionClient,
  userId: number,
  invoiceId: number,
  keepJournalsForEdit = false
) {
  const existing = await tx.purchaseInvoice.findFirst({
    where: { id: invoiceId, userId, isInternalSort: false },
    include: {
      supplier: true,
      items: { include: { product: true, salesLots: true } },
      payments: { include: { account: true } },
    },
  });

  if (!existing) {
    throw new Error('Purchase invoice not found.');
  }

  if (keepJournalsForEdit) {
    assertWithin24Hours(existing.createdAt, `Purchase Invoice ${existing.invoiceNumber}`);
  }

  for (const item of existing.items) {
    const consumedKg = Math.max(0, round2(item.qtyKg - item.remainingQtyKg));
    if (item.salesLots.length > 0 || item.remainingQtyKg < item.qtyKg - 0.0001) {
      throw new Error(
        `Cannot modify ${existing.invoiceNumber}: ${item.product.name} (${consumedKg} KG) has already been sold or sorted. Delete or edit the dependent sale first.`
      );
    }
  }

  // Delete purchase items first so recomputeProductAvgCostFromLots excludes this invoice's lots
  await tx.purchaseItem.deleteMany({ where: { purchaseInvoiceId: existing.id } });

  for (const item of existing.items) {
    const product = await tx.product.findFirst({ where: { id: item.productId, userId } });
    if (!product) continue;
    if (product.stockQty + 0.0001 < item.qtyKg) {
      throw new Error(
        `Cannot reverse ${existing.invoiceNumber}: current stock for ${product.name} (${product.stockQty} KG) is less than purchased quantity (${item.qtyKg} KG).`
      );
    }
    const newStock = Math.max(0, Math.round((product.stockQty - item.qtyKg) * 10000) / 10000);
    const newAvgCost = await recomputeProductAvgCostFromLots(
      tx,
      product.id,
      newStock,
      product.avgCost
    );
    await tx.product.update({
      where: { id: product.id },
      data: { stockQty: newStock, avgCost: newAvgCost },
    });
  }

  if (existing.advanceApplied > 0 && existing.supplierId) {
    await tx.supplier.update({
      where: { id: existing.supplierId },
      data: { advanceBalance: { increment: round2(existing.advanceApplied) } },
    });
  }

  if (!keepJournalsForEdit) {
    const journalRefs: Array<{ referenceType: string; referenceId: string }> = [
      { referenceType: 'PURCHASE', referenceId: existing.invoiceNumber },
    ];
    if (existing.advanceApplied > 0) {
      journalRefs.push({ referenceType: 'ADVANCE_APPLIED', referenceId: existing.invoiceNumber });
    }
    for (const pay of existing.payments) {
      journalRefs.push({ referenceType: 'PURCHASE_PAYMENT', referenceId: pay.paymentNumber });
    }

    await deleteJournalEntriesByRefs(tx, userId, journalRefs);

    if (existing.payments.length > 0) {
      await tx.purchasePayment.deleteMany({
        where: { purchaseInvoiceId: existing.id, userId },
      });
    }
  } else if (existing.payments.length > 1) {
    const extraPayments = existing.payments.slice(1);
    await deleteJournalEntriesByRefs(
      tx,
      userId,
      extraPayments.map((p) => ({
        referenceType: 'PURCHASE_PAYMENT',
        referenceId: p.paymentNumber,
      }))
    );
    await tx.purchasePayment.deleteMany({
      where: { id: { in: extraPayments.map((p) => p.id) }, userId },
    });
  }

  return existing;
}

export async function createPurchaseInvoice(userId: number, input: CreatePurchaseInvoiceInput) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one line item is required.');
  }

  return prisma.$transaction(async (tx) => {
    return applyPurchaseInvoiceInTx(tx, userId, input);
  });
}

export async function updatePurchaseInvoice(
  userId: number,
  invoiceId: number,
  input: CreatePurchaseInvoiceInput
) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one line item is required.');
  }

  return prisma.$transaction(async (tx) => {
    const existing = await reversePurchaseInvoiceImpact(tx, userId, invoiceId, true);
    const firstPayment = existing.payments[0]
      ? { id: existing.payments[0].id, paymentNumber: existing.payments[0].paymentNumber }
      : null;
    return applyPurchaseInvoiceInTx(tx, userId, input, {
      id: existing.id,
      invoiceNumber: existing.invoiceNumber,
      firstPayment,
    });
  });
}

export async function deletePurchaseInvoice(userId: number, invoiceId: number) {
  return prisma.$transaction(async (tx) => {
    const existing = await reversePurchaseInvoiceImpact(tx, userId, invoiceId, false);
    await tx.purchaseInvoice.delete({ where: { id: existing.id } });
    return {
      deleted: true,
      invoiceNumber: existing.invoiceNumber,
      reversedTotalAmount: existing.totalAmount,
      reversedPaidAmount: existing.paidAmount,
      reversedAdvanceApplied: existing.advanceApplied,
      reversedPaymentsCount: existing.payments.length,
    };
  });
}

export interface PurchasePaymentAllocation {
  purchaseInvoiceId: number;
  amount: number;
}

export interface RecordPurchasePaymentInput {
  supplierId: number;
  paymentDate: Date;
  accountCode: string; // '1000' or '1010'
  notes?: string;
  allocations?: PurchasePaymentAllocation[];
  openingAmount?: number;
  advanceAmount?: number;
}

export async function recordPurchasePayment(userId: number, input: RecordPurchasePaymentInput) {
  const validAllocations = (input.allocations || []).filter((a) => round2(a.amount) > 0);
  const openingAmount = round2(Math.max(0, input.openingAmount || 0));
  const advanceAmount = round2(Math.max(0, input.advanceAmount || 0));

  if (validAllocations.length === 0 && openingAmount <= 0 && advanceAmount <= 0) {
    throw new Error('Enter a paying amount for an invoice, opening balance, or a Supplier Advance.');
  }

  return prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, userId } });
    if (!supplier) throw new Error('Supplier not found.');

    const cashAccount = await tx.account.findUnique({
      where: {
        userId_code: { userId, code: input.accountCode || ACCOUNT_CODES.CASH_IN_HAND },
      },
    });
    if (!cashAccount) throw new Error('Payment account not found.');

    const invoicesPaying = round2(validAllocations.reduce((s, a) => s + round2(a.amount), 0));
    const totalPaying = round2(openingAmount + invoicesPaying + advanceAmount);
    if (cashAccount.balance + 0.005 < totalPaying) {
      throw new Error(
        `Insufficient balance in ${cashAccount.name} (Available: ₹${round2(cashAccount.balance).toLocaleString('en-IN')}, Needed: ₹${totalPaying.toLocaleString('en-IN')}). Please add Cash/Capital first.`
      );
    }

    const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';
    const createdPayments = [];

    if (openingAmount > 0) {
      const openingPaidAgg = await tx.purchasePayment.aggregate({
        where: {
          userId,
          supplierId: supplier.id,
          purchaseInvoiceId: null,
          isAdvance: false,
        },
        _sum: { amount: true },
      });
      const openingDue = round2(
        Math.max(0, (supplier.openingBalance || 0) - (openingPaidAgg._sum.amount || 0))
      );
      if (openingAmount > openingDue + 0.01) {
        throw new Error(
          `Opening payment ₹${openingAmount} exceeds opening balance due ₹${openingDue} for ${supplier.name}.`
        );
      }

      const actualOpeningPay = Math.min(openingAmount, openingDue);
      const paymentNumber = await generateNextNumber(
        tx,
        userId,
        'PAY',
        'purchasePayment',
        'paymentNumber'
      );
      const openingPayment = await tx.purchasePayment.create({
        data: {
          userId,
          paymentNumber,
          supplierId: supplier.id,
          purchaseInvoiceId: null,
          accountId: cashAccount.id,
          paymentDate: input.paymentDate,
          amount: actualOpeningPay,
          isAdvance: false,
          paymentMode,
          notes: input.notes?.trim() || 'Against Opening Payable Balance',
        },
        include: {
          purchaseInvoice: true,
          supplier: true,
          account: true,
        },
      });

      await postJournalEntry(tx, userId, {
        date: input.paymentDate,
        referenceType: 'PURCHASE_PAYMENT',
        referenceId: paymentNumber,
        description: `Vendor Payment ${paymentNumber} to ${supplier.name} for Opening Payable Balance`,
        lines: [
          {
            accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE,
            debit: actualOpeningPay,
            narration: `Settled Opening Balance (${supplier.name})`,
          },
          {
            accountCode: cashAccount.code,
            credit: actualOpeningPay,
            narration: `Paid via ${cashAccount.name} — ${paymentNumber}`,
          },
        ],
      });

      createdPayments.push(openingPayment);
    }

    for (const alloc of validAllocations) {
      const amount = round2(alloc.amount);
      const inv = await tx.purchaseInvoice.findFirst({
        where: { id: alloc.purchaseInvoiceId, userId },
      });
      if (!inv || inv.supplierId !== supplier.id) {
        throw new Error(`Purchase invoice #${alloc.purchaseInvoiceId} not found for this supplier.`);
      }
      if (amount > inv.balanceDue + 0.01) {
        throw new Error(
          `Payment ₹${amount} exceeds balance due ₹${inv.balanceDue} for ${inv.invoiceNumber}.`
        );
      }

      const actualPaid = Math.min(amount, inv.balanceDue);
      const newPaidAmount = round2(inv.paidAmount + actualPaid);
      const newBalanceDue = round2(Math.max(0, inv.totalAmount - newPaidAmount));
      const newStatus = newBalanceDue <= 0.005 ? 'PAID' : 'PARTIAL';

      await tx.purchaseInvoice.update({
        where: { id: inv.id },
        data: {
          paidAmount: newPaidAmount,
          balanceDue: newBalanceDue,
          status: newStatus,
        },
      });

      const paymentNumber = await generateNextNumber(tx, userId, 'PAY', 'purchasePayment', 'paymentNumber');
      const payment = await tx.purchasePayment.create({
        data: {
          userId,
          paymentNumber,
          supplierId: supplier.id,
          purchaseInvoiceId: inv.id,
          accountId: cashAccount.id,
          paymentDate: input.paymentDate,
          amount: actualPaid,
          isAdvance: false,
          paymentMode,
          notes: input.notes?.trim() || null,
        },
        include: {
          purchaseInvoice: true,
          supplier: true,
          account: true,
        },
      });

      await postJournalEntry(tx, userId, {
        date: input.paymentDate,
        referenceType: 'PURCHASE_PAYMENT',
        referenceId: paymentNumber,
        description: `Vendor Payment ${paymentNumber} to ${supplier.name} for ${inv.invoiceNumber}`,
        lines: [
          {
            accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE,
            debit: actualPaid,
            narration: `Settled ${inv.invoiceNumber} (${supplier.name})`,
          },
          {
            accountCode: cashAccount.code,
            credit: actualPaid,
            narration: `Paid via ${cashAccount.name} — ${paymentNumber}`,
          },
        ],
      });

      createdPayments.push(payment);
    }

    let newSupplierAdvanceBalance = round2(supplier.advanceBalance || 0);
    if (advanceAmount > 0) {
      await tx.account.upsert({
        where: { userId_code: { userId, code: ACCOUNT_CODES.SUPPLIER_ADVANCES } },
        update: {},
        create: {
          userId,
          code: ACCOUNT_CODES.SUPPLIER_ADVANCES,
          name: 'Supplier Advances',
          type: 'ASSET',
          normalBalance: 'DEBIT',
          isSystem: true,
          balance: 0,
        },
      });

      newSupplierAdvanceBalance = round2(newSupplierAdvanceBalance + advanceAmount);
      await tx.supplier.update({
        where: { id: supplier.id },
        data: { advanceBalance: newSupplierAdvanceBalance },
      });

      const advPayNumber = await generateNextNumber(
        tx,
        userId,
        'PAY',
        'purchasePayment',
        'paymentNumber'
      );

      const advPayment = await tx.purchasePayment.create({
        data: {
          userId,
          paymentNumber: advPayNumber,
          supplierId: supplier.id,
          purchaseInvoiceId: null,
          accountId: cashAccount.id,
          paymentDate: input.paymentDate,
          amount: advanceAmount,
          isAdvance: true,
          paymentMode,
          notes: input.notes?.trim() || 'Supplier Advance Payment (auto-deduct on next purchase)',
        },
        include: {
          purchaseInvoice: true,
          supplier: true,
          account: true,
        },
      });

      await postJournalEntry(tx, userId, {
        date: input.paymentDate,
        referenceType: 'PURCHASE_PAYMENT',
        referenceId: advPayNumber,
        description: `Supplier Advance Payment ${advPayNumber} to ${supplier.name}`,
        lines: [
          {
            accountCode: ACCOUNT_CODES.SUPPLIER_ADVANCES,
            debit: advanceAmount,
            narration: `Advance paid to ${supplier.name}`,
          },
          {
            accountCode: cashAccount.code,
            credit: advanceAmount,
            narration: `Paid via ${cashAccount.name} — ${advPayNumber}`,
          },
        ],
      });

      createdPayments.push(advPayment);
    }

    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      invoicesPaidTotal: invoicesPaying,
      advanceAdded: advanceAmount,
      totalPaid: totalPaying,
      newSupplierAdvanceBalance,
      payments: createdPayments,
    };
  });
}
