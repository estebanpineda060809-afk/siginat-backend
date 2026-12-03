import 'dotenv/config';

for (const key of ['DATABASE_URL', 'JWT_SECRET']) {
  if (!process.env[key]) {
    console.error(`Falta la variable de entorno ${key}. Revisa tu archivo .env`);
    process.exit(1);
  }
}

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET;

if (nodeEnv === 'production' && (jwtSecret.length < 32 || jwtSecret === 'cambia-esto-por-un-secreto-largo')) {
  console.warn('[ADVERTENCIA] JWT_SECRET es debil para produccion. Genera uno aleatorio de al menos 32 caracteres.');
}

function parseCorsOrigins(raw) {
  if (!raw || raw.trim() === '*') return '*';
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT) || 3000,
  corsOrigins: parseCorsOrigins(process.env.CORS_ORIGIN),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  maxFailedAttempts: Number(process.env.MAX_FAILED_ATTEMPTS) || 5,
  passwordResetExpiresMinutes: Number(process.env.PASSWORD_RESET_EXPIRES_MINUTES) || 15,
  rateLimit: {
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    maxRequests: Number(process.env.RATE_LIMIT_MAX) || 300,
    authMaxRequests: Number(process.env.AUTH_RATE_LIMIT_MAX) || 25,
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'SIGINAT <no-reply@siginat.local>',
  },
};
