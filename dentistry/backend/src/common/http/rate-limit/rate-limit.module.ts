import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { globalRateLimit } from '../http-security.config.js';
import { AppThrottlerGuard } from './app-throttler.guard.js';

/**
 * Límite global de peticiones (HAG-124); los límites estrictos de login y sesión viven en Core. Almacenamiento en memoria: con varias instancias del
 * backend cada una cuenta por separado (el límite efectivo se multiplica por instancias).
 */
@Global()
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      useFactory: () => {
        const { limit, ttlMs } = globalRateLimit();
        return { throttlers: [{ name: 'default', limit, ttl: ttlMs }] };
      },
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class RateLimitModule {}
