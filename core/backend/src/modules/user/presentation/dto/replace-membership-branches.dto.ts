import { ArrayMaxSize, IsArray, Matches } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';
import { MAX_BRANCHES_PER_MEMBERSHIP } from '../../domain/entities/membership-branches.js';

/** Cuerpo de PUT /users/:userId/memberships/:organizationId/branches (HAG-144). */
export class ReplaceMembershipBranchesDto {
  // Los duplicados se descartan en el caso de uso; la lista vacía responde BRANCH_REQUIRED.
  @IsArray()
  @ArrayMaxSize(MAX_BRANCHES_PER_MEMBERSHIP)
  @Matches(UUID_PATTERN, { each: true, message: 'Cada sucursal debe ser un UUID válido' })
  branchIds!: string[];
}
