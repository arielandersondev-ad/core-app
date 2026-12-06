import { Injectable, NotFoundException } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { Person } from '../domain/entities/person.entity.js';
import {
  clampPersonLimit,
  ListPersonsFilter,
  MAX_PERSON_SEARCH_LENGTH,
  PersonRepository,
} from '../domain/repositories/person.repository.js';
import { toPersonEntity } from './person.mapper.js';

@Injectable()
export class PrismaPersonRepository extends PersonRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async save(person: Person): Promise<Person> {
    const existing = person.id
      ? await this.prisma.orm.dentistry.Person.first({
          id: person.id,
          organizationId: person.organizationId,
        })
      : null;

    if (existing) {
      const updated = await this.prisma.orm.dentistry.Person.where({
        id: person.id,
        organizationId: person.organizationId,
      }).update({
        firstName: person.firstName,
        lastName: person.lastName || null,
        phone: person.phone,
        email: person.email,
        notes: person.notes,
        convertedToPatientId: person.convertedToPatientId,
        convertedAt: person.convertedAt,
        updatedByMembershipId: person.updatedByMembershipId,
        deletedAt: person.deletedAt,
      });
      if (!updated) {
        throw new NotFoundException('Persona no encontrada para actualizar.');
      }
      return toPersonEntity(updated);
    }

    const created = await this.prisma.orm.dentistry.Person.create({
      organizationId: person.organizationId,
      firstName: person.firstName,
      lastName: person.lastName || null,
      phone: person.phone,
      email: person.email,
      notes: person.notes,
      convertedToPatientId: person.convertedToPatientId,
      convertedAt: person.convertedAt,
      createdByMembershipId: person.createdByMembershipId,
      updatedByMembershipId: person.updatedByMembershipId,
      deletedAt: person.deletedAt,
    });

    return toPersonEntity(created);
  }

  async findById(id: string, organizationId: string): Promise<Person | null> {
    const row = await this.prisma.orm.dentistry.Person.first({
      id,
      organizationId,
    });
    if (!row || row.deletedAt) return null;
    return toPersonEntity(row);
  }

  /** Filtros, búsqueda y tope en SQL; las más recientes primero. */
  async list(filter: ListPersonsFilter): Promise<Person[]> {
    try {
      let query = this.prisma.orm.dentistry.Person.where({
        organizationId: filter.organizationId,
        deletedAt: null,
      });
      if (filter.onlyUnconverted) {
        query = query.where({ convertedToPatientId: null });
      }
      const terms = (filter.search ?? '')
        .trim()
        .slice(0, MAX_PERSON_SEARCH_LENGTH)
        .split(/\s+/)
        .filter(Boolean);
      for (const term of terms) {
        // Escapa comodines SQL para que cada palabra sea una subcadena literal.
        const pattern = '%' + term.replace(/[\\%_]/g, '\\$&') + '%';
        query = query.where((person) =>
          or(
            person.firstName.ilike(pattern),
            person.lastName.ilike(pattern),
            person.phone.ilike(pattern),
          ),
        );
      }
      const rows = await query
        .orderBy([
          (person) => person.createdAt.desc(),
          (person) => person.id.desc(),
        ])
        .take(clampPersonLimit(filter.limit))
        .all();
      return rows.map(toPersonEntity);
    } catch (e: any) {
      if (
        e?.cause?.code === '42P01' ||
        e?.sqlState === '42P01' ||
        e?.message?.includes('does not exist')
      ) {
        return [];
      }
      throw e;
    }
  }

  async markAsConverted(
    id: string,
    organizationId: string,
    patientId: string,
    updatedByMembershipId: string,
    convertedAt = new Date(),
  ): Promise<void> {
    const row = await this.prisma.orm.dentistry.Person.first({
      id,
      organizationId,
    });
    if (!row) {
      throw new NotFoundException('Persona no encontrada.');
    }

    await this.prisma.orm.dentistry.Person.where({
      id,
      organizationId,
    }).update({
      convertedToPatientId: patientId,
      convertedAt,
      updatedByMembershipId,
    });
  }
}
