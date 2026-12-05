import { ArrayMaxSize, IsArray, Matches } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';
import { MAX_ROLES_PER_MEMBERSHIP } from '../../application/membership-role-rules.js';

export class ReplaceMembershipRolesDto {
  @IsArray()
  @ArrayMaxSize(MAX_ROLES_PER_MEMBERSHIP)
  @Matches(UUID_PATTERN, { each: true, message: 'Cada roleId debe ser un UUID válido' })
  roleIds!: string[];
}
