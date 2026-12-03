import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { audit } from '../../lib/audit.js';
import { ROLES } from '../../lib/roles.js';

const updateSettingsSchema = z
  .object({
    store_name: z.string().trim().min(2).max(100).optional(),
    tax_id: z.string().trim().max(20).nullable().optional(),
    address: z.string().trim().max(200).nullable().optional(),
    phone: z.string().trim().max(20).nullable().optional(),
    email: z.string().trim().email('Correo invalido').max(100).nullable().optional(),
    logo_url: z.string().trim().max(255).nullable().optional(),
    currency: z.string().trim().min(1).max(10).optional(),
    currency_symbol: z.string().trim().min(1).max(5).nullable().optional(),
    vat_rate: z.coerce.number().min(0).max(100).optional(),
    expiry_alert_days: z.coerce.number().int().min(1).max(365).optional(),
    ticket_prefix: z.string().trim().max(10).nullable().optional(),
    invoice_prefix: z.string().trim().max(10).nullable().optional(),
    receipt_footer_message: z.string().trim().max(200).nullable().optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

const router = Router();
router.use(authenticate);

router.get('/', async (req, res) => {
  let settings = await prisma.store_settings.findFirst({
    include: { updater: { select: { id: true, username: true, first_name: true, last_name: true } } },
  });
  if (!settings) {
    settings = await prisma.store_settings.create({ data: { store_name: 'Tienda Natural' } });
  }
  res.json(settings);
});

router.put('/', authorize(ROLES.ADMIN), validate({ body: updateSettingsSchema }), async (req, res) => {
  const existing = await prisma.store_settings.findFirst();
  let updated;
  if (!existing) {
    updated = await prisma.store_settings.create({
      data: { store_name: 'Tienda Natural', ...req.body, updated_by: req.user.id },
    });
  } else {
    updated = await prisma.store_settings.update({
      where: { id: existing.id },
      data: { ...req.body, updated_by: req.user.id },
    });
  }

  await audit(req, {
    action: 'update',
    module: 'store_settings',
    affectedTable: 'store_settings',
    recordId: updated.id,
    oldValues: existing,
    newValues: req.body,
    description: 'Actualizo configuracion de la tienda',
  });

  res.json(updated);
});

export default router;
