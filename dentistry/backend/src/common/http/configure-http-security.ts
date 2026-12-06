import type { NestExpressApplication } from '@nestjs/platform-express';
import { httpSecurityConfig } from './http-security.config.js';

/** Proxy de confianza para resolver la IP del cliente (HAG-124). Valida la configuración al arrancar. */
export function configureHttpSecurity(app: NestExpressApplication, env = process.env): void {
  const config = httpSecurityConfig(env);
  app.set('trust proxy', config.trustProxy);
}
