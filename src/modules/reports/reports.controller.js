import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { ROLES } from '../../lib/roles.js';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function startOfDayUTC(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

// GET /api/reports/dashboard
export async function dashboard(req, res) {
  const now = new Date();
  const todayStart = startOfDayUTC(now);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const settings = await prisma.store_settings.findFirst();
  const alertDays = settings?.expiry_alert_days ?? 30;
  const nearExpLimit = new Date(todayStart);
  nearExpLimit.setUTCDate(nearExpLimit.getUTCDate() + alertDays);

  const [todaySales, monthSales, activeProducts, pendingAlerts, expiredBatches, nearExpBatches] =
    await Promise.all([
      prisma.sales.aggregate({
        where: { status: 'completed', sale_date: { gte: todayStart } },
        _count: { id: true },
        _sum: { total: true },
      }),
      prisma.sales.aggregate({
        where: { status: 'completed', sale_date: { gte: monthStart } },
        _count: { id: true },
        _sum: { total: true },
      }),
      prisma.products.findMany({
        where: { is_active: true },
        select: { id: true, current_stock: true, minimum_stock: true },
      }),
      prisma.inventory_alerts.count({ where: { status: { in: ['pending', 'seen'] } } }),
      prisma.batches.count({
        where: {
          current_stock: { gt: 0 },
          expiration_date: { lt: todayStart },
          products: { is_active: true },
        },
      }),
      prisma.batches.count({
        where: {
          status: 'available',
          current_stock: { gt: 0 },
          expiration_date: { gte: todayStart, lte: nearExpLimit },
          products: { is_active: true },
        },
      }),
    ]);

  const lowStockCount = activeProducts.filter((p) => p.current_stock <= p.minimum_stock).length;
  const outOfStockCount = activeProducts.filter((p) => p.current_stock === 0).length;

  res.json({
    sales_today: {
      count: todaySales._count.id,
      total: round2(todaySales._sum.total || 0),
    },
    sales_month: {
      count: monthSales._count.id,
      total: round2(monthSales._sum.total || 0),
    },
    inventory: {
      active_products: activeProducts.length,
      low_stock_products: lowStockCount,
      out_of_stock_products: outOfStockCount,
      pending_alerts: pendingAlerts,
      expired_batches_with_stock: expiredBatches,
      near_expiration_batches: nearExpBatches,
    },
  });
}

// GET /api/reports/sales?start_date=...&end_date=...&user_id=...
export async function salesReport(req, res) {
  const { start_date, end_date, user_id } = req.validQuery;
  if (start_date && end_date && end_date < start_date) {
    throw new HttpError(400, 'end_date debe ser mayor o igual a start_date');
  }

  const where = {
    ...(user_id && { user_id }),
    ...((start_date || end_date) && {
      sale_date: {
        ...(start_date && { gte: start_date }),
        ...(end_date && { lte: end_date }),
      },
    }),
  };

  const sales = await prisma.sales.findMany({
    where,
    include: {
      seller: { select: { id: true, username: true, first_name: true, last_name: true } },
      sale_payments: { include: { payment_methods: { select: { id: true, name: true } } } },
    },
    orderBy: { sale_date: 'desc' },
  });

  const completed = sales.filter((s) => s.status === 'completed');
  const voided = sales.filter((s) => s.status === 'voided');

  const byPaymentMethod = {};
  const byDay = {};
  const byCashier = {};

  for (const s of completed) {
    const dayKey = s.sale_date.toISOString().slice(0, 10);
    if (!byDay[dayKey]) byDay[dayKey] = { date: dayKey, count: 0, total: 0 };
    byDay[dayKey].count += 1;
    byDay[dayKey].total = round2(byDay[dayKey].total + Number(s.total));

    const cashierName = `${s.seller.first_name} ${s.seller.last_name}`;
    if (!byCashier[s.user_id]) {
      byCashier[s.user_id] = { user_id: s.user_id, username: s.seller.username, name: cashierName, count: 0, total: 0 };
    }
    byCashier[s.user_id].count += 1;
    byCashier[s.user_id].total = round2(byCashier[s.user_id].total + Number(s.total));

    for (const p of s.sale_payments) {
      const mName = p.payment_methods.name;
      if (!byPaymentMethod[mName]) byPaymentMethod[mName] = { method: mName, total: 0, transactions: 0 };
      byPaymentMethod[mName].total = round2(byPaymentMethod[mName].total + Number(p.amount));
      byPaymentMethod[mName].transactions += 1;
    }
  }

  res.json({
    summary: {
      completed_count: completed.length,
      voided_count: voided.length,
      subtotal: round2(completed.reduce((acc, s) => acc + Number(s.subtotal), 0)),
      discount: round2(completed.reduce((acc, s) => acc + Number(s.discount), 0)),
      total_tax: round2(completed.reduce((acc, s) => acc + Number(s.total_tax), 0)),
      total: round2(completed.reduce((acc, s) => acc + Number(s.total), 0)),
    },
    by_payment_method: Object.values(byPaymentMethod),
    by_cashier: Object.values(byCashier),
    by_day: Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)),
  });
}

