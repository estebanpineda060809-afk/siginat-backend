import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { ROLES } from '../../lib/roles.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const listQuery = z.object({
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

const createSchema = z.object({
  name: z.string().trim().min(2).max(40),
  requires_reference: z.boolean().optional().default(false),
});

const updateSchema = createSchema
  .partial()
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

const router = Router();
router.use(authenticate);

router.get('/', validate({ query: listQuery }), async (req, res) => {
  const onlyActive = !(req.validQuery.include_inactive && req.user.role === ROLES.ADMIN);
  const rows = await prisma.payment_methods.findMany({
    where: onlyActive ? { is_active: true } : undefined,
    orderBy: { name: 'asc' },
  });
  res.json(rows);
});

router.get('/:id', validate({ params: idParam }), async (req, res) => {
  const row = await prisma.payment_methods.findUnique({ where: { id: req.params.id } });
  if (!row || (!row.is_active && req.user.role !== ROLES.ADMIN)) {
    throw new HttpError(404, 'Metodo de pago no encontrado');
  }
  res.json(row);
});

router.post('/', authorize(ROLES.ADMIN), validate({ body: createSchema }), async (req, res) => {
  const row = await prisma.payment_methods.create({ data: req.body });
  await audit(req, {
    action: 'create',
    module: 'payment_methods',
    affectedTable: 'payment_methods',
    recordId: row.id,
    newValues: req.body,
  });
  res.status(201).json(row);
});

router.put('/:id', authorize(ROLES.ADMIN), validate({ params: idParam, body: updateSchema }), async (req, res) => {
  const before = await prisma.payment_methods.findUnique({ where: { id: req.params.id } });
  if (!before) throw new HttpError(404, 'Metodo de pago no encontrado');

  const row = await prisma.payment_methods.update({ where: { id: before.id }, data: req.body });
  await audit(req, {
    action: 'update',
    module: 'payment_methods',
    affectedTable: 'payment_methods',
    recordId: row.id,
    oldValues: before,
    newValues: req.body,
  });
  res.json(row);
});

router.delete('/:id', authorize(ROLES.ADMIN), validate({ params: idParam }), async (req, res) => {
  const before = await prisma.payment_methods.findUnique({ where: { id: req.params.id } });
  if (!before || !before.is_active) throw new HttpError(404, 'Metodo de pago no encontrado');

  await prisma.payment_methods.update({ where: { id: before.id }, data: { is_active: false } });
  await audit(req, {
    action: 'delete',
    module: 'payment_methods',
    affectedTable: 'payment_methods',
    recordId: before.id,
    description: `Desactivo metodo de pago ${before.name}`,
  });
  res.status(204).send();
});

router.patch('/:id/restore', authorize(ROLES.ADMIN), validate({ params: idParam }), async (req, res) => {
  const before = await prisma.payment_methods.findUnique({ where: { id: req.params.id } });
  if (!before) throw new HttpError(404, 'Metodo de pago no encontrado');
  if (before.is_active) throw new HttpError(409, 'El metodo de pago ya esta activo');

  const row = await prisma.payment_methods.update({ where: { id: before.id }, data: { is_active: true } });
  await audit(req, {
    action: 'restore',
    module: 'payment_methods',
    affectedTable: 'payment_methods',
    recordId: row.id,
    description: `Restauro metodo de pago ${row.name}`,
  });
  res.json(row);
});

export default router;
