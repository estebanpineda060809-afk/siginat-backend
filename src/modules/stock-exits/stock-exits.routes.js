import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import { idParam, createStockExitSchema, listStockExitsQuery } from './stock-exits.schemas.js';
import { list, getOne, create } from './stock-exits.controller.js';

const router = Router();
router.use(authenticate, authorize(ROLES.ADMIN, ROLES.WAREHOUSE));

router.get('/', validate({ query: listStockExitsQuery }), list);
router.get('/:id', validate({ params: idParam }), getOne);
router.post('/', validate({ body: createStockExitSchema }), create);

export default router;
