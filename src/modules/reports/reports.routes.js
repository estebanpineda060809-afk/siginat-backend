import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import { dateRangeQuery, topProductsQuery, expirationsQuery, kardexParams } from './reports.schemas.js';
import {
  dashboard,
  salesReport,
  topProducts,
  inventoryReport,
  expirationsReport,
  productKardex,
} from './reports.controller.js';

const router = Router();
router.use(authenticate);

router.get('/dashboard', dashboard);
router.get('/sales', authorize(ROLES.ADMIN, ROLES.CASHIER), validate({ query: dateRangeQuery }), salesReport);
router.get('/top-products', validate({ query: topProductsQuery }), topProducts);
router.get('/inventory', inventoryReport);
router.get('/expirations', validate({ query: expirationsQuery }), expirationsReport);
router.get(
  '/kardex/:productId',
  authorize(ROLES.ADMIN, ROLES.WAREHOUSE),
  validate({ params: kardexParams }),
  productKardex,
);

export default router;
