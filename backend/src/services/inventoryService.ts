import { prisma } from '../lib/prisma';
import { ACCOUNT_CODES, postJournalEntry, round2 } from '../utils/accounting';

interface PurchaseItemRow {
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
    supplierId: number;
    supplier: {
      id: number;
      name: string;
    };
  };
}

export interface StockLotBreakdown {
  purchaseItemId: number;
  purchaseInvoiceId: number;
  invoiceNumber: string;
  supplierBillNo: string | null;
  invoiceDate: Date;
  supplierId: number;
  supplierName: string;
  unit: string;
  enteredQty: number;
  purchasedQtyKg: number;
  qtyInStockKg: number;
  ratePerKg: number;
  lotValueInStock: number;
  inCurrentStock: boolean;
  isPartialLot: boolean;
}

export function calculateFifoStockValuation(
  currentStockKg: number,
  purchaseItemsDesc: PurchaseItemRow[]
) {
  const safeStock = Math.max(0, Math.round(currentStockKg * 10000) / 10000);
  const sumRemainingLots = Math.round(
    purchaseItemsDesc.reduce((s, it) => s + Math.max(0, it.remainingQtyKg), 0) * 10000
  ) / 10000;

  // Use explicit per-lot remainingQtyKg whenever lots are tracked; fall back to FIFO slice if unbackfilled
  const useExplicitRemaining = safeStock <= 0.0001 || sumRemainingLots > 0.0001;

  let remainingNeeded = safeStock;
  let coveredStockKg = 0;
  let fifoStockValue = 0;
  let totalPurchasedKg = 0;

  const history: StockLotBreakdown[] = purchaseItemsDesc.map((item) => {
    totalPurchasedKg = Math.round((totalPurchasedKg + item.qtyKg) * 10000) / 10000;

    let takeKg = 0;
    if (useExplicitRemaining) {
      takeKg = Math.max(0, Math.round(item.remainingQtyKg * 10000) / 10000);
    } else if (remainingNeeded > 0.0001 && item.qtyKg > 0) {
      takeKg = Math.min(remainingNeeded, item.qtyKg);
      takeKg = Math.round(takeKg * 10000) / 10000;
      remainingNeeded = Math.max(0, Math.round((remainingNeeded - takeKg) * 10000) / 10000);
    }

    const lotValue = round2(takeKg * item.ratePerKg);
    coveredStockKg = Math.round((coveredStockKg + takeKg) * 10000) / 10000;
    fifoStockValue = round2(fifoStockValue + lotValue);

    return {
      purchaseItemId: item.id,
      purchaseInvoiceId: item.purchaseInvoiceId,
      invoiceNumber: item.purchaseInvoice.invoiceNumber,
      supplierBillNo: item.purchaseInvoice.supplierBillNo,
      invoiceDate: item.purchaseInvoice.invoiceDate,
      supplierId: item.purchaseInvoice.supplierId,
      supplierName: item.purchaseInvoice.supplier.name,
      unit: item.unit,
      enteredQty: item.enteredQty,
      purchasedQtyKg: item.qtyKg,
      qtyInStockKg: takeKg,
      ratePerKg: item.ratePerKg,
      lotValueInStock: lotValue,
      inCurrentStock: takeKg > 0.0001,
      isPartialLot: takeKg > 0.0001 && takeKg < item.qtyKg - 0.0001,
    };
  });

  const activeLots = history.filter((h) => h.inCurrentStock);
  const fifoAvgRatePerKg =
    coveredStockKg > 0.0001 ? round2(fifoStockValue / coveredStockKg) : 0;

  return {
    currentStockKg: safeStock,
    coveredStockKg,
    fifoStockValue,
    fifoAvgRatePerKg,
    totalPurchasedKg,
    activeLots,
    history,
  };
}

