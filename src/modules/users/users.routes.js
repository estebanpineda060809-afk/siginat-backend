import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { ROLES } from '../../lib/roles.js';
import {
  idParam,
  listQuery,
  updateUserBody,
  statusBody,
  roleBody,
  adminResetPasswordBody,
} from './users.schemas.js';
import {
  listRoles,
  list,
  getOne,
  updateUser,
  approve,
  changeStatus,
  changeRole,
  adminResetPassword,
} from './users.controller.js';

const router = Router();

// Todo este modulo es solo para el Administrador
router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/roles', listRoles);
router.get('/', validate({ query: listQuery }), list);
router.get('/:id', validate({ params: idParam }), getOne);
router.put('/:id', validate({ params: idParam, body: updateUserBody }), updateUser);
router.patch('/:id/approve', validate({ params: idParam }), approve);
router.patch('/:id/status', validate({ params: idParam, body: statusBody }), changeStatus);
router.patch('/:id/role', validate({ params: idParam, body: roleBody }), changeRole);
router.patch('/:id/reset-password', validate({ params: idParam, body: adminResetPasswordBody }), adminResetPassword);

export default router;
