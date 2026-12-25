import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/presentation/dto/pagination.query.dto.js';
import {
  CLINICAL_ENCOUNTER_STATUSES,
  FDI_TOOTH_PATTERN,
  FINDINGS,
  INTERVENTIONS,
  PROCEDURE_TARGET_TYPES,
  type ClinicalEncounterStatus,
  type ProcedureTargetType,
} from '../../domain/entities/clinical-encounter.entity.js';

export class ListClinicalEncountersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(CLINICAL_ENCOUNTER_STATUSES)
  status?: ClinicalEncounterStatus;

  @IsOptional()
  @IsUUID('all')
  practitionerMembershipId?: string;

  /** Atención de una cita (a lo sumo una, incluida la anulada). */
  @IsOptional()
  @IsUUID('all')
  appointmentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Matches(FDI_TOOTH_PATTERN)
  toothNumber?: string;
}

export class CreateClinicalEncounterDto {
  @IsUUID('all')
  patientId: string;

  @IsUUID('all')
  branchId: string;

  @IsISO8601({ strict: true })
  startedAt: string;

  @IsOptional()
  @IsUUID('all')
  appointmentId?: string;

  @IsOptional()
  @IsUUID('all')
  treatmentId?: string;

  @IsOptional()
  @IsString()
  chiefComplaint?: string | null;

  @IsOptional()
  @IsString()
  examinationSummary?: string | null;

  @IsOptional()
  @IsString()
  diagnosisSummary?: string | null;

  @IsOptional()
  @IsString()
  procedureSummary?: string | null;

  @IsOptional()
  @IsString()
  progressNotes?: string | null;

  @IsOptional()
  @IsString()
  patientInstructions?: string | null;

  @IsOptional()
  @IsString()
  notes?: string | null;
}

class ClassificationDto {
  @IsOptional()
  @IsIn(FINDINGS)
  finding?: string;

  @IsOptional()
  @IsIn(INTERVENTIONS)
  intervention?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsString({ each: true })
  surfaces?: string[];

  @IsOptional()
  @IsUUID('all')
  serviceId?: string;
}

export class ProcedureDraftDto extends ClassificationDto {
  @IsIn(PROCEDURE_TARGET_TYPES)
  targetType: ProcedureTargetType;

  @IsOptional()
  @IsString()
  toothNumber?: string | null;

  @IsOptional()
  @IsString()
  targetDescription?: string | null;

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsOptional()
  @IsUUID('all')
  treatmentProcedureId?: string | null;

  /** Precio nominal en unidades menores; con precio, la moneda es obligatoria. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  priceMinor?: number | null;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  currency?: string | null;
}

export class AddClinicalEncounterProceduresDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProcedureDraftDto)
  procedures: ProcedureDraftDto[];
}

export class QuickProcedureDraftDto extends ClassificationDto {
  @IsIn(PROCEDURE_TARGET_TYPES)
  targetType: ProcedureTargetType;

  @IsOptional()
  @IsString()
  toothNumber?: string | null;

  @IsOptional()
  @IsString()
  targetDescription?: string | null;

  @IsString()
  @IsNotEmpty()
  description: string;

  /** Precio nominal en unidades menores; con precio, la moneda es obligatoria. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  priceMinor?: number | null;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  currency?: string | null;
}

export class RegisterQuickProcedureDto {
  @IsUUID('all')
  branchId: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  performedAt?: string;

  @IsOptional()
  @IsUUID('all')
  appointmentId?: string;

  @IsOptional()
  @IsString()
  procedureSummary?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => QuickProcedureDraftDto)
  procedures: QuickProcedureDraftDto[];
}

export class CompleteClinicalEncounterDto {
  @IsISO8601({ strict: true })
  endedAt: string;

  @IsOptional()
  @IsString()
  procedureSummary?: string | null;
}

export class VoidClinicalEncounterDto {
  @IsString()
  reason: string;
}
