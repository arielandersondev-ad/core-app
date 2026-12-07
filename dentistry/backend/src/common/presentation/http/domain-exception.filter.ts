import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request, Response } from 'express';
import { DomainRuleError } from '../../domain/domain-rule.error.js';

const DOMAIN_STATUS = {
  invalid: { statusCode: HttpStatus.BAD_REQUEST, error: 'Bad Request' },
  conflict: { statusCode: HttpStatus.CONFLICT, error: 'Conflict' },
} as const;

/**
 * Filtro global de errores HTTP:
 * - `HttpException`: sin cambios, la respuesta estándar de Nest.
 * - `DomainRuleError`: 400/409 con `{ statusCode, code, message, error }`.
 * - Cualquier otro error: 500 genérico sin detalles ni trazas para el
 *   cliente. En el servidor se registran el método, la ruta declarada (sin
 *   valores de parámetros ni query), el nombre y el código del error y los
 *   marcos de la traza. Ni el cuerpo de la petición ni el mensaje del error,
 *   que puede arrastrar datos clínicos o valores de la base.
 */
@Catch()
export class DomainExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('UnhandledError');

  override catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http' || exception instanceof HttpException) {
      super.catch(exception, host);
      return;
    }
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    if (exception instanceof DomainRuleError) {
      const { statusCode, error } = DOMAIN_STATUS[exception.kind];
      response.status(statusCode).json({
        statusCode,
        code: exception.code,
        message: exception.message,
        error,
      });
      return;
    }

    const request = http.getRequest<Request>();
    this.logger.error(
      `${request.method} ${routeOf(request)}: ${describe(exception)}`,
      stackFrames(exception),
    );
    if (response.headersSent) return;
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Error interno del servidor.',
      error: 'Internal Server Error',
    });
  }
}

/** Patrón de la ruta (`/patients/:patientId/...`), no la URL con sus valores. */
function routeOf(request: Request): string {
  const route = (request.route as { path?: unknown } | undefined)?.path;
  return typeof route === 'string' ? route : '(ruta no resuelta)';
}

function describe(exception: unknown): string {
  if (!(exception instanceof Error)) return typeof exception;
  const code = (exception as { code?: unknown }).code;
  return typeof code === 'string'
    ? `${exception.name} [${code}]`
    : exception.name;
}

/** Solo las líneas `at …` de la traza: la primera repite el mensaje. */
function stackFrames(exception: unknown): string | undefined {
  if (!(exception instanceof Error) || !exception.stack) return undefined;
  return exception.stack
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .join('\n');
}
