import { Router } from 'express';
import { env } from '../../config/env.js';
import { validate } from '../../middlewares/validate.js';
import { authenticate } from '../../middlewares/auth.js';
import { createRateLimiter } from '../../middlewares/rateLimit.js';
import {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  verifyResetCodeSchema,
  resetPasswordSchema,
  forgotUsernameSchema,
} from './auth.schemas.js';
import {
  publicRoles,
  register,
  login,
  me,
  updateMe,
  changePassword,
  forgotPassword,
  verifyResetCode,
  resetPassword,
  forgotUsername,
  logout,
} from './auth.controller.js';

const router = Router();

const authLimiter = createRateLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.authMaxRequests,
  keyPrefix: 'auth',
  message: 'Demasiados intentos de autenticacion. Espera unos minutos antes de reintentar.',
});

router.get('/roles', publicRoles);
router.post('/register', authLimiter, validate({ body: registerSchema }), register);
router.post('/login', authLimiter, validate({ body: loginSchema }), login);
router.post('/forgot-password', authLimiter, validate({ body: forgotPasswordSchema }), forgotPassword);
router.post('/verify-reset-code', authLimiter, validate({ body: verifyResetCodeSchema }), verifyResetCode);
router.post('/reset-password', authLimiter, validate({ body: resetPasswordSchema }), resetPassword);
router.post('/forgot-username', authLimiter, validate({ body: forgotUsernameSchema }), forgotUsername);

router.get('/me', authenticate, me);
router.patch('/me', authenticate, validate({ body: updateProfileSchema }), updateMe);
router.post('/change-password', authenticate, validate({ body: changePasswordSchema }), changePassword);
router.post('/logout', authenticate, logout);

export default router;
