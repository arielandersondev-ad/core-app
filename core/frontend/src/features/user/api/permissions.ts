/**
 * Permisos de Core que la interfaz consulta para mostrar u ocultar acciones. Solo es una
 * ayuda visual: el backend decide.
 */
export const USER_PERMISSIONS = {
  passwordReset: 'users:password:reset',
  /** Suspender, reactivar y dar de baja membresías (HAG-130). */
  update: 'users:update',
} as const;
