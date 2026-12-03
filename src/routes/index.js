import { Router } from 'express';
import authRoutes from '../modules/auth/auth.routes.js';
import usersRoutes from '../modules/users/users.routes.js';
import productsRoutes from '../modules/products/products.routes.js';
import { categoriesRouter, brandsRouter } from '../modules/catalogs/catalogs.routes.js';
import suppliersRoutes from '../modules/suppliers/suppliers.routes.js';
import batchesRoutes from '../modules/batches/batches.routes.js';
import stockEntriesRoutes from '../modules/stock-entries/stock-entries.routes.js';
import stockExitsRoutes from '../modules/stock-exits/stock-exits.routes.js';
import inventoryAlertsRoutes from '../modules/inventory-alerts/inventory-alerts.routes.js';
import customersRoutes from '../modules/customers/customers.routes.js';
import paymentMethodsRoutes from '../modules/payment-methods/payment-methods.routes.js';
import storeSettingsRoutes from '../modules/store-settings/store-settings.routes.js';
import salesRoutes from '../modules/sales/sales.routes.js';
import auditLogRoutes from '../modules/audit-log/audit-log.routes.js';
import reportsRoutes from '../modules/reports/reports.routes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/products', productsRoutes);
router.use('/categories', categoriesRouter);
router.use('/brands', brandsRouter);
router.use('/suppliers', suppliersRoutes);
router.use('/batches', batchesRoutes);
router.use('/stock-entries', stockEntriesRoutes);
router.use('/stock-exits', stockExitsRoutes);
router.use('/inventory-alerts', inventoryAlertsRoutes);
router.use('/customers', customersRoutes);
router.use('/payment-methods', paymentMethodsRoutes);
router.use('/store-settings', storeSettingsRoutes);
router.use('/sales', salesRoutes);
router.use('/audit-log', auditLogRoutes);
router.use('/reports', reportsRoutes);

export default router;
