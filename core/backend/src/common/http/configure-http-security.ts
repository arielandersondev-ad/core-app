import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { httpSecurityConfig } from './http-security.config.js';

/**
 * Cabeceras y proxy de confianza (HAG-124/HAG-125). Helmet con sus valores por defecto: la
 * API solo responde JSON y los navegadores no la consumen directamente (los BFF de Next.js
 * llaman desde el servidor), así que su CSP restrictiva, `Cross-Origin-Resource-Policy:
 * same-origin` y `X-Frame-Options` no rompen nada; CORS se sigue configurando aparte.
 */
export function configureHttpSecurity(app: NestExpressApplication, env = process.env): void {
  const config = httpSecurityConfig(env);
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet());
}
