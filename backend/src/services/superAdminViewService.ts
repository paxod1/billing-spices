import { prisma } from '../lib/prisma';
import { ACCOUNT_CODES, round2 } from '../utils/accounting';
import { calculateFifoStockValuation } from './inventoryService';

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

async function getAdminUserIds(excludeUserId: number): Promise<number[]> {
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN', id: { not: excludeUserId } },
    select: { id: true },
  });
  return admins.map((a) => a.id);
}

/**
 * Core dataset builder for Super Admin:
 * - Own records created inside `superAdminUserId`
 * - ALL With-Tax Sales & Purchase invoices from ADMIN
 * - ONLY the Latest 5 Without-Tax Sales & Latest 5 Without-Tax Purchases from ADMIN
 * - PLUS any older Admin Purchase invoices linked (via lotAllocations) to those visible Sales
 * - PLUS Operating Expenses dated on or after Super Admin's earliest visible bill
 */
export async function getSuperAdminScopedDataset(superAdminUserId: number) {
  const adminIds = await getAdminUserIds(superAdminUserId);

  const saleInclude = {
    customer: true,
    items: {
      include: {
        product: true,
        lotAllocations: {
          include: { purchaseItem: { select: { id: true, purchaseInvoiceId: true } } },
        },
      },
    },
    payments: { include: { account: true } },
  } as const;

  const purchaseInclude = {
    supplier: true,
    items: { include: { product: true } },
    payments: { include: { account: true } },
  } as const;

  const [
    superSales,
    adminTaxSales,
    adminNoTaxSalesTop5,
    superPurchases,
    adminTaxPurchases,
    adminNoTaxPurchasesTop5,
  ] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { userId: superAdminUserId },
      include: saleInclude,
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    }),
    adminIds.length
      ? prisma.salesInvoice.findMany({
          where: { userId: { in: adminIds }, withTax: true },
          include: saleInclude,
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
        })
      : Promise.resolve([]),
    adminIds.length
      ? prisma.salesInvoice.findMany({
          where: { userId: { in: adminIds }, withTax: false },
          include: saleInclude,
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
          take: 5,
        })
      : Promise.resolve([]),
    prisma.purchaseInvoice.findMany({
      where: { userId: superAdminUserId, isInternalSort: false },
      include: purchaseInclude,
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    }),
    adminIds.length
      ? prisma.purchaseInvoice.findMany({
          where: { userId: { in: adminIds }, isInternalSort: false, withTax: true },
          include: purchaseInclude,
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
        })
      : Promise.resolve([]),
    adminIds.length
      ? prisma.purchaseInvoice.findMany({
          where: { userId: { in: adminIds }, isInternalSort: false, withTax: false },
          include: purchaseInclude,
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
          take: 5,
        })
      : Promise.resolve([]),
  ]);

  const sortByDateDesc = <T extends { invoiceDate: Date; id: number }>(rows: T[]) =>
    rows.sort(
      (a, b) =>
        new Date(b.invoiceDate).getTime() - new Date(a.invoiceDate).getTime() || b.id - a.id
    );

  const salesMap = new Map<number, (typeof superSales)[number] & { isAdminMirror: boolean }>();
  for (const inv of superSales) salesMap.set(inv.id, { ...inv, isAdminMirror: false });
  for (const inv of adminTaxSales) {
    if (!salesMap.has(inv.id)) salesMap.set(inv.id, { ...inv, isAdminMirror: true });
  }
  for (const inv of adminNoTaxSalesTop5) {
    if (!salesMap.has(inv.id)) salesMap.set(inv.id, { ...inv, isAdminMirror: true });
  }
  const salesInvoices = sortByDateDesc(Array.from(salesMap.values()));

  // Include any Admin purchase bills whose lots supplied any visible Sales Invoice so COGS & Stock stay balanced
  const linkedPurchaseIds = new Set<number>();
  for (const sale of salesInvoices) {
    for (const item of sale.items) {
      for (const alloc of item.lotAllocations) {
        if (alloc.purchaseItem?.purchaseInvoiceId) {
          linkedPurchaseIds.add(alloc.purchaseItem.purchaseInvoiceId);
        }
      }
    }
  }

  const basePurchaseIds = new Set<number>([
    ...superPurchases.map((p) => p.id),
    ...adminTaxPurchases.map((p) => p.id),
    ...adminNoTaxPurchasesTop5.map((p) => p.id),
  ]);
  const missingLinkedPurchaseIds = Array.from(linkedPurchaseIds).filter(
    (id) => !basePurchaseIds.has(id)
  );
  const adminLinkedPurchases =
    adminIds.length && missingLinkedPurchaseIds.length
      ? await prisma.purchaseInvoice.findMany({
          where: {
            id: { in: missingLinkedPurchaseIds },
            userId: { in: adminIds },
            isInternalSort: false,
          },
          include: purchaseInclude,
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
        })
      : [];

  const purchaseMap = new Map<number, (typeof superPurchases)[number] & { isAdminMirror: boolean }>();
  for (const inv of superPurchases) purchaseMap.set(inv.id, { ...inv, isAdminMirror: false });
  for (const inv of adminTaxPurchases) {
    if (!purchaseMap.has(inv.id)) purchaseMap.set(inv.id, { ...inv, isAdminMirror: true });
  }
  for (const inv of adminNoTaxPurchasesTop5) {
    if (!purchaseMap.has(inv.id)) purchaseMap.set(inv.id, { ...inv, isAdminMirror: true });
  }
  for (const inv of adminLinkedPurchases) {
    if (!purchaseMap.has(inv.id)) purchaseMap.set(inv.id, { ...inv, isAdminMirror: true });
  }
  const purchaseInvoices = sortByDateDesc(Array.from(purchaseMap.values()));

  const allBillDates = [
    ...salesInvoices.map((s) => s.invoiceDate),
    ...purchaseInvoices.map((p) => p.invoiceDate),
  ];
  let earliestBillDate: Date | null = null;
  if (allBillDates.length > 0) {
    const minMs = Math.min(...allBillDates.map((d) => new Date(d).getTime()));
    const minDt = new Date(minMs);
    earliestBillDate = new Date(
      Date.UTC(minDt.getUTCFullYear(), minDt.getUTCMonth(), minDt.getUTCDate(), 0, 0, 0, 0)
    );
  }

  const [superExpenses, adminExpenses] = await Promise.all([
    prisma.expense.findMany({
      where: { userId: superAdminUserId },
      include: { account: true },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    }),
    earliestBillDate && adminIds.length
      ? prisma.expense.findMany({
          where: { userId: { in: adminIds }, date: { gte: earliestBillDate } },
          include: { account: true },
          orderBy: [{ date: 'desc' }, { id: 'desc' }],
        })
      : Promise.resolve([]),
  ]);

  const expenses = [
    ...superExpenses.map((e) => ({ ...e, isAdminMirror: false })),
    ...adminExpenses.map((e) => ({ ...e, isAdminMirror: true })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || b.id - a.id);

  const visibleSaleIds = new Set(salesInvoices.map((s) => s.id));
  const visiblePurchaseIds = new Set(purchaseInvoices.map((p) => p.id));

  const [superDirectSalesPayments, superDirectPurchasePayments] = await Promise.all([
    prisma.salesPayment.findMany({
      where: { userId: superAdminUserId },
      include: { customer: true, salesInvoice: true, account: true },
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
    }),
    prisma.purchasePayment.findMany({
      where: { userId: superAdminUserId },
      include: { supplier: true, purchaseInvoice: true, account: true },
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
    }),
  ]);

  const salesPayMap = new Map<number, (typeof superDirectSalesPayments)[number]>();
  for (const p of superDirectSalesPayments) salesPayMap.set(p.id, p);
  for (const inv of salesInvoices) {
    for (const p of inv.payments) {
      if (!salesPayMap.has(p.id)) {
        salesPayMap.set(p.id, {
          ...p,
          customer: inv.customer,
          salesInvoice: inv,
        } as unknown as (typeof superDirectSalesPayments)[number]);
      }
    }
  }
  const salesPayments = Array.from(salesPayMap.values()).sort(
    (a, b) =>
      new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime() || b.id - a.id
  );

  const purchasePayMap = new Map<number, (typeof superDirectPurchasePayments)[number]>();
  for (const p of superDirectPurchasePayments) purchasePayMap.set(p.id, p);
  for (const inv of purchaseInvoices) {
    for (const p of inv.payments) {
      if (!purchasePayMap.has(p.id)) {
        purchasePayMap.set(p.id, {
          ...p,
          supplier: inv.supplier!,
          purchaseInvoice: inv,
        } as unknown as (typeof superDirectPurchasePayments)[number]);
      }
    }
  }
  const purchasePayments = Array.from(purchasePayMap.values()).sort(
    (a, b) =>
      new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime() || b.id - a.id
  );

  return {
    adminIds,
    salesInvoices,
    purchaseInvoices,
    visibleSaleIds,
    visiblePurchaseIds,
    salesPayments,
    purchasePayments,
    expenses,
    earliestBillDate,
  };
}

