import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/httpError.js';

/**
 * AUTENTICACION: ¿quien eres?
 * Lee "Authorization: Bearer <token>", verifica la firma del JWT y consulta la BD
 * para confirmar que el usuario sigue activo (asi un usuario bloqueado pierde acceso
 * de inmediato) y toma el rol ACTUAL desde la BD (si cambia de rol, aplica al instante).
 */
export async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new HttpError(401, 'Token requerido. Usa el header Authorization: Bearer <token>');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new HttpError(401, 'Token invalido o expirado');
  }

  const userId = Number(payload?.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new HttpError(401, 'Token invalido o expirado');
  }

  const user = await prisma.users.findUnique({
    where: { id: userId },
    include: { roles: true },
  });
  if (!user || user.status !== 'active' || !user.roles.is_active) {
    throw new HttpError(401, 'Sesion no valida');
  }

  req.user = { id: user.id, username: user.username, role: user.roles.name };
  next();
}

/**
 * AUTORIZACION: ¿que puedes hacer?
 * Uso:  router.post('/', authorize(ROLES.ADMIN, ROLES.WAREHOUSE), handler)
 * Debe ir DESPUES de authenticate.
 */
export const authorize =
  (...allowedRoles) =>
  (req, res, next) => {
    if (!req.user) throw new HttpError(401, 'No autenticado');
    if (!allowedRoles.includes(req.user.role)) {
      throw new HttpError(403, 'No tienes permisos para realizar esta accion');
    }
    next();
  };
