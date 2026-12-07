import { IsOptional, IsString, MaxLength } from 'class-validator';
import {
  MAX_RESOLVE_DOCUMENT_LENGTH,
  MAX_RESOLVE_NAME_LENGTH,
} from '../../application/patient-resolution.js';

export class ResolvePatientsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_RESOLVE_NAME_LENGTH)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_RESOLVE_DOCUMENT_LENGTH)
  documentNumber?: string;
}
