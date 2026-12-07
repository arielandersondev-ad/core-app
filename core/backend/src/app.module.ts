import { Module } from '@nestjs/common';
import { PrismaModule } from './common/infrastructure/prisma.module.js';
import { RateLimitModule } from './common/http/rate-limit/rate-limit.module.js';
import { OrganizationModule } from './modules/organization/organization.module.js';
import { UserModule } from './modules/user/user.module.js';
import { RoleModule } from './modules/role/role.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { PlanModule } from './modules/plan/plan.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { DevAuthModule } from './modules/dev-auth/dev-auth.module.js';
import { devTokenExchangeEnabled } from './modules/dev-auth/dev-token-exchange.config.js';

@Module({
  imports: [
    RateLimitModule,
    HealthModule,
    PrismaModule,
    OrganizationModule,
    UserModule,
    RoleModule,
    AuthModule,
    PlanModule,
    AiModule,
    // Solo en desarrollo y con DEV_TOKEN_EXCHANGE_SECRET: en otro entorno las rutas no existen.
    ...(devTokenExchangeEnabled() ? [DevAuthModule] : []),
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
