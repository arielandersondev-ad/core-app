import type { AiReasoningEffort } from '../ai-feature-registry.js';

export type TextExtractionRequest = {
  model: string;
  /** Instrucciones del sistema que envía el llamador. */
  instructions: string;
  /** Texto del usuario. Nunca debe aparecer en logs ni en mensajes de error. */
  text: string;
  /** JSON Schema que debe cumplir la salida. */
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
  /** Solo se envía al proveedor cuando está definido. */
  reasoningEffort?: AiReasoningEffort;
  signal?: AbortSignal;
};

export type TextExtractionUsage = { inputTokens: number; outputTokens: number };

export type TextExtractionResult = { json: unknown; usage: TextExtractionUsage };

/**
 * Proveedor de inferencia que extrae datos estructurados de un texto (HAG-146). Las
 * implementaciones traducen sus fallos a `AiError` (AI_PROVIDER_ERROR, AI_PROVIDER_TIMEOUT,
 * AI_INVALID_OUTPUT, AI_DISABLED) sin incluir el texto ni credenciales.
 */
export abstract class TextExtractionProvider {
  abstract extract(request: TextExtractionRequest): Promise<TextExtractionResult>;
}
