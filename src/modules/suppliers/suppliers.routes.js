import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import { idParam, createSupplierSchema, updateSupplierSchema, listSuppliersQuery } from './suppliers.schemas.js';
import { list, getOne, create, update, remove, restore } from './suppliers.controller.js';

const router = Router();
const canManage = authorize(ROLES.ADMIN, ROLES.WAREHOUSE);

router.use(authenticate, canManage);
router.get('/', validate({ query: listSuppliersQuery }), list);
router.get('/:id', validate({ params: idParam }), getOne);
router.post('/', validate({ body: createSupplierSchema }), create);
router.put('/:id', validate({ params: idParam, body: updateSupplierSchema }), update);
router.delete('/:id', authorize(ROLES.ADMIN), validate({ params: idParam }), remove);
router.patch('/:id/restore', authorize(ROLES.ADMIN), validate({ params: idParam }), restore);

export default router;
