import { prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/httpError.js';
import { audit } from '../../lib/audit.js';
import { syncProductStockAlert } from '../../lib/inventoryAlerts.js';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const saleInclude = {
  customers: { select: { id: true, document_type: true, document_number: true, full_name: true } },
  seller: { select: { id: true, username: true, first_name: true, last_name: true } },
  voider: { select: { id: true, username: true, first_name: true, last_name: true } },
  sale_items: {
    include: {
      products: { select: { id: true, barcode: true, name: true, presentation: true } },
      batches: { select: { id: true, batch_number: true, expiration_date: true } },
    },
  },
  sale_payments: {
    include: {
      payment_methods: { select: { id: true, name: true, requires_reference: true } },
    },
  },
};

export async function list(req, res) {
  const { status, receipt_type, customer_id, user_id, start_date, end_date, search, page, limit } =
    req.validQuery;

  const where = {
    ...(status && { status }),
    ...(receipt_type && { receipt_type }),
    ...(customer_id && { customer_id }),
    ...(user_id && { user_id }),
    ...((start_date || end_date) && {
      sale_date: {
        ...(start_date && { gte: start_date }),
        ...(end_date && { lte: end_date }),
      },
    }),
    ...(search && {
      OR: [
        { receipt_number: { contains: search, mode: 'insensitive' } },
        { customers: { full_name: { contains: search, mode: 'insensitive' } } },
        { customers: { document_number: { contains: search, mode: 'insensitive' } } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.sales.findMany({
      where,
      include: {
        customers: { select: { id: true, document_type: true, document_number: true, full_name: true } },
        seller: { select: { id: true, username: true, first_name: true, last_name: true } },
        _count: { select: { sale_items: true, sale_payments: true } },
      },
      orderBy: { sale_date: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.sales.count({ where }),
  ]);

  res.json({
    data: items,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

export async function getOne(req, res) {
  const sale = await prisma.sales.findUnique({
    where: { id: req.params.id },
    include: saleInclude,
  });
  if (!sale) throw new HttpError(404, 'Venta no encontrada');
  res.json(sale);
}

export async function create(req, res) {
  const { receipt_type, customer_id, discount, notes, items, payments } = req.body;

  if (receipt_type === 'invoice' && !customer_id) {
    throw new HttpError(400, 'Las facturas requieren seleccionar un cliente');
  }

  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const createdSale = await prisma.$transaction(async (tx) => {
    if (customer_id) {
      const customer = await tx.customers.findUnique({ where: { id: customer_id } });
      if (!customer) throw new HttpError(400, 'El cliente indicado no existe');
    }

    let settings = await tx.store_settings.findFirst();
    if (!settings) {
      settings = await tx.store_settings.create({ data: { store_name: 'Tienda Natural' } });
    }
    const vatRate = Number(settings.vat_rate);

    const counterField = receipt_type === 'invoice' ? 'invoice_counter' : 'ticket_counter';
    const prefix =
      receipt_type === 'invoice' ? settings.invoice_prefix || 'F-' : settings.ticket_prefix || 'T-';

    const updatedSettings = await tx.store_settings.update({
      where: { id: settings.id },
      data: { [counterField]: { increment: 1 } },
    });
    const nextNumber = updatedSettings[counterField];
    const receiptNumber = `${prefix}${String(nextNumber).padStart(6, '0')}`;

    let saleSubtotal = 0;
    let saleTotalTax = 0;
    const saleItemsData = [];

    for (const item of items) {
      const product = await tx.products.findUnique({ where: { id: item.product_id } });
      if (!product || !product.is_active) {
        throw new HttpError(400, `Producto ${item.product_id} no existe o esta inactivo`);
      }

      const unitPrice = Number(product.sale_price);
      const itemTaxRate = product.applies_vat ? vatRate : 0;

      // Asignacion de lotes: especifico si se envia batch_id, o automatico por FEFO
      const allocations = [];
      if (item.batch_id) {
        const batch = await tx.batches.findUnique({ where: { id: item.batch_id } });
        if (!batch || batch.product_id !== product.id) {
          throw new HttpError(400, `Lote invalido para el producto "${product.name}"`);
        }
        if (batch.status !== 'available' || batch.current_stock < item.quantity) {
          throw new HttpError(
            409,
            `Stock insuficiente en el lote ${batch.batch_number} de "${product.name}"`,
          );
        }
        if (batch.expiration_date && batch.expiration_date < todayStart) {
          throw new HttpError(409, `El lote ${batch.batch_number} de "${product.name}" esta vencido`);
        }
        allocations.push({ batch, qty: item.quantity });
      } else {
        const candidateBatches = await tx.batches.findMany({
          where: {
            product_id: product.id,
            status: 'available',
            current_stock: { gt: 0 },
            OR: [{ expiration_date: null }, { expiration_date: { gte: todayStart } }],
          },
          orderBy: [{ expiration_date: 'asc' }, { entry_date: 'asc' }, { id: 'asc' }],
        });

        let remaining = item.quantity;
        for (const batch of candidateBatches) {
          if (remaining <= 0) break;
          const take = Math.min(batch.current_stock, remaining);
          allocations.push({ batch, qty: take });
          remaining -= take;
        }
        if (remaining > 0) {
          throw new HttpError(
            409,
            `Stock disponible no vencido insuficiente para "${product.name}" (faltan ${remaining})`,
          );
        }
      }

      for (const { batch, qty } of allocations) {
        const nextStock = batch.current_stock - qty;
        const decremented = await tx.batches.updateMany({
          where: {
            id: batch.id,
            status: 'available',
            current_stock: { gte: qty },
          },
          data: {
            current_stock: { decrement: qty },
            ...(nextStock === 0 && { status: 'depleted' }),
          },
        });
        if (decremented.count === 0) {
          throw new HttpError(
            409,
            `El stock del lote ${batch.batch_number} de "${product.name}" cambio durante la venta. Reintenta.`,
          );
        }

        const lineSubtotal = round2(unitPrice * qty);
        const lineTax = round2(lineSubtotal * (itemTaxRate / 100));
        const lineTotal = round2(lineSubtotal + lineTax);

        saleSubtotal = round2(saleSubtotal + lineSubtotal);
        saleTotalTax = round2(saleTotalTax + lineTax);

        saleItemsData.push({
          product_id: product.id,
          batch_id: batch.id,
          quantity: qty,
          unit_price: unitPrice,
          tax_rate: itemTaxRate,
          subtotal: lineSubtotal,
          tax_amount: lineTax,
          line_total: lineTotal,
        });
      }

      const updatedProduct = await tx.products.update({
        where: { id: product.id },
        data: { current_stock: { decrement: item.quantity } },
      });
      await syncProductStockAlert(tx, updatedProduct);
    }

    const grossTotal = round2(saleSubtotal + saleTotalTax);
    const discountAmount = round2(discount);
    if (discountAmount > grossTotal) {
      throw new HttpError(400, 'El descuento no puede superar el total de la venta');
    }
    const saleTotal = round2(grossTotal - discountAmount);

    // Validar pagos
    let paymentsSum = 0;
    const salePaymentsData = [];
    for (const p of payments) {
      const method = await tx.payment_methods.findUnique({ where: { id: p.payment_method_id } });
      if (!method || !method.is_active) {
        throw new HttpError(400, `Metodo de pago ${p.payment_method_id} invalido o inactivo`);
      }
      if (method.requires_reference && !p.reference) {
        throw new HttpError(400, `El metodo de pago "${method.name}" requiere numero de referencia`);
      }
      const amount = round2(p.amount);
      const received = p.amount_received !== undefined ? round2(p.amount_received) : null;
      if (received !== null && received < amount) {
        throw new HttpError(400, `El monto recibido en "${method.name}" es menor al monto a pagar`);
      }
      const changeAmount = received !== null ? round2(received - amount) : 0;

      paymentsSum = round2(paymentsSum + amount);
      salePaymentsData.push({
        payment_method_id: method.id,
        amount,
        amount_received: received,
        change_amount: changeAmount,
        reference: p.reference || null,
        bank: p.bank || null,
      });
    }

    if (Math.abs(paymentsSum - saleTotal) > 0.01) {
      throw new HttpError(
        400,
        `La suma de los pagos (${paymentsSum.toFixed(2)}) debe coincidir con el total (${saleTotal.toFixed(2)})`,
      );
    }

    return tx.sales.create({
      data: {
        receipt_number: receiptNumber,
        receipt_type,
        customer_id: customer_id || null,
        user_id: req.user.id,
        subtotal: saleSubtotal,
        discount: discountAmount,
        total_tax: saleTotalTax,
        total: saleTotal,
        notes: notes || null,
        sale_items: { create: saleItemsData },
        sale_payments: { create: salePaymentsData },
      },
      include: saleInclude,
    });
  });

  await audit(req, {
    action: 'create',
    module: 'sales',
    affectedTable: 'sales',
    recordId: createdSale.id,
    newValues: {
      receipt_number: createdSale.receipt_number,
      total: createdSale.total,
      items_count: createdSale.sale_items.length,
    },
    description: `Registro venta ${createdSale.receipt_number}`,
  });

  res.status(201).json(createdSale);
}

export async function voidSale(req, res) {
  const { void_reason } = req.body;
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const voided = await prisma.$transaction(async (tx) => {
    const sale = await tx.sales.findUnique({
      where: { id: req.params.id },
      include: { sale_items: true },
    });
    if (!sale) throw new HttpError(404, 'Venta no encontrada');
    if (sale.status === 'voided') throw new HttpError(409, 'La venta ya esta anulada');

    for (const item of sale.sale_items) {
      const batch = await tx.batches.findUnique({ where: { id: item.batch_id } });
      if (batch) {
        const isExpired = Boolean(batch.expiration_date && batch.expiration_date < todayStart);
        let nextStatus = batch.status;
        if (batch.status === 'depleted') {
          nextStatus = isExpired ? 'expired' : 'available';
        } else if (batch.status === 'available' && isExpired) {
          nextStatus = 'expired';
        }
        await tx.batches.update({
          where: { id: batch.id },
          data: {
            current_stock: { increment: item.quantity },
            status: nextStatus,
          },
        });
      }

      const updatedProduct = await tx.products.update({
        where: { id: item.product_id },
        data: { current_stock: { increment: item.quantity } },
      });
      await syncProductStockAlert(tx, updatedProduct);
    }

    return tx.sales.update({
      where: { id: sale.id },
      data: {
        status: 'voided',
        voided_by: req.user.id,
        voided_at: new Date(),
        void_reason,
      },
      include: saleInclude,
    });
  });

  await audit(req, {
    action: 'void',
    module: 'sales',
    affectedTable: 'sales',
    recordId: voided.id,
    newValues: { void_reason },
    description: `Anulo venta ${voided.receipt_number}: ${void_reason}`,
  });

  res.json(voided);
}
