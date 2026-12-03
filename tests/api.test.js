import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Duplex } from 'node:stream';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'development';
process.env.DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://user:pass@localhost:5432/siginat?sslmode=require';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-siginat-123456';
process.env.MAX_FAILED_ATTEMPTS = '3';

const { prisma } = await import('../src/lib/prisma.js');
const { default: app } = await import('../src/app.js');

// Helper para despachar peticiones directamente a Express 5 en memoria (sin abrir puertos TCP)
function inject(appInstance, { method = 'GET', url, token, body }) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const socket = new Duplex({
      read() {},
      write(_chunk, _enc, cb) {
        cb();
      },
    });
    socket.remoteAddress = '127.0.0.1';

    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = {
      host: 'localhost',
      'user-agent': 'siginat-test-runner',
      ...(payload && {
        'content-type': 'application/json',
        'content-length': String(payload.length),
      }),
      ...(token && { authorization: `Bearer ${token}` }),
    };

    const res = new http.ServerResponse(req);
    res.assignSocket(socket);

    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return origWrite(chunk, encoding, cb);
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      origEnd(chunk, encoding, cb);
      const text = Buffer.concat(chunks).toString('utf8');
      let parsed = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = text;
        }
      }
      resolve({ status: res.statusCode, headers: res.getHeaders(), body: parsed });
    };

    res.on('error', reject);
    appInstance(req, res);

    if (payload) req.push(payload);
    req.push(null);
  });
}

// Estado en memoria para simular Prisma en pruebas unitarias/integracion HTTP sin BD externa
const state = {
  roles: [
    { id: 1, name: 'Administrator', description: 'Admin', is_active: true },
    { id: 2, name: 'Cashier', description: 'Cajero', is_active: true },
    { id: 3, name: 'Warehouse Manager', description: 'Almacen', is_active: true },
  ],
  users: [],
  tokens: [],
  products: [],
  audits: [],
  batches: [],
  alerts: [],
  sales: [],
};