// GET /api/reports/top-products?start_date=...&end_date=...&limit=10
export async function topProducts(req, res) {
  const { start_date, end_date, limit } = req.validQuery;
  if (start_date && end_date && end_date < start_date) {
    throw new HttpError(400, 'end_date debe ser mayor o igual a start_date');
  }

  const items = await prisma.sale_items.findMany({
    where: {
      sales: {
        status: 'completed',
        ...((start_date || end_date) && {
          sale_date: {
            ...(start_date && { gte: start_date }),
            ...(end_date && { lte: end_date }),
          },
        }),
      },
    },
    include: {
      products: { select: { id: true, barcode: true, name: true, presentation: true } },
    },
  });

  const grouped = {};
  for (const item of items) {
    if (!grouped[item.product_id]) {
      grouped[item.product_id] = {
        product_id: item.product_id,
        barcode: item.products.barcode,
        name: item.products.name,
        presentation: item.products.presentation,
        units_sold: 0,
        revenue: 0,
      };
    }
    grouped[item.product_id].units_sold += item.quantity;
    grouped[item.product_id].revenue = round2(grouped[item.product_id].revenue + Number(item.line_total));
  }

  const ranked = Object.values(grouped)
    .sort((a, b) => b.units_sold - a.units_sold || b.revenue - a.revenue)
    .slice(0, limit);

  res.json(ranked);
}

// GET /api/reports/inventory
export async function inventoryReport(req, res) {
  const products = await prisma.products.findMany({
    where: { is_active: true },
    include: {
      categories: { select: { id: true, name: true } },
      brands: { select: { id: true, name: true } },
    },
    orderBy: { name: 'asc' },
  });

  const hideCost = req.user.role === ROLES.CASHIER;
  let totalUnits = 0;
  let totalCostValue = 0;
  let totalRetailValue = 0;
  const lowStock = [];
  const byCategory = {};

  for (const p of products) {
    totalUnits += p.current_stock;
    const costVal = Number(p.purchase_price) * p.current_stock;
    const retailVal = Number(p.sale_price) * p.current_stock;
    totalCostValue = round2(totalCostValue + costVal);
    totalRetailValue = round2(totalRetailValue + retailVal);

    if (p.current_stock <= p.minimum_stock) {
      lowStock.push({
        id: p.id,
        barcode: p.barcode,
        name: p.name,
        current_stock: p.current_stock,
        minimum_stock: p.minimum_stock,
        category: p.categories.name,
      });
    }

    const catName = p.categories.name;
    if (!byCategory[catName]) byCategory[catName] = { category: catName, products: 0, units: 0 };
    byCategory[catName].products += 1;
    byCategory[catName].units += p.current_stock;
  }

  res.json({
    summary: {
      active_products: products.length,
      total_units: totalUnits,
      ...(hideCost ? {} : { total_cost_value: totalCostValue }),
      total_retail_value: totalRetailValue,
      low_stock_count: lowStock.length,
    },
    low_stock_products: lowStock,
    by_category: Object.values(byCategory),
  });
}

