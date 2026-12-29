import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import { addOrAdjustCash, getCashSummaryAndLedger } from '../services/cashService';
import {
  createPurchaseInvoice,
  deletePurchaseInvoice,
  recordPurchasePayment,
  updatePurchaseInvoice,
} from '../services/purchaseService';
import {
  createSalesInvoice,
  deleteSalesInvoice,
  recordSalesPayment,
  updateSalesInvoice,
} from '../services/salesService';
import {
  createExpense,
  createOwnerDrawing,
  getMonthlyProfitVsWithdrawal,
  refundOwnerDrawing,
} from '../services/expenseDrawingService';
import {
  getSuperAdminCashSummaryAndLedger,
  getSuperAdminExpenses,
  getSuperAdminMonthlyProfitVsWithdrawal,
  getSuperAdminPurchaseById,
  getSuperAdminPurchases,
  getSuperAdminSaleById,
  getSuperAdminSales,
  getSuperAdminScopedDataset,
  resolveEntityForSuperAdmin,
} from '../services/superAdminViewService';

const router = Router();

function getUserId(req: unknown): number {
  return (req as AuthenticatedRequest).user!.userId;
}

function isSuperAdmin(req: unknown): boolean {
  return (req as AuthenticatedRequest).user!.role === 'SUPER_ADMIN';
}

// Cash & Capital Management
router.get('/cash', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const accountCode = typeof req.query.accountCode === 'string' ? req.query.accountCode : undefined;
    const data = isSuperAdmin(req)
      ? await getSuperAdminCashSummaryAndLedger(userId, accountCode)
      : await getCashSummaryAndLedger(userId, accountCode);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/cash/adjust', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      date: z.string().optional(),
      accountCode: z.enum(['1000', '1010']).default('1000'),
      amount: z.number().positive(),
      type: z.enum(['OPENING_CASH', 'ADD_CAPITAL', 'ADJUST_OUT']),
      notes: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await addOrAdjustCash(userId, {
      date: parsed.date ? new Date(parsed.date) : new Date(),
      accountCode: parsed.accountCode,
      amount: parsed.amount,
      type: parsed.type,
      notes: parsed.notes,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Purchase Invoices & Vendor Payments
router.get('/purchases', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const supplierId = req.query.supplierId ? Number(req.query.supplierId) : undefined;
    if (isSuperAdmin(req)) {
      const invoices = await getSuperAdminPurchases(userId, { status, supplierId });
      res.json(invoices);
      return;
    }
    const invoices = await prisma.purchaseInvoice.findMany({
      where: {
        userId,
        isInternalSort: false,
        ...(status && status !== 'ALL' ? { status } : {}),
        ...(supplierId ? { supplierId } : {}),
      },
      include: {
        supplier: true,
        items: { include: { product: true } },
        payments: { include: { account: true } },
      },
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    });
    res.json(invoices);
  } catch (err) {
    next(err);
  }
});

router.get('/purchases/payments/list', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    if (isSuperAdmin(req)) {
      const ds = await getSuperAdminScopedDataset(userId);
      res.json(ds.purchasePayments);
      return;
    }
    const payments = await prisma.purchasePayment.findMany({
      where: { userId },
      include: {
        supplier: true,
        purchaseInvoice: true,
        account: true,
      },
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
    });
    res.json(payments);
  } catch (err) {
    next(err);
  }
});

router.get('/purchases/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    if (isSuperAdmin(req)) {
      const invoice = await getSuperAdminPurchaseById(userId, id);
      if (!invoice) {
        res.status(404).json({ error: 'Purchase invoice not found' });
        return;
      }
      res.json(invoice);
      return;
    }
    const invoice = await prisma.purchaseInvoice.findFirst({
      where: { id, userId },
      include: {
        supplier: true,
        items: { include: { product: true } },
        payments: { include: { account: true }, orderBy: { paymentDate: 'desc' } },
      },
    });
    if (!invoice) {
      res.status(404).json({ error: 'Purchase invoice not found' });
      return;
    }
    res.json(invoice);
  } catch (err) {
    next(err);
  }
});

const purchaseInvoiceBodySchema = z.object({
  supplierId: z.number().int().positive(),
  supplierBillNo: z.string().optional(),
  companyAddress: z.string().optional(),
  supplierAddress: z.string().optional(),
  invoiceDate: z.string().optional(),
  withTax: z.boolean().default(false),
  taxType: z.enum(['CGST_SGST', 'IGST']).default('CGST_SGST'),
  notes: z.string().optional(),
  paidNow: z.number().nonnegative().optional(),
  paymentAccountCode: z.enum(['1000', '1010']).optional(),
  paymentNotes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        unit: z.string().default('KG'),
        qty: z.number().positive(),
        ratePerKg: z.number().positive(),
        taxPercent: z.number().min(0).max(28).optional(),
      })
    )
    .min(1),
});

