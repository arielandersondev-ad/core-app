#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/c6bec0d9a4966263c025b594af6c6b42d87cd59487c4ea720acb352a33c6bcc7/contract';
import startContract from '../../snapshots/c6bec0d9a4966263c025b594af6c6b42d87cd59487c4ea720acb352a33c6bcc7/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d815e5f600b8067700eea77e581e770c498f3dd4d7cf52cc47c3bb87625bdd92/contract';
import endContract from '../../snapshots/d815e5f600b8067700eea77e581e770c498f3dd4d7cf52cc47c3bb87625bdd92/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'dentistry',
        table: 'ClinicalEncounterProcedure',
        column: col('finding', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'ClinicalEncounterProcedure',
        column: col('intervention', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'ClinicalEncounterProcedure',
        column: col('serviceId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'ClinicalEncounterProcedure',
        column: col('surfaces', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'DentalService',
        column: col('defaultIntervention', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        column: col('procedureIds', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'ClinicalEncounterProcedure',
        index: 'ClinicalEncounterProcedure_organizationId_serviceId_id_8c10b794',
        columns: ['organizationId', 'serviceId'],
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'ClinicalEncounterProcedure',
        foreignKey: {
          name: 'encounter_procedure_service_fk',
          columns: ['organizationId', 'serviceId'],
          references: {
            schema: 'dentistry',
            table: 'DentalService',
            columns: ['organizationId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
