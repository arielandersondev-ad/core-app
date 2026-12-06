import { IsString, Matches } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';

export class UserIdParamsDto {
  @Matches(UUID_PATTERN, { message: 'userId debe ser un UUID válido' })
  userId!: string;
}

/** Restablecimiento por un administrador de Core (HAG-122): no pide la contraseña actual. */
export class ResetUserPasswordDto {
  // Las reglas las aplica la política (400 PASSWORD_POLICY).
  @IsString()
  newPassword!: string;
}
