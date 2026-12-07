import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { DentistryRefreshTokenDto } from './refresh-token.dto.js';

/**
 * Cambio de contraseña propio desde Dentistry (HAG-121). La sesión se identifica con su
 * refresh token, como en el cambio de sucursal; las preferencias de sucursal hacen que la
 * sesión nueva conserve la sucursal activa.
 */
export class DentistryChangePasswordDto extends DentistryRefreshTokenDto {
  // Sin límite de 72 bytes: una contraseña antigua pudo guardarse más larga (bcrypt la truncó).
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  currentPassword!: string;

  // La longitud y el resto de reglas las aplica la política (400 PASSWORD_POLICY).
  @IsString()
  newPassword!: string;
}
