import { Module } from '@nestjs/common';
import { InternalServiceGuard } from '../../common/http/internal-service.guard.js';
import { AiExtractionSettings } from './application/ports/ai-extraction-settings.js';
import { AiRateLimiter } from './application/ports/ai-rate-limiter.js';
import { TextExtractionProvider } from './application/ports/text-extraction.provider.js';
import { ExtractStructuredDataUseCase } from './application/use-case/extract-structured-data.use-case.js';
import { aiConfig, DEFAULT_AI_TOTAL_BUDGET_MS, type AiConfig } from './infrastructure/ai.config.js';
import { HuggingFaceExtractionProvider } from './infrastructure/hugging-face-extraction.provider.js';
import { InMemoryAiRateLimiter } from './infrastructure/in-memory-ai-rate-limiter.js';
import { InternalAiController } from './presentation/http/internal-ai.controller.js';

const AI_CONFIG = Symbol('AI_CONFIG');

/**
 * IA genérica de Core (HAG-146): único punto que habla con el proveedor de inferencia. Los
 * verticales la usan servicio a servicio. Sin `HF_TOKEN` arranca igual y responde AI_DISABLED;
 * una configuración inválida (modelo sin proveedor, timeout) detiene el arranque.
 */
@Module({
  controllers: [InternalAiController],
  providers: [
    { provide: AI_CONFIG, useFactory: () => aiConfig() },
    {
      provide: AiExtractionSettings,
      inject: [AI_CONFIG],
      useFactory: (config: AiConfig): AiExtractionSettings => ({
        enabled: config.token !== null,
        model: config.model,
        fallbackModels: config.fallbackModels,
        totalBudgetMs: Math.max(config.timeoutMs, DEFAULT_AI_TOTAL_BUDGET_MS),
      }),
    },
    {
      provide: TextExtractionProvider,
      inject: [AI_CONFIG],
      useFactory: (config: AiConfig) =>
        new HuggingFaceExtractionProvider({ token: config.token, timeoutMs: config.timeoutMs }),
    },
    { provide: AiRateLimiter, useClass: InMemoryAiRateLimiter },
    ExtractStructuredDataUseCase,
    InternalServiceGuard,
  ],
})
export class AiModule {}
