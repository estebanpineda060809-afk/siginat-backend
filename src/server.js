import { env } from './config/env.js';
import app from './app.js';
import { prisma } from './lib/prisma.js';

const server = app.listen(env.port, () => {
  console.log(`SIGINAT API escuchando en http://localhost:${env.port} (${env.nodeEnv})`);
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nRecibida senal ${signal}. Cerrando servidor y conexion a Neon...`);

  server.close(async () => {
    try {
      await prisma.$disconnect();
      console.log('Conexion a la base de datos cerrada correctamente.');
      process.exit(0);
    } catch (err) {
      console.error('Error al desconectar Prisma:', err);
      process.exit(1);
    }
  });

  // Salida forzada si alguna conexion queda colgada tras 10s
  setTimeout(() => {
    console.error('Cierre forzado tras tiempo limite.');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
