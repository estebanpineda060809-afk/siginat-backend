import { prisma } from './prisma.js';

/**
 * Sincroniza alertas automaticas para un producto (stock bajo) dentro o fuera de una transaccion.
 */
export async function syncProductStockAlert(tx, product) {
  const client = tx || prisma;
  if (!product.is_active) return;

  if (product.current_stock <= product.minimum_stock) {
    const existing = await client.inventory_alerts.findFirst({
      where: {
        product_id: product.id,
        alert_type: 'low_stock',
        status: { in: ['pending', 'seen'] },
      },
    });
    if (!existing) {
      await client.inventory_alerts.create({
        data: {
          alert_type: 'low_stock',
          product_id: product.id,
          message: `Stock bajo para ${product.name}: ${product.current_stock} (minimo ${product.minimum_stock})`,
          stock_at_alert: product.current_stock,
        },
      });
    }
  } else {
    // Si el stock subio por encima del minimo, resolver alertas pendientes de stock bajo
    await client.inventory_alerts.updateMany({
      where: {
        product_id: product.id,
        alert_type: 'low_stock',
        status: { in: ['pending', 'seen'] },
      },
      data: {
        status: 'resolved',
        resolved_at: new Date(),
      },
    });
  }
}

/**
 * Escanea productos activos y lotes disponibles usando consultas por lotes
 * para evitar N+1 sobre Neon/PostgreSQL.
 */
export async function syncAllInventoryAlerts() {
  const settings = await prisma.store_settings.findFirst();
  const alertDays = settings?.expiry_alert_days ?? 30;

  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const limitDate = new Date(todayStart);
  limitDate.setUTCDate(limitDate.getUTCDate() + alertDays);

  const [products, batches, openAlerts] = await Promise.all([
    prisma.products.findMany({
      where: { is_active: true },
      select: { id: true, name: true, current_stock: true, minimum_stock: true },
    }),
    prisma.batches.findMany({
      where: {
        status: 'available',
        current_stock: { gt: 0 },
        expiration_date: { not: null },
        products: { is_active: true },
      },
      include: { products: { select: { name: true } } },
    }),
    prisma.inventory_alerts.findMany({
      where: { status: { in: ['pending', 'seen'] } },
      select: { id: true, alert_type: true, product_id: true, batch_id: true },
    }),
  ]);

  const openLowStockProductIds = new Set();
  const openExpiredBatchIds = new Set();
  const openNearExpBatchIds = new Set();

  for (const alert of openAlerts) {
    if (alert.alert_type === 'low_stock') openLowStockProductIds.add(alert.product_id);
    if (alert.alert_type === 'expired' && alert.batch_id) openExpiredBatchIds.add(alert.batch_id);
    if (alert.alert_type === 'near_expiration' && alert.batch_id) openNearExpBatchIds.add(alert.batch_id);
  }

  const alertsToCreate = [];
  const recoveredProductIds = [];

  for (const product of products) {
    if (product.current_stock <= product.minimum_stock) {
      if (!openLowStockProductIds.has(product.id)) {
        alertsToCreate.push({
          alert_type: 'low_stock',
          product_id: product.id,
          message: `Stock bajo para ${product.name}: ${product.current_stock} (minimo ${product.minimum_stock})`,
          stock_at_alert: product.current_stock,
        });
      }
    } else if (openLowStockProductIds.has(product.id)) {
      recoveredProductIds.push(product.id);
    }
  }

  const expiredBatchIds = [];
  for (const batch of batches) {
    const exp = batch.expiration_date;
    if (exp < todayStart) {
      expiredBatchIds.push(batch.id);
      if (!openExpiredBatchIds.has(batch.id)) {
        alertsToCreate.push({
          alert_type: 'expired',
          product_id: batch.product_id,
          batch_id: batch.id,
          message: `Lote ${batch.batch_number} de ${batch.products.name} vencido`,
          stock_at_alert: batch.current_stock,
          expiration_date: exp,
        });
      }
    } else if (exp <= limitDate && !openNearExpBatchIds.has(batch.id)) {
      alertsToCreate.push({
        alert_type: 'near_expiration',
        product_id: batch.product_id,
        batch_id: batch.id,
        message: `Lote ${batch.batch_number} de ${batch.products.name} proximo a vencer`,
        stock_at_alert: batch.current_stock,
        expiration_date: exp,
      });
    }
  }

  const ops = [];
  if (recoveredProductIds.length > 0) {
    ops.push(
      prisma.inventory_alerts.updateMany({
        where: {
          product_id: { in: recoveredProductIds },
          alert_type: 'low_stock',
          status: { in: ['pending', 'seen'] },
        },
        data: { status: 'resolved', resolved_at: now },
      }),
    );
  }
  if (expiredBatchIds.length > 0) {
    ops.push(
      prisma.batches.updateMany({
        where: { id: { in: expiredBatchIds } },
        data: { status: 'expired' },
      }),
    );
    ops.push(
      prisma.inventory_alerts.updateMany({
        where: {
          batch_id: { in: expiredBatchIds },
          alert_type: 'near_expiration',
          status: { in: ['pending', 'seen'] },
        },
        data: { status: 'resolved', resolved_at: now },
      }),
    );
  }
  if (alertsToCreate.length > 0) {
    ops.push(prisma.inventory_alerts.createMany({ data: alertsToCreate }));
  }

  if (ops.length > 0) {
    await prisma.$transaction(ops);
  }

  return {
    created: alertsToCreate.length,
    resolved_low_stock: recoveredProductIds.length,
    expired_batches_updated: expiredBatchIds.length,
    expiry_alert_days: alertDays,
  };
}
