/**
 * Permisos de Core que la interfaz consulta para mostrar u ocultar acciones de
 * organizaciones y sucursales. Solo es una ayuda visual: el backend decide.
 */
export const ORGANIZATION_PERMISSIONS = {
  /** Desactivar y reactivar sucursales (HAG-142). */
  branchUpdate: 'branches:update',
} as const;
