import { COMMAND_CATALOG, type ActionIntent } from '../domain/command-catalog.js';

/**
 * Filtro previo determinista de la paleta (HAG-152). Antes de gastar una
 * llamada a la IA de Core se comprueba que el texto contenga alguna raíz
 * (`triggers` del catálogo) de una acción PERMITIDA. Es deliberadamente
 * permisivo: solo pretende descartar charla evidente ("hola", "gracias",
 * "¿qué hora es?"); la decisión fina sigue siendo del modelo.
 */

/** Minúsculas, sin tildes ni signos, espacios colapsados: "¿Abre la FICHA?" → "abre la ficha". */
export function normalizeCommandText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Un trigger coincide al inicio de una palabra. Si termina en espacio, la
 * palabra debe terminar ahí ("ver " no coincide con "verde"). Los triggers
 * de varias palabras ("estado de cuenta") se buscan tal cual.
 */
function containsTrigger(paddedText: string, trigger: string): boolean {
  return paddedText.includes(` ${trigger}`);
}

/** Acciones permitidas cuyas raíces aparecen en el texto, en el orden de `allowed`. */
export function matchingIntents(text: string, allowed: readonly ActionIntent[]): ActionIntent[] {
  // Espacios al principio y al final para que "inicio/fin de palabra" sea un espacio.
  const padded = ` ${normalizeCommandText(text)} `;
  return allowed.filter((intent) =>
    COMMAND_CATALOG[intent].triggers.some((trigger) => containsTrigger(padded, trigger)),
  );
}

/** true si merece la pena consultar al modelo. */
export function passesCommandPrefilter(text: string, allowed: readonly ActionIntent[]): boolean {
  return matchingIntents(text, allowed).length > 0;
}
