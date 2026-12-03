import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { ROLES } from '../../lib/roles.js';
import { sendMail } from '../../lib/mailer.js';
import { safeUserSelect } from '../users/users.select.js';

// Hash falso para que el tiempo de respuesta sea parecido cuando el usuario no existe
const DUMMY_HASH = bcrypt.hashSync('clave-falsa', 10);

function hashCode(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

async function findUserByIdentifier(rawIdentifier) {
  const value = rawIdentifier.trim();
  return prisma.users.findFirst({
    where: {
      OR: [
        { username: value },
        { email: value.toLowerCase() },
        { national_id: value },
      ],
    },
    include: { roles: true },
  });
}

// GET /api/auth/roles  -> roles disponibles para registro publico (excluye Administrator)
export async function publicRoles(req, res) {
  const roles = await prisma.roles.findMany({
    where: { is_active: true, name: { not: ROLES.ADMIN } },
    select: { id: true, name: true, description: true },
    orderBy: { id: 'asc' },
  });
  res.json(roles);
}

// POST /api/auth/register  -> queda en estado "pending" hasta que un administrador lo apruebe
export async function register(req, res) {
  const { password, ...data } = req.body;

  const role = await prisma.roles.findUnique({ where: { id: data.role_id } });
  if (!role || !role.is_active) throw new HttpError(400, 'Rol invalido');
  if (role.name === ROLES.ADMIN) {
    throw new HttpError(403, 'No puedes registrarte como administrador');
  }

  const user = await prisma.users.create({
    data: { ...data, password_hash: await bcrypt.hash(password, 10) },
    select: safeUserSelect,
  });

  await audit(req, {
    userId: user.id,
    action: 'create',
    module: 'auth',
    affectedTable: 'users',
    recordId: user.id,
    description: 'Registro de usuario (pendiente de aprobacion)',
  });

  res.status(201).json({
    message: 'Registro exitoso. Un administrador debe aprobar tu cuenta antes de iniciar sesion.',
    user,
  });
}

// POST /api/auth/login  (acepta username o email)
export async function login(req, res) {
  const loginValue = (req.body.username || req.body.identifier).trim();
  const { password } = req.body;

  const user = await prisma.users.findFirst({
    where: {
      OR: [{ username: loginValue }, { email: loginValue.toLowerCase() }],
    },
    include: { roles: true },
  });

  // 1) Usuario inexistente -> mismo mensaje generico que clave incorrecta
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    await audit(req, {
      attemptedUsername: loginValue.slice(0, 40),
      action: 'failed_login',
      module: 'auth',
      description: 'Usuario inexistente',
    });
    throw new HttpError(401, 'Credenciales invalidas');
  }

  // 2) Cuenta bloqueada
  if (user.status === 'blocked') {
    await audit(req, {
      userId: user.id,
      attemptedUsername: user.username,
      action: 'failed_login',
      module: 'auth',
      description: 'Intento de acceso con cuenta bloqueada',
    });
    throw new HttpError(423, 'Cuenta bloqueada. Contacta al administrador o recupera tu contrasena.');
  }

  // 3) Verificar clave; si falla, contar intento y bloquear al llegar al maximo
  const passwordOk = await bcrypt.compare(password, user.password_hash);
  if (!passwordOk) {
    const attempts = user.failed_attempts + 1;
    const mustBlock = user.status === 'active' && attempts >= env.maxFailedAttempts;
    await prisma.users.update({
      where: { id: user.id },
      data: { failed_attempts: attempts, ...(mustBlock && { status: 'blocked' }) },
    });
    await audit(req, {
      userId: user.id,
      attemptedUsername: user.username,
      action: 'failed_login',
      module: 'auth',
      description: mustBlock
        ? `Clave incorrecta (${attempts}). Cuenta bloqueada`
        : `Clave incorrecta (${attempts})`,
    });
    throw new HttpError(401, 'Credenciales invalidas');
  }

  // 4) Clave correcta, pero la cuenta debe estar aprobada y activa
  if (user.status === 'pending') {
    throw new HttpError(403, 'Tu cuenta esta pendiente de aprobacion por un administrador');
  }
  if (user.status === 'inactive' || !user.roles.is_active) {
    throw new HttpError(403, 'Tu cuenta esta inactiva. Contacta al administrador.');
  }

  // 5) Exito: reiniciar intentos, registrar acceso y firmar el JWT
  await prisma.users.update({
    where: { id: user.id },
    data: { failed_attempts: 0, last_login: new Date() },
  });
  await audit(req, { userId: user.id, action: 'login', module: 'auth', description: 'Inicio de sesion' });

  const token = jwt.sign({ role: user.roles.name, username: user.username }, env.jwtSecret, {
    subject: String(user.id),
    expiresIn: env.jwtExpiresIn,
  });

  res.json({
    token,
    token_type: 'Bearer',
    expires_in: env.jwtExpiresIn,
    user: {
      id: user.id,
      username: user.username,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      role_id: user.role_id,
      role: user.roles.name,
    },
  });
}

