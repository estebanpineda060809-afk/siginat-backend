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
  search: z.string().trim().optional(),
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

// Fabrica de CRUD para catalogos simples (categorias y marcas) con baja logica y restauracion
function catalogRouter(model, label, createSchema) {
  const router = Router();
  const updateSchema = createSchema
    .partial()
    .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

  router.use(authenticate);

  router.get('/', validate({ query: listQuery }), async (req, res) => {
    const { search, include_inactive } = req.validQuery;
    const onlyActive = !(include_inactive && req.user.role === ROLES.ADMIN);

    const where = {
      ...(onlyActive && { is_active: true }),
      ...(search && { name: { contains: search, mode: 'insensitive' } }),
    };

    res.json(await prisma[model].findMany({ where, orderBy: { name: 'asc' } }));
  });

  router.get('/:id', validate({ params: idParam }), async (req, res) => {
    const row = await prisma[model].findUnique({ where: { id: req.params.id } });
    if (!row || (!row.is_active && req.user.role !== ROLES.ADMIN)) {
      throw new HttpError(404, `${label} no encontrado`);
    }
    res.json(row);
  });

  router.post('/', authorize(ROLES.ADMIN), validate({ body: createSchema }), async (req, res) => {
    const row = await prisma[model].create({ data: req.body });
    await audit(req, {
      action: 'create',
      module: model,
      affectedTable: model,
      recordId: row.id,
      newValues: req.body,
    });
    res.status(201).json(row);
  });

  router.put('/:id', authorize(ROLES.ADMIN), validate({ params: idParam, body: updateSchema }), async (req, res) => {
    const before = await prisma[model].findUnique({ where: { id: req.params.id } });
    if (!before) throw new HttpError(404, `${label} no encontrado`);

    const row = await prisma[model].update({ where: { id: before.id }, data: req.body });
    await audit(req, {
      action: 'update',
      module: model,
      affectedTable: model,
      recordId: row.id,
      oldValues: before,
      newValues: req.body,
    });
    res.json(row);
  });

  router.delete('/:id', authorize(ROLES.ADMIN), validate({ params: idParam }), async (req, res) => {
    const before = await prisma[model].findUnique({ where: { id: req.params.id } });
    if (!before || !before.is_active) throw new HttpError(404, `${label} no encontrado`);

    await prisma[model].update({ where: { id: before.id }, data: { is_active: false } });
    await audit(req, {
      action: 'delete',
      module: model,
      affectedTable: model,
      recordId: before.id,
      description: `Desactivo ${label}: ${before.name}`,
    });
    res.status(204).send();
  });

  router.patch('/:id/restore', authorize(ROLES.ADMIN), validate({ params: idParam }), async (req, res) => {
    const before = await prisma[model].findUnique({ where: { id: req.params.id } });
    if (!before) throw new HttpError(404, `${label} no encontrado`);
    if (before.is_active) throw new HttpError(409, `${label} ya esta activo`);

    const row = await prisma[model].update({ where: { id: before.id }, data: { is_active: true } });
    await audit(req, {
      action: 'restore',
      module: model,
      affectedTable: model,
      recordId: row.id,
      description: `Restauro ${label}: ${row.name}`,
    });
    res.json(row);
  });

  return router;
}

const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(150).optional(),
});

const brandSchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(['brand', 'laboratory']).optional(),
  origin_country: z.string().trim().max(60).optional(),
  description: z.string().trim().max(150).optional(),
});

export const categoriesRouter = catalogRouter('categories', 'Categoria', categorySchema);
export const brandsRouter = catalogRouter('brands', 'Marca', brandSchema);
