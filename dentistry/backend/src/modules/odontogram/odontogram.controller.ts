import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsInt, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { isDeepStrictEqual } from 'node:util';
import { PrismaService } from '../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../common/infrastructure/prisma-audit.writer.js';
import { parseCivilDate } from '../../common/validation/civil-date.js';
import { lockOdontogram } from './encounter-revision.js';
import type { DentistryPrincipal } from '../auth/application/contracts/dentistry-principal.js';
import { CurrentPrincipal } from '../auth/presentation/http/decorators/current-principal.decorator.js';
import { RequireModule } from '../auth/presentation/http/decorators/require-module.decorator.js';
import { RequirePermission } from '../auth/presentation/http/decorators/require-permission.decorator.js';
import { DentistryJwtGuard } from '../auth/presentation/http/guards/dentistry-jwt.guard.js';
import { DentistryModuleGuard } from '../auth/presentation/http/guards/dentistry-module.guard.js';
import { DentistryPermissionGuard } from '../auth/presentation/http/guards/dentistry-permission.guard.js';
import { FDI_TOOTH_PATTERN, FINDINGS, INTERVENTIONS, toothSurfaces } from '../clinical-encounter/domain/entities/clinical-encounter.entity.js';

class SaveRevisionDto {
  @IsUUID()
  operationId!: string;

  @IsInt()
  @Min(0)
  expectedRevision!: number;

  @IsString()
  clinicalDate!: string;

  @IsOptional()
  @IsUUID()
  clinicalEncounterId?: string;

  @IsOptional()
  @IsUUID()
  correctionOfRevisionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  correctionReason?: string;

  @IsObject()
  state!: Record<string, unknown>;
}

type Mark = { finding: string; intervention: string };

function validateState(payload: Record<string, unknown>): Record<string, Mark> {
  const state: Record<string, Mark> = {};
  for (const [key, value] of Object.entries(payload)) {
    const [tooth, surface, ...rest] = key.split('/');
    if (!FDI_TOOTH_PATTERN.test(tooth) || !surface || rest.length) {
      throw new BadRequestException('Pieza dental o superficie inválida');
    }
    const faces = toothSurfaces(tooth);
    if (!faces.includes(surface) || !value || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('La superficie no corresponde a la pieza dental');
    }
    const { finding, intervention } = value as Partial<Mark>;
    if (typeof finding !== 'string' || !['', ...FINDINGS].includes(finding)
      || typeof intervention !== 'string' || !['', ...INTERVENTIONS].includes(intervention)
      || (!finding && !intervention)) {
      throw new BadRequestException('Registro odontológico inválido');
    }
    state[key] = { finding, intervention };
  }
  return state;
}

@Controller('patients/:patientId/odontogram')
@UseGuards(DentistryJwtGuard, DentistryPermissionGuard, DentistryModuleGuard)
export class OdontogramController {
  constructor(private readonly prisma: PrismaService) {}

  private async scope(principal: DentistryPrincipal, patientId: string) {
    const scope = { organizationId: principal.organizationId, patientId };
    const patient = await this.prisma.orm.dentistry.Patient.first({
      id: patientId, organizationId: scope.organizationId, deletedAt: null,
    });
    if (!patient) throw new NotFoundException('Paciente no encontrado');

    const ownerRole = await this.prisma.orm.core.Role.first({
      organizationId: scope.organizationId, code: 'OWNER', deletedAt: null,
    });
    if (ownerRole && await this.prisma.orm.core.OrganizationMembershipRole.first({
      membershipId: principal.membershipId, roleId: ownerRole.id, deletedAt: null,
    })) return scope;

    const assignment = await this.prisma.orm.dentistry.PatientPractitionerAssignment.first({
      ...scope, practitionerMembershipId: principal.membershipId, revokedAt: null,
    });
    if (!assignment) throw new NotFoundException('Paciente no encontrado');
    return scope;
  }

  @Get('revisions')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('dentistry:encounters:read')
  async list(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    const scope = await this.scope(principal, patientId);
    return this.prisma.orm.dentistry.OdontogramRevision.where(scope)
      .orderBy([(revision) => revision.revisionNumber.desc()])
      .select('id', 'revisionNumber', 'clinicalDate', 'recordedAt', 'authorMembershipId', 'templateVersion', 'correctionOfRevisionId')
      .all();
  }

