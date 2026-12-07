/** Lo mínimo de GET /auth/me que la interfaz necesita para decidir qué mostrar. */
export type CurrentSession = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  /** Organización de la membresía con la que se inició sesión. */
  organizationId: string | null;
  permissions: string[];
};
