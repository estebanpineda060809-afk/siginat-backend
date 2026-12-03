# SIGINAT backend - guia para agentes

- Stack: Node 20+, Express 5, Prisma (PostgreSQL / Neon), Zod, JWT (jsonwebtoken), bcryptjs, Nodemailer. ESM (`import`, no `require`).
- Cada modulo vive en `src/modules/<nombre>/` con: `*.routes.js`, `*.controller.js`, `*.schemas.js` (Zod).
- Las rutas siempre usan `authenticate` y `authorize(...roles)` de `src/middlewares/auth.js`, y `validate({...})` para validar body/params/query.
- Los roles estan en `src/lib/roles.js`. Nunca escribir nombres de rol "a mano".
- Errores: `throw new HttpError(status, 'mensaje')`. No hace falta try/catch (Express 5 captura errores async).
- Nunca devolver `password_hash`; usar `safeUserSelect`.
- Las acciones que modifican datos se registran con `audit(req, {...})`.
- El esquema de BD esta en `prisma/schema.prisma` (PostgreSQL para Neon); tras cambiarlo: `npx prisma db push`.
- `products.current_stock` solo cambia por entradas/salidas/ventas, nunca por el CRUD de productos.
