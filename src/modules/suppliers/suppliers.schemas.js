import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

const supplierBase = z.object({
  document_type: z.enum(['V', 'E', 'J', 'G', 'P']).default('J'),
  tax_id: z.string().trim().min(4).max(20),
  company_name: z.string().trim().min(2).max(120),
  contact_name: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(20).optional(),
  email: z
    .string()
    .trim()
    .email('Correo invalido')
    .max(100)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  address: z.string().trim().max(200).optional(),
});

export const createSupplierSchema = supplierBase;

export const updateSupplierSchema = supplierBase
  .partial()
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

export const listSuppliersQuery = z.object({
  search: z.string().trim().optional(),
  document_type: z.enum(['V', 'E', 'J', 'G', 'P']).optional(),
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
