#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/d3401a081e31ab8263de8167565fcd474e4c6f432b6c58e8c2b6c69bc6f51317/contract';
import startContract from '../../snapshots/d3401a081e31ab8263de8167565fcd474e4c6f432b6c58e8c2b6c69bc6f51317/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d4ab8362c31defc090bf32ec968a3a27e9736249d984c6d4dc150a28e5357a42/contract';
import endContract from '../../snapshots/d4ab8362c31defc090bf32ec968a3a27e9736249d984c6d4dc150a28e5357a42/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'dentistry',
        table: 'Quotation',
        column: col('convertedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'Quotation',
        column: col('issuerContact', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'Quotation',
        column: col('issuerName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'Quotation',
        column: col('issuerTimeZone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'dentistry',
        table: 'Treatment',
        column: col('quotationId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'dentistry',
        table: 'Quotation',
        constraint: 'quotation_conversion_663b9aa8',
        expression: '"convertedAt" IS NULL OR ("status" = \'ISSUED\' AND "patientId" IS NOT NULL)',
      }),
      this.addUnique({
        schema: 'dentistry',
        table: 'Quotation',
        constraint: 'Quotation_organizationId_patientId_id_key',
        columns: ['organizationId', 'patientId', 'id'],
      }),
      this.addUnique({
        schema: 'dentistry',
        table: 'Treatment',
        constraint: 'Treatment_quotationId_key',
        columns: ['quotationId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'Treatment',
        index: 'Treatment_organizationId_patientId_quotationId_idx_7c65295d',
        columns: ['organizationId', 'patientId', 'quotationId'],
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'Treatment',
        foreignKey: {
          name: 'Treatment_organizationId_patientId_quotationId_fkey',
          columns: ['organizationId', 'patientId', 'quotationId'],
          references: {
            schema: 'dentistry',
            table: 'Quotation',
            columns: ['organizationId', 'patientId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
