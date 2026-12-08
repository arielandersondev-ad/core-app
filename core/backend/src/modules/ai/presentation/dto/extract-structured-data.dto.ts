import { IsNotEmpty, IsObject, IsString, Matches, MaxLength } from 'class-validator';
import { UUID_PATTERN } from '../../../../common/validation/uuid-pattern.js';

/** Cuerpo de `POST /internal/ai/extract` (HAG-146). */
export class ExtractStructuredDataDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  featureKey!: string;

  @Matches(UUID_PATTERN, { message: 'organizationId debe ser un UUID válido' })
  organizationId!: string;

  @Matches(UUID_PATTERN, { message: 'membershipId debe ser un UUID válido' })
  membershipId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(8000)
  instructions!: string;

  // La longitud máxima depende de la funcionalidad (400 AI_INPUT_TOO_LONG).
  @IsString()
  @IsNotEmpty()
  text!: string;

  // Restricción del formato `json_schema` de la API compatible con OpenAI.
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'schemaName solo admite letras, números, _ y - (máx. 64)' })
  schemaName!: string;

  @IsObject()
  jsonSchema!: Record<string, unknown>;
}