test.before(async () => {
  const adminHash = await bcrypt.hash('Admin123*', 10);
  const cashierHash = await bcrypt.hash('Clave1234', 10);
  state.users = [
    {
      id: 1,
      role_id: 1,
      national_id: '00000000',
      first_name: 'Admin',
      last_name: 'SIGINAT',
      username: 'admin',
      email: 'admin@siginat.local',
      phone: null,
      password_hash: adminHash,
      status: 'active',
      failed_attempts: 0,
      roles: state.roles[0],
    },
    {
      id: 2,
      role_id: 2,
      national_id: '20111222',
      first_name: 'Ana',
      last_name: 'Cajera',
      username: 'acajera',
      email: 'ana@siginat.local',
      phone: '04141112233',
      password_hash: cashierHash,
      status: 'active',
      failed_attempts: 0,
      roles: state.roles[1],
    },
  ];
  state.products = [
    {
      id: 1,
      barcode: '7590001',
      name: 'Te Verde Organico',
      category_id: 1,
      brand_id: 1,
      presentation: 'Caja',
      purchase_price: 2.5,
      sale_price: 5,
      applies_vat: true,
      minimum_stock: 10,
      current_stock: 5,
      tracks_expiration: true,
      is_active: false,
      categories: { id: 1, name: 'Tes' },
      brands: { id: 1, name: 'Natura' },
    },
  ];
  state.batches = [
    {
      id: 1,
      product_id: 1,
      batch_number: 'LOT-001',
      expiration_date: new Date('2028-01-01'),
      entry_date: new Date('2026-01-01'),
      initial_quantity: 10,
      current_stock: 5,
      unit_cost: 2.5,
      status: 'available',
    },
  ];

  prisma.$queryRaw = async () => [{ '?column?': 1 }];
  prisma.$transaction = async (arg) => {
    if (typeof arg === 'function') return arg(prisma);
    return Promise.all(arg);
  };
  prisma.audit_log.create = async ({ data }) => {
    state.audits.push(data);
    return { id: BigInt(state.audits.length), ...data };
  };
  prisma.audit_log.findMany = async () => state.audits;
  prisma.audit_log.count = async () => state.audits.length;
  prisma.roles.findMany = async ({ where } = {}) =>
    state.roles.filter((r) => (!where?.is_active || r.is_active) && (!where?.name?.not || r.name !== where.name.not));
  prisma.roles.findUnique = async ({ where }) => state.roles.find((r) => r.id === where.id) || null;
  prisma.users.findUnique = async ({ where }) => {
    const u = state.users.find((x) => (where.id ? x.id === where.id : x.username === where.username));
    return u ? { ...u } : null;
  };
  prisma.users.findFirst = async ({ where }) => {
    if (where?.OR) {
      const vals = where.OR.flatMap((c) => Object.values(c));
      const u = state.users.find((x) => vals.includes(x.username) || vals.includes(x.email) || vals.includes(x.national_id));
      return u ? { ...u } : null;
    }
    const u = state.users.find((x) => (where.email ? x.email === where.email : x.national_id === where.national_id));
    return u ? { ...u } : null;
  };
  prisma.users.update = async ({ where, data }) => {
    const idx = state.users.findIndex((x) => x.id === where.id);
    state.users[idx] = { ...state.users[idx], ...data };
    return { ...state.users[idx] };
  };
  prisma.password_reset_tokens.updateMany = async ({ where, data }) => {
    state.tokens.forEach((t) => {
      if (t.user_id === where.user_id && t.used_at === null) t.used_at = data.used_at;
    });
    return { count: 1 };
  };
  prisma.password_reset_tokens.create = async ({ data }) => {
    const row = { id: state.tokens.length + 1, used_at: null, created_at: new Date(), ...data };
    state.tokens.push(row);
    return row;
  };
  prisma.password_reset_tokens.findFirst = async ({ where }) =>
    state.tokens.find(
      (t) =>
        t.user_id === where.user_id &&
        t.code_hash === where.code_hash &&
        t.used_at === null &&
        t.expires_at > where.expires_at.gt,
    ) || null;
  prisma.password_reset_tokens.update = async ({ where, data }) => {
    const t = state.tokens.find((x) => x.id === where.id);
    if (t) Object.assign(t, data);
    return t;
  };
  prisma.products.findUnique = async ({ where }) => state.products.find((p) => p.id === where.id) || null;
  prisma.products.update = async ({ where, data }) => {
    const idx = state.products.findIndex((p) => p.id === where.id);
    const next = { ...state.products[idx] };
    if (data.current_stock?.decrement !== undefined) {
      next.current_stock -= data.current_stock.decrement;
    } else if (data.current_stock?.increment !== undefined) {
      next.current_stock += data.current_stock.increment;
    }
    Object.entries(data).forEach(([k, v]) => {
      if (k !== 'current_stock' || typeof v === 'number') next[k] = v;
    });
    state.products[idx] = next;
    return next;
  };
  prisma.products.findMany = async ({ where } = {}) =>
    state.products.filter((p) => (where?.is_active !== undefined ? p.is_active === where.is_active : true));
  prisma.store_settings.findFirst = async () => ({
    id: 1,
    store_name: 'Tienda Natural',
    vat_rate: 16,
    expiry_alert_days: 30,
    ticket_prefix: 'T-',
    invoice_prefix: 'F-',
    ticket_counter: 0,
    invoice_counter: 0,
  });
  prisma.store_settings.update = async ({ data }) => ({
    id: 1,
    ticket_counter: data.ticket_counter ? 1 : 0,
    invoice_counter: data.invoice_counter ? 1 : 0,
    vat_rate: 16,
    ticket_prefix: 'T-',
    invoice_prefix: 'F-',
  });
  prisma.batches.findMany = async () => state.batches.map((b) => ({ ...b }));
  prisma.batches.findUnique = async ({ where }) => state.batches.find((b) => b.id === where.id) || null;
  prisma.batches.update = async ({ where, data }) => {
    const idx = state.batches.findIndex((b) => b.id === where.id);
    const next = { ...state.batches[idx] };
    if (data.current_stock?.increment !== undefined) {
      next.current_stock += data.current_stock.increment;
    }
    Object.entries(data).forEach(([k, v]) => {
      if (k !== 'current_stock' || typeof v === 'number') next[k] = v;
    });
    state.batches[idx] = next;
    return state.batches[idx];
  };
  prisma.batches.updateMany = async ({ where, data }) => {
    let count = 0;
    for (let i = 0; i < state.batches.length; i++) {
      const b = state.batches[i];
      const idMatch = where.id?.in ? where.id.in.includes(b.id) : !where.id || b.id === where.id;
      const statusMatch = !where.status || b.status === where.status;
      const gteMatch =
        where.current_stock?.gte === undefined || b.current_stock >= where.current_stock.gte;
      if (!idMatch || !statusMatch || !gteMatch) continue;

      const next = { ...b };
      if (data.current_stock?.decrement !== undefined) {
        next.current_stock -= data.current_stock.decrement;
      }
      if (data.status !== undefined) next.status = data.status;
      state.batches[i] = next;
      count += 1;
    }
    return { count };
  };
  prisma.batches.count = async () => 0;
  prisma.payment_methods.findUnique = async ({ where }) =>
    where.id === 1 ? { id: 1, name: 'Efectivo', requires_reference: false, is_active: true } : null;
  prisma.inventory_alerts.findFirst = async () => state.alerts[0] || null;
  prisma.inventory_alerts.findMany = async () => state.alerts;
  prisma.inventory_alerts.create = async ({ data }) => {
    const row = { id: state.alerts.length + 1, status: 'pending', ...data };
    state.alerts.push(row);
    return row;
  };
  prisma.inventory_alerts.createMany = async ({ data }) => {
    data.forEach((d) => state.alerts.push({ id: state.alerts.length + 1, status: 'pending', ...d }));
    return { count: data.length };
  };
  prisma.inventory_alerts.updateMany = async () => ({ count: 0 });
  prisma.inventory_alerts.count = async () => state.alerts.length || 1;
  prisma.sales.aggregate = async () => ({ _count: { id: 2 }, _sum: { total: 45.5 } });
  prisma.sales.create = async ({ data }) => {
    const row = {
      id: state.sales.length + 1,
      status: 'completed',
      ...data,
      sale_items: data.sale_items.create.map((it, idx) => ({ id: idx + 1, ...it })),
      sale_payments: data.sale_payments.create,
    };
    state.sales.push(row);
    return row;
  };
  prisma.sales.findUnique = async ({ where }) => state.sales.find((s) => s.id === where.id) || null;
  prisma.sales.update = async ({ where, data }) => {
    const idx = state.sales.findIndex((s) => s.id === where.id);
    state.sales[idx] = { ...state.sales[idx], ...data };
    return state.sales[idx];
  };
});

