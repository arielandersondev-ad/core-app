import type { CurrentSession } from "@/infrastructure/auth/session";

export class SessionContextChangedError extends Error {
  constructor() {
    super("La sesión cambió de cuenta, organización o sucursal. Vuelve a la sucursal original o recarga la página antes de guardar este formulario.");
    this.name = "SessionContextChangedError";
  }
}

export function assertSameSessionContext(expected: CurrentSession, current: CurrentSession): void {
  if (
    current?.user?.id !== expected.user.id ||
    current?.context?.organizationId !== expected.context.organizationId ||
    current?.context?.membershipId !== expected.context.membershipId ||
    // HAG-103: un formulario abierto en una sucursal no se guarda en otra tras cambiar de sucursal.
    current?.context?.branchIds?.[0] !== expected.context.branchIds?.[0]
  ) throw new SessionContextChangedError();
}
