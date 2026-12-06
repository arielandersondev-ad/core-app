import { IsEmail, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;

  /** Solo Dentistry: última sucursal usada. Si ya no es válida se entra a la primera asignada. */
  @IsOptional()
  @IsUUID('all')
  preferredBranchId?: string;

  /**
   * Usuario que usó `preferredBranchId` por última vez en ese navegador (HAG-116). La
   * preferencia solo se aplica si coincide con quien inicia sesión: así otra persona en el
   * mismo navegador no hereda la sucursal anterior.
   */
  @IsOptional()
  @IsUUID('all')
  preferredBranchUserId?: string;
}
