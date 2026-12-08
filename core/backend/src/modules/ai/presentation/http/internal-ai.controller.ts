import { Body, Controller, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { InternalServiceGuard } from '../../../../common/http/internal-service.guard.js';
import { ExtractStructuredDataUseCase } from '../../application/use-case/extract-structured-data.use-case.js';
import { ExtractStructuredDataDto } from '../dto/extract-structured-data.dto.js';
import { toAiHttpException } from './ai-http-error.js';

/**
 * IA para servicios internos (HAG-146). No usa JwtAuthGuard: la llaman los backends de los
 * verticales con `x-internal-service-secret` (401 INTERNAL_AUTH_REQUIRED sin él).
 */
@Controller('internal/ai')
@UseGuards(InternalServiceGuard)
export class InternalAiController {
  constructor(private readonly extractStructuredData: ExtractStructuredDataUseCase) {}

  /**
   * Extrae JSON de un texto según el esquema del llamador → `{ result, usage, model }`.
   * Errores con `code`: 400 AI_FEATURE_UNKNOWN / AI_INPUT_TOO_LONG, 429 AI_RATE_LIMITED
   * (con `Retry-After`), 503 AI_DISABLED, 502 AI_PROVIDER_ERROR / AI_INVALID_OUTPUT,
   * 504 AI_PROVIDER_TIMEOUT.
   */
  @Post('extract')
  @HttpCode(HttpStatus.OK)
  async extract(@Body() body: ExtractStructuredDataDto, @Res({ passthrough: true }) response: Response) {
    try {
      return await this.extractStructuredData.execute(body);
    } catch (error) {
      throw toAiHttpException(error, response);
    }
  }
}
