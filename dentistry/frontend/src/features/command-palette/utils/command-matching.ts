/** Comparaciones de nombres dictados (sin distinguir mayúsculas ni tildes). */

/** "  Dra. MÁRQUEZ " → "dra marquez". */
export function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim();
}

/** Tratamientos y muletillas que se dicen junto al nombre pero no forman parte de él. */
const NAME_FILLERS = new Set(["dr", "dra", "doctor", "doctora", "odontologo", "odontologa", "lic", "licenciado", "licenciada", "con", "el", "la"]);

function nameTokens(value: string): string[] {
  return normalizeForMatch(value)
    .split(" ")
    .filter((token) => token && !NAME_FILLERS.has(token));
}

export type PractitionerOption = { membershipId: string; displayName: string };

/**
 * Profesional dictado → membresía. Todas las palabras dictadas deben coincidir
 * con el inicio de alguna palabra del nombre; solo una coincidencia única se
 * acepta, si no queda sin asignar para que el usuario elija.
 */
export function matchPractitioner<T extends PractitionerOption>(
  spokenName: string | null | undefined,
  practitioners: readonly T[],
): T | null {
  const tokens = spokenName ? nameTokens(spokenName) : [];
  if (tokens.length === 0) return null;
  const matches = practitioners.filter((practitioner) => {
    const words = normalizeForMatch(practitioner.displayName).split(" ");
    return tokens.every((token) => words.some((word) => word.startsWith(token)));
  });
  return matches.length === 1 ? matches[0] : null;
}

/** "Juan Carlos Pérez Rojas" → nombre "Juan", apellido "Carlos Pérez Rojas" (el usuario lo corrige en el alta). */
export function splitPatientName(name: string | null | undefined): { firstName?: string; lastName?: string } {
  const words = name?.replace(/\s+/g, " ").trim().split(" ").filter(Boolean) ?? [];
  if (words.length === 0) return {};
  return { firstName: words[0], ...(words.length > 1 ? { lastName: words.slice(1).join(" ") } : {}) };
}