// GET /api/auth/me
export async function me(req, res) {
  const user = await prisma.users.findUnique({
    where: { id: req.user.id },
    select: { ...safeUserSelect, roles: { select: { id: true, name: true } } },
  });
  res.json(user);
}

// PATCH /api/auth/me
export async function updateMe(req, res) {
  const before = await prisma.users.findUnique({ where: { id: req.user.id }, select: safeUserSelect });
  const updated = await prisma.users.update({
    where: { id: req.user.id },
    data: req.body,
    select: { ...safeUserSelect, roles: { select: { id: true, name: true } } },
  });

  await audit(req, {
    action: 'update',
    module: 'auth',
    affectedTable: 'users',
    recordId: req.user.id,
    oldValues: before,
    newValues: req.body,
    description: 'Actualizacion de perfil propio',
  });

  res.json(updated);
}

// POST /api/auth/change-password
export async function changePassword(req, res) {
  const { current_password, new_password } = req.body;
  const user = await prisma.users.findUnique({ where: { id: req.user.id } });
  if (!user) throw new HttpError(404, 'Usuario no encontrado');

  const ok = await bcrypt.compare(current_password, user.password_hash);
  if (!ok) throw new HttpError(400, 'La clave actual es incorrecta');

  await prisma.users.update({
    where: { id: user.id },
    data: { password_hash: await bcrypt.hash(new_password, 10) },
  });

  await audit(req, {
    action: 'change_password',
    module: 'auth',
    affectedTable: 'users',
    recordId: user.id,
    description: 'El usuario cambio su contrasena',
  });

  res.json({ message: 'Contrasena actualizada correctamente' });
}

