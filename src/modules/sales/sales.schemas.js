import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

const saleItemInput = z.object({
  product_id: z.coerce.number().int().positive(),
  batch_id: z.coerce.number().int().positive().optional(),
  quantity: z.coerce.number().int().positive(),
});

const salePaymentInput = z.object({
  payment_method_id: z.coerce.number().int().positive(),
  amount: z.coerce.number().positive(),
  amount_received: z.coerce.number().min(0).optional(),
  reference: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(60).optional(),
});

export const createSaleSchema = z.object({
  receipt_type: z.enum(['ticket', 'invoice']).default('ticket'),
  customer_id: z.coerce.number().int().positive().nullable().optional(),
  discount: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(255).optional(),
  items: z.array(saleItemInput).min(1, 'Debes incluir al menos un producto'),
  payments: z.array(salePaymentInput).min(1, 'Debes incluir al menos un metodo de pago'),
});

export const voidSaleSchema = z.object({
  void_reason: z.string().trim().min(3, 'Indica el motivo de anulacion').max(200),
});

export const listSalesQuery = z.object({
  status: z.enum(['completed', 'voided']).optional(),
  receipt_type: z.enum(['ticket', 'invoice']).optional(),
  customer_id: z.coerce.number().int().positive().optional(),
  user_id: z.coerce.number().int().positive().optional(),
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
