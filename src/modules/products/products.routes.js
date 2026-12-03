import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import {
  idParam,
  barcodeParam,
  createProductSchema,
  updateProductSchema,
  listProductsQuery,
} from './products.schemas.js';
import { list, getByBarcode, getOne, create, update, remove, restore } from './products.controller.js';

const router = Router();

// Cualquier usuario autenticado puede consultar
router.use(authenticate);
router.get('/', validate({ query: listProductsQuery }), list);
router.get('/barcode/:barcode', validate({ params: barcodeParam }), getByBarcode);
router.get('/:id', validate({ params: idParam }), getOne);

// Solo Administrador y Almacenista modifican el catalogo
const canEdit = authorize(ROLES.ADMIN, ROLES.WAREHOUSE);
router.post('/', canEdit, validate({ body: createProductSchema }), create);
router.put('/:id', canEdit, validate({ params: idParam, body: updateProductSchema }), update);

// Solo el Administrador da de baja o restaura
router.delete('/:id', authorize(ROLES.ADMIN), validate({ params: idParam }), remove);
router.patch('/:id/restore', authorize(ROLES.ADMIN), validate({ params: idParam }), restore);

export default router;
