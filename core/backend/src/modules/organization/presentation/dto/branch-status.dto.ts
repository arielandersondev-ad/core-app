import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';

export class BranchIdParamsDto {
  @Matches(UUID_PATTERN, { message: 'branchId debe ser un UUID válido' })
  branchId!: string;
}

/** Cuerpo de desactivar y reactivar una sucursal (HAG-142). */
export class BranchStatusChangeDto {
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
