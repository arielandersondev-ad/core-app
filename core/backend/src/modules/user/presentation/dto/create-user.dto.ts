import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from "class-validator";
import { UUID_PATTERN } from "../../../../common/validation/uuid-pattern.js";

// Regex de UUID genérico: acepta v7 (formato del contrato), a diferencia
// de @IsUUID() que por defecto valida solo v4.

export class CreateUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  // La política (longitud, 72 bytes UTF-8, mayúscula, número, sin el correo) la aplica
  // CreateUserUseCase con passwordPolicy (HAG-120): @MaxLength contaba caracteres, no bytes.
  @IsString()
  password!: string;

  @Matches(UUID_PATTERN)
  organizationId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(UUID_PATTERN, { each: true })
  branchIds!: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(UUID_PATTERN, { each: true })
  roleIds!: string[];
}
