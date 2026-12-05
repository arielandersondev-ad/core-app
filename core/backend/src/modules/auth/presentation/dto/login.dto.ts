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
}
