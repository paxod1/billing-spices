import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  createCustomer,
  createSupplier,
  getCustomer360,
  getCustomersWithSummary,
  getSupplier360,
  getSuppliersWithSummary,
} from '../services/partyService';
import {
  adjustProductStock,
  getAvailableLotsForProduct,
  getProductsWithFifoValuation,
  getProductStockDetail,
  sortProductStock,
} from '../services/inventoryService';
import {
  getSuperAdminCustomer360,
  getSuperAdminCustomersSummary,
  getSuperAdminProductsWithValuation,
  getSuperAdminProductStockDetail,
  getSuperAdminSupplier360,
  getSuperAdminSuppliersSummary,
} from '../services/superAdminViewService';

const router = Router();

function getUserId(req: unknown): number {
  return (req as AuthenticatedRequest).user!.userId;
}

function isSuperAdmin(req: unknown): boolean {
  return (req as AuthenticatedRequest).user!.role === 'SUPER_ADMIN';
}

// Company Settings
router.get('/settings', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    let settings = await prisma.companySetting.findUnique({ where: { userId } });
    if (!settings) {
      settings = await prisma.companySetting.create({ data: { userId } });
    }
    res.json(settings);
  } catch (err) {
    next(err);
  }
});

router.put('/settings', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      companyName: z.string().min(1),
      tagline: z.string().optional(),
      address: z.string().min(1),
      phone: z.string().optional(),
      email: z.string().optional(),
      gstin: z.string().optional(),
      defaultUnit: z.string().optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.companySetting.upsert({
      where: { userId },
      update: data,
      create: { userId, ...data },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Products Catalog
router.get('/products', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const products = isSuperAdmin(req)
      ? await getSuperAdminProductsWithValuation(userId)
      : await getProductsWithFifoValuation(userId);
    res.json(products);
  } catch (err) {
    next(err);
  }
});

router.get('/products/:id/stock-detail', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const detail = isSuperAdmin(req)
      ? await getSuperAdminProductStockDetail(userId, id)
      : await getProductStockDetail(userId, id);
    if (!detail) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.get('/products/:id/available-lots', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const excludeSalesInvoiceId = req.query.excludeSalesInvoiceId
      ? Number(req.query.excludeSalesInvoiceId)
      : undefined;
    if (isSuperAdmin(req)) {
      const detail = await getSuperAdminProductStockDetail(userId, id);
      if (!detail) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }
      res.json({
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
      });
      return;
    }
    const data = await getAvailableLotsForProduct(userId, id, excludeSalesInvoiceId);
    if (!data) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/products/sort-stock', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      sourceProductId: z.number().int().positive(),
      inputUnit: z.string().default('KG'),
      inputQty: z.number().positive(),
      sortingRatePerKg: z.number().min(0).default(0),
      accountCode: z.enum(['1000', '1010']).optional(),
      date: z.string().optional(),
      notes: z.string().optional(),
      outputs: z
        .array(
          z.object({
            productId: z.number().int().positive().optional(),
            newProduct: z
              .object({
                name: z.string().min(1),
                category: z.string().optional(),
                unit: z.string().optional(),
                defaultTaxRate: z.number().min(0).max(28).optional(),
                minStockAlert: z.number().min(0).optional(),
              })
              .optional(),
            unit: z.string().default('KG'),
            qty: z.number().positive(),
          })
        )
        .min(1),
    });
    const parsed = schema.parse(req.body);
    const result = await sortProductStock(userId, {
      ...parsed,
      date: parsed.date ? new Date(parsed.date) : new Date(),
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/products/:id/adjust-stock', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const schema = z.object({
      newStockQtyKg: z.number().min(0, 'Stock quantity cannot be negative'),
      reason: z.string().optional(),
      date: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await adjustProductStock(userId, {
      productId: id,
      newStockQtyKg: parsed.newStockQtyKg,
      reason: parsed.reason,
      date: parsed.date ? new Date(parsed.date) : new Date(),
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/products', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      name: z.string().min(1, 'Product name is required'),
      sku: z.string().optional(),
      category: z.string().optional(),
      unit: z.string().optional(),
      bagWeightKg: z.number().positive().optional(),
      defaultTaxRate: z.number().min(0).max(28).optional(),
      minStockAlert: z.number().min(0).optional(),
    });
    const data = schema.parse(req.body);
    const product = await prisma.product.create({
      data: {
        userId,
        name: data.name.trim(),
        sku: data.sku?.trim() || null,
        category: data.category?.trim() || 'Whole Spices',
        unit: data.unit || 'KG',
        bagWeightKg: data.bagWeightKg ?? 50,
        defaultTaxRate: data.defaultTaxRate ?? 5,
        minStockAlert: data.minStockAlert ?? 25,
      },
    });
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

router.put('/products/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const existing = await prisma.product.findFirst({ where: { id, userId } });
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const schema = z.object({
      name: z.string().min(1).optional(),
      sku: z.string().nullable().optional(),
      category: z.string().optional(),
      bagWeightKg: z.number().positive().optional(),
      defaultTaxRate: z.number().min(0).max(28).optional(),
      minStockAlert: z.number().min(0).optional(),
      isActive: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.product.update({
      where: { id },
      data,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Suppliers
router.get('/suppliers', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const suppliers = isSuperAdmin(req)
      ? await getSuperAdminSuppliersSummary(userId)
      : await getSuppliersWithSummary(userId);
    res.json(suppliers);
  } catch (err) {
    next(err);
  }
});

router.post('/suppliers', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      name: z.string().min(1, 'Supplier name is required'),
      phone: z.string().optional(),
      gstin: z.string().optional(),
      address: z.string().optional(),
      openingBalance: z.number().min(0).optional(),
    });
    const data = schema.parse(req.body);
    const supplier = await createSupplier(userId, data);
    res.status(201).json(supplier);
  } catch (err) {
    next(err);
  }
});

router.put('/suppliers/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const existing = await prisma.supplier.findFirst({ where: { id, userId } });
    if (!existing) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }
    const schema = z.object({
      name: z.string().min(1).optional(),
      phone: z.string().nullable().optional(),
      gstin: z.string().nullable().optional(),
      address: z.string().nullable().optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.supplier.update({ where: { id }, data });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get('/suppliers/:id/ledger', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const data = isSuperAdmin(req)
      ? await getSuperAdminSupplier360(userId, id)
      : await getSupplier360(userId, id);
    if (!data) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Customers
router.get('/customers', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const customers = isSuperAdmin(req)
      ? await getSuperAdminCustomersSummary(userId)
      : await getCustomersWithSummary(userId);
    res.json(customers);
  } catch (err) {
    next(err);
  }
});

router.post('/customers', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      name: z.string().min(1, 'Customer name is required'),
      phone: z.string().optional(),
      billingAddress: z.string().optional(),
      shippingAddress: z.string().optional(),
      gstin: z.string().optional(),
      openingBalance: z.number().min(0).optional(),
    });
    const data = schema.parse(req.body);
    const customer = await createCustomer(userId, data);
    res.status(201).json(customer);
  } catch (err) {
    next(err);
  }
});

