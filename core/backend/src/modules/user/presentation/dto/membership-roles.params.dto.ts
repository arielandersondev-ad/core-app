import { Matches } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';

export class MembershipRolesParamsDto {
  @Matches(UUID_PATTERN, { message: 'organizationId debe ser un UUID válido' })
  organizationId!: string;

  @Matches(UUID_PATTERN, { message: 'userId debe ser un UUID válido' })
  userId!: string;
}
