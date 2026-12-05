/**
 * Nombres de membresías de Core por id, sin FK cruzadas. A diferencia del
 * directorio de profesionales, no filtra por estado ni por permiso: sirve para
 * mostrar el autor de un registro histórico aunque hoy esté inactivo.
 */
export abstract class MemberDirectory {
  /** Mapa membershipId → nombre visible; los ids ajenos a la organización no aparecen. */
  abstract displayNames(
    organizationId: string,
    membershipIds: readonly string[],
  ): Promise<Map<string, string>>;
}