router.put('/customers/:id', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const existing = await prisma.customer.findFirst({ where: { id, userId } });
    if (!existing) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const schema = z.object({
      name: z.string().min(1).optional(),
      phone: z.string().nullable().optional(),
      billingAddress: z.string().nullable().optional(),
      shippingAddress: z.string().nullable().optional(),
      gstin: z.string().nullable().optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.customer.update({ where: { id }, data });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get('/customers/:id/ledger', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const id = Number(req.params.id);
    const data = isSuperAdmin(req)
      ? await getSuperAdminCustomer360(userId, id)
      : await getCustomer360(userId, id);
    if (!data) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Partners / Persons (for Owner Drawings)
router.get('/partners', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const partners = await prisma.partner.findMany({
      where: { userId },
      include: {
        drawings: {
          select: { id: true, amount: true, date: true },
          orderBy: { date: 'desc' },
        },
      },
      orderBy: { name: 'asc' },
    });

    const result = partners.map((p) => {
      const totalWithdrawn =
        Math.round((p.drawings.reduce((s, d) => s + d.amount, 0) + Number.EPSILON) * 100) / 100;
      return {
        id: p.id,
        name: p.name,
        role: p.role,
        phone: p.phone,
        isActive: p.isActive,
        drawingsCount: p.drawings.length,
        totalWithdrawn,
        lastWithdrawnDate: p.drawings[0]?.date ?? null,
      };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/partners', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const schema = z.object({
      name: z.string().min(1, 'Partner / Person name is required'),
      role: z.string().optional(),
      phone: z.string().optional(),
    });
    const data = schema.parse(req.body);
    const partner = await prisma.partner.create({
      data: {
        userId,
        name: data.name.trim(),
        role: data.role?.trim() || 'Partner',
        phone: data.phone?.trim() || null,
      },
    });
    res.status(201).json({
      ...partner,
      drawingsCount: 0,
      totalWithdrawn: 0,
      lastWithdrawnDate: null,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
