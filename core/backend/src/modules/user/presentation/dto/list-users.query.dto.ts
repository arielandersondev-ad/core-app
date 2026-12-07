import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/presentation/dto/pagination.query.dto.js';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';

export const LIST_USERS_SORTS = ['name', 'recent'] as const;

export class ListUsersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  status?: string;

  /** Solo usuarios con una membresía no dada de baja en esta organización (HAG-141). */
  @IsOptional()
  @Matches(UUID_PATTERN, { message: 'organizationId debe ser un UUID válido' })
  organizationId?: string;

  /** Solo usuarios cuya membresía está asignada a esta sucursal (HAG-141). */
  @IsOptional()
  @Matches(UUID_PATTERN, { message: 'branchId debe ser un UUID válido' })
  branchId?: string;

  /** `name` (apellido y nombre, por defecto) o `recent` (los últimos registrados primero). */
  @IsOptional()
  @IsIn(LIST_USERS_SORTS)
  sort?: (typeof LIST_USERS_SORTS)[number];
}
