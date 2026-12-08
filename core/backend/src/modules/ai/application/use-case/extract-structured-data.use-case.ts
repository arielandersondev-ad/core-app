import { Injectable, Logger } from '@nestjs/common';
import { AiError, type AiErrorCode } from '../ai-error.js';
import { findAiFeature } from '../ai-feature-registry.js';
import { outputSchemaViolation } from '../output-schema.js';
import { AiExtractionSettings } from '../ports/ai-extraction-settings.js';
import { AiRateLimiter } from '../ports/ai-rate-limiter.js';
import { TextExtractionProvider, type TextExtractionUsage } from '../ports/text-extraction.provider.js';

export type ExtractStructuredDataInput = {
  featureKey: string;
  organizationId: string;
  membershipId: string;
  instructions: string;
  text: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
};

export type ExtractStructuredDataResult = {
  result: Record<string, unknown>;
  usage: TextExtractionUsage;
  model: string;
};

const MINUTE_MS = 60_000;
/** Margen mínimo restante para probar un proveedor de respaldo. */
export const MIN_FALLBACK_BUDGET_MS = 1_500;
/** Segundos sugeridos al cliente cuando todos los proveedores están saturados. */
const PROVIDERS_BUSY_RETRY_AFTER_SECONDS = 5;

type ProviderAttempt = { model: string; outcome: AiErrorCode; providerStatus?: number };

/** Fallo del proveedor que justifica probar otro: saturación (429), 5xx, red o timeout. */
function isTransientProviderFailure(error: AiError): boolean {
  if (error.code === 'AI_PROVIDER_TIMEOUT') return true;
  if (error.code !== 'AI_PROVIDER_ERROR') return false;
  const status = error.providerStatus;
  return status === undefined || status === 429 || status >= 500;
}

function isSaturation(attempt: ProviderAttempt): boolean {
  const status = attempt.providerStatus;
  return status !== undefined && (status === 429 || status >= 500);
}
/** Tope del esquema serializado: evita prompts gigantes a costa del proveedor. */
export const MAX_JSON_SCHEMA_CHARS = 16_000;

/**
 * Extracción estructurada genérica (HAG-146): el vertical envía instrucciones, texto y un
 * JSON Schema; Core aplica la lista de funcionalidades, sus límites y valida la salida.
 * Los logs solo llevan metadatos (funcionalidad, organización, membresía, modelo, tokens,
 * latencia y resultado), nunca el texto ni la salida.
 */
@Injectable()
export class ExtractStructuredDataUseCase {
  /** Público para que los tests puedan observar los logs. */
  logger: Pick<Logger, 'log' | 'warn'> = new Logger(ExtractStructuredDataUseCase.name);

  constructor(
    private readonly settings: AiExtractionSettings,
    private readonly provider: TextExtractionProvider,
    private readonly rateLimiter: AiRateLimiter,
  ) {}

  async execute(
    input: ExtractStructuredDataInput,
    now: () => number = Date.now,
  ): Promise<ExtractStructuredDataResult> {
    const startedAt = now();
    const models = [this.settings.model, ...(this.settings.fallbackModels ?? [])];
    const totalBudgetMs = this.settings.totalBudgetMs ?? Number.POSITIVE_INFINITY;
    let model = models[0];
    let usage: TextExtractionUsage | undefined;
    const attempts: ProviderAttempt[] = [];
    const log = (outcome: 'ok' | AiErrorCode, providerStatus?: number) => {
      const entry = {
        event: 'ai.extract',
        outcome,
        featureKey: input.featureKey,
        organizationId: input.organizationId,
        membershipId: input.membershipId,
        model,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        latencyMs: now() - startedAt,
        ...(providerStatus === undefined ? {} : { providerStatus }),
        // HAG-158: intentos fallidos por proveedor (solo metadatos), si hubo alguno.
        ...(attempts.length > 0 ? { failedAttempts: attempts } : {}),
      };
      if (outcome === 'ok') this.logger.log(entry);
      else this.logger.warn(entry);
    };

    try {
      const feature = findAiFeature(input.featureKey);
      if (!feature) throw new AiError('AI_FEATURE_UNKNOWN');
      if (input.text.length > feature.maxInputChars) throw new AiError('AI_INPUT_TOO_LONG');
      if (JSON.stringify(input.jsonSchema).length > MAX_JSON_SCHEMA_CHARS) {
        throw new AiError('AI_INPUT_TOO_LONG', 'El esquema JSON supera el tamaño permitido.');
      }
      if (!this.settings.enabled) throw new AiError('AI_DISABLED');

      const decision = this.rateLimiter.consume(
        [
          {
            key: `${input.featureKey}:membership:${input.membershipId}`,
            limit: feature.perMembershipPerMinute,
            windowMs: MINUTE_MS,
          },
          {
            key: `${input.featureKey}:organization:${input.organizationId}`,
            limit: feature.perOrganizationPerMinute,
            windowMs: MINUTE_MS,
          },
        ],
        startedAt,
      );
      if (!decision.allowed) {
        throw new AiError('AI_RATE_LIMITED', undefined, decision.retryAfterSeconds);
      }

      const request = {
        instructions: input.instructions,
        text: input.text,
        jsonSchema: input.jsonSchema,
        schemaName: input.schemaName,
        maxOutputTokens: feature.maxOutputTokens,
        ...(feature.reasoningEffort ? { reasoningEffort: feature.reasoningEffort } : {}),
      };

      // HAG-158: cada modelo tiene su proveedor fijado; un fallo transitorio (saturación,
      // 5xx, red o timeout) pasa al siguiente mientras quede tiempo. Un error definitivo
      // (credenciales, petición inválida, salida inválida) no se reintenta.
      let extraction: Awaited<ReturnType<TextExtractionProvider['extract']>> | undefined;
      for (const [index, candidate] of models.entries()) {
        model = candidate;
        try {
          extraction = await this.provider.extract({ ...request, model: candidate });
          break;
        } catch (error) {
          const aiError = error instanceof AiError ? error : new AiError('AI_PROVIDER_ERROR');
          attempts.push(toAttempt(candidate, aiError));
          if (!isTransientProviderFailure(aiError)) throw aiError;
          const isLast = index === models.length - 1;
          const remainingMs = totalBudgetMs - (now() - startedAt);
          if (isLast || remainingMs < MIN_FALLBACK_BUDGET_MS) {
            // Alguno saturado (429/5xx): «inténtalo en unos segundos»; si no, el último fallo.
            if (!attempts.some(isSaturation)) throw aiError;
            throw new AiError(
              'AI_PROVIDER_UNAVAILABLE',
              undefined,
              PROVIDERS_BUSY_RETRY_AFTER_SECONDS,
              aiError.providerStatus,
            );
          }
        }
      }
      if (!extraction) throw new AiError('AI_PROVIDER_ERROR');
      usage = extraction.usage;

      if (outputSchemaViolation(extraction.json, input.jsonSchema) !== null) {
        throw new AiError('AI_INVALID_OUTPUT');
      }

      log('ok');
      return { result: extraction.json as Record<string, unknown>, usage, model };
    } catch (error) {
      const aiError = error instanceof AiError ? error : new AiError('AI_PROVIDER_ERROR');
      log(aiError.code, aiError.providerStatus);
      throw aiError;
    }
  }
}

function toAttempt(model: string, error: AiError): ProviderAttempt {
  return {
    model,
    outcome: error.code,
    ...(error.providerStatus === undefined ? {} : { providerStatus: error.providerStatus }),
  };
}
