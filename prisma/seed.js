// Datos iniciales: roles, administrador, catalogos basicos y configuracion de la tienda.
// Ejecutar con:  npm run seed
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { ROLES } from '../src/lib/roles.js';

const prisma = new PrismaClient();

async function main() {
  // Roles
  const roleData = [
    { name: ROLES.ADMIN, description: 'Control total del sistema' },
    { name: ROLES.CASHIER, description: 'Ventas y facturacion' },
    { name: ROLES.WAREHOUSE, description: 'Inventario, lotes y proveedores' },
  ];
  const roles = {};
  for (const r of roleData) {
    roles[r.name] = await prisma.roles.upsert({
      where: { name: r.name },
      update: {},
      create: r,
    });
  }

  // Administrador inicial (ya aprobado y activo)
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'Admin123*';
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@siginat.local';
  await prisma.users.upsert({
    where: { username },
    update: {},
    create: {
      role_id: roles[ROLES.ADMIN].id,
      national_id: '00000000',
      first_name: 'Administrador',
      last_name: 'SIGINAT',
      username,
      email: adminEmail,
      password_hash: await bcrypt.hash(password, 10),
      status: 'active',
      approval_date: new Date(),
    },
  });

  // Catalogos basicos
  for (const name of ['Suplementos', 'Tes e infusiones', 'Cosmetica natural', 'Alimentos organicos']) {
    await prisma.categories.upsert({ where: { name }, update: {}, create: { name } });
  }
  await prisma.brands.upsert({
    where: { name: 'Marca generica' },
    update: {},
    create: { name: 'Marca generica' },
  });

  // Metodos de pago
  const methods = [
    { name: 'Efectivo', requires_reference: false },
    { name: 'Pago movil', requires_reference: true },
    { name: 'Transferencia', requires_reference: true },
    { name: 'Punto de venta', requires_reference: true },
  ];
  for (const m of methods) {
    await prisma.payment_methods.upsert({ where: { name: m.name }, update: {}, create: m });
  }

  // Configuracion de la tienda (un unico registro)
  if ((await prisma.store_settings.count()) === 0) {
    await prisma.store_settings.create({ data: { store_name: 'Tienda Natural' } });
  }

  console.log(`Seed listo. Usuario admin: "${username}" / clave: "${password}"`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
