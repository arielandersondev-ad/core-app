import { HttpException, HttpStatus } from '@nestjs/common';

export const TOO_MANY_REQUESTS_MESSAGE = 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';

/** 429 con cuerpo estable; la cabecera `Retry-After` la fija el guard que lo lanza. */
export class TooManyRequestsException extends HttpException {
  constructor() {
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: 'TOO_MANY_REQUESTS',
        message: TOO_MANY_REQUESTS_MESSAGE,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
