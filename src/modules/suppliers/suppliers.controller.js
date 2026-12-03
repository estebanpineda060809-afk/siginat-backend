import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { ROLES } from '../../lib/roles.js';

export async function list(req, res) {
  const { search, document_type, include_inactive, page, limit } = req.validQuery;
  const onlyActive = !(include_inactive && [ROLES.ADMIN, ROLES.WAREHOUSE].includes(req.user.role));

  const where = {
    ...(onlyActive && { is_active: true }),
    ...(document_type && { document_type }),
    ...(search && {
      OR: [
        { company_name: { contains: search, mode: 'insensitive' } },
        { tax_id: { contains: search, mode: 'insensitive' } },
        { contact_name: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.suppliers.findMany({
      where,
      orderBy: { company_name: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.suppliers.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

export async function getOne(req, res) {
  const supplier = await prisma.suppliers.findUnique({ where: { id: req.params.id } });
  if (!supplier || (!supplier.is_active && req.user.role !== ROLES.ADMIN)) {
    throw new HttpError(404, 'Proveedor no encontrado');
  }
  res.json(supplier);
}

export async function create(req, res) {
  const supplier = await prisma.suppliers.create({ data: req.body });
  await audit(req, {
    action: 'create',
    module: 'suppliers',
    affectedTable: 'suppliers',
    recordId: supplier.id,
    newValues: req.body,
    description: `Creo el proveedor ${supplier.company_name}`,
  });
  res.status(201).json(supplier);
}

export async function update(req, res) {
  const before = await prisma.suppliers.findUnique({ where: { id: req.params.id } });
  if (!before) throw new HttpError(404, 'Proveedor no encontrado');

  const supplier = await prisma.suppliers.update({ where: { id: before.id }, data: req.body });
  await audit(req, {
    action: 'update',
    module: 'suppliers',
    affectedTable: 'suppliers',
    recordId: supplier.id,
    oldValues: before,
    newValues: req.body,
    description: `Actualizo el proveedor ${supplier.company_name}`,
  });
  res.json(supplier);
}

export async function remove(req, res) {
  const before = await prisma.suppliers.findUnique({ where: { id: req.params.id } });
  if (!before || !before.is_active) throw new HttpError(404, 'Proveedor no encontrado');

  await prisma.suppliers.update({ where: { id: before.id }, data: { is_active: false } });
  await audit(req, {
    action: 'delete',
    module: 'suppliers',
    affectedTable: 'suppliers',
    recordId: before.id,
    description: `Desactivo el proveedor ${before.company_name}`,
  });
  res.status(204).send();
}

export async function restore(req, res) {
  const before = await prisma.suppliers.findUnique({ where: { id: req.params.id } });
  if (!before) throw new HttpError(404, 'Proveedor no encontrado');
  if (before.is_active) throw new HttpError(409, 'El proveedor ya esta activo');

  const supplier = await prisma.suppliers.update({ where: { id: before.id }, data: { is_active: true } });
  await audit(req, {
    action: 'restore',
    module: 'suppliers',
    affectedTable: 'suppliers',
    recordId: supplier.id,
    description: `Restauro el proveedor ${supplier.company_name}`,
  });
  res.json(supplier);
}
