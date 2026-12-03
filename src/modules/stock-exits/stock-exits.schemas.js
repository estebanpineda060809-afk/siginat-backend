import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

export const createStockExitSchema = z.object({
  product_id: z.coerce.number().int().positive(),
  batch_id: z.coerce.number().int().positive(),
  reason: z.enum(['shrinkage', 'expiration', 'damage', 'other']),
  quantity: z.coerce.number().int().positive(),
  exit_date: z.coerce.date().optional(),
  notes: z.string().trim().max(255).optional(),
});

export const listStockExitsQuery = z.object({
  product_id: z.coerce.number().int().positive().optional(),
  batch_id: z.coerce.number().int().positive().optional(),
  reason: z.enum(['shrinkage', 'expiration', 'damage', 'other']).optional(),
  user_id: z.coerce.number().int().positive().optional(),
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
