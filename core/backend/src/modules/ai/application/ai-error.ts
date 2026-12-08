/**
 * Errores del módulo de IA (HAG-146). Los mensajes nunca incluyen el texto de entrada, la
 * salida del modelo ni credenciales: solo el motivo. La capa HTTP los traduce a su estado.
 */
export type AiErrorCode =
  | 'AI_FEATURE_UNKNOWN'
  | 'AI_INPUT_TOO_LONG'
  | 'AI_RATE_LIMITED'
  | 'AI_DISABLED'
  | 'AI_PROVIDER_ERROR'
  | 'AI_PROVIDER_TIMEOUT'
  | 'AI_PROVIDER_UNAVAILABLE'
  | 'AI_INVALID_OUTPUT';

const DEFAULT_MESSAGES: Record<AiErrorCode, string> = {
  AI_FEATURE_UNKNOWN: 'Funcionalidad de IA desconocida.',
  AI_INPUT_TOO_LONG: 'El texto supera la longitud permitida para esta funcionalidad.',
  AI_RATE_LIMITED: 'Demasiadas solicitudes de IA. Espera un momento e inténtalo de nuevo.',
  AI_DISABLED: 'La IA no está configurada en este entorno.',
  AI_PROVIDER_ERROR: 'El proveedor de IA no respondió correctamente.',
  AI_PROVIDER_TIMEOUT: 'El proveedor de IA tardó demasiado en responder.',
  AI_PROVIDER_UNAVAILABLE: 'Los proveedores de IA están saturados. Inténtalo en unos segundos.',
  AI_INVALID_OUTPUT: 'La respuesta del modelo no cumple el esquema solicitado.',
};

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string = DEFAULT_MESSAGES[code],
    /** AI_RATE_LIMITED y AI_PROVIDER_UNAVAILABLE: segundos sugeridos antes de reintentar. */
    readonly retryAfterSeconds?: number,
    /** Estado HTTP del proveedor, para los logs (nunca su cuerpo). */
    readonly providerStatus?: number,
  ) {
    super(message);
    this.name = 'AiError';
  }
}
