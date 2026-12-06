/** Lo mínimo de GET /auth/me que la interfaz necesita para decidir qué mostrar. */
export type CurrentSession = {
  userId: string;
  permissions: string[];
};
