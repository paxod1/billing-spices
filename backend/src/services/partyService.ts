import { prisma } from '../lib/prisma';
import { ACCOUNT_CODES, postJournalEntry, round2 } from '../utils/accounting';

export interface CreateSupplierInput {
  name: string;
  phone?: string;
  gstin?: string;
  address?: string;
  openingBalance?: number;
}

export interface CreateCustomerInput {
  name: string;
  phone?: string;
  billingAddress?: string;
  shippingAddress?: string;
  gstin?: string;
  openingBalance?: number;
}

export async function createSupplier(userId: number, input: CreateSupplierInput) {
  const openingBalance = round2(input.openingBalance ?? 0);
  if (openingBalance < 0) {
    throw new Error('Opening balance cannot be negative.');
  }

  return prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.create({
      data: {
        userId,
        name: input.name.trim(),
        phone: input.phone?.trim() || null,
        gstin: input.gstin?.trim() || null,
        address: input.address?.trim() || null,
        openingBalance,
      },
    });

    if (openingBalance > 0) {
      await postJournalEntry(tx, userId, {
        date: new Date(),
        referenceType: 'OPENING_PARTY',
        referenceId: `SUP-${supplier.id}`,
        description: `Opening Payable Balance — Supplier: ${supplier.name}`,
        lines: [
          {
            accountCode: ACCOUNT_CODES.OWNER_CAPITAL,
            debit: openingBalance,
            narration: `Opening balance offset for ${supplier.name}`,
          },
          {
            accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE,
            credit: openingBalance,
            narration: `Opening Payable — ${supplier.name}`,
          },
        ],
      });
    }

    return supplier;
  });
}

export async function createCustomer(userId: number, input: CreateCustomerInput) {
  const openingBalance = round2(input.openingBalance ?? 0);
  if (openingBalance < 0) {
    throw new Error('Opening balance cannot be negative.');
  }

  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        userId,
        name: input.name.trim(),
        phone: input.phone?.trim() || null,
        billingAddress: input.billingAddress?.trim() || null,
        shippingAddress: input.shippingAddress?.trim() || input.billingAddress?.trim() || null,
        gstin: input.gstin?.trim() || null,
        openingBalance,
      },
    });

    if (openingBalance > 0) {
      await postJournalEntry(tx, userId, {
        date: new Date(),
        referenceType: 'OPENING_PARTY',
        referenceId: `CUS-${customer.id}`,
        description: `Opening Receivable Balance — Customer: ${customer.name}`,
        lines: [
          {
            accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
            debit: openingBalance,
            narration: `Opening Receivable — ${customer.name}`,
          },
          {
            accountCode: ACCOUNT_CODES.OWNER_CAPITAL,
            credit: openingBalance,
            narration: `Opening balance offset for ${customer.name}`,
          },
        ],
      });
    }

    return customer;
  });
}

export async function getSuppliersWithSummary(userId: number) {
  const suppliers = await prisma.supplier.findMany({
    where: { userId },
    include: {
      purchaseInvoices: {
        select: { id: true, totalAmount: true, paidAmount: true, balanceDue: true, status: true },
      },
      purchasePayments: {
        select: { id: true, amount: true, purchaseInvoiceId: true, isAdvance: true },
      },
    },
    orderBy: { name: 'asc' },
  });

  return suppliers.map((s) => {
    const totalPurchased = round2(
      s.openingBalance + s.purchaseInvoices.reduce((acc, inv) => acc + inv.totalAmount, 0)
    );
    const totalPaid = round2(
      s.purchasePayments.filter((p) => !p.isAdvance).reduce((acc, p) => acc + p.amount, 0)
    );
    const openingPaidAmount = round2(
      s.purchasePayments
        .filter((p) => !p.purchaseInvoiceId && !p.isAdvance)
        .reduce((acc, p) => acc + p.amount, 0)
    );
    const openingBalanceDue = round2(Math.max(0, s.openingBalance - openingPaidAmount));
    const invoicesDue = round2(s.purchaseInvoices.reduce((acc, inv) => acc + inv.balanceDue, 0));
    const balanceDue = round2(openingBalanceDue + invoicesDue);
    return {
      id: s.id,
      name: s.name,
      phone: s.phone,
      gstin: s.gstin,
      address: s.address,
      openingBalance: s.openingBalance,
      openingPaidAmount,
      openingBalanceDue,
      advanceBalance: round2(s.advanceBalance || 0),
      invoiceCount: s.purchaseInvoices.length,
      totalPurchased,
      totalPaid,
      balanceDue,
      createdAt: s.createdAt,
    };
  });
}

