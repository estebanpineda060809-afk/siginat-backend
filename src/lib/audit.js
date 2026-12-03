import { prisma } from './prisma.js';

// Registra un evento en audit_log. Nunca debe tumbar la peticion si falla.
export async function audit(
  req,
  {
    userId = null,
    attemptedUsername = null,
    action,
    module,
    affectedTable = null,
    recordId = null,
    description = null,
    oldValues = null,
    newValues = null,
  },
) {
  try {
    await prisma.audit_log.create({
      data: {
        user_id: userId ?? req.user?.id ?? null,
        attempted_username: attemptedUsername,
        action,
        module,
        affected_table: affectedTable,
        record_id: recordId,
        old_values: oldValues ? JSON.stringify(oldValues) : null,
        new_values: newValues ? JSON.stringify(newValues) : null,
        description,
        ip_address: req.ip ? req.ip.slice(0, 45) : null,
        browser: req.headers['user-agent'] ? req.headers['user-agent'].slice(0, 150) : null,
      },
    });
  } catch (e) {
    console.error('No se pudo escribir en audit_log:', e.message);
  }
}