test('GET /health verifica servidor y BD', async () => {
  const root = await inject(app, { url: '/' });
  assert.equal(root.status, 200);
  assert.equal(root.body.status, 'ok');

  const res = await inject(app, { url: '/health' });
  assert.equal(res.status, 200);
  assert.equal(res.body.database, 'connected');
  assert.equal(typeof res.body.latency_ms, 'number');
});

test('GET /api/auth/roles excluye Administrator', async () => {
  const res = await inject(app, { url: '/api/auth/roles' });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);
  assert.ok(res.body.every((r) => r.name !== 'Administrator'));
});

test('Login, bloqueo por intentos fallidos y recuperacion de contrasena desbloquea cuenta', async () => {
  for (let i = 0; i < 3; i++) {
    const bad = await inject(app, {
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'ana@siginat.local', password: 'WrongPassword1' },
    });
    assert.equal(bad.status, 401);
  }

  const blocked = await inject(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'acajera', password: 'Clave1234' },
  });
  assert.equal(blocked.status, 423);

  const forgot = await inject(app, {
    method: 'POST',
    url: '/api/auth/forgot-password',
    body: { identifier: 'ana@siginat.local' },
  });
  assert.equal(forgot.status, 200);
  assert.match(forgot.body.dev_code, /^\d{6}$/);

  const verify = await inject(app, {
    method: 'POST',
    url: '/api/auth/verify-reset-code',
    body: { identifier: 'ana@siginat.local', code: forgot.body.dev_code },
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.valid, true);

  const reset = await inject(app, {
    method: 'POST',
    url: '/api/auth/reset-password',
    body: {
      identifier: 'ana@siginat.local',
      code: forgot.body.dev_code,
      new_password: 'NuevaClave123',
    },
  });
  assert.equal(reset.status, 200);

  const okLogin = await inject(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'acajera', password: 'NuevaClave123' },
  });
  assert.equal(okLogin.status, 200);
  assert.ok(okLogin.body.token);
});

