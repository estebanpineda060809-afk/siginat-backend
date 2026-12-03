import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

export const listQuery = z.object({
  status: z.enum(['pending', 'active', 'inactive', 'blocked']).optional(),
  role_id: z.coerce.number().int().positive().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateUserBody = z
  .object({
    national_id: z.string().trim().min(5).max(15).optional(),
    first_name: z.string().trim().min(2).max(80).optional(),
    last_name: z.string().trim().min(2).max(80).optional(),
    email: z
      .string()
      .trim()
      .email('Correo invalido')
      .max(100)
      .transform((v) => v.toLowerCase())
      .nullable()
      .optional(),
    phone: z.string().trim().max(20).nullable().optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

export const statusBody = z.object({
  status: z.enum(['active', 'inactive', 'blocked']),
});

export const roleBody = z.object({
  role_id: z.coerce.number().int().positive(),
});

export const adminResetPasswordBody = z.object({
  new_password: z
    .string()
    .min(8, 'Minimo 8 caracteres')
    .regex(/[A-Za-z]/, 'Debe incluir al menos una letra')
    .regex(/[0-9]/, 'Debe incluir al menos un numero'),
  unlock: z.boolean().optional().default(true),
});
