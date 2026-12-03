import { z } from 'zod';

export const dateRangeQuery = z.object({
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
  user_id: z.coerce.number().int().positive().optional(),
});

export const topProductsQuery = z.object({
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const expirationsQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
});

export const kardexParams = z.object({
  productId: z.coerce.number().int().positive(),
});
