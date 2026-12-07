import { BadRequestException, Injectable } from '@nestjs/common';
import { isIanaTimeZone } from '../../../../common/validation/time-zone.js';
import type { Branch } from '../../domain/entities/branch.entity.js';
import { BranchRepository, type BranchCreationActor } from '../../domain/repositories/branch.repository.js';
import type { CreateBranchRequestDto } from '../../presentation/dto/create-branch-request.dto.js';

/**
 * Alta de una sucursal en una organización existente desde Core (HAG-128).
 * Errores con `code`: 400 `INVALID_TIMEZONE`, 404 `ORGANIZATION_NOT_FOUND`,
 * 403 `PLAN_LIMIT_REACHED` y 409 `BRANCH_CODE_ALREADY_EXISTS`.
 */
@Injectable()
export class CreateBranchUseCase {
  constructor(private readonly branchRepo: BranchRepository) {}

  async execute(data: CreateBranchRequestDto, actor: BranchCreationActor): Promise<Branch> {
    if (!isIanaTimeZone(data.timezone)) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_TIMEZONE',
        message: 'La zona horaria no es válida. Usa un identificador IANA, por ejemplo America/Lima.',
      });
    }

    return this.branchRepo.createInOrganization(
      {
        ...data,
        organizationId: data.organizationId,
        // Igual que en el alta de organización: los códigos se guardan en mayúsculas.
        code: data.code?.trim().toUpperCase() || undefined,
      },
      actor,
    );
  }
}
