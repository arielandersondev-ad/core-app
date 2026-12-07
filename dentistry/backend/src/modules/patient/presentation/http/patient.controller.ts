import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { DentistryPrincipal } from '../../../auth/application/contracts/dentistry-principal.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import { RequirePermission } from '../../../auth/presentation/http/decorators/require-permission.decorator.js';
import { DentistryJwtGuard } from '../../../auth/presentation/http/guards/dentistry-jwt.guard.js';
import { RequireModule } from '../../../auth/presentation/http/decorators/require-module.decorator.js';
import { DentistryModuleGuard } from '../../../auth/presentation/http/guards/dentistry-module.guard.js';
import { DentistryPermissionGuard } from '../../../auth/presentation/http/guards/dentistry-permission.guard.js';
import { CreatePatientUseCase } from '../../application/use-case/create-patient.use-case.js';
import { GetPatientByIdUseCase } from '../../application/use-case/get-patient-by-id.use-case.js';
import { ListPatientsUseCase } from '../../application/use-case/list-patients.use-case.js';
import { UpdatePatientUseCase } from '../../application/use-case/update-patient.use-case.js';
import { DeletePatientUseCase } from '../../application/use-case/delete-patient.use-case.js';
import { ResolvePatientsUseCase } from '../../application/use-case/resolve-patients.use-case.js';
import {
  GetPatientQuotaUseCase,
  type PatientQuota,
} from '../../application/use-case/get-patient-quota.use-case.js';
import { CreatePatientDto } from '../dto/create-patient.dto.js';
import { ListPatientsQueryDto } from '../dto/list-patients.query.dto.js';
import {
  PatientCandidateDto,
  type ResolvePatientsResponse,
} from '../dto/patient-candidate.response.dto.js';
import { ResolvePatientsQueryDto } from '../dto/resolve-patients.query.dto.js';
import { PatientResponseDto } from '../dto/patient.response.dto.js';
import { UpdatePatientDto } from '../dto/update-patient.dto.js';
import { parseCivilDate } from '../../../../common/validation/civil-date.js';
import type { PaginatedResult } from '../../../../common/pagination/pagination.js';

@Controller('patients')
@UseGuards(DentistryJwtGuard, DentistryPermissionGuard, DentistryModuleGuard)
@RequireModule('patients')
export class PatientController {
  constructor(
    private readonly listPatientsUseCase: ListPatientsUseCase,
    private readonly getPatientByIdUseCase: GetPatientByIdUseCase,
    private readonly createPatientUseCase: CreatePatientUseCase,
    private readonly updatePatientUseCase: UpdatePatientUseCase,
    private readonly deletePatientUseCase: DeletePatientUseCase,
    private readonly getPatientQuotaUseCase: GetPatientQuotaUseCase,
    private readonly resolvePatientsUseCase: ResolvePatientsUseCase,
  ) {}

  @Get()
  @RequirePermission('dentistry:patients:read')
  async list(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Query() query: ListPatientsQueryDto,
  ): Promise<PaginatedResult<PatientResponseDto>> {
    const filters: any = {
      organizationId: principal.organizationId,
      status: query.status,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    };
    const createdFrom = parseCivilDate(query.createdFrom, 'createdFrom');
    if (createdFrom) {
      filters.createdFrom = createdFrom;
    }
    const createdTo = parseCivilDate(query.createdTo, 'createdTo');
    if (createdTo) {
      filters.createdTo = createdTo;
    }
    if (
      filters.createdFrom &&
      filters.createdTo &&
      filters.createdFrom > filters.createdTo
    ) {
      throw new BadRequestException('createdFrom no puede ser posterior a createdTo');
    }
    if (query.limit !== undefined) {
      filters.limit = query.limit;
    }
    if (query.offset !== undefined) {
      filters.offset = query.offset;
    }

    const result = await this.listPatientsUseCase.execute(filters);

    const items = result.items.map(PatientResponseDto.fromEntity);
    return {
      items,
      total: result.total ?? result.pagination?.totalItems ?? items.length,
      page: result.page ?? result.pagination?.page ?? query.page,
      limit: result.limit ?? result.pagination?.pageSize ?? query.pageSize,
      hasMore: result.hasMore ?? false,
      pagination: result.pagination,
    };
  }

  // Debe declararse antes de `:id`: "quota" no es un UUID.
  @Get('quota')
  @RequirePermission('dentistry:patients:read')
  quota(@CurrentPrincipal() principal: DentistryPrincipal): Promise<PatientQuota> {
    return this.getPatientQuotaUseCase.execute(principal.organizationId);
  }

  // Debe declararse antes de `:id`: "resolve" no es un UUID.
  @Get('resolve')
  @RequirePermission('dentistry:patients:read')
  async resolve(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Query() query: ResolvePatientsQueryDto,
  ): Promise<ResolvePatientsResponse> {
    const result = await this.resolvePatientsUseCase.execute({
      organizationId: principal.organizationId,
      name: query.name,
      documentNumber: query.documentNumber,
    });
    return {
      candidates: result.patients.map(PatientCandidateDto.fromEntity),
      hasMore: result.hasMore,
    };
  }

  @Get(':id')
  @RequirePermission('dentistry:patients:read')
  async getById(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PatientResponseDto> {
    const patient = await this.getPatientByIdUseCase.execute(
      id,
      principal.organizationId,
    );
    return PatientResponseDto.fromEntity(patient);
  }

  @Post()
  @RequirePermission('dentistry:patients:create')
  async create(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Body() dto: CreatePatientDto,
  ): Promise<PatientResponseDto> {
    const patient = await this.createPatientUseCase.execute({
      organizationId: principal.organizationId,
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone,
      email: dto.email,
      birthDate: parseCivilDate(dto.birthDate),
      sex: dto.sex,
      documentType: dto.documentType,
      documentNumber: dto.documentNumber,
      address: dto.address,
      maritalStatus: dto.maritalStatus,
      occupation: dto.occupation,
      origin: dto.origin,
      notes: dto.notes,
      createdByMembershipId: principal.membershipId,
    });
    return PatientResponseDto.fromEntity(patient);
  }

  @Patch(':id')
  @RequirePermission('dentistry:patients:update')
  async update(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePatientDto,
  ): Promise<PatientResponseDto> {
    const patient = await this.updatePatientUseCase.execute({
      id,
      organizationId: principal.organizationId,
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone,
      email: dto.email,
      birthDate: parseCivilDate(dto.birthDate),
      sex: dto.sex,
      documentType: dto.documentType,
      documentNumber: dto.documentNumber,
      address: dto.address,
      maritalStatus: dto.maritalStatus,
      occupation: dto.occupation,
      origin: dto.origin,
      notes: dto.notes,
      updatedByMembershipId: principal.membershipId,
    });
    return PatientResponseDto.fromEntity(patient);
  }

  @Delete(':id')
  @RequirePermission('dentistry:patients:delete')
  async delete(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PatientResponseDto> {
    const patient = await this.deletePatientUseCase.execute({
      id,
      organizationId: principal.organizationId,
      deletedByMembershipId: principal.membershipId,
    });
    return PatientResponseDto.fromEntity(patient);
  }
}
