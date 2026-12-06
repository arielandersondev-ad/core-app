import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class RefreshTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  refresh_token!: string;
}

/** Refresh de Dentistry: conserva la sucursal elegida si sigue siendo válida. */
export class DentistryRefreshTokenDto extends RefreshTokenDto {
  @IsOptional()
  @IsUUID('all')
  preferredBranchId?: string;

  /** Usuario dueño de la preferencia; si no coincide con el de la sesión se ignora (HAG-116). */
  @IsOptional()
  @IsUUID('all')
  preferredBranchUserId?: string;
}

/** Cambio explícito de sucursal: rota la sesión y emite un token con la sucursal pedida. */
export class SwitchBranchDto extends RefreshTokenDto {
  @IsUUID('all')
  branchId!: string;
}
