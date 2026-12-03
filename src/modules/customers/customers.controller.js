import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';

export async function list(req, res) {
  const { search, document_type, page, limit } = req.validQuery;

  const where = {
    ...(document_type && { document_type }),
    ...(search && {
      OR: [
        { full_name: { contains: search, mode: 'insensitive' } },
        { document_number: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.customers.findMany({
      where,
      orderBy: { full_name: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.customers.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

export async function getByDocument(req, res) {
  const { document_type, document_number } = req.params;
  const customer = await prisma.customers.findUnique({
    where: { document_type_document_number: { document_type, document_number } },
  });
  if (!customer) throw new HttpError(404, 'Cliente no encontrado');
  res.json(customer);
}

export async function getOne(req, res) {
  const customer = await prisma.customers.findUnique({
    where: { id: req.params.id },
    include: {
      sales: {
        orderBy: { sale_date: 'desc' },
        take: 10,
        select: { id: true, receipt_number: true, receipt_type: true, total: true, status: true, sale_date: true },
      },
    },
  });
  if (!customer) throw new HttpError(404, 'Cliente no encontrado');
  res.json(customer);
}

export async function create(req, res) {
  const customer = await prisma.customers.create({ data: req.body });
  await audit(req, {
    action: 'create',
    module: 'customers',
    affectedTable: 'customers',
    recordId: customer.id,
    newValues: req.body,
    description: `Registro cliente ${customer.full_name}`,
  });
  res.status(201).json(customer);
}

export async function update(req, res) {
  const before = await prisma.customers.findUnique({ where: { id: req.params.id } });
  if (!before) throw new HttpError(404, 'Cliente no encontrado');

  const customer = await prisma.customers.update({ where: { id: before.id }, data: req.body });
  await audit(req, {
    action: 'update',
    module: 'customers',
    affectedTable: 'customers',
    recordId: customer.id,
    oldValues: before,
    newValues: req.body,
    description: `Actualizo cliente ${customer.full_name}`,
  });
  res.json(customer);
}