export async function getCustomersWithSummary(userId: number) {
  const customers = await prisma.customer.findMany({
    where: { userId },
    include: {
      salesInvoices: {
        select: { id: true, totalAmount: true, paidAmount: true, balanceDue: true, status: true },
      },
      salesPayments: {
        select: { id: true, amount: true, salesInvoiceId: true, isAdvance: true },
      },
    },
    orderBy: { name: 'asc' },
  });

  return customers.map((c) => {
    const totalBilled = round2(
      c.openingBalance + c.salesInvoices.reduce((acc, inv) => acc + inv.totalAmount, 0)
    );
    const totalReceived = round2(
      c.salesPayments.filter((p) => !p.isAdvance).reduce((acc, p) => acc + p.amount, 0)
    );
    const openingPaidAmount = round2(
      c.salesPayments
        .filter((p) => !p.salesInvoiceId && !p.isAdvance)
        .reduce((acc, p) => acc + p.amount, 0)
    );
    const openingBalanceDue = round2(Math.max(0, c.openingBalance - openingPaidAmount));
    const invoicesDue = round2(c.salesInvoices.reduce((acc, inv) => acc + inv.balanceDue, 0));
    const balanceDue = round2(openingBalanceDue + invoicesDue);
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      billingAddress: c.billingAddress,
      shippingAddress: c.shippingAddress,
      gstin: c.gstin,
      openingBalance: c.openingBalance,
      openingPaidAmount,
      openingBalanceDue,
      advanceBalance: round2(c.advanceBalance || 0),
      invoiceCount: c.salesInvoices.length,
      totalBilled,
      totalReceived,
      balanceDue,
      createdAt: c.createdAt,
    };
  });
}

export async function getSupplier360(userId: number, id: number) {
  const supplier = await prisma.supplier.findFirst({
    where: { id, userId },
    include: {
      purchaseInvoices: {
        include: { items: { include: { product: true } } },
        orderBy: { invoiceDate: 'asc' },
      },
      purchasePayments: {
        include: { purchaseInvoice: true, account: true },
        orderBy: { paymentDate: 'asc' },
      },
    },
  });

  if (!supplier) return null;

  type LedgerRow = {
    id: string;
    date: Date;
    type: 'OPENING' | 'INVOICE' | 'PAYMENT';
    refNumber: string;
    description: string;
    status?: string;
    billed: number;
    paid: number;
    runningBalance: number;
    invoiceId?: number;
  };

  const openingPaidAmount = round2(
    supplier.purchasePayments
      .filter((p) => !p.purchaseInvoiceId && !p.isAdvance)
      .reduce((acc, p) => acc + p.amount, 0)
  );
  const openingBalanceDue = round2(Math.max(0, supplier.openingBalance - openingPaidAmount));

  const rawEvents: Array<Omit<LedgerRow, 'runningBalance'>> = [];

  if (supplier.openingBalance > 0) {
    rawEvents.push({
      id: `OP-${supplier.id}`,
      date: supplier.createdAt,
      type: 'OPENING',
      refNumber: 'OPENING',
      description: 'Opening Payable Balance',
      status: openingBalanceDue <= 0.005 ? 'PAID' : openingPaidAmount > 0 ? 'PARTIAL' : 'UNPAID',
      billed: supplier.openingBalance,
      paid: 0,
    });
  }

  for (const inv of supplier.purchaseInvoices) {
    rawEvents.push({
      id: `INV-${inv.id}`,
      date: inv.invoiceDate,
      type: 'INVOICE',
      refNumber: inv.invoiceNumber,
      description: `Purchase Invoice${inv.supplierBillNo ? ` (Bill: ${inv.supplierBillNo})` : ''} — ${inv.items.length} item(s)`,
      status: inv.status,
      billed: inv.totalAmount,
      paid: 0,
      invoiceId: inv.id,
    });
  }

  for (const pay of supplier.purchasePayments) {
    if (pay.isAdvance) continue;
    rawEvents.push({
      id: `PAY-${pay.id}`,
      date: pay.paymentDate,
      type: 'PAYMENT',
      refNumber: pay.paymentNumber,
      description: pay.purchaseInvoice
        ? `Payment via ${pay.account.name} against ${pay.purchaseInvoice.invoiceNumber}`
        : `Payment via ${pay.account.name} against Opening Payable Balance`,
      status: 'PAID',
      billed: 0,
      paid: pay.amount,
      invoiceId: pay.purchaseInvoiceId ?? undefined,
    });
  }

  rawEvents.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  const ledger: LedgerRow[] = rawEvents.map((ev) => {
    running = round2(running + ev.billed - ev.paid);
    return { ...ev, runningBalance: running };
  });

  const totalPurchased = round2(
    supplier.openingBalance + supplier.purchaseInvoices.reduce((acc, inv) => acc + inv.totalAmount, 0)
  );
  const totalPaid = round2(
    supplier.purchasePayments.filter((p) => !p.isAdvance).reduce((acc, p) => acc + p.amount, 0)
  );
  const netBalanceDue = round2(
    openingBalanceDue + supplier.purchaseInvoices.reduce((acc, inv) => acc + inv.balanceDue, 0)
  );

  return {
    supplier,
    summary: {
      totalPurchased,
      totalPaid,
      netBalanceDue,
      openingBalanceDue,
      openingPaidAmount,
      advanceBalance: round2(supplier.advanceBalance || 0),
      pendingInvoicesCount: supplier.purchaseInvoices.filter((i) => i.balanceDue > 0).length,
    },
    pendingInvoices: supplier.purchaseInvoices.filter((i) => i.balanceDue > 0),
    ledger,
  };
}