export async function getProductsWithFifoValuation(userId: number) {
  const products = await prisma.product.findMany({
    where: { userId },
    include: {
      purchaseItems: {
        include: {
          purchaseInvoice: {
            select: {
              id: true,
              invoiceNumber: true,
              supplierBillNo: true,
              invoiceDate: true,
              supplierId: true,
              supplier: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [
          { purchaseInvoice: { invoiceDate: 'desc' } },
          { purchaseInvoiceId: 'desc' },
          { id: 'desc' },
        ],
      },
    },
    orderBy: { name: 'asc' },
  });

  return products.map((p) => {
    const val = calculateFifoStockValuation(p.stockQty, p.purchaseItems);
    const effectiveAvgRate = p.stockQty > 0.0001 ? val.fifoAvgRatePerKg : 0;
    const effectiveStockValue = p.stockQty > 0.0001 ? val.fifoStockValue : 0;

    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category,
      unit: p.unit,
      bagWeightKg: p.bagWeightKg,
      stockQty: p.stockQty,
      avgCost: effectiveAvgRate,
      fifoAvgRatePerKg: effectiveAvgRate,
      fifoStockValue: effectiveStockValue,
      weightedAvgCost: p.avgCost,
      activeLotsCount: val.activeLots.length,
      totalPurchasesCount: val.history.length,
      defaultTaxRate: p.defaultTaxRate,
      minStockAlert: p.minStockAlert,
      isActive: p.isActive,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  });
}

export async function getProductStockDetail(userId: number, productId: number) {
  const product = await prisma.product.findFirst({
    where: { id: productId, userId },
    include: {
      purchaseItems: {
        include: {
          purchaseInvoice: {
            select: {
              id: true,
              invoiceNumber: true,
              supplierBillNo: true,
              invoiceDate: true,
              supplierId: true,
              supplier: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [
          { purchaseInvoice: { invoiceDate: 'desc' } },
          { purchaseInvoiceId: 'desc' },
          { id: 'desc' },
        ],
      },
    },
  });

  if (!product) return null;

  const valuation = calculateFifoStockValuation(product.stockQty, product.purchaseItems);

  return {
    product: {
      id: product.id,
      name: product.name,
      sku: product.sku,
      category: product.category,
      unit: product.unit,
      bagWeightKg: product.bagWeightKg,
      stockQty: product.stockQty,
      weightedAvgCost: product.avgCost,
      defaultTaxRate: product.defaultTaxRate,
      minStockAlert: product.minStockAlert,
    },
    valuation: {
      currentStockKg: valuation.currentStockKg,
      coveredStockKg: valuation.coveredStockKg,
      fifoStockValue: valuation.fifoStockValue,
      fifoAvgRatePerKg: valuation.fifoAvgRatePerKg,
      totalPurchasedKg: valuation.totalPurchasedKg,
    },
    activeStockLots: valuation.activeLots,
    purchaseHistory: valuation.history,
  };
}

export async function getAvailableLotsForProduct(userId: number, productId: number) {
  const detail = await getProductStockDetail(userId, productId);
  if (!detail) return null;
  return {
    product: detail.product,
    valuation: detail.valuation,
    lots: detail.activeStockLots.map((l) => ({
      purchaseItemId: l.purchaseItemId,
      purchaseInvoiceId: l.purchaseInvoiceId,
      invoiceNumber: l.invoiceNumber,
      supplierBillNo: l.supplierBillNo,
      invoiceDate: l.invoiceDate,
      supplierName: l.supplierName,
      purchasedQtyKg: l.purchasedQtyKg,
      remainingQtyKg: l.qtyInStockKg,
      ratePerKg: l.ratePerKg,
      remainingValue: l.lotValueInStock,
    })),
  };
}

export interface AdjustStockInput {
  productId: number;
  newStockQtyKg: number;
  reason?: string;
  date?: Date;
}

export async function adjustProductStock(userId: number, input: AdjustStockInput) {
  const newQty = Math.max(0, Math.round(input.newStockQtyKg * 10000) / 10000);

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({ where: { id: input.productId, userId } });
    if (!product) {
      throw new Error('Product not found.');
    }

    const oldQty = Math.round(product.stockQty * 10000) / 10000;
    const deltaKg = Math.round((newQty - oldQty) * 10000) / 10000;

    if (Math.abs(deltaKg) < 0.0001) {
      throw new Error('New stock quantity is identical to current stock.');
    }

    const absDiffKg = Math.abs(deltaKg);
    const adjustmentValue = round2(absDiffKg * product.avgCost);
    const isLoss = deltaKg < 0;
    const reasonText =
      input.reason?.trim() ||
      (isLoss
        ? 'Weight / moisture difference (Stock clearance loss)'
        : 'Physical stock count excess');

    // Synchronize PurchaseItem.remainingQtyKg
    if (newQty <= 0.0001) {
      await tx.purchaseItem.updateMany({
        where: { productId: product.id },
        data: { remainingQtyKg: 0 },
      });
    } else if (isLoss) {
      let toReduce = absDiffKg;
      const lots = await tx.purchaseItem.findMany({
        where: { productId: product.id, remainingQtyKg: { gt: 0 } },
        orderBy: [
          { purchaseInvoice: { invoiceDate: 'desc' } },
          { purchaseInvoiceId: 'desc' },
          { id: 'desc' },
        ],
      });
      for (const lot of lots) {
        if (toReduce <= 0.0001) break;
        const deduct = Math.min(toReduce, lot.remainingQtyKg);
        const rem = Math.max(0, Math.round((lot.remainingQtyKg - deduct) * 10000) / 10000);
        await tx.purchaseItem.update({
          where: { id: lot.id },
          data: { remainingQtyKg: rem },
        });
        toReduce = Math.max(0, Math.round((toReduce - deduct) * 10000) / 10000);
      }
    } else {
      const latestLot = await tx.purchaseItem.findFirst({
        where: { productId: product.id },
        orderBy: [
          { purchaseInvoice: { invoiceDate: 'desc' } },
          { purchaseInvoiceId: 'desc' },
          { id: 'desc' },
        ],
      });
      if (latestLot) {
        await tx.purchaseItem.update({
          where: { id: latestLot.id },
          data: {
            remainingQtyKg: Math.round((latestLot.remainingQtyKg + absDiffKg) * 10000) / 10000,
          },
        });
      }
    }

    const updatedProduct = await tx.product.update({
      where: { id: product.id },
      data: {
        stockQty: newQty,
        ...(newQty <= 0.0001 ? { avgCost: 0 } : {}),
      },
    });

    let journal = null;
    if (adjustmentValue > 0) {
      const refType = isLoss ? 'STOCK_LOSS' : 'STOCK_GAIN';
      const desc = isLoss
        ? `Stock Loss / Clearance (${product.name}): -${absDiffKg.toFixed(2)} KG — ${reasonText}`
        : `Stock Excess Adjustment (${product.name}): +${absDiffKg.toFixed(2)} KG — ${reasonText}`;

      journal = await postJournalEntry(tx, userId, {
        date: input.date || new Date(),
        referenceType: refType,
        referenceId: `PROD-${product.id}`,
        description: desc,
        lines: isLoss
          ? [
              {
                accountCode: ACCOUNT_CODES.OPERATING_EXPENSES,
                debit: adjustmentValue,
                narration: `Stock Loss / Shrinkage — ${product.name} (${absDiffKg.toFixed(2)} KG)`,
              },
              {
                accountCode: ACCOUNT_CODES.INVENTORY_ASSET,
                credit: adjustmentValue,
                narration: `Inventory written off — ${product.name}`,
              },
            ]
          : [
              {
                accountCode: ACCOUNT_CODES.INVENTORY_ASSET,
                debit: adjustmentValue,
                narration: `Inventory stock added — ${product.name} (+${absDiffKg.toFixed(2)} KG)`,
              },
              {
                accountCode: ACCOUNT_CODES.OPERATING_EXPENSES,
                credit: adjustmentValue,
                narration: `Stock count gain offset — ${product.name}`,
              },
            ],
      });
    }

    return {
      product: updatedProduct,
      oldQtyKg: oldQty,
      newQtyKg: newQty,
      diffKg: deltaKg,
      adjustmentValue,
      isLoss,
      journal,
    };
  });
}