export async function getSuperAdminExpenses(superAdminUserId: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  return ds.expenses;
}

export async function getSuperAdminSales(
  superAdminUserId: number,
  filters?: { status?: string; customerId?: number }
) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  return ds.salesInvoices.filter((inv) => {
    if (filters?.status && filters.status !== 'ALL' && inv.status !== filters.status) return false;
    if (filters?.customerId && inv.customerId !== filters.customerId) return false;
    return true;
  });
}

export async function getSuperAdminSaleById(superAdminUserId: number, id: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  return ds.salesInvoices.find((inv) => inv.id === id) || null;
}

export async function getSuperAdminPurchases(
  superAdminUserId: number,
  filters?: { status?: string; supplierId?: number }
) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  return ds.purchaseInvoices.filter((inv) => {
    if (filters?.status && filters.status !== 'ALL' && inv.status !== filters.status) return false;
    if (filters?.supplierId && inv.supplierId !== filters.supplierId) return false;
    return true;
  });
}

export async function getSuperAdminPurchaseById(superAdminUserId: number, id: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  return ds.purchaseInvoices.find((inv) => inv.id === id) || null;
}

/**
 * Super Admin Product Stock & Valuation:
 * Computes available stock & FIFO avg rates from Super Admin's visible Purchases minus visible Sales
 * (plus any direct Super Admin products/stock).
 */
