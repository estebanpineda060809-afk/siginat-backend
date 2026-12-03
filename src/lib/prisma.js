import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

// Singleton para evitar agotar conexiones en Neon durante recargas en desarrollo (node --watch)
export const prisma =
  globalForPrisma.__siginatPrisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__siginatPrisma = prisma;
}
