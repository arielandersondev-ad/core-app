import { Matches } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';
import { OrganizationSetupBranchDto } from './organization-setup.dto.js';

/**
 * Cuerpo de POST /branches/create (HAG-128): una sucursal nueva en una organización
 * existente. Reutiliza las validaciones de las sucursales del alta de organización.
 */
export class CreateBranchRequestDto extends OrganizationSetupBranchDto {
  @Matches(UUID_PATTERN, { message: 'organizationId debe ser un UUID' })
  organizationId!: string;
}
