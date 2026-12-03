import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { ROLES } from '../../lib/roles.js';
import { syncAllInventoryAlerts } from '../../lib/inventoryAlerts.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });

const listQuery = z.object({
  status: z.enum(['pending', 'seen', 'resolved']).optional(),
  alert_type: z.enum(['low_stock', 'near_expiration', 'expired']).optional(),
  product_id: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const statusBody = z.object({
  status: z.enum(['seen', 'resolved']),
});

const router = Router();
router.use(authenticate);

router.get('/', validate({ query: listQuery }), async (req, res) => {
  const { status, alert_type, product_id, page, limit } = req.validQuery;
  const where = {
    ...(status && { status }),
    ...(alert_type && { alert_type }),
    ...(product_id && { product_id }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.inventory_alerts.findMany({
      where,
      include: {
        products: { select: { id: true, barcode: true, name: true, current_stock: true, minimum_stock: true } },
        batches: { select: { id: true, batch_number: true, expiration_date: true, current_stock: true } },
        resolver: { select: { id: true, username: true, first_name: true, last_name: true } },
      },
      orderBy: [{ status: 'asc' }, { generated_at: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.inventory_alerts.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

router.post('/sync', authorize(ROLES.ADMIN, ROLES.WAREHOUSE), async (req, res) => {
  const result = await syncAllInventoryAlerts();
  await audit(req, {
    action: 'sync',
    module: 'inventory_alerts',
    affectedTable: 'inventory_alerts',
    description: `Sincronizo alertas de inventario (creadas: ${result.created})`,
  });
  res.json(result);
});

router.patch(
  '/:id/status',
  authorize(ROLES.ADMIN, ROLES.WAREHOUSE),
  validate({ params: idParam, body: statusBody }),
  async (req, res) => {
    const before = await prisma.inventory_alerts.findUnique({ where: { id: req.params.id } });
    if (!before) throw new HttpError(404, 'Alerta no encontrada');

    const { status } = req.body;
    const updated = await prisma.inventory_alerts.update({
      where: { id: before.id },
      data: {
        status,
        ...(status === 'resolved' && { resolved_by: req.user.id, resolved_at: new Date() }),
      },
    });

    await audit(req, {
      action: 'update',
      module: 'inventory_alerts',
      affectedTable: 'inventory_alerts',
      recordId: before.id,
      oldValues: { status: before.status },
      newValues: { status },
    });

    res.json(updated);
  },
);

export default router;
