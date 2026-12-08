/** Ventana de límite: como mucho `limit` usos por `windowMs` para la clave. */
export type AiRateLimitWindow = { key: string; limit: number; windowMs: number };

export type AiRateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Límite de uso de la IA (HAG-146). Se consumen todas las ventanas a la vez o ninguna: una
 * petición rechazada no gasta el cupo de las demás claves (p. ej. la organización).
 */
export abstract class AiRateLimiter {
  abstract consume(windows: AiRateLimitWindow[], now?: number): AiRateLimitDecision;
}
