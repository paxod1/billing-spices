import { prisma } from '../lib/prisma';
import {
  ACCOUNT_CODES,
  convertToKg,
  generateNextNumber,
  postJournalEntry,
  round2,
} from '../utils/accounting';
import { getBrandConfig } from '../utils/brand';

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
    supplierId: number | null;
    withTax?: boolean;
    isInternalSort?: boolean;
    supplier: {
      id: number;
      name: string;
    } | null;
  };
}

export interface StockLotBreakdown {
  purchaseItemId: number;
  purchaseInvoiceId: number;
  invoiceNumber: string;
  supplierBillNo: string | null;
  invoiceDate: Date;
  supplierId: number | null;
  supplierName: string;
  withTax: boolean;
  taxPercent: number;
  unit: string;
  enteredQty: number;
  purchasedQtyKg: number;
  qtyInStockKg: number;
  ratePerKg: number;
  lotValueInStock: number;
  lotTaxValue: number;
  lotTotalValue: number;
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
  let fifoTaxValue = 0;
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
    const hasLotTax = Boolean(item.purchaseInvoice.withTax && item.taxAmount > 0 && item.qtyKg > 0);
    const lotTaxValue = hasLotTax ? round2((takeKg / item.qtyKg) * item.taxAmount) : 0;
    const lotTotalValue = round2(lotValue + lotTaxValue);

    coveredStockKg = Math.round((coveredStockKg + takeKg) * 10000) / 10000;
    fifoStockValue = round2(fifoStockValue + lotValue);
    fifoTaxValue = round2(fifoTaxValue + lotTaxValue);

    return {
      purchaseItemId: item.id,
      purchaseInvoiceId: item.purchaseInvoiceId,
      invoiceNumber: item.purchaseInvoice.invoiceNumber,
      supplierBillNo: item.purchaseInvoice.supplierBillNo,
      invoiceDate: item.purchaseInvoice.invoiceDate,
      supplierId: item.purchaseInvoice.supplierId,
      supplierName:
        item.purchaseInvoice.supplier?.name ||
        item.purchaseInvoice.supplierBillNo ||
        'Sorted / Graded Stock',
      withTax: Boolean(item.purchaseInvoice.withTax),
      taxPercent: item.purchaseInvoice.withTax ? item.taxPercent : 0,
      unit: item.unit,
      enteredQty: item.enteredQty,
      purchasedQtyKg: item.qtyKg,
      qtyInStockKg: takeKg,
      ratePerKg: item.ratePerKg,
      lotValueInStock: lotValue,
      lotTaxValue,
      lotTotalValue,
      inCurrentStock: takeKg > 0.0001,
      isPartialLot: takeKg > 0.0001 && takeKg < item.qtyKg - 0.0001,
    };
  });

  const activeLots = history.filter((h) => h.inCurrentStock);
  const fifoAvgRatePerKg =
    coveredStockKg > 0.0001 ? round2(fifoStockValue / coveredStockKg) : 0;
  const fifoWithTaxValue = round2(fifoStockValue + fifoTaxValue);

  return {
    currentStockKg: safeStock,
    coveredStockKg,
    fifoStockValue,
    fifoTaxValue,
    fifoWithTaxValue,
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
              withTax: true,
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
    const effectiveTaxValue = p.stockQty > 0.0001 ? val.fifoTaxValue : 0;
    const effectiveWithTaxValue = round2(effectiveStockValue + effectiveTaxValue);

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
      fifoTaxValue: effectiveTaxValue,
      fifoWithTaxValue: effectiveWithTaxValue,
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
              withTax: true,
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
      fifoTaxValue: valuation.fifoTaxValue,
      fifoWithTaxValue: valuation.fifoWithTaxValue,
      fifoAvgRatePerKg: valuation.fifoAvgRatePerKg,
      totalPurchasedKg: valuation.totalPurchasedKg,
    },
    activeStockLots: valuation.activeLots,
    purchaseHistory: valuation.history,
  };
}

