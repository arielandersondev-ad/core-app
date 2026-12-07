/**
 * Configuración de la IA (HAG-146). Opcional: sin `HF_TOKEN` el módulo arranca y responde
 * AI_DISABLED. Se lee de `process.env` al usarse (no al importar) para poder probarla.
 */

type Env = Record<string, string | undefined>;

/** Modelo por defecto con el proveedor fijado (`:deepinfra`): sin sufijo el router elige. */
export const DEFAULT_AI_EXTRACT_MODEL = 'openai/gpt-oss-20b:deepinfra';
export const DEFAULT_AI_TIMEOUT_MS = 8_000;
const MAX_AI_TIMEOUT_MS = 60_000;
/** `organizacion/modelo:proveedor`: el sufijo de proveedor es obligatorio. */
const PINNED_MODEL_PATTERN = /^[\w.-]+\/[\w.-]+:[\w.-]+$/;

export type AiConfig = {
  /** Token de Hugging Face, o `null` si la IA está apagada. Nunca se registra. */
  token: string | null;
  model: string;
  timeoutMs: number;
};

export function aiConfig(env: Env = process.env): AiConfig {
  const model = env.AI_EXTRACT_MODEL?.trim() || DEFAULT_AI_EXTRACT_MODEL;
  if (!PINNED_MODEL_PATTERN.test(model)) {
    throw new Error('Configuración: AI_EXTRACT_MODEL debe tener la forma organizacion/modelo:proveedor');
  }

  const rawTimeout = env.AI_TIMEOUT_MS?.trim() || String(DEFAULT_AI_TIMEOUT_MS);
  const timeoutMs = Number(rawTimeout);
  if (!/^[1-9]\d*$/.test(rawTimeout) || timeoutMs > MAX_AI_TIMEOUT_MS) {
    throw new Error(`Configuración: AI_TIMEOUT_MS debe ser un entero entre 1 y ${MAX_AI_TIMEOUT_MS}`);
  }

  return { token: env.HF_TOKEN?.trim() || null, model, timeoutMs };
}
