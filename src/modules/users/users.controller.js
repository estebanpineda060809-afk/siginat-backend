import bcrypt from 'bcryptjs';
import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { safeUserSelect } from './users.select.js';

const withRole = { ...safeUserSelect, roles: { select: { id: true, name: true } } };

// GET /api/users/roles
export async function listRoles(req, res) {
  const roles = await prisma.roles.findMany({ orderBy: { id: 'asc' } });
  res.json(roles);
}

// GET /api/users?status=pending&search=...&page=1&limit=20
export async function list(req, res) {
  const { status, role_id, search, page, limit } = req.validQuery;
  const where = {
    ...(status && { status }),
    ...(role_id && { role_id }),
    ...(search && {
      OR: [
        { username: { contains: search, mode: 'insensitive' } },
        { first_name: { contains: search, mode: 'insensitive' } },
        { last_name: { contains: search, mode: 'insensitive' } },
        { national_id: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.users.findMany({
      where,
      select: withRole,
      orderBy: { created_at: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.users.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

// GET /api/users/:id
export async function getOne(req, res) {
  const user = await prisma.users.findUnique({ where: { id: req.params.id }, select: withRole });
  if (!user) throw new HttpError(404, 'Usuario no encontrado');
  res.json(user);
}

// PUT /api/users/:id
export async function updateUser(req, res) {
  const before = await prisma.users.findUnique({ where: { id: req.params.id }, select: safeUserSelect });
  if (!before) throw new HttpError(404, 'Usuario no encontrado');

  const updated = await prisma.users.update({
    where: { id: before.id },
    data: req.body,
    select: withRole,
  });

  await audit(req, {
    action: 'update',
    module: 'users',
    affectedTable: 'users',
    recordId: before.id,
    oldValues: before,
    newValues: req.body,
    description: `Actualizo datos del usuario ${before.username}`,
  });

  res.json(updated);
}

// PATCH /api/users/:id/approve  (pending -> active)
export async function approve(req, res) {
  const user = await prisma.users.findUnique({ where: { id: req.params.id } });
  if (!user) throw new HttpError(404, 'Usuario no encontrado');
  if (user.status !== 'pending') throw new HttpError(409, 'El usuario no esta pendiente de aprobacion');

  const updated = await prisma.users.update({
    where: { id: user.id },
    data: { status: 'active', approved_by: req.user.id, approval_date: new Date(), failed_attempts: 0 },
    select: withRole,
  });
  await audit(req, {
    action: 'approve',
    module: 'users',
    affectedTable: 'users',
    recordId: user.id,
    description: `Aprobo al usuario ${user.username}`,
  });
  res.json(updated);
}

// PATCH /api/users/:id/status  (activar, desactivar, bloquear/desbloquear)
export async function changeStatus(req, res) {
  const { status } = req.body;
  if (req.params.id === req.user.id) {
    throw new HttpError(400, 'No puedes cambiar tu propio estado');
  }
  const user = await prisma.users.findUnique({ where: { id: req.params.id } });
  if (!user) throw new HttpError(404, 'Usuario no encontrado');
  if (user.status === 'pending') {
    throw new HttpError(409, 'Primero debes aprobar al usuario (PATCH /users/:id/approve)');
  }

  const updated = await prisma.users.update({
    where: { id: user.id },
    data: { status, ...(status === 'active' && { failed_attempts: 0 }) },
    select: withRole,
  });
  await audit(req, {
    action: 'update',
    module: 'users',
    affectedTable: 'users',
    recordId: user.id,
    oldValues: { status: user.status },
    newValues: { status },
    description: `Cambio de estado de ${user.username}`,
  });
  res.json(updated);
}

// PATCH /api/users/:id/role
export async function changeRole(req, res) {
  if (req.params.id === req.user.id) {
    throw new HttpError(400, 'No puedes cambiar tu propio rol');
  }
  const { role_id } = req.body;
  const role = await prisma.roles.findUnique({ where: { id: role_id } });
  if (!role || !role.is_active) throw new HttpError(400, 'Rol invalido');

  const user = await prisma.users.findUnique({ where: { id: req.params.id } });
  if (!user) throw new HttpError(404, 'Usuario no encontrado');

  const updated = await prisma.users.update({ where: { id: user.id }, data: { role_id }, select: withRole });
  await audit(req, {
    action: 'update',
    module: 'users',
    affectedTable: 'users',
    recordId: user.id,
    oldValues: { role_id: user.role_id },
    newValues: { role_id },
    description: `Cambio de rol de ${user.username} a ${role.name}`,
  });
  res.json(updated);
}

// PATCH /api/users/:id/reset-password (Administrador restablece clave y desbloquea cuenta)
export async function adminResetPassword(req, res) {
  const { new_password, unlock } = req.body;
  const user = await prisma.users.findUnique({ where: { id: req.params.id } });
  if (!user) throw new HttpError(404, 'Usuario no encontrado');

  const password_hash = await bcrypt.hash(new_password, 10);
  const updated = await prisma.users.update({
    where: { id: user.id },
    data: {
      password_hash,
      failed_attempts: 0,
      ...(unlock && user.status === 'blocked' ? { status: 'active' } : {}),
    },
    select: withRole,
  });

  await audit(req, {
    action: 'admin_reset_password',
    module: 'users',
    affectedTable: 'users',
    recordId: user.id,
    description: `Administrador restablecio la clave de ${user.username}`,
  });

  res.json({ message: 'Contrasena restablecida correctamente', user: updated });
}
