import { Injectable, NotFoundException } from '@nestjs/common';
import { OrganizationRepository } from '../../domain/repositories/organization.repository.js';
import type { Organization } from '../../domain/entities/organization.entity.js';

/**
 * Una organización no eliminada (HAG-143), para las pantallas de detalle sin depender de la
 * primera página de GET /organizations. 404 `ORGANIZATION_NOT_FOUND`.
 */
@Injectable()
export class GetOrganizationUseCase {
  constructor(private readonly organizations: OrganizationRepository) {}

  async execute(organizationId: string): Promise<Organization> {
    const organization = await this.organizations.findById(organizationId);
    if (!organization) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'ORGANIZATION_NOT_FOUND',
        message: 'La organización no existe.',
      });
    }
    return organization;
  }
}
