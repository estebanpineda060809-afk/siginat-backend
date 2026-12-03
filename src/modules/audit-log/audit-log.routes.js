import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';

const listAuditQuery = z.object({
  user_id: z.coerce.number().int().positive().optional(),
  module: z.string().trim().optional(),
  action: z.string().trim().optional(),
  affected_table: z.string().trim().optional(),
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const router = Router();
router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/', validate({ query: listAuditQuery }), async (req, res) => {
  const { user_id, module, action, affected_table, start_date, end_date, search, page, limit } = req.validQuery;

  const where = {
    ...(user_id && { user_id }),
    ...(module && { module }),
    ...(action && { action }),
    ...(affected_table && { affected_table }),
    ...((start_date || end_date) && {
      event_time: {
        ...(start_date && { gte: start_date }),
        ...(end_date && { lte: end_date }),
      },
    }),
    ...(search && {
      OR: [
        { description: { contains: search, mode: 'insensitive' } },
        { attempted_username: { contains: search, mode: 'insensitive' } },
        { action: { contains: search, mode: 'insensitive' } },
        { module: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.audit_log.findMany({
      where,
      include: {
        users: { select: { id: true, username: true, first_name: true, last_name: true } },
      },
      orderBy: { event_time: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.audit_log.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

export default router;
