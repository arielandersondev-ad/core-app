import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/infrastructure/prisma.service.js';
import { hasPostgresCode } from '../../common/infrastructure/postgres-error.js';
import type { DentistryPrincipal } from '../auth/application/contracts/dentistry-principal.js';
import type { UpdateServiceDto } from './dental-service.dto.js';

const fields = [
  'id',
  'name',
  'code',
  'category',
  'description',
  'durationMinutes',
  'basePriceMinor',
  'currency',
  'isActive',
] as const;

@Injectable()
export class DentalServiceRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(organizationId: string) {
    return this.prisma.orm.dentistry.DentalService.where({ organizationId })
      .orderBy((service) => service.name.asc())
      .select(...fields)
      .all();
  }

  async get(organizationId: string, id: string) {
    const row = await this.prisma.orm.dentistry.DentalService.where({
      organizationId,
      id,
    })
      .select(...fields)
      .first();
    if (!row) throw new NotFoundException('Servicio no encontrado.');
    return row;
  }

  async save(actor: DentistryPrincipal, dto: UpdateServiceDto, id?: string) {
    const { organizationId, membershipId } = actor;
    const services = this.prisma.orm.dentistry.DentalService;
    const data = {
      ...(dto.code !== undefined && { code: dto.code?.trim() || null }),
      ...(dto.category !== undefined && {
        category: dto.category?.trim() || null,
      }),
      ...(dto.description !== undefined && {
        description: dto.description?.trim() || null,
      }),
      ...(dto.durationMinutes !== undefined && {
        durationMinutes: dto.durationMinutes,
      }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
    };
    try {
      if (id) {
        const current = await this.get(organizationId, id);
        const saved = await services.where({ organizationId, id }).update({
          ...data,
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.basePriceMinor !== undefined && {
            basePriceMinor: dto.basePriceMinor,
            currency: current.currency ?? 'BOB',
          }),
          updatedByMembershipId: membershipId,
        });
        if (!saved) throw new NotFoundException('Servicio no encontrado.');
        return this.get(organizationId, id);
      }
      if (!dto.name?.trim() || dto.basePriceMinor === undefined)
        throw new BadRequestException(
          'Indica el nombre y precio del servicio.',
        );
      const created = await services.create({
        ...data,
        organizationId,
        name: dto.name.trim(),
        basePriceMinor: dto.basePriceMinor,
        currency: 'BOB',
        createdByMembershipId: membershipId,
      });
      return this.get(organizationId, created.id);
    } catch (error) {
      if (hasPostgresCode(error, '23505'))
        throw new ConflictException('El código ya existe en el catálogo.');
      throw error;
    }
  }
}
