import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Practitioner } from '../../domain/practitioner.js';
import { PractitionerDirectory } from '../../domain/repositories/practitioner.directory.js';

export interface ListPractitionersQuery {
  organizationId: string;
  authorizedBranchIds: string[];
  branchId?: string;
}

@Injectable()
export class ListPractitionersUseCase {
  constructor(private readonly directory: PractitionerDirectory) {}

  async execute(query: ListPractitionersQuery): Promise<Practitioner[]> {
    if (query.branchId && !query.authorizedBranchIds.includes(query.branchId)) {
      throw new ForbiddenException('No tiene acceso a la sucursal indicada.');
    }
    const branchIds = query.branchId ? [query.branchId] : query.authorizedBranchIds;
    if (branchIds.length === 0) return [];
    return this.directory.list({ organizationId: query.organizationId, branchIds });
  }
}
