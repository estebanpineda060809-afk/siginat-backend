import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { syncProductStockAlert } from '../../lib/inventoryAlerts.js';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const entryInclude = {
  suppliers: { select: { id: true, tax_id: true, company_name: true } },
  users: { select: { id: true, username: true, first_name: true, last_name: true } },
  items: {
    include: {
      products: { select: { id: true, barcode: true, name: true, presentation: true } },
      batches: { select: { id: true, batch_number: true, expiration_date: true } },
    },
  },
};

export async function list(req, res) {
  const { supplier_id, user_id, start_date, end_date, search, page, limit } = req.validQuery;

  const where = {
    ...(supplier_id && { supplier_id }),
    ...(user_id && { user_id }),
    ...((start_date || end_date) && {
      received_at: {
        ...(start_date && { gte: start_date }),
        ...(end_date && { lte: end_date }),
      },
    }),
    ...(search && {
      OR: [
        { document_number: { contains: search, mode: 'insensitive' } },
        { suppliers: { company_name: { contains: search, mode: 'insensitive' } } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.stock_entries.findMany({
      where,
      include: {
        suppliers: { select: { id: true, tax_id: true, company_name: true } },
        users: { select: { id: true, username: true, first_name: true, last_name: true } },
        _count: { select: { items: true } },
      },
      orderBy: { received_at: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.stock_entries.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

export async function getOne(req, res) {
  const entry = await prisma.stock_entries.findUnique({
    where: { id: req.params.id },
    include: entryInclude,
  });
  if (!entry) throw new HttpError(404, 'Entrada de inventario no encontrada');
  res.json(entry);
}

export async function create(req, res) {
  const { supplier_id, document_number, received_at, notes, items } = req.body;
  const receivedDate = received_at || new Date();
  const receivedDayStart = new Date(
    Date.UTC(receivedDate.getUTCFullYear(), receivedDate.getUTCMonth(), receivedDate.getUTCDate()),
  );

  const supplier = await prisma.suppliers.findUnique({ where: { id: supplier_id } });
  if (!supplier || !supplier.is_active) {
    throw new HttpError(400, 'Proveedor invalido o inactivo');
  }

  const createdEntry = await prisma.$transaction(async (tx) => {
    let totalCost = 0;
    const preparedItems = [];

    for (const item of items) {
      const product = await tx.products.findUnique({ where: { id: item.product_id } });
      if (!product || !product.is_active) {
        throw new HttpError(400, `Producto ${item.product_id} no existe o esta inactivo`);
      }
      if (product.tracks_expiration && !item.expiration_date) {
        throw new HttpError(400, `El producto "${product.name}" requiere fecha de vencimiento`);
      }
      if (item.expiration_date && item.expiration_date < receivedDayStart) {
        throw new HttpError(400, `El lote ${item.batch_number} de "${product.name}" ya esta vencido`);
      }
      if (item.manufacture_date && item.expiration_date && item.expiration_date <= item.manufacture_date) {
        throw new HttpError(400, `La fecha de vencimiento debe ser posterior a fabricacion en "${product.name}"`);
      }

      const existingBatch = await tx.batches.findUnique({
        where: {
          product_id_batch_number: {
            product_id: item.product_id,
            batch_number: item.batch_number,
          },
        },
      });

      let batch;
      if (existingBatch) {
        if (existingBatch.status === 'withdrawn') {
          throw new HttpError(
            409,
            `El lote ${item.batch_number} de "${product.name}" fue retirado y no admite nuevas entradas`,
          );
        }
        batch = await tx.batches.update({
          where: { id: existingBatch.id },
          data: {
            initial_quantity: { increment: item.quantity },
            current_stock: { increment: item.quantity },
            unit_cost: item.unit_cost,
            status: 'available',
            ...(item.manufacture_date && { manufacture_date: item.manufacture_date }),
            ...(item.expiration_date && { expiration_date: item.expiration_date }),
          },
        });
      } else {
        batch = await tx.batches.create({
          data: {
            product_id: item.product_id,
            batch_number: item.batch_number,
            manufacture_date: item.manufacture_date || null,
            expiration_date: item.expiration_date || null,
            entry_date: receivedDate,
            initial_quantity: item.quantity,
            current_stock: item.quantity,
            unit_cost: item.unit_cost,
            status: 'available',
          },
        });
      }

      const updatedProduct = await tx.products.update({
        where: { id: item.product_id },
        data: {
          current_stock: { increment: item.quantity },
          purchase_price: item.unit_cost,
        },
      });

      await syncProductStockAlert(tx, updatedProduct);

      const subtotal = round2(item.quantity * item.unit_cost);
      totalCost = round2(totalCost + subtotal);

      preparedItems.push({
        product_id: item.product_id,
        batch_id: batch.id,
        quantity: item.quantity,
        unit_cost: item.unit_cost,
        subtotal,
      });
    }

    return tx.stock_entries.create({
      data: {
        supplier_id,
        user_id: req.user.id,
        document_number: document_number || null,
        received_at: receivedDate,
        total_cost: totalCost,
        notes: notes || null,
        items: { create: preparedItems },
      },
      include: entryInclude,
    });
  });

  await audit(req, {
    action: 'create',
    module: 'stock_entries',
    affectedTable: 'stock_entries',
    recordId: createdEntry.id,
    newValues: { supplier_id, document_number, total_cost: createdEntry.total_cost, items_count: items.length },
    description: `Registro entrada de mercancia #${createdEntry.id}`,
  });

  res.status(201).json(createdEntry);
}