export async function getCustomer360(userId: number, id: number) {
  const customer = await prisma.customer.findFirst({
    where: { id, userId },
    include: {
      salesInvoices: {
        include: { items: { include: { product: true } } },
        orderBy: { invoiceDate: 'asc' },
      },
      salesPayments: {
        include: { salesInvoice: true, account: true },
        orderBy: { paymentDate: 'asc' },
      },
    },
  });

  if (!customer) return null;

  type LedgerRow = {
    id: string;
    date: Date;
    type: 'OPENING' | 'INVOICE' | 'PAYMENT';
    refNumber: string;
    description: string;
    status?: string;
    billed: number;
    received: number;
    runningBalance: number;
    invoiceId?: number;
  };

  const openingPaidAmount = round2(
    customer.salesPayments
      .filter((p) => !p.salesInvoiceId && !p.isAdvance)
      .reduce((acc, p) => acc + p.amount, 0)
  );
  const openingBalanceDue = round2(Math.max(0, customer.openingBalance - openingPaidAmount));

  const rawEvents: Array<Omit<LedgerRow, 'runningBalance'>> = [];

  if (customer.openingBalance > 0) {
    rawEvents.push({
      id: `OP-${customer.id}`,
      date: customer.createdAt,
      type: 'OPENING',
      refNumber: 'OPENING',
      description: 'Opening Receivable Balance',
      status: openingBalanceDue <= 0.005 ? 'PAID' : openingPaidAmount > 0 ? 'PARTIAL' : 'UNPAID',
      billed: customer.openingBalance,
      received: 0,
    });
  }

  for (const inv of customer.salesInvoices) {
    rawEvents.push({
      id: `INV-${inv.id}`,
      date: inv.invoiceDate,
      type: 'INVOICE',
      refNumber: inv.invoiceNumber,
      description: `Sales Invoice — ${inv.items.length} item(s)`,
      status: inv.status,
      billed: inv.totalAmount,
      received: 0,
      invoiceId: inv.id,
    });
  }

  for (const pay of customer.salesPayments) {
    if (pay.isAdvance) continue;
    rawEvents.push({
      id: `RCP-${pay.id}`,
      date: pay.paymentDate,
      type: 'PAYMENT',
      refNumber: pay.receiptNumber,
      description: pay.salesInvoice
        ? `Receipt via ${pay.account.name} against ${pay.salesInvoice.invoiceNumber}`
        : `Receipt via ${pay.account.name} against Opening Receivable Balance`,
      status: 'PAID',
      billed: 0,
      received: pay.amount,
      invoiceId: pay.salesInvoiceId ?? undefined,
    });
  }

  rawEvents.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  const ledger: LedgerRow[] = rawEvents.map((ev) => {
    running = round2(running + ev.billed - ev.received);
    return { ...ev, runningBalance: running };
  });

  const totalBilled = round2(
    customer.openingBalance + customer.salesInvoices.reduce((acc, inv) => acc + inv.totalAmount, 0)
  );
  const totalReceived = round2(
    customer.salesPayments.filter((p) => !p.isAdvance).reduce((acc, p) => acc + p.amount, 0)
  );
  const netBalanceDue = round2(
    openingBalanceDue + customer.salesInvoices.reduce((acc, inv) => acc + inv.balanceDue, 0)
  );

  return {
    customer,
    summary: {
      totalBilled,
      totalReceived,
      netBalanceDue,
      openingBalanceDue,
      openingPaidAmount,
      advanceBalance: round2(customer.advanceBalance || 0),
      pendingInvoicesCount: customer.salesInvoices.filter((i) => i.balanceDue > 0).length,
    },
    pendingInvoices: customer.salesInvoices.filter((i) => i.balanceDue > 0),
    ledger,
  };
}
