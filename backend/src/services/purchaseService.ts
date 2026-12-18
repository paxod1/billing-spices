import { prisma } from '../lib/prisma';
import {
  ACCOUNT_CODES,
  convertToKg,
  generateNextNumber,
  postJournalEntry,
  round2,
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

export async function createPurchaseInvoice(userId: number, input: CreatePurchaseInvoiceInput) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one line item is required.');
  }

  return prisma.$transaction(async (tx) => {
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
    const requestedPaid = round2(Math.max(0, input.paidNow || 0));
    if (requestedPaid > totalAmount + 0.01) {
      throw new Error(
        `Pay now amount ₹${requestedPaid} exceeds purchase invoice total ₹${totalAmount}.`
      );
    }
    const actualPaidNow = requestedPaid > 0 ? Math.min(requestedPaid, totalAmount) : 0;
    const balanceDue = round2(Math.max(0, totalAmount - actualPaidNow));
    const invoiceStatus =
      balanceDue <= 0.005 ? 'PAID' : actualPaidNow > 0 ? 'PARTIAL' : 'UNPAID';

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
      if (cashAccount.balance + 0.005 < actualPaidNow) {
        throw new Error(
          `Insufficient balance in ${cashAccount.name} (Available: ₹${round2(cashAccount.balance).toLocaleString('en-IN')}, Needed: ₹${actualPaidNow.toLocaleString('en-IN')}). Please add Cash/Capital first or save as Unpaid.`
        );
      }
    }

    const invoiceNumber = await generateNextNumber(tx, userId, 'PUR', 'purchaseInvoice', 'invoiceNumber');

    const invoice = await tx.purchaseInvoice.create({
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
        paidAmount: actualPaidNow,
        balanceDue,
        status: invoiceStatus,
        notes: input.notes?.trim() || null,
        items: {
          create: preparedItems.map((i) => ({
            productId: i.productId,
            unit: i.unit,
            enteredQty: i.enteredQty,
            qtyKg: i.qtyKg,
            remainingQtyKg: i.qtyKg,
            ratePerKg: i.ratePerKg,
            taxPercent: i.taxPercent,
            taxAmount: i.taxAmount,
            lineTotal: i.lineTotal,
          })),
        },
      },
      include: {
        supplier: true,
        items: { include: { product: true } },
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

    await postJournalEntry(tx, userId, {
      date: input.invoiceDate,
      referenceType: 'PURCHASE',
      referenceId: invoiceNumber,
      description: `Purchase Invoice ${invoiceNumber} from ${supplier.name}`,
      lines: journalLines,
    });

    if (actualPaidNow > 0 && cashAccount) {
      const paymentNumber = await generateNextNumber(
        tx,
        userId,
        'PAY',
        'purchasePayment',
        'paymentNumber'
      );
      const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';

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

      await postJournalEntry(tx, userId, {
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
    }

    return invoice;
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
  allocations: PurchasePaymentAllocation[];
}

export async function recordPurchasePayment(userId: number, input: RecordPurchasePaymentInput) {
  const validAllocations = input.allocations.filter((a) => round2(a.amount) > 0);
  if (validAllocations.length === 0) {
    throw new Error('Enter a paying amount greater than zero for at least one invoice.');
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

    const totalPaying = round2(validAllocations.reduce((s, a) => s + round2(a.amount), 0));
    if (cashAccount.balance + 0.005 < totalPaying) {
      throw new Error(
        `Insufficient balance in ${cashAccount.name} (Available: ₹${round2(cashAccount.balance).toLocaleString('en-IN')}, Needed: ₹${totalPaying.toLocaleString('en-IN')}). Please add Cash/Capital first.`
      );
    }

    const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';
    const createdPayments = [];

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

    return createdPayments;
  });
}
