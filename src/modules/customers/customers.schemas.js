import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

export const documentParams = z.object({
  document_type: z.enum(['V', 'E', 'J', 'G', 'P']),
  document_number: z.string().trim().min(3).max(20),
});

const customerBase = z.object({
  document_type: z.enum(['V', 'E', 'J', 'G', 'P']).default('V'),
  document_number: z.string().trim().min(4).max(20),
  full_name: z.string().trim().min(2).max(120),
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

export const createCustomerSchema = customerBase;

export const updateCustomerSchema = customerBase
  .partial()
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

export const listCustomersQuery = z.object({
  search: z.string().trim().optional(),
  document_type: z.enum(['V', 'E', 'J', 'G', 'P']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