test('Recuperar nombre de usuario', async () => {
  const res = await inject(app, {
    method: 'POST',
    url: '/api/auth/forgot-username',
    body: { email: 'admin@siginat.local' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.dev_username, 'admin');
});

test('Autorizacion por roles, restauracion de producto, venta FEFO y dashboard', async () => {
  const adminLogin = await inject(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'admin', password: 'Admin123*' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.token;

  const cashierLogin = await inject(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'acajera', password: 'NuevaClave123' },
  });
  const cashierToken = cashierLogin.body.token;

  // Cajero no puede restaurar producto ni ver auditoria
  const forbiddenRestore = await inject(app, {
    method: 'PATCH',
    url: '/api/products/1/restore',
    token: cashierToken,
  });
  assert.equal(forbiddenRestore.status, 403);

  const forbiddenAudit = await inject(app, { url: '/api/audit-log', token: cashierToken });
  assert.equal(forbiddenAudit.status, 403);

  // Admin si puede restaurar producto dado de baja
  const restoreRes = await inject(app, {
    method: 'PATCH',
    url: '/api/products/1/restore',
    token: adminToken,
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.body.is_active, true);

  // Dashboard funciona
  const dash = await inject(app, { url: '/api/reports/dashboard', token: cashierToken });
  assert.equal(dash.status, 200);
  assert.equal(dash.body.sales_today.total, 45.5);
  assert.equal(dash.body.inventory.low_stock_products, 1);

  // Venta tipo factura sin cliente falla con 400
  const invalidSale = await inject(app, {
    method: 'POST',
    url: '/api/sales',
    token: cashierToken,
    body: {
      receipt_type: 'invoice',
      items: [{ product_id: 1, quantity: 1 }],
      payments: [{ payment_method_id: 1, amount: 5.8 }],
    },
  });
  assert.equal(invalidSale.status, 400);

  // Venta tipo ticket con FEFO descuenta lote y producto, calcula IVA (5 * 2 * 1.16 = 11.60) y vuelto
  const okSale = await inject(app, {
    method: 'POST',
    url: '/api/sales',
    token: cashierToken,
    body: {
      receipt_type: 'ticket',
      items: [{ product_id: 1, quantity: 2 }],
      payments: [{ payment_method_id: 1, amount: 11.6, amount_received: 15 }],
    },
  });
  assert.equal(okSale.status, 201);
  assert.equal(okSale.body.receipt_number, 'T-000001');
  assert.equal(okSale.body.total, 11.6);
  assert.equal(okSale.body.sale_payments[0].change_amount, 3.4);
  assert.equal(state.products[0].current_stock, 3);
  assert.equal(state.batches[0].current_stock, 3);
  assert.ok(dash.headers['x-ratelimit-limit']);

  // Anular venta revierte stock de lote y producto
  const voidRes = await inject(app, {
    method: 'PATCH',
    url: `/api/sales/${okSale.body.id}/void`,
    token: adminToken,
    body: { void_reason: 'Error de digitacion en caja' },
  });
  assert.equal(voidRes.status, 200);
  assert.equal(voidRes.body.status, 'voided');
  assert.equal(state.products[0].current_stock, 5);
  assert.equal(state.batches[0].current_stock, 5);

  // Admin no puede cambiar su propio rol
  const selfRoleRes = await inject(app, {
    method: 'PATCH',
    url: '/api/users/1/role',
    token: adminToken,
    body: { role_id: 2 },
  });
  assert.equal(selfRoleRes.status, 400);

  // Reporte de ventas valida rango de fechas
  const badRange = await inject(app, {
    url: '/api/reports/sales?start_date=2026-12-10&end_date=2026-12-01',
    token: adminToken,
  });
  assert.equal(badRange.status, 400);

  // Sincronizacion por lotes de alertas funciona sin errores
  const syncRes = await inject(app, {
    method: 'POST',
    url: '/api/inventory-alerts/sync',
    token: adminToken,
  });
  assert.equal(syncRes.status, 200);
  assert.equal(typeof syncRes.body.created, 'number');
});