// GET /api/reports/expirations?days=30
export async function expirationsReport(req, res) {
  const settings = await prisma.store_settings.findFirst();
  const days = req.validQuery.days ?? settings?.expiry_alert_days ?? 30;

  const todayStart = startOfDayUTC(new Date());
  const limitDate = new Date(todayStart);
  limitDate.setUTCDate(limitDate.getUTCDate() + days);

  const batches = await prisma.batches.findMany({
    where: {
      current_stock: { gt: 0 },
      expiration_date: { not: null, lte: limitDate },
      products: { is_active: true },
    },
    include: {
      products: { select: { id: true, barcode: true, name: true, presentation: true } },
    },
    orderBy: { expiration_date: 'asc' },
  });

  const expired = batches.filter((b) => b.expiration_date < todayStart);
  const nearExpiration = batches.filter((b) => b.expiration_date >= todayStart);

  res.json({
    window_days: days,
    expired,
    near_expiration: nearExpiration,
  });
}

// GET /api/reports/kardex/:productId
export async function productKardex(req, res) {
  const product = await prisma.products.findUnique({
    where: { id: req.params.productId },
    include: {
      categories: { select: { id: true, name: true } },
      brands: { select: { id: true, name: true } },
    },
  });
  if (!product) throw new HttpError(404, 'Producto no encontrado');

  const [entries, exits, sales] = await Promise.all([
    prisma.stock_entry_items.findMany({
      where: { product_id: product.id },
      include: {
        stock_entries: { select: { id: true, document_number: true, received_at: true } },
        batches: { select: { batch_number: true } },
      },
    }),
    prisma.stock_exits.findMany({
      where: { product_id: product.id },
      include: { batches: { select: { batch_number: true } } },
    }),
    prisma.sale_items.findMany({
      where: { product_id: product.id },
      include: {
        sales: { select: { id: true, receipt_number: true, status: true, sale_date: true, voided_at: true, void_reason: true } },
        batches: { select: { batch_number: true } },
      },
    }),
  ]);

  const saleMovements = sales.flatMap((s) => {
    const base = {
      type: 'sale',
      date: s.sales.sale_date,
      quantity: -s.quantity,
      batch_number: s.batches.batch_number,
      reference: s.sales.receipt_number,
      detail: 'Venta',
    };
    if (s.sales.status === 'voided') {
      return [
        base,
        {
          type: 'sale_voided_return',
          date: s.sales.voided_at || s.sales.sale_date,
          quantity: s.quantity,
          batch_number: s.batches.batch_number,
          reference: s.sales.receipt_number,
          detail: `Reverso por anulacion${s.sales.void_reason ? `: ${s.sales.void_reason}` : ''}`,
        },
      ];
    }
    return [base];
  });

  const movements = [
    ...entries.map((e) => ({
      type: 'entry',
      date: e.stock_entries.received_at,
      quantity: e.quantity,
      batch_number: e.batches.batch_number,
      reference: e.stock_entries.document_number || `ENT-${e.entry_id}`,
      detail: 'Entrada de mercancia',
    })),
    ...exits.map((x) => ({
      type: 'exit',
      date: x.exit_date,
      quantity: -x.quantity,
      batch_number: x.batches.batch_number,
      reference: `SAL-INV-${x.id}`,
      detail: `Salida (${x.reason})${x.notes ? `: ${x.notes}` : ''}`,
    })),
    ...saleMovements,
  ].sort((a, b) => new Date(b.date) - new Date(a.date));

  res.json({
    product: {
      id: product.id,
      barcode: product.barcode,
      name: product.name,
      current_stock: product.current_stock,
      minimum_stock: product.minimum_stock,
    },
    movements,
  });
}
