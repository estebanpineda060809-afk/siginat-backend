import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { ROLES } from '../../lib/roles.js';

const include = {
  categories: { select: { id: true, name: true } },
  brands: { select: { id: true, name: true } },
};

// Cada rol ve campos distintos: el cajero NO ve el precio de compra (costo)
function present(product, role) {
  if (role === ROLES.CASHIER) {
    const { purchase_price, ...visible } = product;
    return visible;
  }
  return product;
}

// GET /api/products?search=te&category_id=1&brand_id=1&low_stock=true&page=1&limit=20
export async function list(req, res) {
  const { search, category_id, brand_id, applies_vat, low_stock, include_inactive, page, limit } = req.validQuery;
  const onlyActive = !(include_inactive && [ROLES.ADMIN, ROLES.WAREHOUSE].includes(req.user.role));

  const where = {
    ...(onlyActive && { is_active: true }),
    ...(category_id && { category_id }),
    ...(brand_id && { brand_id }),
    ...(applies_vat !== undefined && { applies_vat }),
    ...(low_stock && prisma.products.fields?.minimum_stock && {
      current_stock: { lte: prisma.products.fields.minimum_stock },
    }),
    ...(search && {
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
        { presentation: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  if (low_stock && !prisma.products.fields?.minimum_stock) {
    const allMatching = await prisma.products.findMany({ where, include, orderBy: { name: 'asc' } });
    const filtered = allMatching.filter((p) => p.current_stock <= p.minimum_stock);
    const total = filtered.length;
    const items = filtered.slice((page - 1) * limit, page * limit);
    return res.json({
      data: items.map((p) => present(p, req.user.role)),
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  }

  const [items, total] = await prisma.$transaction([
    prisma.products.findMany({
      where,
      include,
      orderBy: { name: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.products.count({ where }),
  ]);

  res.json({
    data: items.map((p) => present(p, req.user.role)),
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

// GET /api/products/barcode/:barcode
export async function getByBarcode(req, res) {
  const product = await prisma.products.findUnique({
    where: { barcode: req.params.barcode },
    include: {
      ...include,
      batches: {
        where: { status: 'available', current_stock: { gt: 0 } },
        orderBy: [{ expiration_date: 'asc' }, { entry_date: 'asc' }],
      },
    },
  });
  if (!product || !product.is_active) throw new HttpError(404, 'Producto no encontrado');
  res.json(present(product, req.user.role));
}

// GET /api/products/:id   (todos los roles)
export async function getOne(req, res) {
  const product = await prisma.products.findUnique({
    where: { id: req.params.id },
    include: {
      ...include,
      batches: {
        where: { current_stock: { gt: 0 } },
        orderBy: [{ expiration_date: 'asc' }, { entry_date: 'asc' }],
      },
    },
  });
  if (!product || (!product.is_active && ![ROLES.ADMIN, ROLES.WAREHOUSE].includes(req.user.role))) {
    throw new HttpError(404, 'Producto no encontrado');
  }
  res.json(present(product, req.user.role));
}

async function ensureActiveCatalogs({ category_id, brand_id }) {
  if (category_id !== undefined) {
    const category = await prisma.categories.findUnique({ where: { id: category_id } });
    if (!category || !category.is_active) {
      throw new HttpError(400, 'Categoria invalida o inactiva');
    }
  }
  if (brand_id !== undefined) {
    const brand = await prisma.brands.findUnique({ where: { id: brand_id } });
    if (!brand || !brand.is_active) {
      throw new HttpError(400, 'Marca invalida o inactiva');
    }
  }
}

// POST /api/products   (Administrador, Almacenista)
export async function create(req, res) {
  await ensureActiveCatalogs(req.body);
  const product = await prisma.products.create({ data: req.body, include });
  await audit(req, {
    action: 'create',
    module: 'products',
    affectedTable: 'products',
    recordId: product.id,
    newValues: req.body,
    description: `Creo el producto ${product.name}`,
  });
  res.status(201).json(product);
}

// PUT /api/products/:id   (Administrador, Almacenista)
export async function update(req, res) {
  const before = await prisma.products.findUnique({ where: { id: req.params.id } });
  if (!before || !before.is_active) throw new HttpError(404, 'Producto no encontrado');

  await ensureActiveCatalogs(req.body);
  const product = await prisma.products.update({ where: { id: before.id }, data: req.body, include });
  await audit(req, {
    action: 'update',
    module: 'products',
    affectedTable: 'products',
    recordId: product.id,
    oldValues: before,
    newValues: req.body,
    description: `Actualizo el producto ${product.name}`,
  });
  res.json(product);
}

// DELETE /api/products/:id   (solo Administrador). Baja logica: no se borra el registro
export async function remove(req, res) {
  const before = await prisma.products.findUnique({ where: { id: req.params.id } });
  if (!before || !before.is_active) throw new HttpError(404, 'Producto no encontrado');

  await prisma.products.update({ where: { id: before.id }, data: { is_active: false } });
  await audit(req, {
    action: 'delete',
    module: 'products',
    affectedTable: 'products',
    recordId: before.id,
    description: `Dio de baja el producto ${before.name}`,
  });
  res.status(204).send();
}

// PATCH /api/products/:id/restore  (solo Administrador) -> recuperar producto dado de baja
export async function restore(req, res) {
  const before = await prisma.products.findUnique({ where: { id: req.params.id } });
  if (!before) throw new HttpError(404, 'Producto no encontrado');
  if (before.is_active) throw new HttpError(409, 'El producto ya esta activo');

  const product = await prisma.products.update({
    where: { id: before.id },
    data: { is_active: true },
    include,
  });
  await audit(req, {
    action: 'restore',
    module: 'products',
    affectedTable: 'products',
    recordId: product.id,
    description: `Restauro el producto ${product.name}`,
  });
  res.json(product);
}
