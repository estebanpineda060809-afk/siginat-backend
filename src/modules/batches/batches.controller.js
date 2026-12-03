import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { ROLES } from '../../lib/roles.js';

const includeProduct = {
  products: { select: { id: true, barcode: true, name: true, presentation: true } },
};

function sanitizeBatch(batch, role) {
  if (role === ROLES.CASHIER) {
    const { unit_cost, ...rest } = batch;
    return rest;
  }
  return batch;
}

export async function list(req, res) {
  const { product_id, status, expiring_in_days, expired, with_stock, search, page, limit } = req.validQuery;

  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  let expirationFilter;
  if (expired) {
    expirationFilter = { lt: todayStart };
  } else if (expiring_in_days) {
    const limitDate = new Date(todayStart);
    limitDate.setUTCDate(limitDate.getUTCDate() + expiring_in_days);
    expirationFilter = { gte: todayStart, lte: limitDate };
  }

  const where = {
    ...(product_id && { product_id }),
    ...(status && { status }),
    ...(with_stock && { current_stock: { gt: 0 } }),
    ...(expirationFilter && { expiration_date: expirationFilter }),
    ...(search && {
      OR: [
        { batch_number: { contains: search, mode: 'insensitive' } },
        { products: { name: { contains: search, mode: 'insensitive' } } },
        { products: { barcode: { contains: search, mode: 'insensitive' } } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.batches.findMany({
      where,
      include: includeProduct,
      orderBy: [{ expiration_date: 'asc' }, { entry_date: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.batches.count({ where }),
  ]);

  res.json({
    data: items.map((b) => sanitizeBatch(b, req.user.role)),
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

export async function getOne(req, res) {
  const batch = await prisma.batches.findUnique({
    where: { id: req.params.id },
    include: includeProduct,
  });
  if (!batch) throw new HttpError(404, 'Lote no encontrado');
  res.json(sanitizeBatch(batch, req.user.role));
}

export async function update(req, res) {
  const before = await prisma.batches.findUnique({ where: { id: req.params.id } });
  if (!before) throw new HttpError(404, 'Lote no encontrado');

  if (req.body.status === 'available' && before.current_stock <= 0) {
    throw new HttpError(409, 'Un lote sin stock no puede pasar a estado available');
  }

  const batch = await prisma.batches.update({
    where: { id: before.id },
    data: req.body,
    include: includeProduct,
  });

  await audit(req, {
    action: 'update',
    module: 'batches',
    affectedTable: 'batches',
    recordId: batch.id,
    oldValues: before,
    newValues: req.body,
    description: `Actualizo lote ${batch.batch_number}`,
  });

  res.json(batch);
}
