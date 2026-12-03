import { z } from 'zod';

const optionalTrimmed = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : undefined));

const passwordRule = z
  .string()
  .min(8, 'Minimo 8 caracteres')
  .regex(/[A-Za-z]/, 'Debe incluir al menos una letra')
  .regex(/[0-9]/, 'Debe incluir al menos un numero');

export const registerSchema = z.object({
  national_id: z.string().trim().min(5, 'Cedula muy corta').max(15),
  first_name: z.string().trim().min(2).max(80),
  last_name: z.string().trim().min(2).max(80),
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_.]{4,40}$/, 'Usuario: 4 a 40 caracteres (letras, numeros, _ y .)'),
  password: passwordRule,
  email: z
    .string()
    .trim()
    .email('Correo invalido')
    .max(100)
    .transform((v) => v.toLowerCase())
    .optional()
    .or(z.literal('').transform(() => undefined)),
  phone: optionalTrimmed(20),
  role_id: z.coerce.number().int().positive(),
});

export const loginSchema = z
  .object({
    username: z.string().trim().min(1).optional(),
    identifier: z.string().trim().min(1).optional(),
    password: z.string().min(1, 'Clave requerida'),
  })
  .refine((d) => Boolean(d.username || d.identifier), {
    message: 'Usuario o correo requerido',
    path: ['username'],
  });

export const updateProfileSchema = z
  .object({
    first_name: z.string().trim().min(2).max(80).optional(),
    last_name: z.string().trim().min(2).max(80).optional(),
    email: z
      .string()
      .trim()
      .email('Correo invalido')
      .max(100)
      .transform((v) => v.toLowerCase())
      .optional(),
    phone: z.string().trim().max(20).nullable().optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'Envia al menos un campo para actualizar' });

export const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'Clave actual requerida'),
  new_password: passwordRule,
});

export const forgotPasswordSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    username: z.string().trim().min(1).optional(),
  })
  .refine((d) => Boolean(d.identifier || d.email || d.username), {
    message: 'Envia tu correo, usuario o cedula',
    path: ['identifier'],
  });

export const verifyResetCodeSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    username: z.string().trim().min(1).optional(),
    code: z.string().trim().regex(/^\d{6}$/, 'El codigo debe tener 6 digitos'),
  })
  .refine((d) => Boolean(d.identifier || d.email || d.username), {
    message: 'Envia tu correo, usuario o cedula',
    path: ['identifier'],
  });

export const resetPasswordSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    username: z.string().trim().min(1).optional(),
    code: z.string().trim().regex(/^\d{6}$/, 'El codigo debe tener 6 digitos'),
    new_password: passwordRule,
  })
  .refine((d) => Boolean(d.identifier || d.email || d.username), {
    message: 'Envia tu correo, usuario o cedula',
    path: ['identifier'],
  });

export const forgotUsernameSchema = z
  .object({
    email: z.string().trim().email('Correo invalido').optional(),
    national_id: z.string().trim().min(5).max(15).optional(),
  })
  .refine((d) => Boolean(d.email || d.national_id), {
    message: 'Envia tu correo o cedula',
    path: ['email'],
  });
