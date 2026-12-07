import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  isModuleEnabled,
  type DentistryModule,
} from '../../../application/contracts/plan-entitlements.js';
import { PlanEntitlementsReader } from '../../../application/ports/plan-entitlements.reader.js';
import type { AuthenticatedRequest } from '../decorators/current-principal.decorator.js';
import { REQUIRED_MODULE } from '../decorators/require-module.decorator.js';

/**
 * Rejects requests to modules that the organization's current plan does not include.
 * The controller's and the handler's `@RequireModule` are cumulative.
 */
@Injectable()
export class DentistryModuleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: PlanEntitlementsReader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const modules = this.requiredModules(context);
    if (modules.length === 0) return true;
    const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    const entitlements = principal
      ? await this.entitlements.read(principal.organizationId)
      : null;
    const module = modules.find(
      (required) => !entitlements || !isModuleEnabled(entitlements, required),
    );
    if (module) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MODULE_NOT_IN_PLAN',
        module,
        message: 'Este módulo no está incluido en tu plan.',
      });
    }
    return true;
  }

  /**
   * The class module and the method module both apply: a method-level
   * `@RequireModule` adds a requirement, it never replaces the controller's.
   * Class first, so the 403 names the broader module when both are missing.
   */
  private requiredModules(context: ExecutionContext): DentistryModule[] {
    const declared = this.reflector.getAll<(DentistryModule | undefined)[]>(REQUIRED_MODULE, [
      context.getClass(), context.getHandler(),
    ]);
    return [...new Set(declared.filter((module): module is DentistryModule => Boolean(module)))];
  }
}