export async function getSuperAdminProductsWithValuation(superAdminUserId: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  const allProducts = await prisma.product.findMany({
    where: { userId: { in: [superAdminUserId, ...ds.adminIds] } },
    orderBy: [{ userId: 'asc' }, { name: 'asc' }],
  });

  // Group purchase items and sales items by product name (canonical across Admin & Super Admin)
  const purchaseItemsByKey = new Map<
    string,
    Array<{
      id: number;
      purchaseInvoiceId: number;
      unit: string;
      enteredQty: number;
      qtyKg: number;
      remainingQtyKg: number;
      ratePerKg: number;
      taxPercent: number;
      taxAmount: number;
      lineTotal: number;
      purchaseInvoice: {
        id: number;
        invoiceNumber: string;
        supplierBillNo: string | null;
        invoiceDate: Date;
        supplierId: number | null;
        isInternalSort?: boolean;
        supplier: { id: number; name: string } | null;
      };
    }>
  >();

  const purchasedKgByKey = new Map<string, number>();
  const soldKgByKey = new Map<string, number>();
  const visibleAllocQtyByPurchaseItemId = new Map<number, number>();
  const unallocatedSoldKgByKey = new Map<string, number>();

  for (const inv of ds.salesInvoices) {
    for (const it of inv.items) {
      const key = it.product.name.trim().toLowerCase();
      soldKgByKey.set(key, round4((soldKgByKey.get(key) || 0) + it.qtyKg));
      if (it.lotAllocations.length > 0) {
        for (const alloc of it.lotAllocations) {
          visibleAllocQtyByPurchaseItemId.set(
            alloc.purchaseItemId,
            round4((visibleAllocQtyByPurchaseItemId.get(alloc.purchaseItemId) || 0) + alloc.qtyKg)
          );
        }
      } else {
        unallocatedSoldKgByKey.set(key, round4((unallocatedSoldKgByKey.get(key) || 0) + it.qtyKg));
      }
    }
  }

  for (const inv of ds.purchaseInvoices) {
    for (const it of inv.items) {
      const key = it.product.name.trim().toLowerCase();
      purchasedKgByKey.set(key, round4((purchasedKgByKey.get(key) || 0) + it.qtyKg));
      const allocUsed = visibleAllocQtyByPurchaseItemId.get(it.id) || 0;
      const scopedRemainingQty = round4(Math.max(0, it.qtyKg - allocUsed));
      const list = purchaseItemsByKey.get(key) || [];
      list.push({
        id: it.id,
        purchaseInvoiceId: inv.id,
        unit: it.unit,
        enteredQty: it.enteredQty,
        qtyKg: it.qtyKg,
        remainingQtyKg: scopedRemainingQty,
        ratePerKg: it.ratePerKg,
        taxPercent: it.taxPercent,
        taxAmount: it.taxAmount,
        lineTotal: it.lineTotal,
        purchaseInvoice: {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          supplierBillNo: inv.supplierBillNo,
          invoiceDate: inv.invoiceDate,
          supplierId: inv.supplierId,
          isInternalSort: inv.isInternalSort,
          supplier: inv.supplier ? { id: inv.supplier.id, name: inv.supplier.name } : null,
        },
      });
      purchaseItemsByKey.set(key, list);
    }
  }

  // Deduplicate products by lowercase name (prefer Super Admin's own row if cloned, else Admin's)
  const productByKey = new Map<string, (typeof allProducts)[number]>();
  for (const p of allProducts) {
    const key = p.name.trim().toLowerCase();
    if (!productByKey.has(key) || p.userId === superAdminUserId) {
      productByKey.set(key, p);
    }
  }

  return Array.from(productByKey.entries())
    .map(([key, p]) => {
      const purKg = purchasedKgByKey.get(key) || 0;
      const sldKg = soldKgByKey.get(key) || 0;
      const scopedStockKg = round4(Math.max(0, purKg - sldKg));
      const pItemsDesc = (purchaseItemsByKey.get(key) || []).sort(
        (a, b) =>
          new Date(b.purchaseInvoice.invoiceDate).getTime() -
            new Date(a.purchaseInvoice.invoiceDate).getTime() ||
          b.purchaseInvoiceId - a.purchaseInvoiceId ||
          b.id - a.id
      );

      let unallocatedRem = unallocatedSoldKgByKey.get(key) || 0;
      if (unallocatedRem > 0.0001) {
        for (let i = pItemsDesc.length - 1; i >= 0 && unallocatedRem > 0.0001; i--) {
          const take = Math.min(pItemsDesc[i].remainingQtyKg, unallocatedRem);
          pItemsDesc[i].remainingQtyKg = round4(pItemsDesc[i].remainingQtyKg - take);
          unallocatedRem = round4(unallocatedRem - take);
        }
      }

      const val = calculateFifoStockValuation(scopedStockKg, pItemsDesc);
      const effectiveAvgRate = scopedStockKg > 0.0001 ? val.fifoAvgRatePerKg : 0;
      const effectiveStockValue = scopedStockKg > 0.0001 ? val.fifoStockValue : 0;

      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category,
        unit: p.unit,
        bagWeightKg: p.bagWeightKg,
        stockQty: scopedStockKg,
        avgCost: effectiveAvgRate,
        fifoAvgRatePerKg: effectiveAvgRate,
        fifoStockValue: effectiveStockValue,
        weightedAvgCost: effectiveAvgRate,
        activeLotsCount: val.activeLots.length,
        totalPurchasesCount: val.history.length,
        defaultTaxRate: p.defaultTaxRate,
        minStockAlert: p.minStockAlert,
        isActive: p.isActive,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        valuationDetail: val,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getSuperAdminProductStockDetail(superAdminUserId: number, productId: number) {
  const list = await getSuperAdminProductsWithValuation(superAdminUserId);
  const prod = list.find((p) => p.id === productId);
  if (!prod) return null;

  return {
    product: {
      id: prod.id,
      name: prod.name,
      sku: prod.sku,
      category: prod.category,
      unit: prod.unit,
      bagWeightKg: prod.bagWeightKg,
      stockQty: prod.stockQty,
      weightedAvgCost: prod.fifoAvgRatePerKg,
      defaultTaxRate: prod.defaultTaxRate,
      minStockAlert: prod.minStockAlert,
    },
    valuation: {
      currentStockKg: prod.valuationDetail.currentStockKg,
      coveredStockKg: prod.valuationDetail.coveredStockKg,
      fifoStockValue: prod.valuationDetail.fifoStockValue,
      fifoAvgRatePerKg: prod.valuationDetail.fifoAvgRatePerKg,
      totalPurchasedKg: prod.valuationDetail.totalPurchasedKg,
    },
    activeStockLots: prod.valuationDetail.activeLots,
    purchaseHistory: prod.valuationDetail.history,
  };
}

export async function getSuperAdminCustomersSummary(superAdminUserId: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  const allCustomers = await prisma.customer.findMany({
    where: { userId: { in: [superAdminUserId, ...ds.adminIds] } },
    orderBy: [{ userId: 'asc' }, { name: 'asc' }],
  });

  const custByKey = new Map<string, (typeof allCustomers)[number]>();
  for (const c of allCustomers) {
    const key = c.name.trim().toLowerCase();
    if (!custByKey.has(key) || c.userId === superAdminUserId) {
      custByKey.set(key, c);
    }
  }

  return Array.from(custByKey.entries())
    .map(([key, c]) => {
      const mySales = ds.salesInvoices.filter(
        (inv) => inv.customer.name.trim().toLowerCase() === key
      );
      const myPays = ds.salesPayments.filter(
        (p) => p.customer.name.trim().toLowerCase() === key
      );
      const openingBal = c.userId === superAdminUserId ? c.openingBalance : 0;
      const openingPaid = round2(
        myPays.filter((p) => !p.salesInvoiceId && !p.isAdvance).reduce((s, p) => s + p.amount, 0)
      );
      const openingDue = round2(Math.max(0, openingBal - openingPaid));
      const totalBilled = round2(
        openingBal + mySales.reduce((s, inv) => s + inv.totalAmount, 0)
      );
      const totalReceived = round2(
        myPays.filter((p) => !p.isAdvance).reduce((s, p) => s + p.amount, 0)
      );
      const invoicesDue = round2(mySales.reduce((s, inv) => s + inv.balanceDue, 0));
      const balanceDue = round2(openingDue + invoicesDue);

      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        billingAddress: c.billingAddress,
        shippingAddress: c.shippingAddress,
        gstin: c.gstin,
        openingBalance: openingBal,
        openingPaidAmount: openingPaid,
        openingBalanceDue: openingDue,
        advanceBalance: c.userId === superAdminUserId ? round2(c.advanceBalance || 0) : 0,
        invoiceCount: mySales.length,
        totalBilled,
        totalReceived,
        balanceDue,
        createdAt: c.createdAt,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getSuperAdminCustomer360(superAdminUserId: number, customerId: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, userId: { in: [superAdminUserId, ...ds.adminIds] } },
  });
  if (!customer) return null;

  const key = customer.name.trim().toLowerCase();
  const mySales = ds.salesInvoices
    .filter((inv) => inv.customer.name.trim().toLowerCase() === key)
    .sort((a, b) => new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime());
  const myPays = ds.salesPayments
    .filter((p) => p.customer.name.trim().toLowerCase() === key)
    .sort((a, b) => new Date(a.paymentDate).getTime() - new Date(b.paymentDate).getTime());

  const openingBal = customer.userId === superAdminUserId ? customer.openingBalance : 0;
  const openingPaidAmount = round2(
    myPays.filter((p) => !p.salesInvoiceId && !p.isAdvance).reduce((s, p) => s + p.amount, 0)
  );
  const openingBalanceDue = round2(Math.max(0, openingBal - openingPaidAmount));

  const rawEvents: Array<{
    id: string;
    date: Date;
    type: 'OPENING' | 'INVOICE' | 'PAYMENT';
    refNumber: string;
    description: string;
    status?: string;
    billed: number;
    received: number;
    invoiceId?: number;
  }> = [];

  if (openingBal > 0) {
    rawEvents.push({
      id: `OP-${customer.id}`,
      date: customer.createdAt,
      type: 'OPENING',
      refNumber: 'OPENING',
      description: 'Opening Receivable Balance',
      status: openingBalanceDue <= 0.005 ? 'PAID' : openingPaidAmount > 0 ? 'PARTIAL' : 'UNPAID',
      billed: openingBal,
      received: 0,
    });
  }

  for (const inv of mySales) {
    rawEvents.push({
      id: `INV-${inv.id}`,
      date: inv.invoiceDate,
      type: 'INVOICE',
      refNumber: inv.invoiceNumber,
      description: `Sales Invoice (${inv.withTax ? 'With Tax' : 'Without Tax'}) — ${inv.items.length} spice(s)`,
      status: inv.status,
      billed: inv.totalAmount,
      received: 0,
      invoiceId: inv.id,
    });
  }

  for (const pay of myPays) {
    if (pay.isAdvance) continue;
    rawEvents.push({
      id: `PAY-${pay.id}`,
      date: pay.paymentDate,
      type: 'PAYMENT',
      refNumber: pay.receiptNumber,
      description: pay.salesInvoice
        ? `Receipt via ${pay.account.name} against ${pay.salesInvoice.invoiceNumber}`
        : `Receipt via ${pay.account.name}`,
      status: 'PAID',
      billed: 0,
      received: pay.amount,
      invoiceId: pay.salesInvoiceId ?? undefined,
    });
  }

  rawEvents.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  const ledger = rawEvents.map((ev) => {
    running = round2(running + ev.billed - ev.received);
    return { ...ev, runningBalance: running };
  });

  const totalBilled = round2(openingBal + mySales.reduce((s, inv) => s + inv.totalAmount, 0));
  const totalReceived = round2(
    myPays.filter((p) => !p.isAdvance).reduce((s, p) => s + p.amount, 0)
  );
  const netBalanceDue = round2(
    openingBalanceDue + mySales.reduce((s, inv) => s + inv.balanceDue, 0)
  );

  return {
    customer,
    summary: {
      totalBilled,
      totalReceived,
      netBalanceDue,
      openingBalanceDue,
      openingPaidAmount,
      advanceBalance: customer.userId === superAdminUserId ? round2(customer.advanceBalance || 0) : 0,
      pendingInvoicesCount: mySales.filter((i) => i.balanceDue > 0.005).length,
    },
    pendingInvoices: mySales.filter((i) => i.balanceDue > 0.005),
    ledger,
  };
}

export async function getSuperAdminSuppliersSummary(superAdminUserId: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  const allSuppliers = await prisma.supplier.findMany({
    where: { userId: { in: [superAdminUserId, ...ds.adminIds] } },
    orderBy: [{ userId: 'asc' }, { name: 'asc' }],
  });

  const supByKey = new Map<string, (typeof allSuppliers)[number]>();
  for (const s of allSuppliers) {
    const key = s.name.trim().toLowerCase();
    if (!supByKey.has(key) || s.userId === superAdminUserId) {
      supByKey.set(key, s);
    }
  }

  return Array.from(supByKey.entries())
    .map(([key, s]) => {
      const myPurchases = ds.purchaseInvoices.filter(
        (inv) => inv.supplier && inv.supplier.name.trim().toLowerCase() === key
      );
      const myPays = ds.purchasePayments.filter(
        (p) => p.supplier.name.trim().toLowerCase() === key
      );
      const openingBal = s.userId === superAdminUserId ? s.openingBalance : 0;
      const openingPaid = round2(
        myPays.filter((p) => !p.purchaseInvoiceId && !p.isAdvance).reduce((sum, p) => sum + p.amount, 0)
      );
      const openingDue = round2(Math.max(0, openingBal - openingPaid));
      const totalPurchased = round2(
        openingBal + myPurchases.reduce((sum, inv) => sum + inv.totalAmount, 0)
      );
      const totalPaid = round2(
        myPays.filter((p) => !p.isAdvance).reduce((sum, p) => sum + p.amount, 0)
      );
      const invoicesDue = round2(myPurchases.reduce((sum, inv) => sum + inv.balanceDue, 0));
      const balanceDue = round2(openingDue + invoicesDue);

      return {
        id: s.id,
        name: s.name,
        phone: s.phone,
        gstin: s.gstin,
        address: s.address,
        openingBalance: openingBal,
        openingPaidAmount: openingPaid,
        openingBalanceDue: openingDue,
        advanceBalance: s.userId === superAdminUserId ? round2(s.advanceBalance || 0) : 0,
        invoiceCount: myPurchases.length,
        totalPurchased,
        totalPaid,
        balanceDue,
        createdAt: s.createdAt,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getSuperAdminSupplier360(superAdminUserId: number, supplierId: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);
  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, userId: { in: [superAdminUserId, ...ds.adminIds] } },
  });
  if (!supplier) return null;

  const key = supplier.name.trim().toLowerCase();
  const myPurchases = ds.purchaseInvoices
    .filter((inv) => inv.supplier && inv.supplier.name.trim().toLowerCase() === key)
    .sort((a, b) => new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime());
  const myPays = ds.purchasePayments
    .filter((p) => p.supplier.name.trim().toLowerCase() === key)
    .sort((a, b) => new Date(a.paymentDate).getTime() - new Date(b.paymentDate).getTime());

  const openingBal = supplier.userId === superAdminUserId ? supplier.openingBalance : 0;
  const openingPaidAmount = round2(
    myPays.filter((p) => !p.purchaseInvoiceId && !p.isAdvance).reduce((s, p) => s + p.amount, 0)
  );
  const openingBalanceDue = round2(Math.max(0, openingBal - openingPaidAmount));

  const rawEvents: Array<{
    id: string;
    date: Date;
    type: 'OPENING' | 'INVOICE' | 'PAYMENT';
    refNumber: string;
    description: string;
    status?: string;
    billed: number;
    paid: number;
    invoiceId?: number;
  }> = [];

  if (openingBal > 0) {
    rawEvents.push({
      id: `OP-${supplier.id}`,
      date: supplier.createdAt,
      type: 'OPENING',
      refNumber: 'OPENING',
      description: 'Opening Payable Balance',
      status: openingBalanceDue <= 0.005 ? 'PAID' : openingPaidAmount > 0 ? 'PARTIAL' : 'UNPAID',
      billed: openingBal,
      paid: 0,
    });
  }

  for (const inv of myPurchases) {
    rawEvents.push({
      id: `INV-${inv.id}`,
      date: inv.invoiceDate,
      type: 'INVOICE',
      refNumber: inv.invoiceNumber,
      description: `Purchase Invoice (${inv.withTax ? 'With Tax' : 'Without Tax'}) — ${inv.items.length} item(s)`,
      status: inv.status,
      billed: inv.totalAmount,
      paid: 0,
      invoiceId: inv.id,
    });
  }

  for (const pay of myPays) {
    if (pay.isAdvance) continue;
    rawEvents.push({
      id: `PAY-${pay.id}`,
      date: pay.paymentDate,
      type: 'PAYMENT',
      refNumber: pay.paymentNumber,
      description: pay.purchaseInvoice
        ? `Payment via ${pay.account.name} against ${pay.purchaseInvoice.invoiceNumber}`
        : `Payment via ${pay.account.name}`,
      status: 'PAID',
      billed: 0,
      paid: pay.amount,
      invoiceId: pay.purchaseInvoiceId ?? undefined,
    });
  }

  rawEvents.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  const ledger = rawEvents.map((ev) => {
    running = round2(running + ev.billed - ev.paid);
    return { ...ev, runningBalance: running };
  });

  const totalPurchased = round2(openingBal + myPurchases.reduce((s, inv) => s + inv.totalAmount, 0));
  const totalPaid = round2(
    myPays.filter((p) => !p.isAdvance).reduce((s, p) => s + p.amount, 0)
  );
  const netBalanceDue = round2(
    openingBalanceDue + myPurchases.reduce((s, inv) => s + inv.balanceDue, 0)
  );

  return {
    supplier,
    summary: {
      totalPurchased,
      totalPaid,
      netBalanceDue,
      openingBalanceDue,
      openingPaidAmount,
      advanceBalance: supplier.userId === superAdminUserId ? round2(supplier.advanceBalance || 0) : 0,
      pendingInvoicesCount: myPurchases.filter((i) => i.balanceDue > 0.005).length,
    },
    pendingInvoices: myPurchases.filter((i) => i.balanceDue > 0.005),
    ledger,
  };
}

/**
 * Journal entries scoped strictly to Super Admin:
 * - Direct entries owned by superAdminUserId
 * - Admin's Opening Cash / Capital Adjustments (so Super Admin starts from real opening cash instead of ₹0)
 * - Plus Admin journal entries whose referenceId belongs to Super Admin's visible Sales/Purchases, payments, or expenses
 */
async function getScopedJournalEntriesRaw(superAdminUserId: number) {
  const ds = await getSuperAdminScopedDataset(superAdminUserId);

  const visibleAdminRefs = new Set<string>();
  for (const s of ds.salesInvoices) {
    if (s.userId !== superAdminUserId) visibleAdminRefs.add(s.invoiceNumber);
  }
  for (const p of ds.purchaseInvoices) {
    if (p.userId !== superAdminUserId) visibleAdminRefs.add(p.invoiceNumber);
  }
  for (const sp of ds.salesPayments) {
    if (sp.userId !== superAdminUserId) visibleAdminRefs.add(sp.receiptNumber);
  }
  for (const pp of ds.purchasePayments) {
    if (pp.userId !== superAdminUserId) visibleAdminRefs.add(pp.paymentNumber);
  }
  for (const exp of ds.expenses) {
    if (exp.userId !== superAdminUserId) visibleAdminRefs.add(exp.expenseNumber);
  }

  const refArray = Array.from(visibleAdminRefs);

  const entries = await prisma.journalEntry.findMany({
    where: {
      OR: [
        { userId: superAdminUserId },
        ...(ds.adminIds.length
          ? [{ userId: { in: ds.adminIds }, referenceType: { in: ['OPENING_CASH', 'CASH_ADJUSTMENT'] } }]
          : []),
        ...(ds.adminIds.length && refArray.length
          ? [{ userId: { in: ds.adminIds }, referenceId: { in: refArray } }]
          : []),
      ],
    },
    include: {
      lines: {
        include: { account: true },
        orderBy: { id: 'asc' },
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });

  return { ds, entries };
}

export async function getSuperAdminCashSummaryAndLedger(
  superAdminUserId: number,
  accountCodeFilter?: string
) {
  const [{ ds, entries }, superAccounts, productsWithVal, superCustAdvAgg, superSupAdvAgg] =
    await Promise.all([
      getScopedJournalEntriesRaw(superAdminUserId),
      prisma.account.findMany({
        where: {
          userId: superAdminUserId,
          code: { in: [ACCOUNT_CODES.CASH_IN_HAND, ACCOUNT_CODES.BANK_UPI] },
        },
        orderBy: { code: 'asc' },
      }),
      getSuperAdminProductsWithValuation(superAdminUserId),
      prisma.customer.aggregate({
        where: { userId: superAdminUserId },
        _sum: { advanceBalance: true },
      }),
      prisma.supplier.aggregate({
        where: { userId: superAdminUserId },
        _sum: { advanceBalance: true },
      }),
    ]);

  const targetCodes = accountCodeFilter
    ? [accountCodeFilter]
    : [ACCOUNT_CODES.CASH_IN_HAND, ACCOUNT_CODES.BANK_UPI];

  let cashInHand = 0;
  let bankBalance = 0;
  let runningBalance = 0;

  const ledger: Array<{
    id: number;
    date: Date;
    voucherNumber: string;
    referenceType: string;
    referenceId: string | null;
    accountCode: string;
    accountName: string;
    description: string;
    inflow: number;
    outflow: number;
    runningBalance: number;
  }> = [];

  for (const entry of entries) {
    for (const line of entry.lines) {
      if (line.account.code === ACCOUNT_CODES.CASH_IN_HAND) {
        cashInHand = round2(cashInHand + line.debit - line.credit);
      } else if (line.account.code === ACCOUNT_CODES.BANK_UPI) {
        bankBalance = round2(bankBalance + line.debit - line.credit);
      }

      if (targetCodes.includes(line.account.code)) {
        const inflow = round2(line.debit);
        const outflow = round2(line.credit);
        runningBalance = round2(runningBalance + inflow - outflow);
        ledger.push({
          id: line.id,
          date: entry.date,
          voucherNumber: entry.voucherNumber,
          referenceType: entry.referenceType,
          referenceId: entry.referenceId,
          accountCode: line.account.code,
          accountName: line.account.name,
          description: line.narration || entry.description,
          inflow,
          outflow,
          runningBalance,
        });
      }
    }
  }

  const totalLiquidCash = round2(cashInHand + bankBalance);
  const salesDue = round2(ds.salesInvoices.reduce((s, inv) => s + inv.balanceDue, 0));
  const purchaseDue = round2(ds.purchaseInvoices.reduce((s, inv) => s + inv.balanceDue, 0));
  const salesAdvance = round2(superCustAdvAgg._sum.advanceBalance ?? 0);
  const purchaseAdvance = round2(superSupAdvAgg._sum.advanceBalance ?? 0);
  const netCashAndDues = round2(
    cashInHand + bankBalance + salesDue - purchaseDue - salesAdvance + purchaseAdvance
  );
  const stockValue = round2(
    productsWithVal.reduce((sum, p) => sum + (p.fifoStockValue || 0), 0)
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
    accounts: superAccounts,
    ledger: ledger.reverse(),
  };
}

export async function getSuperAdminJournalEntries(
  superAdminUserId: number,
  filters?: {
    referenceType?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }
) {
  const { entries } = await getScopedJournalEntriesRaw(superAdminUserId);

  const filtered = entries
    .filter((entry) => {
      if (filters?.referenceType && filters.referenceType !== 'ALL' && entry.referenceType !== filters.referenceType) {
        return false;
      }
      if (filters?.startDate && new Date(entry.date) < new Date(filters.startDate)) return false;
      if (filters?.endDate) {
        const end = new Date(new Date(filters.endDate).setHours(23, 59, 59, 999));
        if (new Date(entry.date) > end) return false;
      }
      if (filters?.search?.trim()) {
        const q = filters.search.trim().toLowerCase();
        const match =
          entry.voucherNumber.toLowerCase().includes(q) ||
          entry.description.toLowerCase().includes(q) ||
          (entry.referenceId || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    })
    .reverse();

  const totalDebit = round2(filtered.reduce((s, e) => s + e.totalDebit, 0));
  const totalCredit = round2(filtered.reduce((s, e) => s + e.totalCredit, 0));

  return {
    entries: filtered,
    summary: {
      count: filtered.length,
      totalDebit,
      totalCredit,
      isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
    },
  };
}

export async function getSuperAdminTrialBalance(superAdminUserId: number) {
  const [{ entries }, superAccounts] = await Promise.all([
    getScopedJournalEntriesRaw(superAdminUserId),
    prisma.account.findMany({ where: { userId: superAdminUserId }, orderBy: { code: 'asc' } }),
  ]);

  const totalsByCode = new Map<string, { debit: number; credit: number }>();
  for (const entry of entries) {
    for (const line of entry.lines) {
      const prev = totalsByCode.get(line.account.code) || { debit: 0, credit: 0 };
      prev.debit = round2(prev.debit + line.debit);
      prev.credit = round2(prev.credit + line.credit);
      totalsByCode.set(line.account.code, prev);
    }
  }

  let totalDebit = 0;
  let totalCredit = 0;

  const rows = superAccounts.map((acc) => {
    const agg = totalsByCode.get(acc.code) || { debit: 0, credit: 0 };
    const net = round2(agg.debit - agg.credit);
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
      cachedBalance: net,
      totalDebitsPosted: agg.debit,
      totalCreditsPosted: agg.credit,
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

export async function getSuperAdminProfitAndLoss(
  superAdminUserId: number,
  startDate?: string,
  endDate?: string
) {
  const { ds, entries } = await getScopedJournalEntriesRaw(superAdminUserId);

  const startDt = startDate ? new Date(startDate) : null;
  const endDt = endDate ? new Date(new Date(endDate).setHours(23, 59, 59, 999)) : null;

  const scopedEntries = entries.filter((e) => {
    const dt = new Date(e.date);
    if (startDt && dt < startDt) return false;
    if (endDt && dt > endDt) return false;
    return true;
  });

  let grossSales = 0;
  let cogs = 0;
  let operatingExpenses = 0;
  let ownerDrawings = 0;

  for (const e of scopedEntries) {
    for (const l of e.lines) {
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
  }

  const expenses = ds.expenses.filter((exp) => {
    const dt = new Date(exp.date);
    if (startDt && dt < startDt) return false;
    if (endDt && dt > endDt) return false;
    return true;
  });

  const categoryMap = new Map<string, number>();
  for (const exp of expenses) {
    categoryMap.set(exp.category, round2((categoryMap.get(exp.category) || 0) + exp.amount));
  }
  const expenseBreakdown = Array.from(categoryMap.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const grossProfit = round2(grossSales - cogs);
  const netProfit = round2(grossProfit - operatingExpenses);
  const grossMarginPercent = grossSales > 0 ? round2((grossProfit / grossSales) * 100) : 0;
  const netMarginPercent = grossSales > 0 ? round2((netProfit / grossSales) * 100) : 0;

  return {
    period: { startDate: startDate || null, endDate: endDate || null },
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

export async function getSuperAdminMonthlyProfitVsWithdrawal(
  superAdminUserId: number,
  year?: number
) {
  const [ds, drawings] = await Promise.all([
    getSuperAdminScopedDataset(superAdminUserId),
    prisma.ownerDrawing.findMany({
      where: { userId: superAdminUserId },
      include: { account: true, partner: true },
      orderBy: { date: 'desc' },
    }),
  ]);
  const expenses = ds.expenses;

  const getMonthKey = (d: Date) => {
    const dt = new Date(d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  };
  const formatMonthLabel = (key: string) => {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  };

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

  for (const inv of ds.salesInvoices) {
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
      return {
        ...m,
        netProfit,
        retainedSurplus: round2(netProfit - m.ownerWithdrawals),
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
    {
      totalSales: 0,
      cogs: 0,
      operatingExpenses: 0,
      netProfit: 0,
      ownerWithdrawals: 0,
      retainedSurplus: 0,
    }
  );

  return {
    monthly,
    totals,
    byReason: Array.from(byReasonMap.values()).sort((a, b) => b.totalAmount - a.totalAmount),
    byPerson: Array.from(byPersonMap.values()).sort((a, b) => b.totalAmount - a.totalAmount),
    drawings: filteredDrawings,
  };
}

export async function getSuperAdminDashboardSummary(superAdminUserId: number) {
  const [cashSummary, productsVal, journalData, analytics, ds] = await Promise.all([
    getSuperAdminCashSummaryAndLedger(superAdminUserId),
    getSuperAdminProductsWithValuation(superAdminUserId),
    getSuperAdminJournalEntries(superAdminUserId),
    getSuperAdminMonthlyProfitVsWithdrawal(superAdminUserId),
    getSuperAdminScopedDataset(superAdminUserId),
  ]);

  const expenses = ds.expenses;

  const now = new Date();
  const curMonth = now.getMonth();
  const curYear = now.getFullYear();
  const isCurrentMonth = (d: Date) => {
    const dt = new Date(d);
    return dt.getMonth() === curMonth && dt.getFullYear() === curYear;
  };

  const monthlySales = round2(
    ds.salesInvoices.filter((s) => isCurrentMonth(s.invoiceDate)).reduce((sum, s) => sum + s.subtotal, 0)
  );
  const monthlyCogs = round2(
    ds.salesInvoices.filter((s) => isCurrentMonth(s.invoiceDate)).reduce((sum, s) => sum + s.totalCogs, 0)
  );
  const monthlyExpenses = round2(
    expenses.filter((e) => isCurrentMonth(e.date)).reduce((sum, e) => sum + e.amount, 0)
  );
  const monthlyDrawings = round2(
    analytics.drawings.filter((d) => isCurrentMonth(d.date)).reduce((sum, d) => sum + d.amount, 0)
  );
  const monthlyNetProfit = round2(monthlySales - monthlyCogs - monthlyExpenses);

  const totalStockKg = round2(productsVal.reduce((s, p) => s + p.stockQty, 0));
  const lowStockProducts = productsVal
    .filter((p) => p.stockQty <= p.minStockAlert)
    .sort((a, b) => a.stockQty - b.stockQty)
    .slice(0, 6);
  const stockWatchlist = [...productsVal].sort((a, b) => a.stockQty - b.stockQty).slice(0, 6);

  const chartSeries = analytics.monthly.slice(-6).map((m) => ({
    monthKey: m.monthKey,
    label: m.monthLabel,
    sales: m.totalSales,
    expenses: m.operatingExpenses,
    profit: m.netProfit,
    drawings: m.ownerWithdrawals,
  }));

  return {
    kpis: {
      cashInHand: cashSummary.cashInHand,
      bankBalance: cashSummary.bankBalance,
      totalCash: cashSummary.totalLiquidCash,
      inventoryValue: cashSummary.stockValue,
      totalStockKg,
      accountsReceivable: cashSummary.salesDue,
      accountsPayable: cashSummary.purchaseDue,
      monthlySales,
      monthlyNetProfit,
      monthlyDrawings,
      totalProducts: productsVal.length,
    },
    lowStockProducts,
    stockWatchlist,
    pendingReceivables: ds.salesInvoices.filter((s) => s.balanceDue > 0.005).slice(0, 5),
    pendingPayables: ds.purchaseInvoices.filter((p) => p.balanceDue > 0.005).slice(0, 5),
    recentJournals: journalData.entries.slice(0, 8),
    chartSeries,
    needsOpeningCashSetup: cashSummary.totalLiquidCash === 0 && journalData.entries.length === 0,
  };
}

/**
 * Resolve Admin-owned Customer / Supplier / Product IDs into Super Admin's workspace
 * when Super Admin selects a synced Admin party or spice inside a creation form.
 */
export async function resolveEntityForSuperAdmin<T extends 'customer' | 'supplier' | 'product'>(
  superAdminUserId: number,
  kind: T,
  id: number
): Promise<number> {
  if (kind === 'customer') {
    const own = await prisma.customer.findFirst({ where: { id, userId: superAdminUserId } });
    if (own) return own.id;
    const src = await prisma.customer.findUnique({ where: { id } });
    if (!src) return id;
    const existingByName = await prisma.customer.findFirst({
      where: { userId: superAdminUserId, name: src.name },
    });
    if (existingByName) return existingByName.id;
    const cloned = await prisma.customer.create({
      data: {
        userId: superAdminUserId,
        name: src.name,
        phone: src.phone,
        billingAddress: src.billingAddress,
        shippingAddress: src.shippingAddress,
        gstin: src.gstin,
      },
    });
    return cloned.id;
  }

  if (kind === 'supplier') {
    const own = await prisma.supplier.findFirst({ where: { id, userId: superAdminUserId } });
    if (own) return own.id;
    const src = await prisma.supplier.findUnique({ where: { id } });
    if (!src) return id;
    const existingByName = await prisma.supplier.findFirst({
      where: { userId: superAdminUserId, name: src.name },
    });
    if (existingByName) return existingByName.id;
    const cloned = await prisma.supplier.create({
      data: {
        userId: superAdminUserId,
        name: src.name,
        phone: src.phone,
        gstin: src.gstin,
        address: src.address,
      },
    });
    return cloned.id;
  }

  const own = await prisma.product.findFirst({ where: { id, userId: superAdminUserId } });
  if (own) return own.id;
  const src = await prisma.product.findUnique({ where: { id } });
  if (!src) return id;
  const existingByName = await prisma.product.findFirst({
    where: { userId: superAdminUserId, name: src.name },
  });
  if (existingByName) return existingByName.id;
  const cloned = await prisma.product.create({
    data: {
      userId: superAdminUserId,
      name: src.name,
      category: src.category,
      unit: src.unit,
      bagWeightKg: src.bagWeightKg,
      defaultTaxRate: src.defaultTaxRate,
      minStockAlert: src.minStockAlert,
    },
  });
  return cloned.id;
}
