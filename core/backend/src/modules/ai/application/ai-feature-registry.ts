/**
 * Funcionalidades de IA admitidas (HAG-146). Core no conoce los intents de cada vertical:
 * solo qué claves existen y sus límites. Añadir una funcionalidad es añadir una entrada aquí.
 */
export type AiReasoningEffort = 'low' | 'medium' | 'high';

export type AiFeatureLimits = {
  /** Longitud máxima del texto del usuario, en caracteres. */
  maxInputChars: number;
  /** Tope de tokens de salida que se pide al proveedor. */
  maxOutputTokens: number;
  /**
   * Esfuerzo de razonamiento para modelos que razonan (gpt-oss). El razonamiento cuenta dentro
   * de `maxOutputTokens`; sin limitarlo la salida puede cortarse. Omitir para modelos sin él.
   */
  reasoningEffort?: AiReasoningEffort;
  perMembershipPerMinute: number;
  perOrganizationPerMinute: number;
};

export const AI_FEATURES: Readonly<Record<string, Readonly<AiFeatureLimits>>> = Object.freeze({
  'dentistry.command-palette': Object.freeze({
    maxInputChars: 300,
    maxOutputTokens: 1000,
    reasoningEffort: 'low',
    perMembershipPerMinute: 20,
    perOrganizationPerMinute: 120,
  }),
});

/** Límites de la funcionalidad o `null` si la clave no está registrada. */
export function findAiFeature(featureKey: string): Readonly<AiFeatureLimits> | null {
  // `hasOwn` evita resolver claves heredadas como `constructor` o `__proto__`.
  return Object.hasOwn(AI_FEATURES, featureKey) ? AI_FEATURES[featureKey] : null;
}