router.post('/purchases', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const parsed = purchaseInvoiceBodySchema.parse(req.body);
    let supplierId = parsed.supplierId;
    let items = parsed.items;
    if (isSuperAdmin(req)) {
      supplierId = await resolveEntityForSuperAdmin(userId, 'supplier', supplierId);
      items = await Promise.all(
        items.map(async (it) => ({
          ...it,
          productId: await resolveEntityForSuperAdmin(userId, 'product', it.productId),
        }))
      );
    }
    const invoice = await createPurchaseInvoice(userId, {
      ...parsed,
      supplierId,
      items,
      invoiceDate: parsed.invoiceDate ? new Date(parsed.invoiceDate) : new Date(),
    });
    res.status(201).json(invoice);
  } catch (err) {
    next(err);
  }
});

router.put('/purchases/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const parsed = purchaseInvoiceBodySchema.parse(req.body);
    const invoice = await updatePurchaseInvoice(userId, id, {
      ...parsed,
      invoiceDate: parsed.invoiceDate ? new Date(parsed.invoiceDate) : new Date(),
    });
    res.json(invoice);
  } catch (err) {
    next(err);
  }
});

router.delete('/purchases/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const result = await deletePurchaseInvoice(userId, id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/purchases/payments', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z
      .object({
        supplierId: z.number().int().positive(),
        paymentDate: z.string().optional(),
        accountCode: z.enum(['1000', '1010']).default('1000'),
        notes: z.string().optional(),
        allocations: z
          .array(
            z.object({
              purchaseInvoiceId: z.number().int().positive(),
              amount: z.number().nonnegative(),
            })
          )
          .optional()
          .default([]),
        openingAmount: z.number().nonnegative().optional(),
        advanceAmount: z.number().nonnegative().optional(),
      })
      .refine(
        (d) =>
          (d.allocations && d.allocations.some((a) => a.amount > 0)) ||
          (d.openingAmount ?? 0) > 0 ||
          (d.advanceAmount ?? 0) > 0,
        { message: 'Enter an invoice payment amount, opening balance payment, or Supplier Advance amount.' }
      );
    const parsed = schema.parse(req.body);
    const supplierId = isSuperAdmin(req)
      ? await resolveEntityForSuperAdmin(userId, 'supplier', parsed.supplierId)
      : parsed.supplierId;
    const payments = await recordPurchasePayment(userId, {
      ...parsed,
      supplierId,
      paymentDate: parsed.paymentDate ? new Date(parsed.paymentDate) : new Date(),
    });
    res.status(201).json(payments);
  } catch (err) {
    next(err);
  }
});

// Sales Invoices & Customer Receipts
router.get('/sales', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const customerId = req.query.customerId ? Number(req.query.customerId) : undefined;
    if (isSuperAdmin(req)) {
      const invoices = await getSuperAdminSales(userId, { status, customerId });
      res.json(invoices);
      return;
    }
    const invoices = await prisma.salesInvoice.findMany({
      where: {
        userId,
        ...(status && status !== 'ALL' ? { status } : {}),
        ...(customerId ? { customerId } : {}),
      },
      include: {
        customer: true,
        items: { include: { product: true } },
        payments: { include: { account: true } },
      },
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    });
    res.json(invoices);
  } catch (err) {
    next(err);
  }
});

router.get('/sales/payments/list', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    if (isSuperAdmin(req)) {
      const ds = await getSuperAdminScopedDataset(userId);
      res.json(ds.salesPayments);
      return;
    }
    const payments = await prisma.salesPayment.findMany({
      where: { userId },
      include: {
        customer: true,
        salesInvoice: true,
        account: true,
      },
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
    });
    res.json(payments);
  } catch (err) {
    next(err);
  }
});

router.get('/sales/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    if (isSuperAdmin(req)) {
      const invoice = await getSuperAdminSaleById(userId, id);
      if (!invoice) {
        res.status(404).json({ error: 'Sales invoice not found' });
        return;
      }
      res.json(invoice);
      return;
    }
    const invoice = await prisma.salesInvoice.findFirst({
      where: { id, userId },
      include: {
        customer: true,
        items: { include: { product: true, lotAllocations: true } },
        payments: { include: { account: true }, orderBy: { paymentDate: 'desc' } },
      },
    });
    if (!invoice) {
      res.status(404).json({ error: 'Sales invoice not found' });
      return;
    }
    res.json(invoice);
  } catch (err) {
    next(err);
  }
});

