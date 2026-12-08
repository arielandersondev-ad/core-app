import { HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { AiError, type AiErrorCode } from '../../application/ai-error.js';

const STATUS_BY_CODE: Record<AiErrorCode, HttpStatus> = {
  AI_FEATURE_UNKNOWN: HttpStatus.BAD_REQUEST,
  AI_INPUT_TOO_LONG: HttpStatus.BAD_REQUEST,
  AI_RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
  AI_DISABLED: HttpStatus.SERVICE_UNAVAILABLE,
  AI_PROVIDER_ERROR: HttpStatus.BAD_GATEWAY,
  AI_PROVIDER_TIMEOUT: HttpStatus.GATEWAY_TIMEOUT,
  AI_PROVIDER_UNAVAILABLE: HttpStatus.SERVICE_UNAVAILABLE,
  AI_INVALID_OUTPUT: HttpStatus.BAD_GATEWAY,
};

/** Traduce un `AiError` a la respuesta `{ statusCode, code, message }`; el resto pasa igual. */
export function toAiHttpException(error: unknown, response?: Pick<Response, 'setHeader'>): unknown {
  if (!(error instanceof AiError)) return error;
  const status = STATUS_BY_CODE[error.code];
  const retriable = error.code === 'AI_RATE_LIMITED' || error.code === 'AI_PROVIDER_UNAVAILABLE';
  if (retriable && error.retryAfterSeconds !== undefined) {
    response?.setHeader('Retry-After', String(error.retryAfterSeconds));
  }
  return new HttpException({ statusCode: status, code: error.code, message: error.message }, status);
}
