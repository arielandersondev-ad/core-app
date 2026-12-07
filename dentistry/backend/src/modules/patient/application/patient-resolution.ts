/**
 * Reglas puras de `GET /patients/resolve`: cómo se interpretan el nombre y el
 * documento que llegan de la paleta de comandos y cómo se enmascaran los datos
 * sensibles de los candidatos.
 */

export const MAX_RESOLVE_NAME_LENGTH = 100;
export const MAX_RESOLVE_DOCUMENT_LENGTH = 20;
export const MAX_RESOLVE_TOKENS = 4;
export const MIN_RESOLVE_TOKEN_LENGTH = 2;
export const RESOLVE_CANDIDATE_LIMIT = 5;

/** Minúsculas y sin diacríticos: "Pérez Núñez" → "perez nunez". */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Palabras del nombre (plegadas) que deben aparecer todas en `firstName` o
 * `lastName`. Se descartan las de menos de 2 caracteres y se usan hasta 4.
 */
export function nameTokens(name: string | undefined): string[] {
  if (!name) return [];
  return foldText(name)
    .split(/[\s,.;:]+/)
    .filter((token) => token.length >= MIN_RESOLVE_TOKEN_LENGTH)
    .slice(0, MAX_RESOLVE_TOKENS);
}

/** Solo letras y dígitos, en mayúsculas: "9.167-738 lp" → "9167738LP". */
export function normalizeDocumentNumber(value: string | null | undefined): string {
  return (value ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

/** Deja visibles los 3 últimos caracteres; los valores de 3 o menos se ocultan enteros. */
export function maskTrailing(value: string | null | undefined): string | null {
  const compact = value?.trim();
  if (!compact) return null;
  const visible = compact.length > 3 ? compact.slice(-3) : '';
  return '*'.repeat(compact.length - visible.length) + visible;
}
