# SIGINAT - Backend

API REST completa con **Node.js + Express 5 + Prisma (PostgreSQL / Neon) + JWT + Zod**.

## 1. Conexion a Neon y puesta en marcha

1. Crea un proyecto gratuito en [Neon](https://console.neon.tech) y copia la cadena de conexion PostgreSQL (incluyendo `?sslmode=require`).
2. Configura las variables de entorno:

```bash
npm install
copy .env.example .env      # En Linux/Mac: cp .env.example .env
```

Edita `.env` y coloca tu `DATABASE_URL` de Neon y un `JWT_SECRET` seguro (en produccion usa al menos 32 caracteres aleatorios).

3. Crea las tablas en Neon y carga los datos iniciales:

```bash
npm run db:setup            # Ejecuta prisma db push + seed inicial
npm run dev                 # http://localhost:3000
```

4. Verifica la conexion a Neon visitando `GET http://localhost:3000/health` (debe responder `database: "connected"` y `latency_ms`).
5. Para ver los datos en Neon:
   - En la web de Neon (`console.neon.tech`): entra a tu proyecto -> **Tables** (veras las 19 tablas y los datos del seed) o usa **SQL Editor** (`SELECT * FROM roles; SELECT username, status FROM users;`).
   - En local: ejecuta `npm run db:studio` para abrir Prisma Studio conectado a Neon.

Usuario inicial: `admin` / `Admin123*` (correo `admin@siginat.local`, cambialo en `.env` antes del seed).

## 2. Estructura

```
src/
  server.js                    arranca el servidor
  app.js                       middlewares globales, /health (prueba BD), /api
  config/env.js                variables de entorno (BD, JWT, SMTP)
  lib/                         prisma, roles, HttpError, audit, mailer, inventoryAlerts
  middlewares/
    auth.js                    authenticate (JWT) + authorize(roles)
    validate.js                validacion con Zod
    errorHandler.js            respuestas de error uniformes
  modules/<modulo>/            routes + controller + schemas (Zod)
prisma/schema.prisma           modelo de datos PostgreSQL (Neon)
prisma/seed.js                 datos iniciales
postman/                       coleccion SIGINAT completa para importar
```

## 3. Autenticacion y recuperacion de contrasena / datos

- `GET /api/auth/roles`: lista los roles disponibles para el formulario de registro.
- `POST /api/auth/register`: crea usuario en estado `pending` con clave encriptada en bcrypt.
- `PATCH /api/users/:id/approve`: el Administrador aprueba al usuario (`pending -> active`).
- `POST /api/auth/login`: acepta `username` o `email` + `password`. Bloquea tras `MAX_FAILED_ATTEMPTS` intentos fallidos y registra todo en `audit_log`.
- `GET /api/auth/me` y `PATCH /api/auth/me`: ver y actualizar perfil propio.
- `POST /api/auth/change-password`: cambiar clave estando autenticado.
- `POST /api/auth/forgot-password`: solicita un codigo de 6 digitos (envia correo si SMTP esta configurado; en modo desarrollo tambien lo muestra en consola y en `dev_code`).
- `POST /api/auth/verify-reset-code`: valida el codigo antes de cambiar la clave.
- `POST /api/auth/reset-password`: establece la nueva clave, reinicia `failed_attempts` y desbloquea la cuenta si estaba `blocked`.
- `POST /api/auth/forgot-username`: recupera el nombre de usuario a partir del correo o cedula.
- `PATCH /api/users/:id/reset-password`: el Administrador restablece la clave de cualquier usuario y la desbloquea.
- **Recuperacion de registros dados de baja**: `PATCH /api/products/:id/restore`, `PATCH /api/categories/:id/restore`, `PATCH /api/brands/:id/restore`, `PATCH /api/suppliers/:id/restore`, `PATCH /api/payment-methods/:id/restore` (y listado con `?include_inactive=true`).

## 4. Endpoints disponibles

| Modulo | Ruta base | Funciones principales |
|---|---|---|
| Auth | `/api/auth` | Login, registro, perfil, cambio y recuperacion de clave/usuario |
| Usuarios | `/api/users` | Listar, aprobar, editar, cambiar estado/rol, reset de clave, roles |
| Categorias y Marcas | `/api/categories`, `/api/brands` | CRUD completo, filtros, baja logica y restauracion |
| Productos | `/api/products` | CRUD, busqueda por texto/codigo de barras, filtro stock bajo, restauracion |
| Proveedores | `/api/suppliers` | CRUD completo, busqueda por RIF/nombre, restauracion |
| Lotes | `/api/batches` | Consulta por producto/estado/vencimiento, actualizacion segura |
| Entradas de stock | `/api/stock-entries` | Registro transaccional de recepcion, crea/actualiza lotes y stock |
| Salidas de stock | `/api/stock-exits` | Merma, vencimiento o dano por lote con descuento transaccional |
| Alertas | `/api/inventory-alerts` | Consulta, sincronizacion automatica (`POST /sync`) y resolucion |
| Clientes | `/api/customers` | CRUD y busqueda por documento (`GET /document/:type/:number`) |
| Metodos de pago | `/api/payment-methods` | CRUD completo y restauracion |
| Tienda | `/api/store-settings` | Consulta y actualizacion de datos fiscales, IVA y correlativos |
| Ventas | `/api/sales` | POS transaccional con descuento FEFO, multipago y anulacion (`PATCH /:id/void`) |
| Auditoria | `/api/audit-log` | Consulta de bitacora filtrable por usuario, modulo, accion y fechas |
| Consultas y Reportes | `/api/reports` | `dashboard`, `sales`, `top-products`, `inventory`, `expirations`, `kardex/:productId` |

## 5. Pruebas

```bash
npm test
```

## 6. Despliegue en la nube (Render / Railway + Neon)

1. Crea la BD en Neon y obten `DATABASE_URL` (`postgresql://...?sslmode=require`).
2. Ejecuta `npx prisma db push` y `npm run seed`.
3. En Render/Railway configura Build: `npm install`, Start: `npm start`, y las variables de entorno de `.env.example` (con `NODE_ENV=production`).
