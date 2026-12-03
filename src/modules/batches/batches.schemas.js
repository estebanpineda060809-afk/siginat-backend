import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

export const listBatchesQuery = z.object({
  product_id: z.coerce.number().int().positive().optional(),
  status: z.enum(['available', 'depleted', 'expired', 'withdrawn']).optional(),
  expiring_in_days: z.coerce.number().int().min(1).max(3650).optional(),
  expired: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  with_stock: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateBatchSchema = z
  .object({
    manufacture_date: z.coerce.date().nullable().optional(),
    expiration_date: z.coerce.date().nullable().optional(),
    status: z.enum(['available', 'depleted', 'expired', 'withdrawn']).optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });
