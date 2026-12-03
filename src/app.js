import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import routes from './routes/index.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { createRateLimiter } from './middlewares/rateLimit.js';
import { notFound, errorHandler } from './middlewares/errorHandler.js';

// audit_log.id es BigInt y JSON.stringify no sabe serializarlo
BigInt.prototype.toJSON = function () {
  return this.toString();
};

const app = express();
app.set('trust proxy', 1);

const corsOptions =
  env.corsOrigins === '*'
    ? undefined
    : {
        origin(origin, callback) {
          if (!origin || env.corsOrigins.includes(origin)) {
            return callback(null, true);
          }
          return callback(new Error('Origen no permitido por CORS'));
        },
      };

app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));

const apiLimiter = createRateLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.maxRequests,
  keyPrefix: 'api',
  message: 'Demasiadas peticiones desde esta IP. Intenta de nuevo en unos minutos.',
});

app.get('/', (req, res) => {
  res.json({
    name: 'SIGINAT API',
    status: 'ok',
    health: '/health',
    api: '/api',
  });
});

app.get('/health', async (req, res) => {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      database: 'connected',
      latency_ms: Date.now() - startedAt,
      environment: env.nodeEnv,
      time: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      status: 'error',
      database: 'disconnected',
      latency_ms: Date.now() - startedAt,
      detail: env.nodeEnv === 'production' ? 'Database unreachable' : err.message,
      time: new Date().toISOString(),
    });
  }
});

app.use('/api', apiLimiter, routes);

app.use(notFound);
app.use(errorHandler);

export default app;
