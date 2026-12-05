/** Nombre visible de una persona de Core, tal como lo muestra Dentistry. */
export function memberDisplayName(user: { firstName: string; lastName: string }): string {
  return `${user.firstName} ${user.lastName}`.trim();
}

/** Autor de un registro (quién cobró, quién anuló); `displayName` es `null` si ya no se encuentra. */
export type MemberRef = {
  membershipId: string;
  displayName: string | null;
};
