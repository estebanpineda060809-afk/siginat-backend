import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import {
  idParam,
  documentParams,
  createCustomerSchema,
  updateCustomerSchema,
  listCustomersQuery,
} from './customers.schemas.js';
import { list, getByDocument, getOne, create, update } from './customers.controller.js';

const router = Router();
const canAccess = authorize(ROLES.ADMIN, ROLES.CASHIER);

router.use(authenticate, canAccess);
router.get('/', validate({ query: listCustomersQuery }), list);
router.get('/document/:document_type/:document_number', validate({ params: documentParams }), getByDocument);
router.get('/:id', validate({ params: idParam }), getOne);
router.post('/', validate({ body: createCustomerSchema }), create);
router.put('/:id', validate({ params: idParam, body: updateCustomerSchema }), update);

export default router;
