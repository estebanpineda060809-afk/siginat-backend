import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

const entryItemSchema = z.object({
  product_id: z.coerce.number().int().positive(),
  batch_number: z.string().trim().min(1).max(40),
  manufacture_date: z.coerce.date().optional(),
  expiration_date: z.coerce.date().optional(),
  quantity: z.coerce.number().int().positive(),
  unit_cost: z.coerce.number().min(0),
});

export const createStockEntrySchema = z.object({
  supplier_id: z.coerce.number().int().positive(),
  document_number: z.string().trim().max(40).optional(),
  received_at: z.coerce.date().optional(),
  notes: z.string().trim().max(255).optional(),
  items: z.array(entryItemSchema).min(1, 'Debes incluir al menos un item'),
});

export const listStockEntriesQuery = z.object({
  supplier_id: z.coerce.number().int().positive().optional(),
  user_id: z.coerce.number().int().positive().optional(),
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
