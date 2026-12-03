/**
 * Valida con Zod. Uso:
 *   validate({ body: miSchema, params: otroSchema, query: otroMas })
 * - body y params se reemplazan por los datos ya validados/convertidos (req.body, req.params)
 * - query queda en req.validQuery (en Express 5 req.query es de solo lectura)
 * Si algo falla, el errorHandler responde 400 con el detalle de cada campo.
 */
export const validate = (schemas) => (req, res, next) => {
  for (const key of ['params', 'query', 'body']) {
    if (!schemas[key]) continue;
    const result = schemas[key].safeParse(req[key]);
    if (!result.success) return next(result.error);
    if (key === 'query') req.validQuery = result.data;
    else req[key] = result.data;
  }
  next();
};