// POST /api/auth/forgot-password
export async function forgotPassword(req, res) {
  const rawIdentifier = req.body.identifier || req.body.email || req.body.username;
  const user = await findUserByIdentifier(rawIdentifier);

  const genericMessage =
    'Si los datos coinciden con una cuenta habilitada, se genero un codigo de recuperacion.';

  if (!user || !user.email || user.status === 'pending' || user.status === 'inactive') {
    return res.json({ message: genericMessage });
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashCode(code);
  const expiresAt = new Date(Date.now() + env.passwordResetExpiresMinutes * 60 * 1000);

  await prisma.$transaction([
    prisma.password_reset_tokens.updateMany({
      where: { user_id: user.id, used_at: null },
      data: { used_at: new Date() },
    }),
    prisma.password_reset_tokens.create({
      data: {
        user_id: user.id,
        code_hash: codeHash,
        expires_at: expiresAt,
      },
    }),
  ]);

  const mailResult = await sendMail({
    to: user.email,
    subject: 'SIGINAT - Codigo de recuperacion de contrasena',
    text: `Hola ${user.first_name}, tu codigo de recuperacion es: ${code}. Expira en ${env.passwordResetExpiresMinutes} minutos.`,
    html: `<p>Hola <strong>${user.first_name}</strong>,</p><p>Tu codigo de recuperacion de contrasena es: <strong style="font-size:20px;">${code}</strong></p><p>Expira en ${env.passwordResetExpiresMinutes} minutos.</p>`,
  });

  if (mailResult.mode === 'console') {
    console.log(`[SIGINAT][RECOVERY] Usuario=${user.username} | Codigo=${code} | Expira=${expiresAt.toISOString()}`);
  }

  await audit(req, {
    userId: user.id,
    action: 'forgot_password',
    module: 'auth',
    affectedTable: 'password_reset_tokens',
    recordId: user.id,
    description: `Solicitud de recuperacion de contrasena (${mailResult.mode})`,
  });

  return res.json({
    message: genericMessage,
    expires_in_minutes: env.passwordResetExpiresMinutes,
    ...(env.nodeEnv === 'development' && mailResult.mode === 'console' ? { dev_code: code } : {}),
  });
}

// POST /api/auth/verify-reset-code
export async function verifyResetCode(req, res) {
  const rawIdentifier = req.body.identifier || req.body.email || req.body.username;
  const user = await findUserByIdentifier(rawIdentifier);
  if (!user) throw new HttpError(400, 'Codigo invalido o expirado');

  const token = await prisma.password_reset_tokens.findFirst({
    where: {
      user_id: user.id,
      code_hash: hashCode(req.body.code),
      used_at: null,
      expires_at: { gt: new Date() },
    },
    orderBy: { created_at: 'desc' },
  });

  if (!token) throw new HttpError(400, 'Codigo invalido o expirado');
  res.json({ valid: true, message: 'Codigo valido' });
}

// POST /api/auth/reset-password
export async function resetPassword(req, res) {
  const rawIdentifier = req.body.identifier || req.body.email || req.body.username;
  const { code, new_password } = req.body;

  const user = await findUserByIdentifier(rawIdentifier);
  if (!user || user.status === 'pending' || user.status === 'inactive') {
    throw new HttpError(400, 'Codigo invalido o cuenta no habilitada');
  }

  const token = await prisma.password_reset_tokens.findFirst({
    where: {
      user_id: user.id,
      code_hash: hashCode(code),
      used_at: null,
      expires_at: { gt: new Date() },
    },
    orderBy: { created_at: 'desc' },
  });

  if (!token) throw new HttpError(400, 'Codigo invalido o expirado');

  const newHash = await bcrypt.hash(new_password, 10);
  await prisma.$transaction([
    prisma.password_reset_tokens.update({
      where: { id: token.id },
      data: { used_at: new Date() },
    }),
    prisma.users.update({
      where: { id: user.id },
      data: {
        password_hash: newHash,
        failed_attempts: 0,
        ...(user.status === 'blocked' && { status: 'active' }),
      },
    }),
  ]);

  await audit(req, {
    userId: user.id,
    action: 'reset_password',
    module: 'auth',
    affectedTable: 'users',
    recordId: user.id,
    description: 'Contrasena restablecida mediante codigo de recuperacion',
  });

  res.json({ message: 'Contrasena restablecida correctamente. Ya puedes iniciar sesion.' });
}

// POST /api/auth/forgot-username
export async function forgotUsername(req, res) {
  const { email, national_id } = req.body;
  const user = await prisma.users.findFirst({
    where: email ? { email: email.toLowerCase() } : { national_id },
  });

  const genericMessage =
    'Si existe una cuenta asociada a esos datos, hemos enviado tu nombre de usuario al correo registrado.';

  if (!user || !user.email) {
    return res.json({ message: genericMessage });
  }

  const mailResult = await sendMail({
    to: user.email,
    subject: 'SIGINAT - Recuperacion de nombre de usuario',
    text: `Hola ${user.first_name}, tu nombre de usuario en SIGINAT es: ${user.username}`,
    html: `<p>Hola <strong>${user.first_name}</strong>,</p><p>Tu nombre de usuario en SIGINAT es: <strong>${user.username}</strong></p>`,
  });

  if (mailResult.mode === 'console') {
    console.log(`[SIGINAT][USERNAME-RECOVERY] Correo=${user.email} | Username=${user.username}`);
  }

  await audit(req, {
    userId: user.id,
    action: 'forgot_username',
    module: 'auth',
    affectedTable: 'users',
    recordId: user.id,
    description: `Solicitud de recuperacion de usuario (${mailResult.mode})`,
  });

  return res.json({
    message: genericMessage,
    ...(env.nodeEnv === 'development' && mailResult.mode === 'console' ? { dev_username: user.username } : {}),
  });
}

// POST /api/auth/logout  (el JWT es sin estado: el cliente borra su token; aqui solo se audita)
export async function logout(req, res) {
  await audit(req, { action: 'logout', module: 'auth', description: 'Cierre de sesion' });
  res.json({ message: 'Sesion cerrada. Elimina el token en el cliente.' });
}
