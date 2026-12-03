import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import { idParam, createStockEntrySchema, listStockEntriesQuery } from './stock-entries.schemas.js';
import { list, getOne, create } from './stock-entries.controller.js';

const router = Router();
router.use(authenticate, authorize(ROLES.ADMIN, ROLES.WAREHOUSE));

router.get('/', validate({ query: listStockEntriesQuery }), list);
router.get('/:id', validate({ params: idParam }), getOne);
router.post('/', validate({ body: createStockEntrySchema }), create);

export default router;
