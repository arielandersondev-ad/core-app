import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  PROCEDURE_TARGET_TYPES,
  type ProcedureTargetType,
} from '../../../clinical-encounter/domain/entities/clinical-encounter.entity.js';

export class PlanStepDto {
  @IsUUID('all')
  id: string;

  @IsUUID('all')
  quotationItemId: string;

  @IsIn(PROCEDURE_TARGET_TYPES)
  targetType: ProcedureTargetType;

  @IsOptional()
  @IsString()
  @MaxLength(2)
  toothNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  targetDescription?: string;

  @IsString()
  @MaxLength(500)
  description: string;
}
