import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';

export class MembershipStatusParamsDto {
  @Matches(UUID_PATTERN, { message: 'userId debe ser un UUID válido' })
  userId!: string;

  @Matches(UUID_PATTERN, { message: 'organizationId debe ser un UUID válido' })
  organizationId!: string;
}

/** Cuerpo de suspender, reactivar y dar de baja (HAG-130). */
export class MembershipStatusChangeDto {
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
