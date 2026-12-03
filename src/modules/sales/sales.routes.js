import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import { idParam, createSaleSchema, voidSaleSchema, listSalesQuery } from './sales.schemas.js';
import { list, getOne, create, voidSale } from './sales.controller.js';

const router = Router();
router.use(authenticate);

const canSell = authorize(ROLES.ADMIN, ROLES.CASHIER);
router.get('/', canSell, validate({ query: listSalesQuery }), list);
router.get('/:id', canSell, validate({ params: idParam }), getOne);
router.post('/', canSell, validate({ body: createSaleSchema }), create);
router.patch('/:id/void', authorize(ROLES.ADMIN), validate({ params: idParam, body: voidSaleSchema }), voidSale);

export default router;
