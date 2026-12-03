import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });
export const barcodeParam = z.object({ barcode: z.string().trim().min(1).max(50) });

// current_stock NO se acepta aqui: lo actualizan las entradas/salidas/ventas de inventario.
// Los valores por defecto (applies_vat, minimum_stock, etc.) los pone la base de datos.
const productBase = z.object({
  barcode: z.string().trim().min(1).max(50),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().optional(),
  category_id: z.coerce.number().int().positive(),
  brand_id: z.coerce.number().int().positive(),
  presentation: z.string().trim().min(1).max(60),
  content: z.string().trim().max(50).optional(),
  purchase_price: z.coerce.number().min(0),
  sale_price: z.coerce.number().min(0),
  applies_vat: z.boolean(),
  minimum_stock: z.coerce.number().int().min(0),
  tracks_expiration: z.boolean(),
});

export const createProductSchema = productBase
  .partial()
  .required({
    barcode: true,
    name: true,
    category_id: true,
    brand_id: true,
    presentation: true,
    sale_price: true,
  });

export const updateProductSchema = productBase
  .partial()
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

export const listProductsQuery = z.object({
  search: z.string().trim().optional(),
  category_id: z.coerce.number().int().positive().optional(),
  brand_id: z.coerce.number().int().positive().optional(),
  applies_vat: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  low_stock: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
