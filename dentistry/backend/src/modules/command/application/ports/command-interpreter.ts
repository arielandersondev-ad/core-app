/** Petición de interpretación que se envía a la IA de Core. */
export type CommandInterpretationRequest = {
  organizationId: string;
  membershipId: string;
  instructions: string;
  /** Texto del usuario: va solo como mensaje del usuario y nunca se registra en logs. */
  text: string;
  jsonSchema: Record<string, unknown>;
};

/**
 * `unavailable`: la IA no está configurada o Core la tiene deshabilitada (503).
 * `rate_limited`: Core aplicó su límite de uso (429).
 * `busy`: todos los proveedores de IA están saturados (Core 503 AI_PROVIDER_UNAVAILABLE).
 * `failed`: cualquier otro fallo (red, timeout, error o salida inválida) (502).
 */
export type CommandInterpreterFailure = 'unavailable' | 'rate_limited' | 'busy' | 'failed';

export class CommandInterpreterError extends Error {
  constructor(readonly reason: CommandInterpreterFailure) {
    super(`Interpretación de comando: ${reason}`);
    this.name = 'CommandInterpreterError';
  }
}

export abstract class CommandInterpreter {
  /** Salida cruda del modelo (`result` de Core); se valida después. */
  abstract interpret(request: CommandInterpretationRequest): Promise<unknown>;
}
