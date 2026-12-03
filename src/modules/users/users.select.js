// Campos de usuario que SI se pueden devolver al cliente (nunca password_hash)
export const safeUserSelect = {
  id: true,
  role_id: true,
  national_id: true,
  first_name: true,
  last_name: true,
  username: true,
  email: true,
  phone: true,
  status: true,
  approved_by: true,
  approval_date: true,
  last_login: true,
  created_at: true,
};