  @Get('revisions/:revisionId')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('dentistry:encounters:read')
  async get(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('revisionId', ParseUUIDPipe) revisionId: string,
  ) {
    const scope = await this.scope(principal, patientId);
    const revision = await this.prisma.orm.dentistry.OdontogramRevision.first({ ...scope, id: revisionId });
    if (!revision) throw new NotFoundException('Revisión no encontrada');
    const member = await this.prisma.orm.core.OrganizationMembership.first({
      id: revision.authorMembershipId,
      organizationId: scope.organizationId,
    });
    const author = member && await this.prisma.orm.core.User.first({ id: member.userId });
    const authorName = author ? [author.firstName, author.lastName].filter(Boolean).join(' ') : null;
    const encounter = revision.clinicalEncounterId
      ? await this.prisma.orm.dentistry.ClinicalEncounter.first({ ...scope, id: revision.clinicalEncounterId })
      : null;
    return { ...revision, authorName, encounterVoided: !!encounter && principal.branchIds.includes(encounter.branchId) && encounter.status === 'VOIDED' };
  }

  @Post('revisions')
  @Header('Cache-Control', 'no-store')
  @RequireModule('odontogram')
  @RequirePermission('dentistry:encounters:update')
  async save(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() input: SaveRevisionDto,
  ) {
    const scope = await this.scope(principal, patientId);
    const state = validateState(input.state);
    const clinicalDate = parseCivilDate(input.clinicalDate, 'clinicalDate');
    if (!clinicalDate) throw new BadRequestException('La fecha clínica es obligatoria');
    const correctionReason = input.correctionReason?.trim() || null;
    if (!!input.correctionOfRevisionId !== !!correctionReason) {
      throw new BadRequestException('Una adenda requiere la revisión original y el motivo');
    }

    return this.prisma.transaction(async (tx) => {
      await lockOdontogram(tx, scope);
      const revisions = tx.orm.dentistry.OdontogramRevision;
      const previous = await revisions.first({ ...scope, operationId: input.operationId });
      if (previous) {
        if (previous.authorMembershipId === principal.membershipId
          && previous.revisionNumber === input.expectedRevision + 1
          && previous.clinicalDate.getTime() === clinicalDate.getTime()
          && previous.clinicalEncounterId === (input.clinicalEncounterId ?? null)
          && previous.correctionOfRevisionId === (input.correctionOfRevisionId ?? null)
          && previous.correctionReason === correctionReason
          && isDeepStrictEqual(previous.state, state)) return previous;
        throw new ConflictException('La operación ya corresponde a otra revisión');
      }

      const latest = await revisions.where(scope).orderBy([(row) => row.revisionNumber.desc()]).first();
      if ((latest?.revisionNumber ?? 0) !== input.expectedRevision) {
        throw new ConflictException('Otro profesional guardó una revisión. Revisa los datos antes de volver a guardar.');
      }
      if (latest && latest.clinicalDate > clinicalDate) {
        throw new BadRequestException('La fecha debe ser igual o posterior a la última evolución');
      }
      if (input.correctionOfRevisionId && !await revisions.first({ ...scope, id: input.correctionOfRevisionId })) {
        throw new NotFoundException('Revisión original no encontrada');
      }
      if (input.clinicalEncounterId) {
        const encounter = await tx.orm.dentistry.ClinicalEncounter.first({ ...scope, id: input.clinicalEncounterId });
        if (!encounter || !principal.branchIds.includes(encounter.branchId) || encounter.status === 'VOIDED') {
          throw new NotFoundException('Atención clínica no disponible');
        }
      }
      const revision = await revisions.create({
        ...scope,
        operationId: input.operationId,
        authorMembershipId: principal.membershipId,
        revisionNumber: input.expectedRevision + 1,
        clinicalDate,
        state,
        templateVersion: '1.3.0',
        clinicalEncounterId: input.clinicalEncounterId,
        correctionOfRevisionId: input.correctionOfRevisionId,
        correctionReason,
      });
      await writeAuditLog(tx, {
        organizationId: scope.organizationId,
        userId: principal.sub,
        actorMembershipId: principal.membershipId,
        action: 'CREATE',
        resource: 'OdontogramRevision',
        resourceId: revision.id,
        metadata: { patientId, revisionNumber: revision.revisionNumber },
      });
      return revision;
    });
  }
}