export async function getAvailableLotsForProduct(
  userId: number,
  productId: number,
  excludeSalesInvoiceId?: number
) {
  const detail = await getProductStockDetail(userId, productId);
  if (!detail) return null;

  if (!excludeSalesInvoiceId) {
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

  // When editing an existing sales invoice, include the quantities currently allocated to it
  const heldAllocs = await prisma.salesItemLot.findMany({
    where: {
      salesItem: {
        salesInvoiceId: excludeSalesInvoiceId,
        productId,
        salesInvoice: { userId },
      },
    },
    select: { purchaseItemId: true, qtyKg: true },
  });

  const heldMap = new Map<number, number>();
  let totalHeldKg = 0;
  for (const h of heldAllocs) {
    heldMap.set(h.purchaseItemId, (heldMap.get(h.purchaseItemId) || 0) + h.qtyKg);
    totalHeldKg += h.qtyKg;
  }

  const adjustedLots = detail.purchaseHistory
    .map((h) => {
      const heldQty = heldMap.get(h.purchaseItemId) || 0;
      const adjustedRem = Math.round((h.qtyInStockKg + heldQty) * 10000) / 10000;
      return {
        purchaseItemId: h.purchaseItemId,
        purchaseInvoiceId: h.purchaseInvoiceId,
        invoiceNumber: h.invoiceNumber,
        supplierBillNo: h.supplierBillNo,
        invoiceDate: h.invoiceDate,
        supplierName: h.supplierName,
        purchasedQtyKg: h.purchasedQtyKg,
        remainingQtyKg: adjustedRem,
        ratePerKg: h.ratePerKg,
        remainingValue: round2(adjustedRem * h.ratePerKg),
      };
    })
    .filter((l) => l.remainingQtyKg > 0.0001);

  return {
    product: {
      ...detail.product,
      stockQty: Math.round((detail.product.stockQty + totalHeldKg) * 10000) / 10000,
    },
    valuation: detail.valuation,
    lots: adjustedLots,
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

export interface SortOutputItemInput {
  productId?: number;
  newProduct?: {
    name: string;
    category?: string;
    unit?: string;
    defaultTaxRate?: number;
    minStockAlert?: number;
  };
  unit?: string;
  qty: number;
}

export interface SortStockInput {
  sourceProductId: number;
  inputUnit?: string;
  inputQty: number;
  sortingRatePerKg: number;
  accountCode?: string;
  date?: Date;
  notes?: string;
  outputs: SortOutputItemInput[];
}

export async function sortProductStock(userId: number, input: SortStockInput) {
  if (!input.outputs || input.outputs.length === 0) {
    throw new Error('At least one graded/sorted output spice item is required.');
  }
  if (input.inputQty <= 0) {
    throw new Error('Quantity taken for sorting must be greater than zero.');
  }
  if (input.sortingRatePerKg < 0) {
    throw new Error('Sorting rate per KG cannot be negative.');
  }

  const sortDate = input.date || new Date();

  return prisma.$transaction(async (tx) => {
    const sourceProduct = await tx.product.findFirst({
      where: { id: input.sourceProductId, userId },
    });
    if (!sourceProduct) {
      throw new Error('Source bulk product not found.');
    }

    const inputQtyKg = convertToKg(
      input.inputUnit || 'KG',
      input.inputQty,
      sourceProduct.bagWeightKg
    );
    if (inputQtyKg <= 0) {
      throw new Error('Sorted input quantity in KG must be greater than zero.');
    }
    if (inputQtyKg > sourceProduct.stockQty + 0.0001) {
      throw new Error(
        `Cannot sort ${inputQtyKg.toFixed(2)} KG of ${sourceProduct.name} — only ${sourceProduct.stockQty.toFixed(2)} KG is in stock.`
      );
    }

    const actualInputKg = Math.min(inputQtyKg, sourceProduct.stockQty);
    const sortingRate = Math.round(input.sortingRatePerKg * 100) / 100;
    const sortingExpense = round2(actualInputKg * sortingRate);

    let cashAccount: { id: number; code: string; name: string; balance: number } | null = null;
    if (sortingExpense > 0) {
      cashAccount = await tx.account.findUnique({
        where: {
          userId_code: {
            userId,
            code: input.accountCode || ACCOUNT_CODES.CASH_IN_HAND,
          },
        },
      });
      if (!cashAccount) throw new Error('Payment account for sorting expense not found.');
      if (cashAccount.balance + 0.005 < sortingExpense) {
        throw new Error(
          `Insufficient balance in ${cashAccount.name} (Available: ₹${round2(cashAccount.balance).toLocaleString('en-IN')}, Needed: ₹${sortingExpense.toLocaleString('en-IN')}).`
        );
      }
    }

    // 1. Deduct input quantity from Source Product lots (newest-first) & capture exact stock cost
    let needKg = actualInputKg;
    let sourceCost = 0;

    const availableLots = await tx.purchaseItem.findMany({
      where: { productId: sourceProduct.id, remainingQtyKg: { gt: 0 } },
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
      sourceCost = round2(sourceCost + roundedTake * lot.ratePerKg);
      needKg = Math.max(0, Math.round((needKg - roundedTake) * 10000) / 10000);
    }

    if (needKg > 0.0001) {
      sourceCost = round2(sourceCost + needKg * sourceProduct.avgCost);
    }

    const remainingSourceStock = Math.max(
      0,
      Math.round((sourceProduct.stockQty - actualInputKg) * 10000) / 10000
    );
    let nextSourceAvgCost = sourceProduct.avgCost;
    if (remainingSourceStock <= 0.0001) {
      nextSourceAvgCost = 0;
    } else {
      const survivingLots = await tx.purchaseItem.findMany({
        where: { productId: sourceProduct.id, remainingQtyKg: { gt: 0 } },
        select: { remainingQtyKg: true, ratePerKg: true },
      });
      const remKg = survivingLots.reduce((s, l) => s + l.remainingQtyKg, 0);
      const remVal = survivingLots.reduce((s, l) => s + l.remainingQtyKg * l.ratePerKg, 0);
      if (remKg > 0.0001) {
        nextSourceAvgCost = Math.round((remVal / remKg) * 10000) / 10000;
      }
    }

    await tx.product.update({
      where: { id: sourceProduct.id },
      data: {
        stockQty: remainingSourceStock,
        avgCost: nextSourceAvgCost,
      },
    });

    // 2. Resolve or create output products and calculate total output KG
    const resolvedOutputs: Array<{
      product: {
        id: number;
        name: string;
        stockQty: number;
        avgCost: number;
        bagWeightKg: number;
      };
      unit: string;
      enteredQty: number;
      qtyKg: number;
      isNewProduct: boolean;
    }> = [];

    const usedOutputProductIds = new Set<number>();

    for (const outItem of input.outputs) {
      if (outItem.qty <= 0) {
        throw new Error('Each output graded quantity must be greater than zero.');
      }

      let targetProduct: {
        id: number;
        name: string;
        stockQty: number;
        avgCost: number;
        bagWeightKg: number;
      };
      let isNewProduct = false;

      if (outItem.productId) {
        if (outItem.productId === sourceProduct.id) {
          throw new Error('Output product cannot be the same as the source bulk product.');
        }
        const found = await tx.product.findFirst({
          where: { id: outItem.productId, userId },
        });
        if (!found) {
          throw new Error(`Selected output product #${outItem.productId} not found.`);
        }
        targetProduct = found;
      } else if (outItem.newProduct?.name?.trim()) {
        const cleanName = outItem.newProduct.name.trim();
        if (cleanName.toLowerCase() === sourceProduct.name.toLowerCase()) {
          throw new Error('New output product name must differ from source bulk product.');
        }
        const existingByName = await tx.product.findFirst({
          where: { userId, name: cleanName },
        });
        if (existingByName) {
          targetProduct = existingByName;
        } else {
          targetProduct = await tx.product.create({
            data: {
              userId,
              name: cleanName,
              category: outItem.newProduct.category?.trim() || sourceProduct.category || 'Cardamom',
              unit: outItem.newProduct.unit?.trim() || 'KG',
              bagWeightKg: sourceProduct.bagWeightKg || 50,
              stockQty: 0,
              avgCost: 0,
              defaultTaxRate: outItem.newProduct.defaultTaxRate ?? sourceProduct.defaultTaxRate ?? 5,
              minStockAlert: outItem.newProduct.minStockAlert ?? 25,
            },
          });
          isNewProduct = true;
        }
      } else {
        throw new Error('Please choose an existing product or enter a new product name for every output row.');
      }

      if (usedOutputProductIds.has(targetProduct.id)) {
        throw new Error(`Duplicate output product "${targetProduct.name}". Combine quantities into one row.`);
      }
      usedOutputProductIds.add(targetProduct.id);

      const unit = outItem.unit || 'KG';
      const qtyKg = convertToKg(unit, outItem.qty, targetProduct.bagWeightKg);
      if (qtyKg <= 0) {
        throw new Error(`Output quantity for ${targetProduct.name} must be greater than zero.`);
      }

      resolvedOutputs.push({
        product: targetProduct,
        unit,
        enteredQty: outItem.qty,
        qtyKg,
        isNewProduct,
      });
    }

    const totalOutputKg =
      Math.round(resolvedOutputs.reduce((s, r) => s + r.qtyKg, 0) * 10000) / 10000;
    if (totalOutputKg <= 0) {
      throw new Error('Total output weight must be greater than zero.');
    }

    // 3. Allocate sourceCost proportionally across graded output items
    let allocatedCostSoFar = 0;
    const outputLots: Array<{
      productId: number;
      productName: string;
      unit: string;
      enteredQty: number;
      qtyKg: number;
      ratePerKg: number;
      lineTotal: number;
      isNewProduct: boolean;
    }> = [];

    for (let i = 0; i < resolvedOutputs.length; i++) {
      const r = resolvedOutputs[i];
      const isLast = i === resolvedOutputs.length - 1;
      const itemCost = isLast
        ? round2(Math.max(0, sourceCost - allocatedCostSoFar))
        : round2((sourceCost * r.qtyKg) / totalOutputKg);
      allocatedCostSoFar = round2(allocatedCostSoFar + itemCost);

      const itemRatePerKg = Math.round((itemCost / r.qtyKg) * 10000) / 10000;
      const existingStock = Math.max(0, r.product.stockQty);
      const newStock = Math.round((existingStock + r.qtyKg) * 10000) / 10000;
      const newAvgCost =
        newStock > 0
          ? Math.round(((existingStock * r.product.avgCost + itemCost) / newStock) * 10000) / 10000
          : itemRatePerKg;

      await tx.product.update({
        where: { id: r.product.id },
        data: {
          stockQty: newStock,
          avgCost: newAvgCost,
        },
      });

      outputLots.push({
        productId: r.product.id,
        productName: r.product.name,
        unit: r.unit,
        enteredQty: r.enteredQty,
        qtyKg: r.qtyKg,
        ratePerKg: itemRatePerKg,
        lineTotal: itemCost,
        isNewProduct: r.isNewProduct,
      });
    }

    // 4. Create internal Sorting Batch PurchaseInvoice/PurchaseItem lots so Inventory History & Sales Lot Selector track every grade cleanly
    const batchNumber = await generateNextNumber(
      tx,
      userId,
      'SRT',
      'purchaseInvoice',
      'invoiceNumber'
    );
    const company = await tx.companySetting.findUnique({ where: { userId } });
    const brand = getBrandConfig();

    await tx.purchaseInvoice.create({
      data: {
        userId,
        invoiceNumber: batchNumber,
        supplierBillNo: `Sorted from ${sourceProduct.name} (${actualInputKg.toFixed(2)} KG)`,
        supplierId: null,
        isInternalSort: true,
        companyAddress: company?.address || `${brand.companyName}, ${brand.address}`,
        supplierAddress: null,
        invoiceDate: sortDate,
        withTax: false,
        taxType: 'CGST_SGST',
        subtotal: round2(sourceCost),
        taxAmount: 0,
        totalAmount: round2(sourceCost),
        paidAmount: 0,
        balanceDue: 0,
        status: 'PAID',
        notes: input.notes?.trim() || `Bulk sorting batch ${batchNumber}`,
        items: {
          create: outputLots.map((o) => ({
            productId: o.productId,
            unit: o.unit,
            enteredQty: o.enteredQty,
            qtyKg: o.qtyKg,
            remainingQtyKg: o.qtyKg,
            ratePerKg: o.ratePerKg,
            taxPercent: 0,
            taxAmount: 0,
            lineTotal: o.lineTotal,
          })),
        },
      },
    });

    if (sourceCost > 0) {
      const outputSummary = outputLots
        .map((o) => `${o.productName} (${o.qtyKg.toFixed(2)} KG)`)
        .join(', ');
      await postJournalEntry(tx, userId, {
        date: sortDate,
        referenceType: 'STOCK_SORT',
        referenceId: batchNumber,
        description: `Sorted ${actualInputKg.toFixed(2)} KG ${sourceProduct.name} into ${outputSummary}`,
        lines: [
          {
            accountCode: ACCOUNT_CODES.INVENTORY_ASSET,
            debit: round2(sourceCost),
            narration: `Graded stock added: ${outputSummary}`,
          },
          {
            accountCode: ACCOUNT_CODES.INVENTORY_ASSET,
            credit: round2(sourceCost),
            narration: `Bulk stock sorted: ${sourceProduct.name} (${actualInputKg.toFixed(2)} KG)`,
          },
        ],
      });
    }

    // 5. Book Sorting Expense (per KG rate × input KG) deducting from Cash / Bank Account
    let expenseNumber: string | null = null;
    if (sortingExpense > 0 && cashAccount) {
      expenseNumber = await generateNextNumber(tx, userId, 'EXP', 'expense', 'expenseNumber');
      const paymentMode = cashAccount.code === ACCOUNT_CODES.BANK_UPI ? 'BANK_UPI' : 'CASH';
      const expNote =
        input.notes?.trim() ||
        `Sorting ${actualInputKg.toFixed(2)} KG of ${sourceProduct.name} @ ₹${sortingRate.toFixed(2)}/KG (${batchNumber})`;

      await tx.expense.create({
        data: {
          userId,
          expenseNumber,
          date: sortDate,
          category: 'Grading & Sorting',
          amount: sortingExpense,
          accountId: cashAccount.id,
          paymentMode,
          notes: expNote,
        },
      });

      await postJournalEntry(tx, userId, {
        date: sortDate,
        referenceType: 'EXPENSE',
        referenceId: expenseNumber,
        description: `Sorting Expense (${sourceProduct.name} — ${batchNumber})`,
        lines: [
          {
            accountCode: ACCOUNT_CODES.OPERATING_EXPENSES,
            debit: sortingExpense,
            narration: `Grading & Sorting — ${actualInputKg.toFixed(2)} KG @ ₹${sortingRate.toFixed(2)}/KG`,
          },
          {
            accountCode: cashAccount.code,
            credit: sortingExpense,
            narration: `Paid from ${cashAccount.name} — ${expenseNumber}`,
          },
        ],
      });
    }

    const wastageKg = Math.max(0, Math.round((actualInputKg - totalOutputKg) * 10000) / 10000);

    return {
      batchNumber,
      sourceProductName: sourceProduct.name,
      inputQtyKg: actualInputKg,
      sourceCost: round2(sourceCost),
      totalOutputKg,
      wastageKg,
      sortingRatePerKg: sortingRate,
      sortingExpense,
      expenseNumber,
      outputs: outputLots,
    };
  });
}

export async function getInventoryTradingSummary(userId: number) {
  const [purchaseAgg, salesAgg] = await Promise.all([
    prisma.purchaseInvoice.aggregate({
      where: { userId, isInternalSort: false },
      _sum: { subtotal: true, taxAmount: true, totalAmount: true },
      _count: { id: true },
    }),
    prisma.salesInvoice.aggregate({
      where: { userId },
      _sum: { subtotal: true, taxAmount: true, totalAmount: true },
      _count: { id: true },
    }),
  ]);

  const purchaseWithoutGst = round2(purchaseAgg._sum.subtotal ?? 0);
  const purchaseGst = round2(purchaseAgg._sum.taxAmount ?? 0);
  const purchaseWithGst = round2(purchaseAgg._sum.totalAmount ?? 0);
  const purchaseCount = purchaseAgg._count.id ?? 0;

  const salesWithoutGst = round2(salesAgg._sum.subtotal ?? 0);
  const salesGst = round2(salesAgg._sum.taxAmount ?? 0);
  const salesWithGst = round2(salesAgg._sum.totalAmount ?? 0);
  const salesCount = salesAgg._count.id ?? 0;

  return {
    purchaseWithoutGst,
    purchaseGst,
    purchaseWithGst,
    purchaseCount,
    salesWithoutGst,
    salesGst,
    salesWithGst,
    salesCount,
    balanceWithoutGst: round2(purchaseWithoutGst - salesWithoutGst),
    balanceGst: round2(purchaseGst - salesGst),
    balanceWithGst: round2(purchaseWithGst - salesWithGst),
  };
}
