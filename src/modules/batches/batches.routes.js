import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import { idParam, listBatchesQuery, updateBatchSchema } from './batches.schemas.js';
import { list, getOne, update } from './batches.controller.js';

const router = Router();
router.use(authenticate);

router.get('/', validate({ query: listBatchesQuery }), list);
router.get('/:id', validate({ params: idParam }), getOne);
router.patch(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.WAREHOUSE),
  validate({ params: idParam, body: updateBatchSchema }),
  update,
);

export default router;
