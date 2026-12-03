import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { syncProductStockAlert } from '../../lib/inventoryAlerts.js';

const includeRelations = {
  users: { select: { id: true, username: true, first_name: true, last_name: true } },
  products: { select: { id: true, barcode: true, name: true, presentation: true } },
  batches: { select: { id: true, batch_number: true, expiration_date: true, status: true } },
};

export async function list(req, res) {
  const { product_id, batch_id, reason, user_id, start_date, end_date, page, limit } = req.validQuery;

  const where = {
    ...(product_id && { product_id }),
    ...(batch_id && { batch_id }),
    ...(reason && { reason }),
    ...(user_id && { user_id }),
    ...((start_date || end_date) && {
      exit_date: {
        ...(start_date && { gte: start_date }),
        ...(end_date && { lte: end_date }),
      },
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.stock_exits.findMany({
      where,
      include: includeRelations,
      orderBy: { exit_date: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.stock_exits.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

export async function getOne(req, res) {
  const exit = await prisma.stock_exits.findUnique({
    where: { id: req.params.id },
    include: includeRelations,
  });
  if (!exit) throw new HttpError(404, 'Salida de inventario no encontrada');
  res.json(exit);
}

export async function create(req, res) {
  const { product_id, batch_id, reason, quantity, exit_date, notes } = req.body;

  const createdExit = await prisma.$transaction(async (tx) => {
    const batch = await tx.batches.findUnique({ where: { id: batch_id } });
    if (!batch || batch.product_id !== product_id) {
      throw new HttpError(400, 'El lote no existe o no pertenece al producto indicado');
    }
    if (batch.current_stock < quantity) {
      throw new HttpError(
        409,
        `Stock insuficiente en el lote ${batch.batch_number} (disponible: ${batch.current_stock})`,
      );
    }

    const newBatchStock = batch.current_stock - quantity;
    let nextBatchStatus = batch.status;
    if (newBatchStock === 0) {
      nextBatchStatus = reason === 'expiration' ? 'expired' : 'depleted';
    } else if (reason === 'expiration') {
      nextBatchStatus = 'expired';
    }

    await tx.batches.update({
      where: { id: batch.id },
      data: {
        current_stock: newBatchStock,
        status: nextBatchStatus,
      },
    });

    const product = await tx.products.findUnique({ where: { id: product_id } });
    if (!product) throw new HttpError(404, 'Producto no encontrado');
    if (product.current_stock < quantity) {
      throw new HttpError(409, 'Inconsistencia de stock en el producto');
    }

    const updatedProduct = await tx.products.update({
      where: { id: product_id },
      data: { current_stock: { decrement: quantity } },
    });

    await syncProductStockAlert(tx, updatedProduct);

    return tx.stock_exits.create({
      data: {
        user_id: req.user.id,
        product_id,
        batch_id,
        reason,
        quantity,
        unit_cost: batch.unit_cost,
        exit_date: exit_date || new Date(),
        notes: notes || null,
      },
      include: includeRelations,
    });
  });

  await audit(req, {
    action: 'create',
    module: 'stock_exits',
    affectedTable: 'stock_exits',
    recordId: createdExit.id,
    newValues: { product_id, batch_id, reason, quantity },
    description: `Registro salida de inventario (${reason}) x${quantity}`,
  });

  res.status(201).json(createdExit);
}
