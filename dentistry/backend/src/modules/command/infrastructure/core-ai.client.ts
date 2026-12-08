import { Logger } from '@nestjs/common';
import type { CoreInternalConfig } from '../../../config/core-internal-env.js';
import { COMMAND_FEATURE_KEY, COMMAND_SCHEMA_NAME } from '../application/command-prompt.js';
import {
  CommandInterpreter,
  CommandInterpreterError,
  type CommandInterpretationRequest,
} from '../application/ports/command-interpreter.js';

export const CORE_AI_TIMEOUT_MS = 10_000;

type Fetch = typeof fetch;

/**
 * Cliente de `POST /internal/ai/extract` de Core (HAG-146). Autentica con el
 * secreto servicio→servicio. Nunca registra el texto del usuario ni la salida:
 * solo el estado HTTP y el código de error de Core.
 */
export class CoreAiClient extends CommandInterpreter {
  private readonly logger = new Logger('CoreAiClient');

  constructor(
    private readonly config: CoreInternalConfig | null,
    private readonly fetchImpl: Fetch = fetch,
    private readonly timeoutMs: number = CORE_AI_TIMEOUT_MS,
  ) {
    super();
  }

  async interpret(request: CommandInterpretationRequest): Promise<unknown> {
    if (!this.config) throw new CommandInterpreterError('unavailable');

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.baseUrl}/internal/ai/extract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-service-secret': this.config.secret,
        },
        body: JSON.stringify({
          featureKey: COMMAND_FEATURE_KEY,
          organizationId: request.organizationId,
          membershipId: request.membershipId,
          instructions: request.instructions,
          text: request.text,
          schemaName: COMMAND_SCHEMA_NAME,
          jsonSchema: request.jsonSchema,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch (error) {
      const timeout = error instanceof Error && error.name === 'TimeoutError';
      this.logger.warn(`Core AI no respondió (${timeout ? 'timeout' : 'error de red'})`);
      throw new CommandInterpreterError('failed');
    }

    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const code = isRecord(body) && typeof body.code === 'string' ? body.code : 'sin código';
      this.logger.warn(`Core AI respondió ${response.status} (${code})`);
      if (response.status === 429) throw new CommandInterpreterError('rate_limited');
      // HAG-158: proveedores saturados es temporal; distinto de IA no configurada.
      if (response.status === 503 && code === 'AI_PROVIDER_UNAVAILABLE') throw new CommandInterpreterError('busy');
      if (response.status === 503) throw new CommandInterpreterError('unavailable');
      throw new CommandInterpreterError('failed');
    }
    if (!isRecord(body) || !isRecord(body.result)) {
      this.logger.warn('Core AI devolvió una respuesta sin result');
      throw new CommandInterpreterError('failed');
    }
    return body.result;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
