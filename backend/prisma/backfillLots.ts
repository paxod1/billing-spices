import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const products = await prisma.product.findMany({
    orderBy: { id: 'asc' },
    include: {
      purchaseItems: {
        include: {
          purchaseInvoice: {
            select: { invoiceNumber: true, invoiceDate: true },
          },
        },
      },
    },
  });

  console.log(`Found ${products.length} products.`);
  let updatedProducts = 0;

  for (const product of products) {
    const existingSum = product.purchaseItems.reduce((s, it) => s + Number(it.remainingQtyKg || 0), 0);
    if (existingSum > 0.0001 || product.stockQty <= 0.0001 || product.purchaseItems.length === 0) {
      console.log(
        `[SKIP] Product #${product.id} (${product.name}): stockQty=${product.stockQty}, existingLotSum=${existingSum.toFixed(3)}, purchaseItems=${product.purchaseItems.length}`
      );
      continue;
    }

    const sortedItems = [...product.purchaseItems].sort((a, b) => {
      const dateDiff =
        new Date(b.purchaseInvoice.invoiceDate).getTime() - new Date(a.purchaseInvoice.invoiceDate).getTime();
      if (dateDiff !== 0) return dateDiff;
      if (b.purchaseInvoiceId !== a.purchaseInvoiceId) return b.purchaseInvoiceId - a.purchaseInvoiceId;
      return b.id - a.id;
    });

    let needed = Number(product.stockQty);
    const updates: Array<{ id: number; invoiceNumber: string; remainingQtyKg: number }> = [];

    for (const item of sortedItems) {
      if (needed <= 0.0001) break;
      const take = Math.min(Number(item.qtyKg), needed);
      if (take > 0.0001) {
        const roundedTake = Number(take.toFixed(4));
        updates.push({
          id: item.id,
          invoiceNumber: item.purchaseInvoice.invoiceNumber,
          remainingQtyKg: roundedTake,
        });
        needed = Number((needed - roundedTake).toFixed(4));
      }
    }

    await prisma.$transaction(
      updates.map((u) =>
        prisma.purchaseItem.update({
          where: { id: u.id },
          data: { remainingQtyKg: u.remainingQtyKg },
        })
      )
    );

    updatedProducts++;
    console.log(
      `[BACKFILLED] Product #${product.id} (${product.name}): stockQty=${product.stockQty} -> ${updates
        .map((u) => `${u.invoiceNumber}: ${u.remainingQtyKg} KG`)
        .join(', ')}${needed > 0.0001 ? ` (unallocated remainder: ${needed} KG)` : ''}`
    );
  }

  console.log(`Backfill completed. Updated ${updatedProducts} products.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
