import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { HttpError } from '../lib/httpError.js';

const TRANSIENT_DB_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

export function notFound(req, res) {
  res.status(404).json({ error: `Ruta no encontrada: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Datos invalidos',
      details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Ya existe un registro con ese valor', campo: err.meta?.target });
    }
    if (err.code === 'P2025') return res.status(404).json({ error: 'Registro no encontrado' });
    if (err.code === 'P2003') {
      return res.status(400).json({ error: 'Referencia invalida: el registro relacionado no existe' });
    }
    if (err.code === 'P2023') {
      return res.status(400).json({ error: 'Formato de identificador invalido' });
    }
    if (TRANSIENT_DB_CODES.has(err.code)) {
      return res.status(503).json({ error: 'Base de datos temporalmente no disponible. Intenta de nuevo.' });
    }
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    return res.status(503).json({ error: 'No se pudo conectar con la base de datos. Intenta de nuevo.' });
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON mal formado en el body' });
  }

  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'El cuerpo de la peticion excede el tamano permitido' });
  }

  if (err.message === 'Origen no permitido por CORS') {
    return res.status(403).json({ error: err.message });
  }

  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
}