const salesInvoiceBodySchema = z.object({
  customerId: z.number().int().positive(),
  customerAddress: z.string().optional(),
  invoiceDate: z.string().optional(),
  withTax: z.boolean().default(false),
  taxType: z.enum(['CGST_SGST', 'IGST']).default('CGST_SGST'),
  notes: z.string().optional(),
  receivedNow: z.number().nonnegative().optional(),
  paymentAccountCode: z.enum(['1000', '1010']).optional(),
  paymentNotes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        unit: z.string().default('KG'),
        qty: z.number().positive(),
        ratePerKg: z.number().positive(),
        taxPercent: z.number().min(0).max(28).optional(),
        lotAllocations: z
          .array(
            z.object({
              purchaseItemId: z.number().int().positive(),
              qtyKg: z.number().positive(),
            })
          )
          .optional(),
      })
    )
    .min(1),
});

router.post('/sales', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const parsed = salesInvoiceBodySchema.parse(req.body);
    let customerId = parsed.customerId;
    let items = parsed.items;
    if (isSuperAdmin(req)) {
      customerId = await resolveEntityForSuperAdmin(userId, 'customer', customerId);
      items = await Promise.all(
        items.map(async (it) => ({
          ...it,
          productId: await resolveEntityForSuperAdmin(userId, 'product', it.productId),
        }))
      );
    }
    const invoice = await createSalesInvoice(userId, {
      ...parsed,
      customerId,
      items,
      invoiceDate: parsed.invoiceDate ? new Date(parsed.invoiceDate) : new Date(),
    });
    res.status(201).json(invoice);
  } catch (err) {
    next(err);
  }
});

router.put('/sales/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const parsed = salesInvoiceBodySchema.parse(req.body);
    const invoice = await updateSalesInvoice(userId, id, {
      ...parsed,
      invoiceDate: parsed.invoiceDate ? new Date(parsed.invoiceDate) : new Date(),
    });
    res.json(invoice);
  } catch (err) {
    next(err);
  }
});

router.delete('/sales/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const result = await deleteSalesInvoice(userId, id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/sales/payments', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z
      .object({
        customerId: z.number().int().positive().optional(),
        salesInvoiceId: z.number().int().positive().optional(),
        paymentDate: z.string().optional(),
        amount: z.number().positive(),
        accountCode: z.enum(['1000', '1010']).default('1000'),
        notes: z.string().optional(),
      })
      .refine((d) => Boolean(d.customerId || d.salesInvoiceId), {
        message: 'Please select a customer or sales invoice.',
      });
    const parsed = schema.parse(req.body);
    const customerId =
      parsed.customerId && isSuperAdmin(req)
        ? await resolveEntityForSuperAdmin(userId, 'customer', parsed.customerId)
        : parsed.customerId;
    const receipt = await recordSalesPayment(userId, {
      ...parsed,
      customerId,
      paymentDate: parsed.paymentDate ? new Date(parsed.paymentDate) : new Date(),
    });
    res.status(201).json(receipt);
  } catch (err) {
    next(err);
  }
});

// Business Expenses
router.get('/expenses', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    if (isSuperAdmin(req)) {
      const expenses = await getSuperAdminExpenses(userId);
      res.json(expenses);
      return;
    }
    const expenses = await prisma.expense.findMany({
      where: { userId },
      include: { account: true },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
    res.json(expenses);
  } catch (err) {
    next(err);
  }
});

router.post('/expenses', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      date: z.string().optional(),
      category: z.string().min(1),
      amount: z.number().positive(),
      accountCode: z.enum(['1000', '1010']).default('1000'),
      notes: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const expense = await createExpense(userId, {
      ...parsed,
      date: parsed.date ? new Date(parsed.date) : new Date(),
    });
    res.status(201).json(expense);
  } catch (err) {
    next(err);
  }
});

// Owner Drawings & Monthly Profit vs Withdrawal
router.get('/drawings', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const drawings = await prisma.ownerDrawing.findMany({
      where: { userId },
      include: { account: true, partner: true },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
    res.json(drawings);
  } catch (err) {
    next(err);
  }
});

router.post('/drawings', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      date: z.string().optional(),
      amount: z.number().positive(),
      reason: z.string().min(1, 'Reason / Purpose is required'),
      partnerId: z.number().int().positive().optional(),
      takenFor: z.string().optional(),
      accountCode: z.enum(['1000', '1010']).default('1000'),
      notes: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const drawing = await createOwnerDrawing(userId, {
      ...parsed,
      date: parsed.date ? new Date(parsed.date) : new Date(),
    });
    res.status(201).json(drawing);
  } catch (err) {
    next(err);
  }
});

router.post('/drawings/refund', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      drawingId: z.number().int().positive(),
      date: z.string().optional(),
      amount: z.number().positive(),
      accountCode: z.enum(['1000', '1010']).default('1000'),
      notes: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await refundOwnerDrawing(userId, {
      ...parsed,
      date: parsed.date ? new Date(parsed.date) : new Date(),
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/drawings/analytics', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    const data = isSuperAdmin(req)
      ? await getSuperAdminMonthlyProfitVsWithdrawal(userId, year)
      : await getMonthlyProfitVsWithdrawal(userId, year);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
