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
    const model = this.settings.model;
    let usage: TextExtractionUsage | undefined;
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

      const extraction = await this.provider.extract({
        model,
        instructions: input.instructions,
        text: input.text,
        jsonSchema: input.jsonSchema,
        schemaName: input.schemaName,
        maxOutputTokens: feature.maxOutputTokens,
        ...(feature.reasoningEffort ? { reasoningEffort: feature.reasoningEffort } : {}),
      });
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
